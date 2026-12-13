use crate::{connect, store};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::mpsc, time::Duration};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct Entry {
    pub key: String,
    pub kind: String,
    pub at: i64,
    pub value: Value,
}

impl Entry {
    pub fn slot(&self) -> String {
        format!("{}/{}", self.kind, self.key)
    }
}

#[derive(Default, Deserialize)]
struct Peer {
    id: String,
    name: Option<String>,
    platform: String,
}

#[derive(Default, Deserialize)]
struct Status {
    group: Option<String>,
    name: String,
    peers: Vec<Peer>,
    pending: Option<Peer>,
    waiting: bool,
    code: Option<String>,
    qr: Option<String>,
    expires: Option<i64>,
}

#[derive(Default, Serialize, Deserialize)]
struct Saved {
    group: Option<String>,
    scopes: BTreeMap<String, Scope>,
}

#[derive(Default, Serialize, Deserialize)]
struct Scope {
    cursor: u64,
    seen: BTreeMap<String, Entry>,
    outgoing: BTreeMap<String, Entry>,
    history_allowed: bool,
}

#[derive(Deserialize)]
struct Exchange {
    group: String,
    cursor: u64,
    entries: Vec<Entry>,
}

type Reply = Result<Value, String>;
type Event = (&'static str, String, Vec<Entry>, Reply);

struct Request {
    action: &'static str,
    scope: String,
    data: Value,
    sent: Vec<Entry>,
}

#[cfg(any(target_os = "android", target_os = "ios"))]
static SCANNED: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

#[cfg(any(target_os = "android", target_os = "ios"))]
pub(crate) fn receive_scan(value: String) {
    if let Ok(mut scanned) = SCANNED.lock() {
        *scanned = Some(value);
    }
}

pub(crate) struct DeviceSync {
    saved: Saved,
    tx: mpsc::Sender<Event>,
    rx: mpsc::Receiver<Event>,
    busy: bool,
    focused: bool,
    initialized: bool,
    requested: Option<&'static str>,
    active_scope: String,
    fingerprint: Option<(String, String)>,
    next_checkpoint: i64,
    pending_favorites: bool,
    last_open: i64,
    started: bool,
    status: Status,
    code: Option<(String, qrcodegen::QrCode, i64)>,
    next_status: i64,
    device_name: String,
    proof: String,
    error: String,
}

impl Default for DeviceSync {
    fn default() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            saved: if cfg!(test) {
                Saved::default()
            } else {
                store::load_sync_state()
            },
            tx,
            rx,
            busy: false,
            focused: false,
            initialized: false,
            requested: None,
            active_scope: String::new(),
            fingerprint: None,
            next_checkpoint: 0,
            pending_favorites: false,
            last_open: 0,
            started: false,
            status: Status::default(),
            code: None,
            next_status: 0,
            device_name: String::new(),
            proof: String::new(),
            error: String::new(),
        }
    }
}

pub(crate) fn digest(value: &str) -> String {
    ring::digest::digest(&ring::digest::SHA256, value.as_bytes())
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub(crate) fn scope_key(profile: &crate::types::Profile) -> Option<String> {
    let parts = match profile.kind {
        crate::types::ProfileKind::Xtream => {
            let host = crate::client::normalize_host(&profile.host).ok()?;
            let normalized = reqwest::Url::parse(&host).ok()?.to_string();
            vec![
                "xtream".to_owned(),
                normalized.trim_end_matches('/').to_owned(),
                profile.username.trim().to_owned(),
            ]
        }
        crate::types::ProfileKind::M3u => {
            let url = reqwest::Url::parse(profile.m3u_url.trim()).ok()?;
            vec!["m3u".to_owned(), url.to_string()]
        }
    };
    Some(digest(&serde_json::to_string(&parts).ok()?))
}

impl DeviceSync {
    pub fn enabled(&self) -> bool {
        self.saved.group.is_some()
    }

    pub fn profile_scope(&mut self, profile: &crate::types::Profile) -> Option<String> {
        if self
            .fingerprint
            .as_ref()
            .is_none_or(|(id, _)| id != &profile.id)
        {
            self.fingerprint = scope_key(profile).map(|key| (profile.id.clone(), key));
        }
        self.fingerprint.as_ref().map(|(_, key)| key.clone())
    }

    pub fn snapshot_before_apply(
        &mut self,
        scope: &str,
        local: BTreeMap<String, Entry>,
        allow_history: bool,
    ) {
        self.capture(scope, local, allow_history);
    }

    fn send(
        &mut self,
        ctx: &egui::Context,
        rt: &tokio::runtime::Handle,
        token: &str,
        request: Request,
    ) {
        let Request {
            action,
            scope,
            data,
            sent,
        } = request;
        self.busy = true;
        let token = token.to_owned();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        rt.spawn(async move {
            let result = async {
                let client = reqwest::Client::builder().timeout(Duration::from_secs(8)).build()
                    .map_err(|_| "Cloud-Verbindung nicht verfügbar.".to_owned())?;
                let path = format!("sync/{}", if scope.is_empty() { action } else { "exchange" });
                let mut value: Value = connect::post(&client,&token,&path,data.clone()).await?;
                if !scope.is_empty() && value["more"] == true {
                    for _ in 0..2 {
                        let page: Value = connect::post(&client,&token,&path,json!({
                            "group":data["group"],"profileKey":scope,"cursor":value["cursor"],"changes":[],"intent":"page"
                        })).await?;
                        let entries = page["entries"].as_array().cloned().unwrap_or_default();
                        if let Some(prior) = value["entries"].as_array_mut() { prior.extend(entries); }
                        value["cursor"] = page["cursor"].clone();
                        value["more"] = page["more"].clone();
                        if value["more"] != true { break; }
                    }
                }
                Ok(value)
            }.await;
            let _ = tx.send((action,scope,sent,result));
            ctx.request_repaint();
        });
    }

    pub fn poll(&mut self, current_scope: &str) -> Option<(u64, Vec<Entry>)> {
        let (action, scope, sent, result) = self.rx.try_recv().ok()?;
        self.busy = false;
        let value = match result {
            Ok(value) => value,
            Err(error) => {
                if action == "checkpoint"
                    && (error.contains("Tageslimit") || error.contains("anderes Gerät"))
                {
                    self.next_checkpoint =
                        (chrono::Utc::now().timestamp().div_euclid(86400) + 1) * 86400;
                }
                self.error = error;
                return None;
            }
        };
        if scope.is_empty() {
            let Ok(status) = serde_json::from_value::<Status>(value) else {
                return None;
            };
            if self.saved.group != status.group {
                self.saved.scopes.clear();
                self.saved.group = status.group.clone();
                self.active_scope.clear();
                let _ = store::save_sync_state(&self.saved);
            }
            if action == "status" && self.device_name.is_empty() {
                self.device_name = status.name.clone();
            }
            if let (Some(code), Some(qr), Some(expiry)) = (&status.code, &status.qr, status.expires)
            {
                let url = format!("dado-sync://pair/{qr}");
                self.code = qrcodegen::QrCode::encode_text(&url, qrcodegen::QrCodeEcc::Medium)
                    .ok()
                    .map(|image| (code.clone(), image, expiry));
            } else if ["approve", "cancel", "leave"].contains(&action) {
                self.code = None;
            }
            self.status = status;
            return None;
        }
        let Ok(exchange) = serde_json::from_value::<Exchange>(value) else {
            return None;
        };
        if self.saved.group.as_ref() != Some(&exchange.group) {
            return None;
        }
        // A completed exchange supersedes an earlier connection error.
        self.error.clear();
        if let Some(state) = self.saved.scopes.get_mut(&scope) {
            for entry in sent {
                let key = entry.slot();
                if state.outgoing.get(&key) == Some(&entry) {
                    state.outgoing.remove(&key);
                }
            }
        }
        if scope == current_scope {
            Some((exchange.cursor, exchange.entries))
        } else {
            let _ = store::save_sync_state(&self.saved);
            None
        }
    }

    pub fn activation(&mut self, ctx: &egui::Context, scope: &str, playing: bool) {
        if !self.enabled() || scope.is_empty() {
            return;
        }
        let focused = ctx.input(|input| input.focused);
        let now = chrono::Utc::now().timestamp();
        if scope != self.active_scope
            || !self.initialized
            || (focused && !self.focused && now - self.last_open >= 2)
        {
            self.active_scope = scope.to_owned();
            self.requested = Some("open");
            self.last_open = now;
            self.next_checkpoint = now + 900;
        } else if !focused && self.focused {
            self.handoff();
        } else if (playing || self.pending_favorites) && self.requested.is_none() {
            if now >= self.next_checkpoint {
                self.requested = Some("checkpoint");
                self.next_checkpoint = now + 900;
            } else if self.pending_favorites {
                ctx.request_repaint_after(Duration::from_secs((self.next_checkpoint - now) as u64));
            }
        }
        self.focused = focused;
        self.initialized = true;
    }

    pub fn handoff(&mut self) {
        if self.enabled() && self.requested != Some("open") {
            self.requested = Some("handoff");
        }
    }

    pub fn favorites_changed(&mut self, ctx: Option<&egui::Context>) {
        if self.enabled() && !self.pending_favorites {
            self.pending_favorites = true;
            // Favor a short delay for deliberate UI changes. Keep an existing
            // server-imposed wait in place until the UTC day rolls over.
            let now = chrono::Utc::now().timestamp();
            if self.next_checkpoint <= now + 900 {
                self.next_checkpoint = self.next_checkpoint.min(now + 15);
            }
            if let Some(ctx) = ctx {
                ctx.request_repaint_after(Duration::from_secs(15));
            }
        }
    }

    pub fn needs_snapshot(&self) -> bool {
        self.requested.is_some() && !self.busy
    }

    fn capture(&mut self, scope: &str, local: BTreeMap<String, Entry>, allow_history: bool) {
        let state = self.saved.scopes.entry(scope.to_owned()).or_default();
        if state.history_allowed != allow_history {
            state.history_allowed = allow_history;
            if allow_history {
                state.cursor = 0;
            }
            state.outgoing.retain(|_, entry| entry.kind != "history");
        }
        let now = chrono::Utc::now().timestamp_millis();
        for (key, entry) in &local {
            let previous = state.seen.get(key);
            if previous.is_none_or(|old| old.value != entry.value) {
                let mut entry = entry.clone();
                if previous.is_some() || state.cursor != 0 {
                    entry.at = now;
                }
                state.outgoing.insert(key.clone(), entry);
            }
        }
        for (key, previous) in &state.seen {
            if !local.contains_key(key) && previous.kind == "favorite" {
                state.outgoing.insert(
                    key.clone(),
                    Entry {
                        at: now,
                        value: Value::Bool(false),
                        ..previous.clone()
                    },
                );
            }
        }
        state.seen = local;
    }

    pub fn start_exchange(
        &mut self,
        ctx: &egui::Context,
        rt: &tokio::runtime::Handle,
        token: &str,
        scope: &str,
        local: BTreeMap<String, Entry>,
        allow_history: bool,
    ) {
        let Some(group) = self.saved.group.clone() else {
            return;
        };
        let Some(intent) = self.requested.take() else {
            return;
        };
        self.pending_favorites = false;
        self.capture(scope, local, allow_history);
        if store::save_sync_state(&self.saved).is_err() {
            return;
        }
        let state = &self.saved.scopes[scope];
        let mut changes: Vec<_> = state.outgoing.values().cloned().collect();
        changes.sort_by_key(|entry| std::cmp::Reverse(entry.at));
        changes.truncate(48);
        if intent == "open" || !changes.is_empty() {
            let body = json!({"group":group,"profileKey":scope,"cursor":state.cursor,"changes":changes,"intent":intent});
            let request = Request {
                action: intent,
                scope: scope.to_owned(),
                data: body,
                sent: changes,
            };
            self.send(ctx, rt, token, request);
        }
    }

    pub fn accept_received(&mut self, scope: &str, cursor: u64, applied: BTreeMap<String, Entry>) {
        let state = self.saved.scopes.entry(scope.to_owned()).or_default();
        state.cursor = cursor;
        state.seen = applied;
        let _ = store::save_sync_state(&self.saved);
    }

    pub fn newer_local(&self, scope: &str, entry: &Entry) -> bool {
        self.saved
            .scopes
            .get(scope)
            .and_then(|state| state.outgoing.get(&entry.slot()))
            .is_some_and(|local| local.at >= entry.at)
    }

    pub fn show(
        &mut self,
        ui: &mut egui::Ui,
        rt: &tokio::runtime::Handle,
        token: Option<&str>,
        field: impl Fn(&mut egui::Ui, &str, &mut String),
    ) {
        let can_use = token.is_some();
        let mut next = None;
        let button = |ui: &mut egui::Ui, label: &str, enabled| {
            let r = ui.add_enabled(enabled, egui::Button::new(label));
            crate::ui::settings::activate(ui, &r)
        };
        if !(self.started || self.enabled()) {
            ui.label("Favoriten und Wiedergabefortschritt auf gekoppelten Geräten abgleichen.");
            if button(ui, "Gerätesynchronisierung einrichten", can_use) {
                self.started = true;
                next = Some(("status", json!({})));
            }
        } else {
            let now = chrono::Utc::now().timestamp();
            if self
                .code
                .as_ref()
                .is_some_and(|(_, _, expires)| *expires <= now)
            {
                self.code = None;
            }
            let ready = can_use && !self.busy;
            field(ui, "Name dieses Geräts", &mut self.device_name);
            if button(
                ui,
                "Namen speichern",
                ready && !self.device_name.trim().is_empty(),
            ) {
                next = Some(("name", json!({"name":self.device_name})));
            }
            if button(
                ui,
                "Eigenen Code anzeigen",
                ready && self.status.pending.is_none(),
            ) {
                next = Some(("invite", json!({})));
            }
            if let Some((code, qr, _)) = &self.code {
                let pixel = 4.0;
                let width = (qr.size() + 8) as f32 * pixel;
                let (rect, _) =
                    ui.allocate_exact_size(egui::vec2(width, width), egui::Sense::hover());
                ui.painter().rect_filled(rect, 4.0, egui::Color32::WHITE);
                for y in 0..qr.size() {
                    for x in 0..qr.size() {
                        if qr.get_module(x, y) {
                            let position = rect.min
                                + egui::vec2((x + 4) as f32 * pixel, (y + 4) as f32 * pixel);
                            ui.painter().rect_filled(
                                egui::Rect::from_min_size(position, egui::Vec2::splat(pixel)),
                                0.0,
                                egui::Color32::BLACK,
                            );
                        }
                    }
                }
                ui.heading(code);
            }
            field(ui, "Code des anderen Geräts", &mut self.proof);
            #[cfg(any(target_os = "android", target_os = "ios"))]
            if !crate::platform::tv_device() {
                if let Ok(mut result) = SCANNED.lock() {
                    if let Some(code) = result.take() {
                        if let Some(proof) = code.strip_prefix("dado-sync://pair/").filter(|p| {
                            p.len() == 43
                                && p.bytes()
                                    .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
                        }) {
                            self.proof = format!("dado-sync://pair/{proof}");
                            self.error.clear();
                        } else {
                            self.error="Kein Dado-Kopplungscode erkannt. Bitte den Code eingeben oder erneut scannen.".into();
                        }
                    }
                }
                if button(ui, "QR-Code scannen", ready && !self.status.waiting) {
                    #[cfg(target_os = "ios")]
                    crate::platform::ios::bridge::scan_sync_qr();
                    #[cfg(target_os = "android")]
                    if !crate::platform::android::jni_bridge::scan_sync_qr() {
                        self.error = "Kamera nicht verfügbar. Bitte den Code eingeben.".into();
                    }
                }
            }
            if button(ui, "Gerät koppeln", ready && !self.proof.trim().is_empty()) {
                next = Some(("join", json!({"proof":self.proof})));
            }
            if let Some(peer) = &self.status.pending {
                let label = format!(
                    "Kopplung bestätigen · {}",
                    peer.name.as_deref().unwrap_or(&peer.platform)
                );
                if button(ui, &label, ready) {
                    next = Some(("approve", json!({"pending":peer.id})));
                }
            }
            if self.status.waiting {
                ui.label("Bitte bestätige die Kopplung am anderen Gerät.");
            }
            if (self.status.waiting || self.status.pending.is_some() || self.code.is_some())
                && button(ui, "Kopplung abbrechen", ready)
            {
                next = Some(("cancel", json!({})));
            }
            if self.enabled() {
                for peer in &self.status.peers {
                    ui.label(peer.name.as_deref().unwrap_or(&peer.platform));
                }
                if button(ui, "Dieses Gerät trennen", ready) {
                    next = Some(("leave", json!({})));
                }
            }
            if next.is_none()
                && ready
                && (self.code.is_some() || self.status.waiting || (self.enabled() && !self.started))
                && now >= self.next_status
            {
                self.next_status = now + 5;
                self.started = true;
                next = Some(("status", json!({})));
            }
            if self.code.is_some() || self.status.waiting {
                ui.ctx().request_repaint_after(Duration::from_secs(5));
            }
        }
        if let (Some(token), Some((action, body))) = (token, next) {
            self.error.clear();
            let request = Request {
                action,
                scope: String::new(),
                data: body,
                sent: Vec::new(),
            };
            self.send(ui.ctx(), rt, token, request);
        }
        if !self.error.is_empty() {
            ui.label(&self.error);
        }
    }
}
