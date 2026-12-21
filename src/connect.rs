//! Opt-in cloud profile inbox; receipt follows successful durable profile save.
use crate::{
    store,
    types::{Profile, ProfileKind},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use std::sync::mpsc::{self, Receiver, Sender};
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    token: String,
    device_id: String,
    address: String,
    owner: Option<String>,
    pairing_code: Option<String>,
    pairing_expires: u64,
}
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Device {
    device_id: String,
    address: String,
    owner: Option<String>,
    pairing_code: Option<String>,
    pairing_expires: Option<u64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Transfer {
    #[serde(default)]
    source_id: Option<String>,
    name: String,
    kind: String,
    #[serde(default)]
    host: String,
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    m3u_url: String,
}
#[derive(Deserialize)]
struct Message {
    id: String,
    profile: Transfer,
}
#[derive(Deserialize)]
struct Inbox {
    #[serde(flatten)]
    device: Device,
    messages: Vec<Message>,
}
enum Event {
    Device(Device),
    Inbox(Inbox),
    Ack(Result<usize, String>),
    Error(String),
}
pub struct DeviceClient {
    saved: Saved,
    busy: bool,
    message: String,
    registration_attempted: bool,
    tx: Sender<Event>,
    rx: Receiver<Event>,
}
impl Default for DeviceClient {
    fn default() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            saved: serde_json::from_value(store::load_connect_state()).unwrap_or_default(),
            busy: false,
            message: String::new(),
            registration_attempted: false,
            tx,
            rx,
        }
    }
}
fn config() -> &'static serde_json::Value {
    static CONFIG: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    CONFIG.get_or_init(|| {
        serde_json::from_str(include_str!("../connect/public-config.json")).expect("Connect config")
    })
}
fn valid_url(value: &str) -> bool {
    reqwest::Url::parse(value).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.host_str().is_some()
            && u.username().is_empty()
            && u.password().is_none()
    })
}
fn convert(m: &Message) -> Result<Profile, String> {
    let p = &m.profile;
    if m.id.len() != 36
        || !m.id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
        || p.name.trim().is_empty()
        || p.name.len() > 320
    {
        return Err("Ungültiges Cloud-Profil.".into());
    }
    let kind = match p.kind.as_str() {
        "Xtream" => ProfileKind::Xtream,
        "M3u" => ProfileKind::M3u,
        _ => return Err("Nicht unterstützte Profilart.".into()),
    };
    if match kind {
        ProfileKind::Xtream => {
            !valid_url(&p.host) || p.username.is_empty() || p.password.is_empty()
        }
        ProfileKind::M3u => !valid_url(&p.m3u_url),
    } {
        return Err("Ungültige Anbieteradresse oder fehlende Zugangsdaten.".into());
    }
    let mut out = Profile::new(&p.name, kind);
    out.id = if let Some(id) = &p.source_id {
        if id.len() != 36
            || id.chars().enumerate().any(|(i, c)| {
                if [8, 13, 18, 23].contains(&i) {
                    c != '-'
                } else {
                    !c.is_ascii_hexdigit()
                }
            })
        {
            return Err("Ungültige Cloud-Vorlage.".into());
        }
        format!("cloud-profile-{id}")
    } else {
        format!("cloud-{}", m.id)
    };
    out.host = p.host.clone();
    out.username = p.username.clone();
    out.password = p.password.clone();
    out.m3u_url = p.m3u_url.clone();
    Ok(out)
}
pub(crate) async fn post<T: serde::de::DeserializeOwned>(
    client: &reqwest::Client,
    token: &str,
    path: &str,
    input: serde_json::Value,
) -> Result<T, String> {
    let base = config()["apiUrl"].as_str().unwrap_or_default().to_owned();
    let mut response = client
        .post(format!("{base}/v1/device/{path}"))
        .bearer_auth(token)
        .json(&input)
        .send()
        .await
        .map_err(|_| "Cloud-Dienst nicht erreichbar. Verbindung prüfen.".to_owned())?;
    let status = response.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Cloud-Antwort unvollständig.".to_owned())?
    {
        if bytes.len() + chunk.len() > 512 * 1024 {
            return Err("Cloud-Antwort zu groß.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    if !status.is_success() {
        return Err(serde_json::from_slice::<serde_json::Value>(&bytes)
            .ok()
            .and_then(|v| v["error"].as_str().map(str::to_owned))
            .filter(|v| v.len() < 500)
            .unwrap_or_else(|| "Cloud-Anfrage fehlgeschlagen.".into()));
    }
    serde_json::from_slice(&bytes).map_err(|_| "Cloud-Antwort nicht lesbar.".into())
}
fn platform() -> &'static str {
    if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "android") {
        if crate::platform::tv_device() {
            "android-tv"
        } else {
            "android"
        }
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "windows"
    }
}
fn hardware_mac() -> Option<String> {
    #[cfg(target_os = "windows")]
    return crate::platform::windows::identity::mac_addresses()
        .into_iter()
        .next();
    #[cfg(not(target_os = "windows"))]
    None
}
impl DeviceClient {
    #[cfg(test)]
    pub(crate) fn set_sync_layout_fixture(&mut self) {
        self.saved.device_id = "fixture".into();
        self.saved.token = "fixture".into();
    }

    pub(crate) fn sync_token(&self) -> Option<&str> {
        (!self.saved.device_id.is_empty() && !self.saved.token.is_empty())
            .then_some(self.saved.token.as_str())
    }

    pub(crate) fn sync_registration_pending(&self) -> bool {
        self.busy
    }

    pub(crate) fn retry_sync_registration(
        &mut self,
        ctx: &egui::Context,
        rt: &tokio::runtime::Handle,
    ) {
        self.registration_attempted = true;
        self.start(ctx, rt, true, false);
    }

    pub fn expanded(&self) -> bool {
        false
    }
    fn persist(&self) -> Result<(), String> {
        store::save_connect_state(&self.saved)
            .map_err(|_| "Geräteverbindung konnte nicht gespeichert werden.".into())
    }
    fn apply(&mut self, d: Device) -> Result<(), String> {
        self.saved.device_id = d.device_id;
        self.saved.address = d.address;
        self.saved.owner = d.owner;
        if self.saved.owner.is_some() {
            self.saved.pairing_code = None;
            self.saved.pairing_expires = 0;
        } else if let Some(code) = d.pairing_code {
            self.saved.pairing_code = Some(code);
            self.saved.pairing_expires = d.pairing_expires.unwrap_or(0);
        }
        self.persist()
    }
    pub fn prepare(
        &mut self,
        ctx: &egui::Context,
        rt: &tokio::runtime::Handle,
        profiles: &mut Vec<Profile>,
        language: crate::types::AppLanguage,
    ) {
        self.poll(ctx, rt, profiles, language);
        if !cfg!(test) && !self.registration_attempted && self.saved.device_id.is_empty() {
            self.registration_attempted = true;
            self.start(ctx, rt, true, false);
        }
    }
    fn start(&mut self, ctx: &egui::Context, rt: &tokio::runtime::Handle, pair: bool, reset: bool) {
        if self.busy {
            return;
        }
        if self.saved.token.is_empty() {
            let mut secret = [0u8; 32];
            if getrandom::getrandom(&mut secret).is_err() {
                self.message = "Sichere Gerätekennung konnte nicht erzeugt werden.".into();
                return;
            }
            self.saved.token = URL_SAFE_NO_PAD.encode(secret);
            if let Err(e) = self.persist() {
                self.saved.token.clear();
                self.message = e;
                return;
            }
        }
        self.busy = true;
        self.message = "Profile werden vorbereitet …".into();
        let token = self.saved.token.clone();
        let tx = self.tx.clone();
        let ctx = ctx.clone();
        let mac = hardware_mac();
        rt.spawn(async move {
            let result = async {
                let client = reqwest::Client::builder()
                    .timeout(std::time::Duration::from_secs(25))
                    .build()
                    .map_err(|_| "Cloud-Verbindung nicht verfügbar.".to_owned())?;
                let registered: Device = post(
                    &client,
                    &token,
                    "register",
                    serde_json::json!({"platform":platform(),"mac":mac}),
                )
                .await?;
                if pair {
                    Ok(Event::Device(if reset {
                        post(&client, &token, "disconnect", serde_json::json!({})).await?
                    } else {
                        registered
                    }))
                } else {
                    Ok(Event::Inbox(
                        post(&client, &token, "pull", serde_json::json!({})).await?,
                    ))
                }
            }
            .await;
            let _ = tx.send(result.unwrap_or_else(Event::Error));
            ctx.request_repaint();
        });
    }
    fn poll(
        &mut self,
        ctx: &egui::Context,
        rt: &tokio::runtime::Handle,
        profiles: &mut Vec<Profile>,
        language: crate::types::AppLanguage,
    ) {
        while let Ok(event) = self.rx.try_recv() {
            match event {
                Event::Device(d) => {
                    self.busy = false;
                    self.message = match self.apply(d) {
                        Ok(()) => "Geräteadresse bereit.".into(),
                        Err(e) => e,
                    };
                }
                Event::Error(e) => {
                    self.busy = false;
                    self.message = e;
                }
                Event::Ack(result) => {
                    self.busy = false;
                    self.message = match result {
        Ok(count) => language.text(
            "{count} neue Profile gespeichert. Unter Profile auswählen und anmelden.",
            "{count} new profile(s) saved. Choose a profile and sign in.",
        ).replace("{count}", &count.to_string()),
        Err(error) => language.text(
            "Profile gespeichert. Empfangsbestätigung fehlt: {error} Bitte Aktualisieren erneut drücken.",
            "Profiles saved. Delivery could not be confirmed: {error} Select Refresh to try again.",
        ).replace("{error}", &error),
    };
                }
                Event::Inbox(inbox) => {
                    if let Err(e) = self.apply(inbox.device) {
                        self.busy = false;
                        self.message = e;
                        continue;
                    }
                    let mut next = profiles.clone();
                    let mut ids = Vec::new();
                    let mut added = 0;
                    let mut error = None;
                    for m in inbox.messages {
                        match convert(&m) {
                            Ok(mut p) => {
                                if let Some(old) = next.iter_mut().find(|v| v.id == p.id) {
                                    if p.id.starts_with("cloud-profile-") {
                                        p.last_channel = old.last_channel.clone();
                                        *old = p;
                                    }
                                } else {
                                    next.push(p);
                                    added += 1;
                                }
                                ids.push(m.id);
                            }
                            Err(e) => {
                                error = Some(e);
                                break;
                            }
                        }
                    }
                    if let Some(e) = error {
                        self.busy = false;
                        self.message = e;
                        continue;
                    }
                    if ids.is_empty() {
                        self.busy = false;
                        self.message = "Keine neuen Profile vorhanden.".into();
                        continue;
                    }
                    if store::save_profiles(&next).is_err() {
                        self.busy = false;
                        self.message="Profile konnten nicht gespeichert werden. Sendungen bleiben in der Cloud abrufbar.".into();
                        continue;
                    }
                    *profiles = next;
                    let tx = self.tx.clone();
                    let token = self.saved.token.clone();
                    let ctx = ctx.clone();
                    rt.spawn(async move {
                        let result = async {
                            let client = reqwest::Client::builder()
                                .timeout(std::time::Duration::from_secs(25))
                                .build()
                                .map_err(|_| "Verbindung fehlgeschlagen.".to_owned())?;
                            let _: serde_json::Value =
                                post(&client, &token, "ack", serde_json::json!({"ids":ids}))
                                    .await?;
                            Ok(added)
                        }
                        .await;
                        let _ = tx.send(Event::Ack(result));
                        ctx.request_repaint();
                    });
                }
            }
        }
    }
}
fn clicked(ui: &mut egui::Ui, label: &str, enabled: bool, tv: bool) -> bool {
    let r = ui.add_enabled(enabled, egui::Button::new(label));
    if !enabled {
        return false;
    }
    if tv {
        crate::ui::mobile::focus::clicked(ui, &r)
    } else {
        r.clicked()
    }
}
pub fn show(
    ui: &mut egui::Ui,
    state: &mut DeviceClient,
    rt: &tokio::runtime::Handle,
    profiles: &mut Vec<Profile>,
    tv: bool,
    profile_row_height: Option<f32>,
    language: crate::types::AppLanguage,
) {
    state.prepare(ui.ctx(), rt, profiles, language);
    let label = if state.busy {
        language.text("Profile werden aktualisiert …", "Refreshing profiles…")
    } else if profile_row_height.is_some() {
        language.text("Profilliste aktualisieren", "Refresh profile list")
    } else {
        language.text("Profile aktualisieren", "Refresh profiles")
    };
    let refresh = if let Some(height) = profile_row_height {
        let response = ui
            .add_enabled_ui(!state.busy, |ui| {
                ui.add_sized([ui.available_width(), height], egui::Button::new(label))
            })
            .inner;
        if tv {
            crate::ui::mobile::focus::clicked(ui, &response)
        } else {
            response.clicked()
        }
    } else {
        clicked(ui, label, !state.busy, tv)
    };
    if refresh {
        state.start(&ui.ctx().clone(), rt, false, false);
    }
    if !state.message.is_empty() && state.message != "Geräteadresse bereit." {
        ui.small(match state.message.as_str() {
            "Geräteadresse kopiert." => {
                language.text("Geräteadresse kopiert.", "Device address copied.")
            }
            "Geräteadresse konnte nicht kopiert werden." => language.text(
                "Geräteadresse konnte nicht kopiert werden.",
                "Could not copy the device address.",
            ),
            "Sichere Gerätekennung konnte nicht erzeugt werden." => language.text("Sichere Gerätekennung konnte nicht erzeugt werden.", "Could not generate a secure device identifier."),
            "Profile werden vorbereitet …" => language.text("Profile werden vorbereitet …", "Preparing profiles…"),
            "Keine neuen Profile vorhanden." => language.text("Keine neuen Profile vorhanden.", "There are no new profiles."),
            "Profile konnten nicht gespeichert werden. Sendungen bleiben in der Cloud abrufbar." => language.text("Profile konnten nicht gespeichert werden. Sendungen bleiben in der Cloud abrufbar.", "Could not save your profiles. You can still retrieve them from the cloud."),
            "Cloud-Dienst nicht erreichbar. Verbindung prüfen." => language.text("Cloud-Dienst nicht erreichbar. Verbindung prüfen.", "Could not reach the cloud service. Check your connection."),
            "Cloud-Antwort unvollständig." => language.text("Cloud-Antwort unvollständig.", "The cloud service sent an incomplete response."),
            "Cloud-Antwort nicht lesbar." => language.text("Cloud-Antwort nicht lesbar.", "Could not read the cloud service response."),
            "Geräteverbindung konnte nicht gespeichert werden." => language.text("Geräteverbindung konnte nicht gespeichert werden.", "Could not save the device connection."),
            "Cloud-Verbindung nicht verfügbar." => language.text("Cloud-Verbindung nicht verfügbar.", "The cloud connection is unavailable."),
            "Verbindung fehlgeschlagen." => language.text("Verbindung fehlgeschlagen.", "Connection failed."),
            _ => &state.message,
        });
    }
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        let show_id = profile_row_height.is_some() && !state.saved.device_id.is_empty();
        let inline_id = show_id && !state.saved.address.is_empty() && ui.available_width() >= 440.0;
        if !state.saved.address.is_empty() {
            let address = |ui: &mut egui::Ui| {
                ui.spacing_mut().item_spacing.y = 2.0;
                ui.small(language.text("Geräteadresse (MAC)", "Device address (MAC)"));
                ui.label(&state.saved.address);
                if inline_id {
                    ui.small(
                        language
                            .text("Geräte-ID: {id}", "Device ID: {id}")
                            .replace("{id}", &state.saved.device_id),
                    );
                }
            };
            let copy = if ui.available_width() >= 230.0 {
                ui.horizontal(|ui| {
                    ui.vertical(address);
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        clicked(ui, language.text("Kopieren", "Copy"), true, tv)
                    })
                    .inner
                })
                .inner
            } else {
                ui.vertical(address);
                clicked(ui, language.text("Kopieren", "Copy"), true, tv)
            };
            if copy {
                state.message = match crate::platform::copy_device_address(&state.saved.address) {
                    true => "Geräteadresse kopiert.".into(),
                    false => "Geräteadresse konnte nicht kopiert werden.".into(),
                };
            }
        } else if !state.busy {
            ui.small(language.text(
                "Für die erste Geräteadresse online „Profile aktualisieren“ wählen.",
                "To get your first device address, select ‘Refresh profiles’ while online.",
            ));
        }
        if show_id && !inline_id {
            ui.small(
                language
                    .text("Geräte-ID: {id}", "Device ID: {id}")
                    .replace("{id}", &state.saved.device_id),
            );
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cloud_panel_fits_a_narrow_phone_without_horizontal_overflow() {
        let mut state = DeviceClient::default();
        state.saved.address = "02:11:22:33:44:55".into();
        state.saved.owner = Some("family-with-a-long-email@example.invalid".into());
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let ctx = egui::Context::default();
        let mut profiles = Vec::new();
        for frame in 0..2 {
            let _ = ctx.run(
                egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(
                        egui::Pos2::ZERO,
                        egui::vec2(320.0, 800.0),
                    )),
                    time: Some(f64::from(frame) / 60.0),
                    ..Default::default()
                },
                |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        let right = ui.max_rect().right();
                        show(
                            ui,
                            &mut state,
                            rt.handle(),
                            &mut profiles,
                            false,
                            Some(48.0),
                            crate::types::AppLanguage::De,
                        );
                        assert!(
                            ui.min_rect().right() <= right + 1.0,
                            "Cloud panel overflowed a phone viewport"
                        );
                    });
                },
            );
        }
    }
    #[test]
    fn failed_storage_keeps_existing_profiles_and_never_acknowledges_delivery() {
        let mut state = DeviceClient::default();
        let path = store::license_path().with_file_name("profiles.json");
        std::fs::create_dir_all(&path).unwrap();
        state.busy = true;
        state
            .tx
            .send(Event::Inbox(Inbox {
                device: Device {
                    device_id: "fixture".into(),
                    address: "02:11:22:33:44:55".into(),
                    owner: Some("father@example.invalid".into()),
                    ..Default::default()
                },
                messages: vec![Message {
                    id: "11111111-1111-4111-8111-111111111111".into(),
                    profile: Transfer {
                        source_id: None,
                        name: "Remote".into(),
                        kind: "M3u".into(),
                        host: String::new(),
                        username: String::new(),
                        password: String::new(),
                        m3u_url: "https://provider.invalid/list.m3u".into(),
                    },
                }],
            }))
            .unwrap();
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let mut profiles = vec![Profile::new("Existing", ProfileKind::M3u)];
        state.poll(
            &egui::Context::default(),
            rt.handle(),
            &mut profiles,
            crate::types::AppLanguage::De,
        );
        assert_eq!(profiles.len(), 1);
        assert_eq!(profiles[0].name, "Existing");
        assert!(!state.busy);
        assert!(state.message.contains("nicht gespeichert"));
        std::fs::remove_dir(&path).unwrap();
    }
    #[test]
    fn cloud_profiles_are_stable_and_reject_unsafe_urls() {
        let mut m = Message {
            id: "11111111-1111-4111-8111-111111111111".into(),
            profile: Transfer {
                source_id: None,
                name: "Papa".into(),
                kind: "Xtream".into(),
                host: "https://provider.invalid".into(),
                username: "user".into(),
                password: "secret".into(),
                m3u_url: String::new(),
            },
        };
        let p = convert(&m).unwrap();
        assert_eq!(p.id, convert(&m).unwrap().id);
        assert_eq!(p.password, "secret");
        m.profile.source_id = Some("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa".into());
        let template_id = convert(&m).unwrap().id;
        m.id = "22222222-2222-4222-8222-222222222222".into();
        assert_eq!(convert(&m).unwrap().id, template_id);
        assert!(template_id.starts_with("cloud-profile-"));
        m.profile.source_id = Some("invalid".into());
        assert!(convert(&m).is_err());
        assert!(!valid_url("file:///private"));
        assert!(!valid_url("javascript:alert(1)"));
        assert!(!valid_url("https://user:pass@provider.invalid"));
        assert!(valid_url("http://provider.invalid/list.m3u"));
    }
}
