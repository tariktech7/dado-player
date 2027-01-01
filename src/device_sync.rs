use crate::{connect, store, types::AppLanguage};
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
    /// Teams and leagues are shared since 1.0.10.
    #[serde(default)]
    sport: bool,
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
    reveal_invite: bool,
    device_name: String,
    proof: String,
    scanned_proof: Option<String>,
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
            reveal_invite: false,
            device_name: String::new(),
            proof: String::new(),
            scanned_proof: None,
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
    #[cfg(test)]
    pub(crate) fn set_sync_layout_fixture(&mut self) {
        self.started = true;
        self.device_name = "Test phone".into();
        self.proof = "1A23BC4".into();
        self.next_status = i64::MAX;
        self.code = Some((
            "1A23BC4".into(),
            qrcodegen::QrCode::encode_text("dado-sync://pair/test", qrcodegen::QrCodeEcc::Medium)
                .unwrap(),
            i64::MAX,
        ));
    }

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
                            "group":data["group"],"profileKey":scope,"cursor":value["cursor"],"changes":[],"intent":"page","sport":true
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
                self.reveal_invite = self.code.is_some();
            } else if ["approve", "cancel", "leave"].contains(&action) {
                self.code = None;
            }
            if action == "join" {
                self.proof.clear();
                self.scanned_proof = None;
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
                if previous.is_some()
                    || (state.cursor != 0 && (entry.kind != "sport" || state.sport))
                {
                    entry.at = now;
                }
                state.outgoing.insert(key.clone(), entry);
            }
        }
        for (key, previous) in &state.seen {
            if !local.contains_key(key) && previous.kind != "history" {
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
        // A device paired before teams and leagues were shared reads the group once from the start.
        if !std::mem::replace(&mut state.sport, true) {
            state.cursor = 0;
        }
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
            let body = json!({"group":group,"profileKey":scope,"cursor":state.cursor,"changes":changes,"intent":intent,"sport":true});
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
        language: AppLanguage,
        registering: bool,
    ) -> bool {
        let t = |de, en| language.text(de, en);
        let Some(token) = token else {
            ui.label(t(
                "Eine Internetverbindung ist nötig, um dieses Gerät zu verbinden.",
                "An internet connection is needed to connect this device.",
            ));
            return sync_button(
                ui,
                if registering {
                    t("Gerät wird verbunden …", "Connecting device…")
                } else {
                    t("Gerät verbinden", "Connect device")
                },
                !registering,
                true,
            );
        };

        let mut next = None;
        if !(self.started || self.enabled()) {
            ui.label(t(
                "Favoriten, Wiedergabefortschritt, Teams und Ligen auf gekoppelten Geräten abgleichen.",
                "Sync favorites, watch progress, teams and leagues across paired devices.",
            ));
            if sync_button(
                ui,
                t("Synchronisierung einrichten", "Set up device sync"),
                true,
                true,
            ) {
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
            self.read_scan(language);
            let ready = !self.busy;
            if !self.error.is_empty() {
                ui.colored_label(ui.visuals().error_fg_color, &self.error);
            }
            if self.status.waiting {
                ui.label(t(
                    "Bitte bestätige die Kopplung am anderen Gerät.",
                    "Confirm pairing on the other device.",
                ));
            }
            if let Some(peer) = &self.status.pending {
                let label = format!(
                    "{} · {}",
                    t("Kopplung bestätigen", "Confirm pairing"),
                    peer.name.as_deref().unwrap_or(&peer.platform)
                );
                if sync_button(ui, &label, ready, true) {
                    next = Some(("approve", json!({"pending":peer.id})));
                }
            }

            let actions = if ui.available_width() >= 480.0 {
                ui.columns(2, |columns| {
                    let own = self.own_device(&mut columns[0], language, ready);
                    let other = self.other_device(&mut columns[1], language, ready);
                    own.or(other)
                })
            } else {
                ui.with_layout(egui::Layout::top_down(egui::Align::Min), |ui| {
                    let own = self.own_device(ui, language, ready);
                    ui.separator();
                    own.or(self.other_device(ui, language, ready))
                })
                .inner
            };
            next = next.or(actions);

            if let Some((code, qr, _)) = &self.code {
                ui.separator();
                let invite = ui.scope(|ui| show_invite(ui, language, code, qr));
                if std::mem::take(&mut self.reveal_invite) {
                    invite.response.scroll_to_me(Some(egui::Align::Center));
                }
            }
            if (self.status.waiting || self.status.pending.is_some() || self.code.is_some())
                && sync_button(ui, t("Kopplung abbrechen", "Cancel pairing"), ready, false)
            {
                next = Some(("cancel", json!({})));
            }
            if self.enabled() {
                ui.separator();
                ui.heading(t("Gekoppelte Geräte", "Paired devices"));
                for peer in &self.status.peers {
                    ui.label(peer.name.as_deref().unwrap_or(&peer.platform));
                }
                if sync_button(
                    ui,
                    t("Dieses Gerät trennen", "Disconnect this device"),
                    ready,
                    false,
                ) {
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
        if let Some((action, data)) = next {
            self.error.clear();
            self.send(
                ui.ctx(),
                rt,
                token,
                Request {
                    action,
                    data,
                    scope: String::new(),
                    sent: Vec::new(),
                },
            );
        }
        false
    }

    fn own_device(
        &mut self,
        ui: &mut egui::Ui,
        language: AppLanguage,
        ready: bool,
    ) -> Option<(&'static str, Value)> {
        let t = |de, en| language.text(de, en);
        ui.heading(t("Dieses Gerät", "This device"));
        sync_field(
            ui,
            t("Gerätename", "Device name"),
            &mut self.device_name,
            "",
        );
        let save = sync_button(
            ui,
            t("Namen speichern", "Save name"),
            ready && !self.device_name.trim().is_empty(),
            false,
        );
        let invite = sync_button(
            ui,
            t("Eigenen Code anzeigen", "Show my code"),
            ready && self.status.pending.is_none() && !self.status.waiting,
            true,
        );
        if save {
            Some(("name", json!({"name":self.device_name})))
        } else if invite {
            Some(("invite", json!({})))
        } else {
            None
        }
    }

    fn other_device(
        &mut self,
        ui: &mut egui::Ui,
        language: AppLanguage,
        ready: bool,
    ) -> Option<(&'static str, Value)> {
        let t = |de, en| language.text(de, en);
        ui.heading(t("Anderes Gerät", "Other device"));
        let can_pair = ready && !self.status.waiting && self.status.pending.is_none();
        if self.scanned_proof.is_some() {
            ui.label(t("QR-Code erkannt", "QR code scanned"));
            if sync_button(
                ui,
                t("Code manuell eingeben", "Enter code manually"),
                can_pair,
                false,
            ) {
                self.scanned_proof = None;
            }
        } else {
            sync_field(
                ui,
                t("Kopplungscode", "Pairing code"),
                &mut self.proof,
                t("4 Zahlen, 3 Buchstaben", "4 digits, 3 letters"),
            );
            #[cfg(any(target_os = "android", target_os = "ios"))]
            if !crate::platform::tv_device()
                && sync_button(ui, t("QR-Code scannen", "Scan QR code"), can_pair, false)
            {
                ui.memory_mut(|memory| {
                    if let Some(id) = memory.focused() {
                        memory.surrender_focus(id);
                    }
                });
                #[cfg(target_os = "ios")]
                crate::platform::ios::bridge::scan_sync_qr();
                #[cfg(target_os = "android")]
                if !crate::platform::android::jni_bridge::scan_sync_qr() {
                    self.error = t(
                        "Kamera nicht verfügbar. Bitte den Code eingeben.",
                        "Camera unavailable. Enter the code instead.",
                    )
                    .into();
                }
            }
        }
        let proof = self.scanned_proof.as_deref().unwrap_or(self.proof.trim());
        sync_button(
            ui,
            t("Gerät koppeln", "Pair device"),
            can_pair && !proof.is_empty(),
            true,
        )
        .then(|| ("join", json!({"proof":proof})))
    }

    fn read_scan(&mut self, _language: AppLanguage) {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        if let Some(code) = SCANNED.lock().ok().and_then(|mut result| result.take()) {
            if code.strip_prefix("dado-sync://pair/").is_some_and(|proof| {
                proof.len() == 43
                    && proof
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
            }) {
                self.scanned_proof = Some(code);
                self.error.clear();
            } else {
                self.error = if code.is_empty() {
                    _language.text(
                        "Kamera nicht verfügbar. Bitte den Code eingeben.",
                        "Camera unavailable. Enter the code instead.",
                    )
                } else {
                    _language.text(
                        "Kein Dado-Kopplungscode erkannt.",
                        "No Dado pairing code found.",
                    )
                }
                .into();
            }
        }
    }
}

fn sync_button(ui: &mut egui::Ui, label: &str, enabled: bool, primary: bool) -> bool {
    let width = ui.available_width();
    let height = ui.spacing().interact_size.y.max(44.0);
    let response = ui
        .add_enabled_ui(enabled, |ui| {
            ui.add_sized(
                [width, height],
                egui::Button::new(label)
                    .wrap(true)
                    .selected(primary && enabled),
            )
        })
        .inner;
    crate::ui::settings::activate(ui, &response)
}

fn sync_field(ui: &mut egui::Ui, label: &str, value: &mut String, hint: &str) {
    let response = if crate::ui::mobile::active(ui.ctx()) {
        crate::ui::mobile::components::field(
            ui,
            label,
            value,
            hint,
            if hint.is_empty() {
                crate::ui::mobile::components::Kb::Name
            } else {
                crate::ui::mobile::components::Kb::Text
            },
            &mut false,
        )
    } else {
        ui.label(label);
        let width = ui.available_width();
        let min_h = if cfg!(target_os = "android") {
            44.0
        } else {
            0.0
        };
        ui.add(crate::ui::text_field(value, hint, None, |edit| {
            let edit = edit.desired_width(width);
            if min_h > 0.0 {
                edit.min_size(egui::vec2(width, min_h))
            } else {
                edit
            }
        }))
    };
    crate::ui::settings::edit_option(ui, &response);
    if response.has_focus() && !ui.clip_rect().contains_rect(response.rect.expand(3.0)) {
        response.scroll_to_me(Some(egui::Align::Center));
    }
}

fn show_invite(ui: &mut egui::Ui, language: AppLanguage, code: &str, qr: &qrcodegen::QrCode) {
    let t = |de, en| language.text(de, en);
    ui.horizontal_wrapped(|ui| {
        let modules = (qr.size() + 8) as f32;
        let pixel = (ui.available_width() / modules).floor().clamp(1.0, 4.0);
        let (rect, _) =
            ui.allocate_exact_size(egui::Vec2::splat(modules * pixel), egui::Sense::hover());
        let painter = ui.painter_at(rect);
        painter.rect_filled(rect, 4.0, egui::Color32::WHITE);
        for y in 0..qr.size() {
            for x in 0..qr.size() {
                if qr.get_module(x, y) {
                    let position =
                        rect.min + egui::vec2((x + 4) as f32 * pixel, (y + 4) as f32 * pixel);
                    painter.rect_filled(
                        egui::Rect::from_min_size(position, egui::Vec2::splat(pixel)),
                        0.0,
                        egui::Color32::BLACK,
                    );
                }
            }
        }
        ui.vertical(|ui| {
            ui.label(t("Dein Kopplungscode", "Your pairing code"));
            ui.heading(egui::RichText::new(code).monospace().strong());
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_paired_before_sport_was_shared_reads_the_group_again() {
        let team = |name: &str| Entry {
            key: "team:x".into(),
            kind: "sport".into(),
            at: 1,
            value: json!({"name":name}),
        };
        let local = |name| BTreeMap::from([("sport/team:x".to_owned(), team(name))]);
        let mut sync = DeviceSync::default();
        sync.saved.scopes.insert(
            "p".into(),
            Scope {
                cursor: 9,
                ..Default::default()
            },
        );
        sync.capture("p", local("X"), false);
        // The older choice of the group wins over what this device had before.
        assert_eq!(sync.saved.scopes["p"].cursor, 0);
        assert_eq!(sync.saved.scopes["p"].outgoing["sport/team:x"].at, 1);
        sync.saved.scopes.get_mut("p").unwrap().cursor = 12;
        sync.capture("p", BTreeMap::new(), false);
        let state = &sync.saved.scopes["p"];
        assert_eq!(state.cursor, 12);
        assert_eq!(state.outgoing["sport/team:x"].value, false);
        assert!(state.outgoing["sport/team:x"].at > 1);
    }

    #[test]
    fn phone_sync_controls_reflow_without_horizontal_clipping() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        for width in [360.0, 620.0, 800.0] {
            let context = egui::Context::default();
            let mut sync = DeviceSync {
                started: true,
                device_name: "Test phone".into(),
                proof: "1A23BC4".into(),
                ..Default::default()
            };
            let output = context.run(
                egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(
                        egui::Pos2::ZERO,
                        egui::vec2(width, 420.0),
                    )),
                    ..Default::default()
                },
                |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        ui.spacing_mut().item_spacing.y = 8.0;
                        egui::ScrollArea::vertical().show(ui, |ui| {
                            sync.show(
                                ui,
                                runtime.handle(),
                                Some("fixture"),
                                AppLanguage::En,
                                false,
                            );
                        });
                    });
                },
            );
            let text = |label| {
                output
                    .shapes
                    .iter()
                    .find_map(|clipped| match &clipped.shape {
                        egui::Shape::Text(shape) if shape.galley.text() == label => {
                            Some(shape.galley.rect.translate(shape.pos.to_vec2()))
                        }
                        _ => None,
                    })
                    .unwrap_or_else(|| panic!("missing {label} at {width} points"))
            };
            let own = text("This device");
            let other = text("Other device");
            let invite = text("Show my code");
            let pair = text("Pair device");
            assert!(invite.left() >= 0.0 && pair.right() <= width);
            if width >= 620.0 {
                assert!((own.top() - other.top()).abs() < 1.0);
                assert!(invite.right() < pair.left());
            } else {
                assert!(other.top() > invite.bottom());
                assert!(pair.top() > other.bottom());
            }
        }
    }
}
