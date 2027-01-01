//! Device entitlement: one verified local certificate, never a playback heartbeat.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use egui::{Context, Ui};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

#[derive(Deserialize)]
struct Config {
    enabled: bool,
    #[serde(default, rename = "checkManualRevocations")]
    check_manual_revocations: bool,
    #[serde(rename = "apiUrl")]
    api_url: String,
    #[serde(rename = "checkoutUrl")]
    checkout_url: String,
    keys: HashMap<String, Jwk>,
}
#[derive(Deserialize)]
struct Jwk {
    x: String,
    y: String,
}
fn config() -> &'static Config {
    static C: OnceLock<Config> = OnceLock::new();
    C.get_or_init(|| {
        serde_json::from_str(include_str!("../licensing/public-config.json"))
            .expect("license configuration")
    })
}
#[cfg(target_os = "windows")]
const PLATFORM: &str = "windows";
#[cfg(target_os = "android")]
const PLATFORM: &str = "android";

/// Windows is free and never asks for a license.
pub fn enabled() -> bool {
    !cfg!(target_os = "windows")
        && config().enabled
        && !cfg!(test)
        && (!cfg!(target_os = "android") || std::env::var_os("IPTV_DEMO").is_none())
}
#[derive(Clone, Deserialize)]
pub struct Claims {
    v: u8,
    product: String,
    subject: String,
    platform: String,
    pub kind: String,
    issued_at: i64,
    #[serde(default)]
    started_at: i64,
    pub expires_at: Option<i64>,
    license_id: String,
}
#[derive(Default, Serialize, Deserialize)]
struct Saved {
    token: String,
    high: i64,
    last_check: i64,
}
fn claims_allow_access(claims: Option<&Claims>, now: i64) -> bool {
    claims.is_some_and(|c| {
        c.kind != "revoked" && (c.kind == "permanent" || c.expires_at.is_some_and(|end| now < end))
    })
}
struct State {
    subject: String,
    code: String,
    macs: Vec<String>,
    claims: Option<Claims>,
    saved: Saved,
    error: String,
    busy: bool,
    auto_started: bool,
    expiry_checked: bool,
    checkout_ready: bool,
    checkout_checked: Option<Instant>,
    origin: i64,
    tick: Instant,
}
fn utc() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
fn fingerprint(kind: &str, id: &str) -> String {
    ring::digest::digest(
        &ring::digest::SHA256,
        format!("dado-device-v1:{kind}:{id}").as_bytes(),
    )
    .as_ref()
    .iter()
    .map(|b| format!("{b:02x}"))
    .collect()
}
fn verify(token: &str, subject: &str) -> Result<Claims, String> {
    verify_with_keys(token, subject, &config().keys)
}
fn verify_with_keys(
    token: &str,
    subject: &str,
    keys: &HashMap<String, Jwk>,
) -> Result<Claims, String> {
    let check = || -> Option<Claims> {
        if token.len() > 8192 {
            return None;
        }
        let p = token.split('.').collect::<Vec<_>>();
        if p.len() != 3 {
            return None;
        }
        let h: serde_json::Value =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(p[0]).ok()?).ok()?;
        if h["alg"] != "ES256" || h["typ"] != "DADO-LICENSE" {
            return None;
        }
        let key = keys.get(h["kid"].as_str()?)?;
        let x = URL_SAFE_NO_PAD.decode(&key.x).ok()?;
        let y = URL_SAFE_NO_PAD.decode(&key.y).ok()?;
        if x.len() != 32 || y.len() != 32 {
            return None;
        }
        let mut point = vec![4];
        point.extend(x);
        point.extend(y);
        let signature = URL_SAFE_NO_PAD.decode(p[2]).ok()?;
        ring::signature::UnparsedPublicKey::new(&ring::signature::ECDSA_P256_SHA256_FIXED, point)
            .verify(format!("{}.{}", p[0], p[1]).as_bytes(), &signature)
            .ok()?;
        let c: Claims = serde_json::from_slice(&URL_SAFE_NO_PAD.decode(p[1]).ok()?).ok()?;
        if c.product != "dado-player"
            || c.platform != PLATFORM
            || c.subject != subject
            || c.license_id.is_empty()
            || c.issued_at < 0
        {
            return None;
        }
        match (c.v, c.kind.as_str()) {
            (1, "permanent") if c.expires_at.is_none() => Some(c),
            (1, "trial")
                if c.started_at >= 0 && c.started_at.checked_add(604800) == c.expires_at =>
            {
                Some(c)
            }
            (2, "purchase")
                if c.expires_at == Some(c.issued_at)
                    || c.issued_at.checked_add(604800) == c.expires_at
                        && c.expires_at.is_some() =>
            {
                Some(c)
            }
            (2, "revoked") if c.expires_at == Some(c.issued_at) => Some(c),
            _ => None,
        }
    };
    check().ok_or_else(|| "Lizenz ungültig oder für ein anderes Gerät ausgestellt.".into())
}
impl State {
    fn check_trial_expiry(&mut self) -> bool {
        let expired = self
            .claims
            .as_ref()
            .is_some_and(|c| c.kind == "trial" && c.expires_at.is_some_and(|t| self.now() >= t));
        let expiry = expired && !self.expiry_checked;
        if expiry {
            self.expiry_checked = true;
            // Record an observed expiry even if the status request goes offline.
            if let Err(e) = self.save() {
                self.error = e;
            }
        }
        expiry
    }

    fn apply_verified(&mut self, token: String, c: Claims) {
        if c.kind == "trial"
            && self.claims.as_ref().is_some_and(|old| {
                old.kind == "purchase" && claims_allow_access(Some(old), self.now())
            })
        {
            return;
        }
        self.saved.high = self.now().max(c.issued_at);
        self.origin = self.saved.high;
        self.tick = Instant::now();
        self.saved.last_check = self.saved.high;
        self.saved.token = token;
        // A storage error must neither block a paid user nor defer a revocation.
        self.claims = Some(c);
        if let Err(e) = self.save() {
            self.error = e;
        }
    }

    fn now(&self) -> i64 {
        utc().max(self.saved.high).max(
            self.origin
                .saturating_add(self.tick.elapsed().as_secs() as i64),
        )
    }
    fn allowed(&self) -> bool {
        !enabled() || claims_allow_access(self.claims.as_ref(), self.now())
    }
    fn text(&self, language: crate::types::AppLanguage) -> String {
        match &self.claims {
            Some(c) if c.kind == "permanent" => language.text("Unlimited", "Unlimited").into(),
            Some(c) if c.kind == "revoked" => language
                .text("Freischaltung gesperrt", "Activation blocked")
                .into(),
            Some(c) if c.kind == "purchase" => {
                if claims_allow_access(Some(c), self.now()) {
                    language.text("Freigeschaltet", "Unlocked").into()
                } else {
                    language
                        .text("Kauflizenz derzeit inaktiv", "Purchased license inactive")
                        .into()
                }
            }
            Some(c) => {
                let left = (c.expires_at.unwrap_or(0) - self.now()).max(0);
                if left == 0 {
                    language.text("Testzeit abgelaufen", "Trial expired").into()
                } else {
                    let days = (left + 86399) / 86400;
                    language
                        .text("Testzeit: noch {days} Tage", "Trial: {days} days left")
                        .replace("{days}", &days.to_string())
                }
            }
            None => language
                .text("Testzeit noch nicht gestartet", "Trial not started")
                .into(),
        }
    }
    fn save(&mut self) -> Result<(), String> {
        let now = self.now();
        self.saved.high = self
            .claims
            .as_ref()
            .filter(|c| c.kind == "trial")
            .and_then(|c| c.expires_at)
            .map_or(now, |end| now.min(end));
        let path = crate::store::license_path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| "Lizenzspeicher nicht verfügbar")?;
        }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(
            &tmp,
            serde_json::to_vec(&self.saved).map_err(|_| "Lizenzspeicher nicht verfügbar")?,
        )
        .and_then(|_| std::fs::rename(tmp, path))
        .map_err(|_| "Lizenz konnte nicht dauerhaft gespeichert werden.".into())
    }
}
fn state() -> &'static Mutex<State> {
    static S: OnceLock<Mutex<State>> = OnceLock::new();
    S.get_or_init(|| {
        #[cfg(target_os = "windows")]
        let (id, macs) = if cfg!(test) {
            (Some("unit-test-device".into()), Vec::new())
        } else {
            (
                crate::platform::windows::identity::machine_id(),
                crate::platform::windows::identity::mac_addresses(),
            )
        };
        #[cfg(target_os = "android")]
        let (id, macs) = (
            crate::platform::android::jni_bridge::android_id().map(str::to_owned),
            Vec::new(),
        );
        let subject = id
            .as_ref()
            .map(|id| fingerprint(PLATFORM, &id.to_lowercase()))
            .unwrap_or_default();
        let code = if subject.len() == 64 {
            format!(
                "D7-{}",
                subject.as_bytes()[..24]
                    .chunks(4)
                    .map(|c| std::str::from_utf8(c).unwrap().to_uppercase())
                    .collect::<Vec<_>>()
                    .join("-")
            )
        } else {
            String::new()
        };
        let saved: Saved = std::fs::read(crate::store::license_path())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        let claims = verify(&saved.token, &subject).ok();
        let origin = utc()
            .max(saved.high)
            .max(claims.as_ref().map(|c| c.issued_at).unwrap_or(0));
        Mutex::new(State {
            subject,
            code,
            macs,
            claims,
            saved,
            error: if id.is_none() {
                "Gerätekennung konnte nicht gelesen werden.".into()
            } else {
                String::new()
            },
            busy: false,
            auto_started: false,
            expiry_checked: false,
            checkout_ready: false,
            checkout_checked: None,
            origin,
            tick: Instant::now(),
        })
    })
}
pub fn allowed() -> bool {
    let state = state().lock().unwrap();
    #[cfg(target_os = "android")]
    if !state
        .claims
        .as_ref()
        .is_some_and(|claims| claims.kind == "revoked")
        && crate::platform::android::purchase::entitled(state.now())
    {
        return true;
    }
    state.allowed()
}

#[cfg(target_os = "android")]
pub(crate) fn play_store_identity(id: &str) -> String {
    fingerprint(PLATFORM, &id.to_lowercase())
}

#[cfg(target_os = "android")]
pub(crate) fn play_store_url(path: &str) -> String {
    format!("{}/v1/store/google/{}", config().api_url, path)
}

#[cfg(target_os = "android")]
pub(crate) fn verify_play_store_lease(token: &str, subject: &str) -> Option<i64> {
    let claims = verify(token, subject).ok()?;
    (claims.kind == "purchase")
        .then_some(claims.expires_at)
        .flatten()
}
pub fn tick(ctx: &Context) {
    #[cfg(target_os = "android")]
    crate::platform::android::purchase::tick(ctx);
    check_checkout(ctx);
    let mode = {
        let mut s = state().lock().unwrap();
        if !enabled() {
            return;
        }
        let first = !s.auto_started;
        s.auto_started = true;
        let expiry = s.check_trial_expiry();
        if let Some(c) = &s.claims {
            if c.kind == "trial" && c.expires_at.is_some_and(|t| t > s.now()) {
                ctx.request_repaint_after(Duration::from_secs(
                    (((c.expires_at.unwrap_or(0) - s.now() - 1) % 86400) + 1).clamp(1, 3600) as u64,
                ));
            }
        }
        let renewable = s
            .claims
            .as_ref()
            .is_some_and(|c| c.kind != "permanent" || config().check_manual_revocations);
        let renew = if renewable {
            let until = (s.saved.last_check.saturating_add(3600) - s.now()).max(0);
            let deadline = s
                .claims
                .as_ref()
                .and_then(|c| c.expires_at)
                .filter(|&t| t > s.now())
                .map_or(3600, |t| t - s.now());
            ctx.request_repaint_after(Duration::from_secs(until.max(1).min(deadline) as u64));
            let check = first || until == 0;
            if check {
                s.saved.last_check = s.now();
            }
            check
        } else {
            false
        };
        if first && s.claims.is_none() {
            Some(RequestMode::Restore)
        } else if expiry || renew {
            Some(RequestMode::Status)
        } else {
            None
        }
    };
    if let Some(mode) = mode {
        request(ctx, mode);
    }
}
pub fn refresh(ctx: &Context) {
    request(ctx, RequestMode::Activation);
}
#[derive(Clone, Copy, PartialEq)]
enum RequestMode {
    Trial,
    Activation,
    Status,
    Restore,
}
impl RequestMode {
    fn path(self) -> &'static str {
        match self {
            Self::Trial => "/v1/trial/start",
            Self::Activation => "/v1/license/activation",
            Self::Status | Self::Restore => "/v1/license",
        }
    }
    fn accepts(self, claims: &Claims) -> bool {
        self != Self::Activation || claims.kind != "trial"
    }
}
fn request(ctx: &Context, mode: RequestMode) {
    let (subject, mac, previous_license) = {
        let mut s = state().lock().unwrap();
        if s.busy || s.subject.is_empty() || !enabled() {
            return;
        }
        s.busy = true;
        s.error.clear();
        let previous_license = s
            .claims
            .is_none()
            .then(|| s.saved.token.clone())
            .filter(|token| !token.is_empty());
        (s.subject.clone(), s.macs.first().cloned(), previous_license)
    };
    let ctx = ctx.clone();
    std::thread::spawn(move || {
        let result = (|| -> Result<(String, Claims), String> {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|_| "Verbindung konnte nicht gestartet werden.")?;
            let token=rt.block_on(async{
            let mac_hash=mac.map(|m|fingerprint("mac-alias",&m));
            let client=reqwest::Client::builder().timeout(Duration::from_secs(10)).build().map_err(|_|"Verbindung fehlgeschlagen")?;
            let r=client.post(format!("{}{}",config().api_url,mode.path())).json(&serde_json::json!({"subject":subject,"platform":PLATFORM,"mac_hash":mac_hash,"purchase_version":2,"revocation_version":1,"previous_license":previous_license})).send().await.map_err(|_|"Lizenzdienst nicht erreichbar. Erneut versuchen.")?;
            let success=r.status().is_success();
            if r.content_length().is_some_and(|n|n>16384){return Err("Lizenzantwort zu groß.");}
            let value:serde_json::Value=r.json().await.map_err(|_|"Ungültige Lizenzantwort")?;
            if !success {return Err(match value["code"].as_str(){Some("NOT_APPROVED")=>"Noch keine Freischaltung vorhanden.",Some("TRIAL_NOT_STARTED") if mode == RequestMode::Restore=>"",Some("TRIAL_NOT_STARTED")=>"Testversion noch nicht gestartet.",_=>"Lizenzdienst derzeit nicht verfügbar."});}
            value["license"].as_str().map(str::to_owned).ok_or("Ungültige Lizenzantwort")
        })?;
            let c = verify(&token, &subject)?;
            if !mode.accepts(&c) {
                return Err("Noch keine Freischaltung vorhanden.".into());
            }
            Ok((token, c))
        })();
        let mut s = state().lock().unwrap();
        s.busy = false;
        match result {
            Ok((token, c)) => s.apply_verified(token, c),
            Err(e) => s.error = e,
        }
        ctx.request_repaint();
    });
}
fn checkout_eligible(state: &State) -> bool {
    #[cfg(target_os = "android")]
    if crate::platform::android::purchase::enabled() {
        return false;
    }
    enabled()
        && !state.subject.is_empty()
        && !state.claims.as_ref().is_some_and(|claims| {
            claims.kind == "revoked"
                || (matches!(claims.kind.as_str(), "permanent" | "purchase")
                    && claims_allow_access(Some(claims), state.now()))
        })
}

fn check_checkout(ctx: &Context) {
    let (subject, mac_hash) = {
        let mut state = state().lock().unwrap();
        if !checkout_eligible(&state) {
            return;
        }
        ctx.request_repaint_after(Duration::from_secs(600));
        if state
            .checkout_checked
            .is_some_and(|at| at.elapsed() < Duration::from_secs(600))
        {
            return;
        }
        state.checkout_checked = Some(Instant::now());
        (
            state.subject.clone(),
            state.macs.first().map(|mac| fingerprint("mac-alias", mac)),
        )
    };
    let ctx = ctx.clone();
    std::thread::spawn(move || {
        let ready = || -> anyhow::Result<bool> {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()?;
            rt.block_on(async {
                let client = reqwest::Client::builder().timeout(Duration::from_secs(8)).build()?;
                let data: serde_json::Value = client.get(format!("{}api/config", config().checkout_url))
                    .send().await?.error_for_status()?.json().await?;
                if data["checkoutReady"] != true { return Ok(false); }
                let data: serde_json::Value = client.post(format!("{}/v1/device/register", config().api_url))
                    .json(&serde_json::json!({"subject":subject,"platform":PLATFORM,"mac_hash":mac_hash}))
                    .send().await?.error_for_status()?.json().await?;
                Ok(data["registered"] == true)
            })
        };
        state().lock().unwrap().checkout_ready = ready().unwrap_or(false);
        ctx.request_repaint();
    });
}

fn checkout_url() -> Option<String> {
    let state = state().lock().unwrap();
    (checkout_eligible(&state) && state.checkout_ready)
        .then(|| format!("{}#device={}", config().checkout_url, state.code))
}

pub fn checkout_footer(ui: &mut Ui, region: egui::Rect, language: crate::types::AppLanguage) {
    let active_trial = {
        let state = state().lock().unwrap();
        state.claims.as_ref().is_some_and(|claims| {
            claims.kind == "trial" && claims_allow_access(Some(claims), state.now())
        })
    };
    if !active_trial {
        return;
    }
    let Some(url) = checkout_url() else { return };
    checkout_footer_for(ui, region, &url, language);
}

fn checkout_footer_for(
    ui: &mut Ui,
    region: egui::Rect,
    url: &str,
    language: crate::types::AppLanguage,
) {
    let text = language.text(
        "Freischalten: dadopay.pages.dev",
        "Unlock at dadopay.pages.dev",
    );
    // Phones use larger type; a second line would leave the screen.
    let needed = ui
        .painter()
        .layout_no_wrap(
            text.to_owned(),
            egui::TextStyle::Body.resolve(ui.style()),
            egui::Color32::WHITE,
        )
        .size();
    let size = egui::vec2(
        222.0,
        if cfg!(target_os = "android") {
            44.0
        } else {
            29.0
        },
    )
    .max(needed + egui::vec2(16.0, 6.0));
    let rect = egui::Rect::from_min_size(region.right_bottom() - size, size);
    if crate::theme::is_cinema(ui.visuals()) {
        // "Kino" scrolls posters below this link.
        ui.painter()
            .rect_filled(rect, 6.0, ui.visuals().panel_fill.gamma_multiply(0.92));
    }
    let response = ui.put(rect, egui::Link::new(text));
    let clicked = if cfg!(target_os = "android") || crate::ui::mobile::focus::active() {
        crate::ui::mobile::focus::clicked(ui, &response)
    } else {
        response.clicked()
    };
    if clicked {
        crate::platform::open_url(ui.ctx(), url);
    }
}

fn checkout_qr(ui: &mut Ui, language: crate::types::AppLanguage) {
    let Some(url) = checkout_url() else { return };
    checkout_qr_for(ui, &url, language);
}

fn checkout_qr_for(ui: &mut Ui, url: &str, language: crate::types::AppLanguage) {
    static QR: OnceLock<Option<qrcodegen::QrCode>> = OnceLock::new();
    let Some(qr) =
        QR.get_or_init(|| qrcodegen::QrCode::encode_text(url, qrcodegen::QrCodeEcc::Medium).ok())
    else {
        return;
    };
    ui.horizontal_wrapped(|ui| {
        let (rect, _) = ui.allocate_exact_size(egui::vec2(132.0, 132.0), egui::Sense::hover());
        let dot = (rect.width() / (qr.size() as f32 + 8.0)).floor();
        let size = dot * (qr.size() as f32 + 8.0);
        let origin = rect.center() - egui::vec2(size, size) * 0.5;
        let painter = ui.painter();
        painter.rect_filled(
            egui::Rect::from_min_size(origin, egui::vec2(size, size)),
            0.0,
            egui::Color32::WHITE,
        );
        for y in 0..qr.size() {
            for x in 0..qr.size() {
                if qr.get_module(x, y) {
                    let position = origin + egui::vec2((x + 4) as f32 * dot, (y + 4) as f32 * dot);
                    painter.rect_filled(
                        egui::Rect::from_min_size(position, egui::vec2(dot, dot)),
                        0.0,
                        egui::Color32::BLACK,
                    );
                }
            }
        }
        let link = ui.add_sized(
            [
                0.0,
                if cfg!(target_os = "android") {
                    44.0
                } else {
                    0.0
                },
            ],
            egui::Link::new(language.text("Gerät freischalten", "Unlock device")),
        );
        let clicked = if cfg!(target_os = "android") || crate::ui::mobile::focus::active() {
            crate::ui::mobile::focus::clicked(ui, &link)
        } else {
            link.clicked()
        };
        if clicked {
            crate::platform::open_url(ui.ctx(), url);
        }
    });
}

pub fn settings(ui: &mut Ui, language: crate::types::AppLanguage) {
    let compact = ui.clip_rect().height() < 430.0;
    license_controls(ui, true, compact, language);
}

pub fn trial_badge(ui: &mut Ui, compact: bool, language: crate::types::AppLanguage) {
    if !enabled() {
        return;
    }
    #[cfg(target_os = "android")]
    if crate::platform::android::purchase::entitled(utc()) {
        return;
    }
    let s = state().lock().unwrap();
    if let Some(c) = &s.claims {
        if c.kind == "trial" {
            let days = ((c.expires_at.unwrap_or(0) - s.now()).max(0) + 86399) / 86400;
            let full = language
                .text("Testzeit: noch {days} Tage", "Trial: {days} days left")
                .replace("{days}", &days.to_string());
            ui.label(
                egui::RichText::new(if compact {
                    days.to_string()
                } else {
                    full.clone()
                })
                .size(11.0)
                .color(crate::theme::accent(ui)),
            )
            .on_hover_text(full);
        }
    }
}

fn license_controls(
    ui: &mut Ui,
    in_settings: bool,
    compact: bool,
    language: crate::types::AppLanguage,
) {
    let clicked = |ui: &Ui, response: &egui::Response| {
        if in_settings {
            crate::ui::settings::activate(ui, response)
        } else if cfg!(target_os = "android") {
            // Remote keys reach the focus engine, never egui's own keyboard focus.
            crate::ui::mobile::focus::clicked(ui, response)
        } else {
            response.clicked()
        }
    };
    let (text, code, macs, error, busy, started, permanent) = {
        let s = state().lock().unwrap();
        (
            s.text(language),
            s.code.clone(),
            s.macs.clone(),
            s.error.clone(),
            s.busy,
            s.claims.is_some(),
            s.claims.as_ref().is_some_and(|c| {
                matches!(c.kind.as_str(), "permanent" | "purchase")
                    && claims_allow_access(Some(c), s.now())
            }),
        )
    };
    #[cfg(target_os = "android")]
    if crate::platform::android::purchase::entitled(utc()) {
        ui.label(
            egui::RichText::new(
                language.text("In Google Play freigeschaltet", "Unlocked on Google Play"),
            )
            .color(crate::theme::accent(ui))
            .strong(),
        );
        return;
    }
    ui.label(
        egui::RichText::new(text)
            .color(crate::theme::accent(ui))
            .strong(),
    );
    ui.add_space(if compact { 2.0 } else { 6.0 });
    let mut rows = vec![(
        language.text("Geräte-ID", "Device ID"),
        (!code.is_empty()).then_some(code.as_str()),
        language.text("ID kopieren", "Copy ID"),
    )];
    if cfg!(target_os = "windows") {
        rows.push((
            language.text("MAC-Adresse", "MAC address"),
            macs.first().map(String::as_str),
            language.text("MAC kopieren", "Copy MAC"),
        ));
    }
    let row = |ui: &mut Ui, (label, value, action): (&str, Option<&str>, &str)| {
        ui.label(label);
        if let Some(value) = value {
            let mut value_text = egui::RichText::new(value).monospace();
            if compact {
                value_text = value_text.size(13.0);
            }
            ui.label(value_text);
            let copy_size = if cfg!(target_os = "android") {
                [if compact { 96.0 } else { 124.0 }, 44.0]
            } else if compact {
                [84.0, 32.0]
            } else {
                [118.0, 34.0]
            };
            let copy = ui.add_sized(
                copy_size,
                egui::Button::new(if compact {
                    language.text("Kopieren", "Copy")
                } else {
                    action
                }),
            );
            if clicked(ui, &copy) {
                ui.output_mut(|output| output.copied_text = value.to_owned());
            }
        } else {
            ui.label(language.text("Nicht verfügbar", "Unavailable"));
        }
    };
    let grid_min = if compact { 386.0 } else { 500.0 };
    if ui.available_width() >= grid_min {
        egui::Grid::new("license-addresses")
            .num_columns(3)
            .spacing(if compact { [10.0, 6.0] } else { [16.0, 10.0] })
            .show(ui, |ui| {
                for data in rows {
                    row(ui, data);
                    ui.end_row();
                }
            });
    } else {
        for data in rows {
            ui.horizontal_wrapped(|ui| row(ui, data));
        }
    }
    ui.add_space(if compact { 4.0 } else { 10.0 });
    if !error.is_empty() {
        ui.colored_label(crate::theme::DANGER, error);
    }
    if !config().enabled {
        ui.label(language.text(
            "Lizenzdienst wird eingerichtet. Noch keine Testzeit gestartet.",
            "The license service is being set up. Your trial has not started yet.",
        ));
    }
    let label = if busy {
        language.text("Wird abgerufen …", "Checking…")
    } else if permanent {
        language.text("Lizenz wiederherstellen", "Restore license")
    } else if started {
        language.text("Freischaltung abrufen", "Check activation")
    } else {
        language.text("7 Tage kostenlos testen", "Start 7-day free trial")
    };
    let actions = |ui: &mut Ui, width: f32| {
        let control = egui::vec2(
            width,
            if cfg!(target_os = "android") {
                44.0
            } else if compact {
                38.0
            } else {
                42.0
            },
        );
        let (trial, activation) = ui
            .add_enabled_ui(enabled() && !busy, |ui| {
                let primary = ui.add_sized(
                    control,
                    egui::Button::new(
                        egui::RichText::new(label).color(crate::theme::primary(ui).1),
                    )
                    .fill(crate::theme::primary(ui).0),
                );
                let activation = (!started).then(|| {
                    ui.add_sized(
                        control,
                        egui::Button::new(
                            language.text("Freischaltung abrufen", "Check activation"),
                        ),
                    )
                });
                (primary, activation)
            })
            .inner;
        if clicked(ui, &trial) {
            request(
                ui.ctx(),
                if started {
                    RequestMode::Activation
                } else {
                    RequestMode::Trial
                },
            );
        }
        if activation
            .as_ref()
            .is_some_and(|button| clicked(ui, button))
        {
            refresh(ui.ctx());
        }
    };
    if !started && ui.available_width() >= 424.0 {
        let width = ((ui.available_width() - ui.spacing().item_spacing.x) * 0.5).floor();
        ui.horizontal(|ui| actions(ui, width));
    } else {
        actions(ui, ui.available_width().min(360.0));
    }
    #[cfg(target_os = "android")]
    if !permanent && !crate::platform::android::purchase::entitled(utc()) {
        crate::platform::android::purchase::controls(ui, language);
    }
    checkout_qr(ui, language);
    if in_settings && !compact {
        ui.add_space(8.0);
        ui.label(
            egui::RichText::new(language.text(
                "Nach der Freischaltung bleibt die App auf diesem Gerät dauerhaft nutzbar.",
                "Once unlocked, you can keep using the app on this device.",
            ))
            .small()
            .color(crate::theme::muted(ui)),
        );
    }
}

/// Runs before login, navigation or player rendering.
pub fn blocked_screen(ctx: &Context, language: crate::types::AppLanguage) {
    let kind = state()
        .lock()
        .unwrap()
        .claims
        .as_ref()
        .map(|c| c.kind.clone());
    let safe = crate::ui::desktop::safe_rect(ctx, false);
    let (title, intro) = if kind.as_deref() == Some("revoked") {
        (
            language.text("Freischaltung gesperrt", "Activation blocked"),
            language.text(
                "Sobald die Sperre aufgehoben wurde, kannst du die Freischaltung erneut abrufen.",
                "Once the block is lifted, you can check activation again.",
            ),
        )
    } else if kind.as_deref() == Some("purchase") {
        (
            language.text("Kauflizenz derzeit inaktiv", "Purchased license inactive"),
            language.text(
                "Verbinde das Gerät mit dem Internet und rufe die Freischaltung erneut ab.",
                "Connect your device to the internet and check activation again.",
            ),
        )
    } else if kind.as_deref() == Some("trial") {
        (
            language.text("Deine Testzeit ist abgelaufen", "Your trial has expired"),
            language.text(
                "Lass dein Gerät freischalten und rufe die Freigabe mit deiner Geräte-ID ab.",
                "Unlock your device and check activation with your device ID.",
            ),
        )
    } else {
        (
            language.text("7 Tage Testzeit", "7-day trial"),
            language.text("Starte die Testphase einmal online. Danach kannst du Dado Player auch offline nutzen.", "Start the trial online. Then you can also use Dado Player offline."),
        )
    };
    egui::CentralPanel::default().show(ctx, |ui| {
        let area = safe.intersect(ui.max_rect());
        ui.allocate_ui_at_rect(area, |ui| {
            egui::ScrollArea::vertical()
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    let available = ui.available_size();
                    let compact = available.y < 460.0;
                    let padding = if compact || available.x < 480.0 {
                        14.0
                    } else {
                        28.0
                    };
                    let content_width = (available.x - padding * 2.0 - 20.0).clamp(1.0, 568.0);
                    let viewport_padding = if compact { 6.0 } else { 12.0 };
                    let estimated_height = if compact { 286.0 } else { 360.0 };
                    ui.vertical_centered(|ui| {
                        crate::ui::centered_block(ui, "license-gate", estimated_height, |ui| {
                            let card = egui::Frame::none()
                                .fill(ui.visuals().window_fill)
                                .stroke(ui.visuals().widgets.noninteractive.bg_stroke)
                                .rounding(24.0)
                                .outer_margin(egui::Margin::symmetric(0.0, viewport_padding))
                                .inner_margin(egui::Margin::same(padding));
                            card.show(ui, |ui| {
                                ui.set_width(content_width);
                                ui.with_layout(egui::Layout::top_down(egui::Align::Min), |ui| {
                                    ui.spacing_mut().item_spacing.y = viewport_padding;
                                    ui.horizontal(|ui| {
                                        crate::ui::brand_mark(
                                            ui,
                                            if compact { 34.0 } else { 44.0 },
                                        );
                                        ui.label(
                                            egui::RichText::new("Dado Player")
                                                .size(if compact { 19.0 } else { 23.0 })
                                                .strong(),
                                        );
                                    });
                                    ui.label(
                                        egui::RichText::new(title)
                                            .size(if compact { 22.0 } else { 27.0 })
                                            .strong(),
                                    );
                                    ui.label(intro);
                                    ui.separator();
                                    license_controls(ui, false, compact, language);
                                });
                            });
                        });
                    });
                });
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::KeyPair;
    fn certificate(subject: &str, kind: &str, end: Option<i64>) -> (String, HashMap<String, Jwk>) {
        let rng = ring::rand::SystemRandom::new();
        let pkcs8 = ring::signature::EcdsaKeyPair::generate_pkcs8(
            &ring::signature::ECDSA_P256_SHA256_FIXED_SIGNING,
            &rng,
        )
        .unwrap();
        let pair = ring::signature::EcdsaKeyPair::from_pkcs8(
            &ring::signature::ECDSA_P256_SHA256_FIXED_SIGNING,
            pkcs8.as_ref(),
            &rng,
        )
        .unwrap();
        let point = pair.public_key().as_ref();
        let mut keys = HashMap::new();
        keys.insert(
            "test".into(),
            Jwk {
                x: URL_SAFE_NO_PAD.encode(&point[1..33]),
                y: URL_SAFE_NO_PAD.encode(&point[33..]),
            },
        );
        let header =
            URL_SAFE_NO_PAD.encode(br#"{"alg":"ES256","typ":"DADO-LICENSE","kid":"test"}"#);
        let version = if matches!(kind, "purchase" | "revoked") {
            2
        } else {
            1
        };
        let claims = serde_json::json!({"v":version,"product":"dado-player","subject":subject,"platform":PLATFORM,"kind":kind,"issued_at":1000,"started_at":1000,"expires_at":end,"license_id":"test-only"});
        let input = format!(
            "{header}.{}",
            URL_SAFE_NO_PAD.encode(serde_json::to_vec(&claims).unwrap())
        );
        let signature = pair.sign(&rng, input.as_bytes()).unwrap();
        (
            format!("{input}.{}", URL_SAFE_NO_PAD.encode(signature.as_ref())),
            keys,
        )
    }
    #[test]
    fn signed_license_is_device_bound_and_cannot_be_edited() {
        let subject = "a".repeat(64);
        let (token, keys) = certificate(&subject, "permanent", None);
        assert_eq!(
            verify_with_keys(&token, &subject, &keys).unwrap().kind,
            "permanent"
        );
        assert!(verify_with_keys(&token, &"b".repeat(64), &keys).is_err());
        let mut parts = token.split('.').map(str::to_owned).collect::<Vec<_>>();
        parts[1].push('A');
        assert!(verify_with_keys(&parts.join("."), &subject, &keys).is_err());
        assert!(verify_with_keys(&token, &subject, &HashMap::new()).is_err());
    }
    #[test]
    fn only_exact_seven_day_trial_or_unlimited_license_is_accepted() {
        let subject = "a".repeat(64);
        for (kind, end, valid) in [
            ("trial", Some(605800), true),
            ("trial", Some(605801), false),
            ("permanent", Some(605800), false),
            ("anything", None, false),
        ] {
            let (token, keys) = certificate(&subject, kind, end);
            assert_eq!(verify_with_keys(&token, &subject, &keys).is_ok(), valid);
        }
    }
    #[test]
    fn trial_blocks_at_exact_expiry_and_permanent_license_has_no_deadline() {
        let subject = "a".repeat(64);
        let (token, keys) = certificate(&subject, "trial", Some(605800));
        let trial = verify_with_keys(&token, &subject, &keys).unwrap();
        assert!(!claims_allow_access(None, 1000));
        assert!(claims_allow_access(Some(&trial), 605799));
        assert!(!claims_allow_access(Some(&trial), 605800));
        assert!(!claims_allow_access(Some(&trial), 999999));
        let (token, keys) = certificate(&subject, "permanent", None);
        let paid = verify_with_keys(&token, &subject, &keys).unwrap();
        assert!(claims_allow_access(Some(&paid), i64::MAX));
    }

    #[test]
    fn activation_cannot_accept_a_valid_signed_trial() {
        let subject = "a".repeat(64);
        let (token, keys) = certificate(&subject, "trial", Some(605800));
        let trial = verify_with_keys(&token, &subject, &keys).unwrap();
        assert!(!RequestMode::Activation.accepts(&trial));
        assert!(RequestMode::Trial.accepts(&trial));
        assert!(RequestMode::Status.accepts(&trial));
        let (token, keys) = certificate(&subject, "permanent", None);
        assert!(
            RequestMode::Activation.accepts(&verify_with_keys(&token, &subject, &keys).unwrap())
        );
        assert_ne!(RequestMode::Trial.path(), RequestMode::Activation.path());
        assert_ne!(RequestMode::Trial.path(), RequestMode::Status.path());
    }

    fn test_state(subject: &str) -> State {
        State {
            subject: subject.into(),
            code: String::new(),
            macs: vec![],
            claims: None,
            saved: Saved::default(),
            error: String::new(),
            busy: false,
            auto_started: true,
            expiry_checked: false,
            checkout_ready: false,
            checkout_checked: None,
            origin: 0,
            tick: Instant::now(),
        }
    }

    #[test]
    fn offline_trial_expiry_persists_without_a_successful_refresh() {
        let subject = "a".repeat(64);
        let (token, keys) = certificate(&subject, "trial", Some(605800));
        let mut s = test_state(&subject);
        s.claims = Some(verify_with_keys(&token, &subject, &keys).unwrap());
        s.saved.token = token;
        assert!(s.check_trial_expiry());
        assert!(!s.check_trial_expiry());
        let saved: Saved =
            serde_json::from_slice(&std::fs::read(crate::store::license_path()).unwrap()).unwrap();
        assert!(saved.high >= 605800);
    }

    #[test]
    fn verified_purchase_and_revocation_survive_a_local_write_error_in_session() {
        let subject = "a".repeat(64);
        let mut s = test_state(&subject);
        std::fs::create_dir_all(crate::store::license_path()).unwrap();
        let (token, keys) = certificate(&subject, "purchase", Some(605800));
        let paid = verify_with_keys(&token, &subject, &keys).unwrap();
        s.apply_verified(token, paid);
        assert!(!s.error.is_empty());
        assert!(claims_allow_access(s.claims.as_ref(), 1001));
        let (token, keys) = certificate(&subject, "revoked", Some(1000));
        let blocked = verify_with_keys(&token, &subject, &keys).unwrap();
        s.apply_verified(token, blocked);
        assert!(!claims_allow_access(s.claims.as_ref(), 1001));
    }

    #[test]
    fn signed_purchase_expires_and_a_signed_refund_stops_access() {
        let subject = "a".repeat(64);
        let (token, keys) = certificate(&subject, "purchase", Some(605800));
        let paid = verify_with_keys(&token, &subject, &keys).unwrap();
        assert!(RequestMode::Activation.accepts(&paid));
        assert!(claims_allow_access(Some(&paid), 605799));
        assert!(!claims_allow_access(Some(&paid), 605800));
        let (token, keys) = certificate(&subject, "purchase", Some(1000));
        let refunded = verify_with_keys(&token, &subject, &keys).unwrap();
        assert!(!claims_allow_access(Some(&refunded), 1000));
        let (token, keys) = certificate(&subject, "purchase", Some(1001));
        assert!(verify_with_keys(&token, &subject, &keys).is_err());
    }

    #[test]
    fn signed_admin_revocation_blocks_even_with_a_clock_behind() {
        let subject = "a".repeat(64);
        let (token, keys) = certificate(&subject, "revoked", Some(1000));
        let claim = verify_with_keys(&token, &subject, &keys).unwrap();
        assert!(RequestMode::Activation.accepts(&claim));
        assert!(!claims_allow_access(Some(&claim), 999));
        assert!(!claims_allow_access(Some(&claim), 1000));
    }

    #[test]
    fn checkout_footer_and_qr_link_activate_once_with_remote_ok() {
        use crate::platform::RemoteKey;
        use crate::ui::mobile::focus;
        let ctx = Context::default();
        let url = "https://dadopay.pages.dev/#device=TEST";
        let region = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(800.0, 480.0));
        // Frame 1 registers both links; Frame 2 presses OK on the first link.
        let run = |keys: &[RemoteKey]| {
            focus::begin(keys, 9001, false, false, true);
            let out = ctx.run(
                egui::RawInput {
                    screen_rect: Some(region),
                    ..Default::default()
                },
                |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        checkout_footer_for(ui, region, url, crate::types::AppLanguage::De);
                        checkout_qr_for(ui, url, crate::types::AppLanguage::De);
                    });
                },
            );
            focus::end();
            out
        };
        let _ = run(&[]);
        let _ = run(&[RemoteKey::Down]);
        let out = run(&[RemoteKey::Ok]);
        assert_eq!(
            out.platform_output
                .open_url
                .as_ref()
                .map(|u| u.url.as_str()),
            Some(url),
            "checkout link did not open with remote OK"
        );
    }
}
