use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum ProfileKind {
    #[default]
    Xtream,
    M3u,
}

/// A saved connection (the user brings their own provider).
///
/// `Debug` is implemented by hand: the derived version printed the plaintext
/// password and the full M3U URL (which usually embeds `username`/`password`
/// as query parameters). Crash dumps, `log::debug!` output and support
/// screenshots must never contain provider credentials.
#[derive(Clone, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub kind: ProfileKind,
    // Xtream
    pub host: String,
    pub username: String,
    pub password: String,
    // M3U
    pub m3u_url: String,
    pub m3u_file: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) m3u_upgraded: bool,
    #[serde(default)]
    pub last_channel: Option<String>,
}

impl fmt::Debug for Profile {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Profile")
            .field("id", &self.id)
            .field("name", &self.name)
            .field("kind", &self.kind)
            .field("host", &"<redacted>")
            .field("username", &"<redacted>")
            .field("password", &"<redacted>")
            .field("m3u_url", &"<redacted>")
            .field("m3u_file", &self.m3u_file)
            .field("last_channel", &self.last_channel)
            .finish()
    }
}

impl Profile {
    pub fn new(name: &str, kind: ProfileKind) -> Self {
        Profile {
            id: uuid_v4(),
            name: name.to_string(),
            kind,
            host: String::new(),
            username: String::new(),
            password: String::new(),
            m3u_url: String::new(),
            m3u_file: String::new(),
            m3u_upgraded: false,
            last_channel: None,
        }
    }

    pub(crate) fn data_id(&self) -> std::borrow::Cow<'_, str> {
        if self.m3u_upgraded {
            format!("xtream-m3u:{}", self.id).into()
        } else {
            self.id.as_str().into()
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct RemovedProfile {
    pub id: String,
    pub scope: Option<String>,
    pub m3u_upgraded: bool,
}

impl RemovedProfile {
    pub(crate) fn new(profile: &Profile) -> Self {
        Self {
            id: profile.id.clone(),
            scope: crate::device_sync::scope_key(profile),
            m3u_upgraded: profile.m3u_upgraded,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Default, PartialEq, Eq)]
pub enum Theme {
    /// Follow the operating system setting.
    System,
    /// Normal steel-blue surfaces, independent of the OS appearance.
    /// `Warm` is retained as the serialized key for existing settings.
    Warm,
    #[default]
    Dark,
    Light,
}

impl Theme {
    pub fn label(self) -> &'static str {
        match self {
            Theme::System => "System",
            Theme::Warm => "Blau",
            Theme::Dark => "Dunkel",
            Theme::Light => "Hell",
        }
    }
    pub fn all() -> [Theme; 4] {
        [Theme::Warm, Theme::Dark, Theme::Light, Theme::System]
    }
    /// Resolve to "is dark" using the current Windows setting.
    pub fn resolve(self, system_dark: bool) -> bool {
        match self {
            Theme::System => system_dark,
            Theme::Dark => true,
            Theme::Light => false,
            Theme::Warm => true,
        }
    }
}

/// Settings are shown either reduced ("Einfach") or with every knob ("Experte").
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum SettingsMode {
    #[default]
    Easy,
    Expert,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum IosPlaybackEngine {
    #[default]
    Auto,
    Apple,
    Vlc,
}

/// Which presentation the library screens use on a TV / set-top box.
///
/// `Auto` follows Android's `UiModeManager` (MOBILE-BAUPLAN §23.10). `Always`
/// and `Never` are real user overrides: many Android TV boxes and HDMI sticks do
/// not declare `android.software.leanback`, and a phone connected to a TV should
/// stay touch-first. Keeping the override in settings also makes the 10-foot
/// layout testable on a normal handset.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum TvMode {
    #[default]
    Auto,
    Always,
    Never,
}

impl TvMode {
    pub fn label(self) -> &'static str {
        match self {
            TvMode::Auto => "Automatisch",
            TvMode::Always => "Immer",
            TvMode::Never => "Aus",
        }
    }
    pub fn all() -> [TvMode; 3] {
        [TvMode::Auto, TvMode::Always, TvMode::Never]
    }
    pub fn resolve(self, device_is_tv: bool) -> bool {
        match self {
            TvMode::Auto => device_is_tv,
            TvMode::Always => true,
            TvMode::Never => false,
        }
    }
}

/// One entry of the "recently watched" history that feeds the Continue view.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistEntry {
    /// progress key, e.g. "live:12", "vod:44", "ep:3:99"
    pub key: String,
    /// unix timestamp of the last interaction
    pub ts: i64,
    /// display title (channel / movie / series name)
    pub title: String,
    /// secondary line, e.g. "Staffel 2 · Folge 4"
    #[serde(default)]
    pub sub: String,
}

pub fn resume_history(history: &[HistEntry]) -> impl Iterator<Item = &HistEntry> {
    let mut rows: Vec<_> = history.iter().collect();
    rows.sort_by_key(|entry| std::cmp::Reverse(entry.ts));
    let mut series = std::collections::HashSet::new();
    rows.into_iter().filter(move |entry| {
        entry
            .key
            .strip_prefix("ep:")
            .and_then(|key| key.split_once(':'))
            .and_then(|(id, _)| id.parse::<u32>().ok())
            .is_none_or(|id| series.insert(id))
    })
}

#[cfg(test)]
#[test]
fn resume_keeps_only_the_latest_episode_for_each_series() {
    let entries = [
        ("ep:10:1", 20),
        ("ep:20:1", 25),
        ("ep:10:9", 30),
        ("vod:10", 40),
        ("live:10", 50),
    ]
    .map(|(key, ts)| HistEntry {
        key: key.into(),
        ts,
        title: String::new(),
        sub: String::new(),
    });
    let keys: Vec<_> = resume_history(&entries)
        .map(|entry| entry.key.as_str())
        .collect();
    assert_eq!(keys, ["live:10", "vod:10", "ep:10:9", "ep:20:1"]);
}

/// Hardware decoding backend. Different machines/drivers behave differently,
/// so the user can switch if playback stutters or stays black.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum HwDec {
    #[default]
    AutoSafe,
    Auto,
    Off,
    D3d11va,
    Nvdec,
    Vulkan,
}

/// Playback engines and legacy Android preferences retained for deserialization.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum PlayerBackend {
    /// Legacy external MX Player preference.
    MxPlayer,
    /// Embedded LibVLC.
    Vlc,
    /// Legacy Android system chooser preference.
    System,
    /// Built-in libmpv.
    #[default]
    Mpv,
    /// Legacy MX Player preference.
    MxPlayerIntegrated,
    /// Legacy MX Player preference with fallback.
    MxPlayerFallback,
}

impl PlayerBackend {
    pub fn label(self) -> &'static str {
        if self == Self::Vlc {
            "VLC"
        } else {
            "Dado Player · MPV"
        }
    }
    pub fn all() -> &'static [PlayerBackend] {
        #[cfg(all(windows, feature = "windows-store"))]
        if !crate::mpv::library_available() {
            return &[PlayerBackend::Vlc];
        }
        &[PlayerBackend::Mpv, PlayerBackend::Vlc]
    }
}

/// Xtream live streams are served under two different endpoints. `.ts` is a
/// single continuous MPEG-TS stream; `.m3u8` is an HLS playlist that has to be
/// fetched and whose segments are fetched again. Panels differ in which one
/// they actually enable, and the stripped-down libmpv build used on Android
/// handles raw TS far more reliably. TS is therefore the default on every
/// platform, but HLS stays one tap away because some providers only publish
/// the playlist. `Automatic` lets the platform decide (HLS on iOS).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum LiveFormat {
    Automatic,
    #[default]
    Ts,
    Hls,
}

impl LiveFormat {
    pub fn label(self, language: AppLanguage) -> &'static str {
        match self {
            LiveFormat::Automatic => language.text("Automatisch", "Automatic"),
            LiveFormat::Ts => "MPEG-TS (.ts)",
            LiveFormat::Hls => "HLS (.m3u8)",
        }
    }
    pub fn all() -> [LiveFormat; 3] {
        [LiveFormat::Automatic, LiveFormat::Ts, LiveFormat::Hls]
    }
    /// File suffix used in `/live/<user>/<pass>/<id>.<ext>`.
    pub fn extension(self) -> &'static str {
        match self {
            LiveFormat::Automatic if cfg!(target_os = "ios") => "m3u8",
            LiveFormat::Automatic => "ts",
            LiveFormat::Ts => "ts",
            LiveFormat::Hls => "m3u8",
        }
    }
}

impl HwDec {
    pub fn mpv(self) -> &'static str {
        match self {
            HwDec::AutoSafe => "auto-safe",
            HwDec::Auto => "auto",
            HwDec::Off => "no",
            HwDec::D3d11va => "d3d11va",
            HwDec::Nvdec => "nvdec",
            HwDec::Vulkan => "vulkan",
        }
    }
    pub fn label(self, language: AppLanguage) -> &'static str {
        match self {
            HwDec::AutoSafe => language.text("Automatisch (empfohlen)", "Automatic (recommended)"),
            HwDec::Auto => language.text("Automatisch (aggressiv)", "Automatic (aggressive)"),
            HwDec::Off => language.text("Aus (nur CPU)", "Off (CPU only)"),
            HwDec::D3d11va => "D3D11VA (Windows)",
            HwDec::Nvdec => "NVDEC (NVIDIA)",
            HwDec::Vulkan => "Vulkan",
        }
    }
}

/// Video output driver.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum VideoOut {
    #[default]
    Gpu,
    GpuNext,
    Direct3d,
}

impl VideoOut {
    pub fn mpv(self) -> &'static str {
        match self {
            VideoOut::Gpu => "gpu",
            VideoOut::GpuNext => "gpu-next",
            VideoOut::Direct3d => "direct3d",
        }
    }
    pub fn label(self, language: AppLanguage) -> &'static str {
        match self {
            VideoOut::Gpu => language.text("GPU (stabil)", "GPU (stable)"),
            VideoOut::GpuNext => language.text("GPU Next (moderner)", "GPU Next (newer)"),
            VideoOut::Direct3d => {
                language.text("Direct3D (Kompatibilität)", "Direct3D (compatibility)")
            }
        }
    }
}

/// A/V sync mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum VideoSync {
    #[default]
    Audio,
    DisplayResample,
}

impl VideoSync {
    pub fn mpv(self) -> &'static str {
        match self {
            VideoSync::Audio => "audio",
            VideoSync::DisplayResample => "display-resample",
        }
    }
    pub fn label(self, language: AppLanguage) -> &'static str {
        match self {
            VideoSync::Audio => language.text("Audio (Standard)", "Audio (default)"),
            VideoSync::DisplayResample => language.text(
                "Display-Resample (flüssiger)",
                "Display resampling (smoother)",
            ),
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppLanguage {
    #[default]
    De,
    En,
    Tr,
    Fr,
    It,
}

impl AppLanguage {
    pub const OPTIONS: [(Self, &'static str); 5] = [
        (Self::De, "Deutsch"),
        (Self::En, "English"),
        (Self::Tr, "Türkçe"),
        (Self::Fr, "Français"),
        (Self::It, "Italiano"),
    ];

    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::De => "de",
            Self::En => "en",
            Self::Tr => "tr",
            Self::Fr => "fr",
            Self::It => "it",
        }
    }

    pub fn text<'a>(self, german: &'a str, english: &'a str) -> &'a str {
        match self {
            Self::De => german,
            Self::En => english,
            Self::Tr | Self::Fr | Self::It => {
                crate::translations::get(english, self.code()).unwrap_or(english)
            }
        }
    }

    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    pub(crate) fn decimal(self, value: &str) -> String {
        if self == Self::En {
            value.to_owned()
        } else {
            value.replace('.', ",")
        }
    }
}

fn settings_language<'de, D: serde::Deserializer<'de>>(input: D) -> Result<AppLanguage, D::Error> {
    let value = serde_json::Value::deserialize(input)?;
    Ok(AppLanguage::OPTIONS
        .iter()
        .map(|(language, _)| *language)
        .find(|language| Some(language.code()) == value.as_str())
        .unwrap_or_default())
}

#[cfg(test)]
#[test]
fn legacy_settings_keep_other_fields_with_unknown_or_missing_language() {
    let mut json = serde_json::to_value(Settings::default()).unwrap();
    json["volume"] = serde_json::json!(42);
    json["cache_secs"] = serde_json::json!(73);
    let fields = json.as_object_mut().unwrap();
    fields.remove("terms_accepted");
    fields.remove("language");
    let legacy: Settings = serde_json::from_value(json.clone()).unwrap();
    assert_eq!(
        (legacy.language, legacy.terms_accepted, legacy.cache_secs),
        (AppLanguage::De, 0, 73)
    );
    json["language"] = serde_json::json!("pl");
    let unknown: Settings = serde_json::from_value(json.clone()).unwrap();
    assert_eq!(
        (unknown.language, unknown.cache_secs),
        (AppLanguage::De, 73)
    );
    for (language, _) in AppLanguage::OPTIONS {
        json["language"] = serde_json::json!(language.code());
        let restored: Settings = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(restored.language, language);
        assert_eq!(
            serde_json::to_string(&language).unwrap(),
            format!("\"{}\"", language.code())
        );
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ClockFormat {
    #[default]
    H24,
    H12,
}

impl ClockFormat {
    pub fn format(self, timestamp: i64) -> String {
        chrono::DateTime::from_timestamp(timestamp, 0)
            .map(|date| {
                date.with_timezone(&chrono::Local)
                    .format(match self {
                        Self::H24 => "%H:%M",
                        Self::H12 => "%I:%M %p",
                    })
                    .to_string()
            })
            .unwrap_or_else(|| "–".into())
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum DesktopAspect {
    Auto,
    #[default]
    Fit,
    Fill,
    Stretch,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum InterfaceLayout {
    Modern,
    #[default]
    Classic,
    /// "Kino": title stage and poster rows for films and series.
    Cinema,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    pub desktop_aspect: DesktopAspect,
    #[serde(default)]
    #[serde(deserialize_with = "settings_language")]
    pub language: AppLanguage,
    #[serde(default)]
    pub terms_accepted: u32,
    #[serde(default)]
    pub clock_format: ClockFormat,
    #[serde(default)]
    pub audio_language: String,
    #[serde(default)]
    pub subtitle_language: String,
    #[serde(default)]
    pub subtitles_enabled: bool,
    /// Opt in to AVKit's full-screen controls; Dado's controls are the default.
    #[serde(default)]
    pub ios_native_player: bool,
    #[serde(default)]
    pub ios_playback_engine: IosPlaybackEngine,
    #[serde(default = "default_cache", alias = "cache_mb")]
    pub cache_secs: u64,
    #[serde(default = "default_timeout")]
    pub network_timeout_s: u64,
    #[serde(default)]
    pub theme: Theme,
    #[serde(default)]
    pub interface_layout: InterfaceLayout,
    #[serde(default)]
    pub settings_mode: SettingsMode,
    #[serde(default = "default_auto_play_last")]
    pub auto_play_last: bool,
    #[serde(default = "default_watch_history")]
    pub watch_history: bool,
    #[serde(default)]
    pub default_profile: Option<String>,
    #[serde(default)]
    pub signed_out: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) removed_profiles: Vec<RemovedProfile>,

    // ---- advanced playback (mpv) ----
    #[serde(default)]
    pub hwdec: HwDec,
    #[serde(default)]
    pub vo: VideoOut,
    #[serde(default)]
    pub video_sync: VideoSync,
    #[serde(default)]
    pub interpolation: bool,
    #[serde(default)]
    pub deband: bool,
    #[serde(default)]
    pub audio_exclusive: bool,
    #[serde(default)]
    pub audio_passthrough: bool,
    #[serde(default)]
    pub audio_normalize: bool,
    #[serde(default = "default_sub_size")]
    pub sub_size: f32,
    #[serde(default)]
    pub user_agent: String,
    /// Verify the provider's TLS certificate for HLS/TS requests.
    ///
    /// Defaults to `false` on purpose: most Xtream panels terminate their
    /// stream port (often a separate `https_port`) with a self-signed or
    /// hostname-mismatched certificate. libmpv uses curl for those requests,
    /// and curl aborts before the first byte when verification is on - the
    /// player then just stays black with no visible error. Users of a panel
    /// with a real certificate can turn verification back on in expert mode.
    /// `#[serde(default)]` keeps older settings.json files working: they
    /// simply get the tolerant behaviour.
    #[serde(default)]
    pub tls_verify: bool,
    /// Integrated playback is the default. Android experts can choose installed
    /// external apps; historical fake "integrated MX" values remain readable.
    #[serde(default = "default_player_backend")]
    pub player_backend: PlayerBackend,
    /// Container used to build Xtream live URLs. M3U playlists keep whatever
    /// URL the playlist supplied; only Xtream channels are rebuilt.
    #[serde(default)]
    pub live_format: LiveFormat,
    /// 10-foot TV layout: Auto follows the device, Always/Never override it.
    #[serde(default)]
    pub tv_mode: TvMode,
    /// Bumped when defaults change in a way that needs migrating old files.
    #[serde(default)]
    pub settings_version: u32,
    #[serde(default = "default_watch_history")]
    pub automatic_updates: bool,
    #[serde(default = "default_watch_history")]
    pub beta_updates: bool,
    /// The connection limit notice appears once, on the first Multiview start.
    #[serde(default)]
    pub multiview_notice_seen: bool,
}

fn default_cache() -> u64 {
    45
}
fn default_timeout() -> u64 {
    20
}
const fn default_player_backend() -> PlayerBackend {
    if cfg!(all(windows, feature = "windows-store")) {
        PlayerBackend::Vlc
    } else {
        PlayerBackend::Mpv
    }
}
fn default_watch_history() -> bool {
    true
}
fn default_auto_play_last() -> bool {
    crate::release_info::AUTOPLAY_LAST
}
fn default_sub_size() -> f32 {
    55.0
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            desktop_aspect: DesktopAspect::default(),
            language: AppLanguage::default(),
            terms_accepted: 0,
            clock_format: ClockFormat::default(),
            audio_language: String::new(),
            subtitle_language: String::new(),
            subtitles_enabled: false,
            ios_native_player: false,
            ios_playback_engine: IosPlaybackEngine::Auto,
            cache_secs: default_cache(),
            network_timeout_s: default_timeout(),
            theme: Theme::default(),
            interface_layout: InterfaceLayout::default(),
            settings_mode: SettingsMode::Easy,
            auto_play_last: default_auto_play_last(),
            watch_history: true,
            default_profile: None,
            signed_out: false,
            removed_profiles: Vec::new(),
            automatic_updates: true,
            beta_updates: true,
            multiview_notice_seen: false,
            hwdec: HwDec::AutoSafe,
            vo: VideoOut::Gpu,
            video_sync: VideoSync::Audio,
            interpolation: false,
            deband: false,
            audio_exclusive: false,
            audio_passthrough: false,
            audio_normalize: false,
            sub_size: default_sub_size(),
            user_agent: String::new(),
            tls_verify: false,
            player_backend: default_player_backend(),
            live_format: LiveFormat::default(),
            tv_mode: TvMode::Auto,
            settings_version: 7,
        }
    }
}

impl Settings {
    /// Restore playback compatibility without touching profiles or personal UI/language preferences.
    pub fn automatic_playback(&mut self) {
        self.preset_standard();
        self.player_backend = default_player_backend();
        self.ios_native_player = false;
        self.ios_playback_engine = IosPlaybackEngine::Auto;
        self.network_timeout_s = default_timeout();
        self.user_agent.clear();
        #[cfg(target_os = "ios")]
        {
            self.live_format = LiveFormat::default();
        }
    }

    pub fn effective_player_backend(&self) -> PlayerBackend {
        match self.player_backend {
            PlayerBackend::Vlc => PlayerBackend::Vlc,
            #[cfg(all(windows, feature = "windows-store"))]
            _ if !crate::mpv::library_available() => PlayerBackend::Vlc,
            _ => PlayerBackend::Mpv,
        }
    }
    pub fn startup_profile<'a>(&self, profiles: &'a [Profile]) -> Option<&'a Profile> {
        if self.signed_out {
            return None;
        }
        self.default_profile
            .as_deref()
            .and_then(|id| profiles.iter().find(|p| p.id == id))
            .or_else(|| {
                if profiles.len() == 1 {
                    profiles.first()
                } else {
                    None
                }
            })
    }

    /// Conservative defaults: works on almost every machine.
    pub fn preset_standard(&mut self) {
        self.hwdec = HwDec::AutoSafe;
        self.vo = VideoOut::Gpu;
        self.video_sync = VideoSync::Audio;
        self.interpolation = false;
        self.deband = false;
        self.audio_exclusive = false;
        self.audio_passthrough = false;
        self.audio_normalize = false;
        self.cache_secs = 45;
    }

    /// For weak laptops / slow connections: less GPU work, smaller buffer.
    pub fn preset_light(&mut self) {
        self.hwdec = HwDec::AutoSafe;
        self.vo = VideoOut::Gpu;
        self.video_sync = VideoSync::Audio;
        self.interpolation = false;
        self.deband = false;
        self.audio_exclusive = false;
        self.audio_passthrough = false;
        self.audio_normalize = false;
        self.cache_secs = 20;
    }

    /// For strong GPUs: smoothest motion and best scaling.
    pub fn preset_quality(&mut self) {
        self.hwdec = HwDec::Auto;
        self.vo = VideoOut::GpuNext;
        self.video_sync = VideoSync::DisplayResample;
        self.interpolation = true;
        self.deband = true;
        self.cache_secs = 90;
    }
}

#[derive(Debug, Clone)]
pub struct Category {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct Channel {
    pub id: u32,
    pub num: u32,
    /// Optional provider timestamp for recently added channels.
    pub added: Option<i64>,
    pub name: String,
    pub logo: String,
    pub category_id: String,
    pub epg_channel_id: String,
    pub stream_url: String,
    /// M3U `radio="true"`: audio-only stream. The player then shows a radio
    /// card instead of the video surface (IPTVnator parity).
    pub radio: bool,
}

#[derive(Debug, Clone)]
pub struct VodMovie {
    pub id: u32,
    pub name: String,
    pub cover: String,
    pub category_id: String,
    pub rating: String,
    /// Provider timestamp for sorting the newest titles first (Unix seconds).
    pub added: Option<i64>,
    pub container_extension: String,
    pub stream_url: String,
    pub plot: String,
}

#[derive(Debug, Clone)]
pub struct Series {
    pub id: u32,
    pub name: String,
    /// Optional provider timestamp for recently added series.
    pub added: Option<i64>,
    pub cover: String,
    pub category_id: String,
    pub plot: String,
    pub rating: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CastMember {
    pub name: String,
    pub role: String,
    pub photo: Option<String>,
    /// Who took the picture and its licence, when it does not come from the provider.
    pub credit: Option<String>,
}

/// Provider facts and artwork, cached per title.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TitleInfo {
    pub year: String,
    pub genre: String,
    pub minutes: u32,
    pub rating: String,
    pub plot: String,
    pub backdrop: String,
    pub cast: std::sync::Arc<[CastMember]>,
    /// Number in TMDB, or empty. Taken once when the detail page requests additional facts.
    pub tmdb: Option<String>,
    /// The additional facts are on their way.
    pub waiting: bool,
    /// Number on IMDb once it is known.
    pub imdb: String,
    /// In-memory only. Never used as a history or sync key.
    pub trailer: Option<String>,
}

impl TitleInfo {
    /// Better pictures may still arrive.
    pub fn pending(&self) -> bool {
        self.waiting || self.tmdb.is_some()
    }
}

#[derive(Debug, Clone)]
pub struct Episode {
    pub preview: String,
    pub id: u32,
    pub series_id: u32,
    pub season: u32,
    pub episode: u32,
    pub title: String,
    pub container_extension: String,
    pub stream_url: String,
}

#[derive(Debug, Clone)]
pub struct EpgEntry {
    pub title: String,
    pub description: String,
    pub start: i64,
    pub end: i64,
}

/// One of the six Xtream catalogue endpoints. Keeping the area identity (and
/// not just an error string) lets the UI say *which* part of the library is
/// incomplete and lets a retry re-request exactly the failed groups.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CatalogArea {
    LiveCategories,
    LiveStreams,
    MovieCategories,
    Movies,
    SeriesCategories,
    Series,
}

impl CatalogArea {
    pub fn label(self, language: AppLanguage) -> &'static str {
        match self {
            CatalogArea::LiveCategories => language.text("Live-Kategorien", "Live categories"),
            CatalogArea::LiveStreams => language.text("Senderliste", "Channel list"),
            CatalogArea::MovieCategories => language.text("Film-Kategorien", "Movie categories"),
            CatalogArea::Movies => language.text("Filmliste", "Movie list"),
            CatalogArea::SeriesCategories => {
                language.text("Serien-Kategorien", "Series categories")
            }
            CatalogArea::Series => language.text("Serienliste", "Series list"),
        }
    }
}

/// A non-fatal failure of a single catalogue endpoint. The message is already
/// credential-safe (`client::network_error` / `api_json` never echo the URL).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CatalogIssue {
    pub area: CatalogArea,
    pub message: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Default)]
pub struct Library {
    pub(crate) m3u_guide: Option<String>,
    /// Base URL used to build stream URLs (prefers the provider's https_port).
    pub stream_base: String,
    pub live_categories: Vec<Category>,
    pub vod_categories: Vec<Category>,
    pub series_categories: Vec<Category>,
    pub channels: Vec<Channel>,
    pub movies: Vec<VodMovie>,
    pub series: Vec<Series>,
    pub loaded: bool,
    /// Per-area load diagnostics. Empty lists are NOT recorded here: a provider
    /// that legitimately has no series must not look like a broken login.
    pub catalog_issues: Vec<CatalogIssue>,
    pub(crate) m3u_episodes: std::collections::HashMap<u32, Vec<Episode>>,
    pub(crate) m3u_upgrade: Option<Box<crate::client::M3uUpgrade>>,
}

impl Library {
    /// Human-readable summary for the UI. Lists only genuinely failed areas.
    pub fn catalog_issue_summary(&self, language: AppLanguage) -> String {
        if self.catalog_issues.is_empty() {
            return String::new();
        }
        // The message never contains the URL or credentials (see client.rs),
        // so it can be shown: "Zeitüberschreitung" or "HTTP 403" tells the user
        // and support what to change, a bare area name does not.
        let details: Vec<String> = self
            .catalog_issues
            .iter()
            .map(|i| {
                let reason = i.message.rsplit(": ").next().unwrap_or("").trim();
                if reason.is_empty() {
                    i.area.label(language).to_string()
                } else {
                    format!(
                        "{} ({})",
                        i.area.label(language),
                        reason.trim_end_matches('.')
                    )
                }
            })
            .collect();
        language
            .text(
                "Teile des Katalogs konnten nicht geladen werden: {details}.",
                "Some catalog sections could not load: {details}.",
            )
            .replace("{details}", &details.join(", "))
    }
}

/// What the user is currently playing (kept tiny; sent to the player).
#[derive(Debug, Clone)]
pub struct PlayItem {
    pub title: String,
    pub url: String,
    pub kind: PlayKind,
    /// resume key for progress persistence
    pub progress_key: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlayKind {
    Live,
    Vod,
    Episode,
}

/// A single selectable audio or subtitle track reported by mpv.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Track {
    pub id: i64,
    pub kind: String,  // "audio" | "sub"
    pub lang: String,  // e.g. "de", "en"
    pub title: String, // human title if present
}

impl Track {
    /// Display label: "DE · German" / "EN" / "Track 2".
    pub fn label(&self) -> String {
        let mut s = String::new();
        if !self.lang.is_empty() {
            s.push_str(&self.lang.to_uppercase());
        }
        if !self.title.is_empty() {
            if !s.is_empty() {
                s.push_str(" · ");
            }
            s.push_str(&self.title);
        }
        if s.is_empty() {
            s.push_str(&format!("Track {}", self.id));
        }
        s
    }
}

/// Live stream / video metadata shown in the corner overlay.
#[derive(Debug, Clone, Default)]
pub struct StreamInfo {
    pub width: i64,
    pub height: i64,
    pub fps: f64,
    pub video_codec: String,
    pub audio_codec: String,
    /// Container format (mp4, mkv, ts, …); mostly meaningful for VOD/Series.
    pub container: String,
}

/// Small helper to generate a unique id without extra deps.
pub fn language_key(value: &str) -> String {
    let lower = value.trim().to_lowercase();
    let primary = lower.split(['-', '_']).next().unwrap_or("");
    static ALIASES: std::sync::OnceLock<std::collections::HashMap<String, String>> =
        std::sync::OnceLock::new();
    ALIASES
        .get_or_init(|| {
            serde_json::from_str(include_str!("../shared/language-aliases.json"))
                .expect("language aliases")
        })
        .get(primary)
        .cloned()
        .unwrap_or_else(|| primary.to_string())
}

pub fn uuid_v4() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    h ^= nanos as u64;
    h = h.wrapping_mul(0x0000_0100_0000_01b3);
    format!("{:016x}", h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playback_reset_restores_the_default_engine() {
        let other = if cfg!(all(windows, feature = "windows-store")) {
            PlayerBackend::Mpv
        } else {
            PlayerBackend::Vlc
        };
        let mut s = Settings {
            player_backend: other,
            ..Settings::default()
        };
        s.ios_native_player = true;
        s.ios_playback_engine = IosPlaybackEngine::Apple;
        s.hwdec = HwDec::Off;
        s.audio_language = "de".into();
        s.automatic_playback();
        assert_eq!(s.player_backend, default_player_backend());
        assert_eq!(s.ios_playback_engine, IosPlaybackEngine::Auto);
        assert!(!s.ios_native_player);
        assert_eq!(s.hwdec, HwDec::AutoSafe);
        assert_eq!(s.audio_language, "de");
    }

    #[test]
    fn backend_choice_matches_available_runtimes() {
        let all = PlayerBackend::all();
        assert!(all.contains(&PlayerBackend::Vlc));
        if cfg!(all(windows, feature = "windows-store")) {
            assert_eq!(Settings::default().player_backend, PlayerBackend::Vlc);
            let mut s = Settings {
                player_backend: PlayerBackend::Mpv,
                ..Settings::default()
            };
            let expected = if cfg!(target_os = "windows") && !cfg!(target_os = "android") {
                #[cfg(all(windows, feature = "windows-store"))]
                if crate::mpv::library_available() {
                    PlayerBackend::Mpv
                } else {
                    PlayerBackend::Vlc
                }
                #[cfg(not(all(windows, feature = "windows-store")))]
                PlayerBackend::Mpv
            } else {
                PlayerBackend::Mpv
            };
            assert_eq!(s.effective_player_backend(), expected);
            assert_eq!(
                all.contains(&PlayerBackend::Mpv),
                expected == PlayerBackend::Mpv
            );
            s.player_backend = PlayerBackend::Vlc;
            assert_eq!(s.effective_player_backend(), PlayerBackend::Vlc);
        } else {
            assert_eq!(Settings::default().player_backend, PlayerBackend::Mpv);
            assert_eq!(all, &[PlayerBackend::Mpv, PlayerBackend::Vlc]);
        }
    }

    #[test]
    fn profile_debug_never_leaks_credentials() {
        let mut p = Profile::new("Mein Anbieter", ProfileKind::Xtream);
        p.host = "http://panel.example:8080".to_string();
        p.username = "alice".to_string();
        p.password = "super-secret-42".to_string();
        p.m3u_url =
            "http://panel.example/get.php?username=alice&password=super-secret-42".to_string();

        let rendered = format!("{:?}", p);
        assert!(!rendered.contains("super-secret-42"), "{rendered}");
        assert!(!rendered.contains("get.php"), "{rendered}");
        assert!(rendered.contains("redacted"));
        assert!(!rendered.contains("alice"));
        assert!(!rendered.contains("panel.example"));
        assert!(rendered.contains("Mein Anbieter"));
    }

    #[test]
    fn catalog_issue_summary_names_only_failed_areas() {
        let mut lib = Library::default();
        assert!(
            lib.catalog_issue_summary(AppLanguage::De).is_empty(),
            "empty lists are not errors"
        );

        lib.catalog_issues.push(CatalogIssue {
            area: CatalogArea::Series,
            message: "Zeitüberschreitung".to_string(),
            elapsed_ms: 20000,
        });
        let summary = lib.catalog_issue_summary(AppLanguage::De);
        assert!(summary.contains("Serienliste"), "{summary}");
        assert!(!summary.contains("Senderliste"), "{summary}");
    }
}

#[cfg(test)]
mod session_tests {
    use super::*;
    #[test]
    fn old_profiles_resume_only_if_unambiguous_and_logout_wins() {
        let mut s: Settings = serde_json::from_str("{}").unwrap();
        let a = Profile::new("a", ProfileKind::M3u);
        let mut b = Profile::new("b", ProfileKind::Xtream);
        b.id = "second".into();
        assert!(s.startup_profile(&[]).is_none());
        assert_eq!(
            s.startup_profile(std::slice::from_ref(&a)).unwrap().id,
            a.id
        );
        let both = [a, b];
        assert!(s.startup_profile(&both).is_none());
        s.default_profile = Some("second".into());
        assert_eq!(s.startup_profile(&both).unwrap().name, "b");
        s.signed_out = true;
        assert!(s.startup_profile(&both).is_none());
    }
}

#[cfg(test)]
mod clock_format_tests {
    use super::*;

    #[test]
    fn settings_keep_the_old_format_and_format_local_midnight_and_afternoon() {
        use chrono::{Local, TimeZone};
        assert_eq!(Settings::default().clock_format, ClockFormat::H24);
        let midnight = Local
            .with_ymd_and_hms(2025, 1, 15, 0, 5, 0)
            .single()
            .unwrap()
            .timestamp();
        let afternoon = Local
            .with_ymd_and_hms(2025, 1, 15, 16, 9, 0)
            .single()
            .unwrap()
            .timestamp();
        assert_eq!(ClockFormat::H24.format(midnight), "00:05");
        assert_eq!(ClockFormat::H12.format(midnight), "12:05 AM");
        assert_eq!(ClockFormat::H12.format(afternoon), "04:09 PM");
    }
}
