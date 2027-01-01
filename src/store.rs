use crate::types::{Profile, Settings};
use anyhow::Result;
#[cfg(not(test))]
use directories::ProjectDirs;
use std::collections::{HashMap, HashSet};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
#[cfg(windows)]
use std::time::{Duration, Instant};

/// Set when the most recent write to disk failed, cleared by the next one that
/// succeeds. Read once per frame by the phone UI and shown as a banner.
///
/// It lives here rather than at the five `save_*` call sites because
/// `write_json` is the single choke point they all share — one place, every
/// file, and any future save inherits it. The alternative (a subtraction at ten
/// call sites) is how a silent failure stays silent.
static STORAGE_FAILED: AtomicBool = AtomicBool::new(false);

/// Did the last write fail? Call once per frame, not per write.
pub fn storage_failed() -> bool {
    STORAGE_FAILED.load(Ordering::Relaxed)
}

fn app_dir() -> PathBuf {
    #[cfg(not(test))]
    if std::env::var_os("IPTV_DEMO").is_some() {
        if let Some(path) = std::env::var_os("DADO_QA_DATA_DIR") {
            let path = PathBuf::from(path);
            if path.is_absolute() {
                log_resolved_once(&path);
                return path;
            }
        }
    }
    #[cfg(test)]
    return std::env::temp_dir().join(format!(
        "dado-player-unit-{}-{:?}",
        std::process::id(),
        std::thread::current().id()
    ));
    #[cfg(not(test))]
    {
        let resolved =
            ProjectDirs::from("com", "Tarik", "Dado-Player").map(|d| d.config_dir().to_path_buf());
        let dir = resolved.clone().unwrap_or_else(|| {
            // A silent fallback to a directory that cannot be written is worse than
            // an error: everything downstream looks like it worked. Say it once.
            warn_fallback();
            PathBuf::from(".")
        });
        log_resolved_once(&dir);
        // The legacy project names are desktop-only. On Android there is no older
        // install to migrate from, and resolving three project dirs per call is
        // pointless work on a path that runs for every read and write.
        #[cfg(not(target_os = "android"))]
        migrate_legacy(&dir);
        dir
    }
}

pub fn license_path() -> PathBuf {
    app_dir().join("device-license.json")
}

#[cfg(all(windows, not(feature = "windows-store")))]
pub(crate) fn auto_update_hold() -> u32 {
    read_json(&app_dir().join("auto-update-hold.json")).unwrap_or_default()
}

#[cfg(all(windows, not(feature = "windows-store")))]
pub(crate) fn hold_auto_updates_through(build: u32) -> Result<()> {
    write_json(&app_dir().join("auto-update-hold.json"), &build)
}
static EPISODE_PREVIEWS: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(crate) fn episode_preview_path(identity: &str) -> PathBuf {
    let hash = ring::digest::digest(&ring::digest::SHA256, identity.as_bytes());
    let name: String = hash
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    app_dir()
        .join("episode-previews")
        .join(format!("{name}.jpg"))
}

pub(crate) fn save_episode_preview(
    path: &std::path::Path,
    bytes: &[u8],
    cancel: &AtomicBool,
) -> std::io::Result<()> {
    let _lock = EPISODE_PREVIEWS.lock().unwrap();
    if cancel.load(Ordering::Acquire) || path.exists() {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let pending = path.with_extension("tmp");
    std::fs::write(&pending, bytes)?;
    std::fs::rename(pending, path)
}

pub(crate) fn clear_episode_previews() -> std::io::Result<()> {
    let _lock = EPISODE_PREVIEWS.lock().unwrap();
    match std::fs::remove_dir_all(app_dir().join("episode-previews")) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

pub fn load_parental() -> crate::parental::Policy {
    let path = app_dir().join("parental.json");
    if !path.exists() {
        return Default::default();
    }
    // Damaged existing protection must not silently turn parental controls off.
    read_json(&path).unwrap_or_else(|| crate::parental::Policy {
        hash: vec![0; 32],
        blocked: ["*".to_owned()].into_iter().collect(),
        ..Default::default()
    })
}
pub fn save_parental(policy: &crate::parental::Policy) -> Result<()> {
    write_json(&app_dir().join("parental.json"), policy)
}
pub fn load_connect_state() -> serde_json::Value {
    read_json(&app_dir().join("connect-device.json")).unwrap_or(serde_json::Value::Null)
}
pub(crate) fn load_sync_state<T: serde::de::DeserializeOwned + Default>() -> T {
    read_json(&app_dir().join("device-sync.json")).unwrap_or_default()
}
pub(crate) fn save_sync_state<T: serde::Serialize>(state: &T) -> Result<()> {
    write_json(&app_dir().join("device-sync.json"), state)
}
pub fn save_connect_state(value: &impl serde::Serialize) -> Result<()> {
    let path = app_dir().join("connect-device.json");
    write_json(&path, value)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

/// Print the resolved data directory once, so a failed save can be diagnosed
/// from logcat instead of guessed at.
#[cfg(not(test))]
fn log_resolved_once(dir: &Path) {
    static LOGGED: AtomicBool = AtomicBool::new(false);
    if !LOGGED.swap(true, Ordering::Relaxed) {
        eprintln!("dado: data dir = {}", dir.display());
    }
}

#[cfg(not(test))]
fn warn_fallback() {
    static WARNED: AtomicBool = AtomicBool::new(false);
    if !WARNED.swap(true, Ordering::Relaxed) {
        eprintln!(
            "dado: no config directory could be resolved; falling back to the \
             process working directory. Nothing will persist unless HOME or \
             XDG_CONFIG_HOME is set (see jni_bridge::apply_storage_env)."
        );
    }
}

/// The app was renamed twice. Copy any existing data forward once so saved
/// profiles, favorites and resume points are not lost.
#[cfg(not(test))]
fn legacy_profile_dirs() -> impl Iterator<Item = PathBuf> {
    [
        ProjectDirs::from("com", "Tarik", "Tarik-IPTV").map(|d| d.config_dir().to_path_buf()),
        ProjectDirs::from("com", "iptvapp", "iptvapp").map(|d| d.config_dir().join("iptv-app")),
    ]
    .into_iter()
    .flatten()
}

#[cfg(not(test))]
fn migrate_legacy(new_dir: &PathBuf) {
    const FILES: [&str; 4] = [
        "profiles.json",
        "settings.json",
        "favorites.json",
        "progress.json",
    ];
    if new_dir.join("profiles.json").exists() {
        return;
    }
    for legacy in legacy_profile_dirs() {
        if !legacy.join("profiles.json").exists() {
            continue;
        }
        if std::fs::create_dir_all(new_dir).is_err() {
            return;
        }
        for f in FILES {
            let src = legacy.join(f);
            if src.exists() {
                let _ = std::fs::copy(&src, new_dir.join(f));
            }
        }
        return;
    }
}

fn read_checked<T: serde::de::DeserializeOwned>(path: &Path) -> io::Result<Option<T>> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            log::warn!(
                "Cannot read {:?} (OS error {:?})",
                path.file_name(),
                error.raw_os_error()
            );
            return Err(error);
        }
    };
    serde_json::from_slice(&bytes).map(Some).map_err(|_| {
        // Never log provider credentials or the invalid input itself.
        log::warn!("Invalid JSON in {:?}", path.file_name());
        io::Error::from(io::ErrorKind::InvalidData)
    })
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    read_checked(path).ok().flatten()
}

/// Damaged content never heals by itself, so it must not block saving forever.
/// Keep the bytes beside the document and continue as if it did not exist.
/// Any other failure, such as a lock, stays an error: the file may be intact.
fn read_or_set_aside<T: serde::de::DeserializeOwned>(path: &Path) -> io::Result<Option<T>> {
    match read_checked(path) {
        Err(error) if error.kind() == io::ErrorKind::InvalidData => {
            std::fs::rename(path, path.with_extension("json.unreadable"))?;
            Ok(None)
        }
        result => result,
    }
}

// Startup may proceed with defaults, but those defaults must never replace a
// document we could not read. A successful reload releases only that file.
static UNREADABLE: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

fn load_document<T: serde::de::DeserializeOwned + Default>(path: &Path) -> T {
    let result = read_or_set_aside(path);
    let mut unreadable = UNREADABLE.lock().unwrap_or_else(|e| e.into_inner());
    unreadable.retain(|file| file != path);
    if result.is_err() {
        unreadable.push(path.to_owned());
        STORAGE_FAILED.store(true, Ordering::Relaxed);
    }
    result.ok().flatten().unwrap_or_default()
}

fn write_json<T: serde::Serialize + ?Sized>(path: &Path, value: &T) -> Result<()> {
    if UNREADABLE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .any(|file| file == path)
    {
        STORAGE_FAILED.store(true, Ordering::Relaxed);
        anyhow::bail!("Cannot overwrite an unreadable document");
    }
    let r = write_json_inner(path, value);
    if let Err(error) = &r {
        if let Some(error) = error.downcast_ref::<io::Error>() {
            log_write_error(path, error);
        }
    }
    // Every `save_*` in this module routes through here, so this one line makes
    // a failure anywhere visible and gives any future save the same behaviour
    // for free. A successful write clears it: the banner describes the last
    // attempt, not a permanent state.
    STORAGE_FAILED.store(r.is_err(), Ordering::Relaxed);
    r
}

fn log_write_error(path: &Path, error: &io::Error) {
    eprintln!(
        "dado: write failed for {} (OS error {:?})",
        path.file_name().unwrap_or_default().to_string_lossy(),
        error.raw_os_error(),
    );
}

struct StagedWrite(PathBuf);

impl StagedWrite {
    fn new(path: PathBuf, data: &[u8]) -> io::Result<Self> {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?;
        let staged = Self(path);
        let result = file.write_all(data);
        // Close before cleanup so that Windows can remove the file on errors.
        drop(file);
        result?;
        Ok(staged)
    }

    fn renamed(mut self) {
        self.0.clear();
    }
}

impl Drop for StagedWrite {
    fn drop(&mut self) {
        if self.0.as_os_str().is_empty() {
            return;
        }
        if let Err(error) = std::fs::remove_file(&self.0) {
            if error.kind() != io::ErrorKind::NotFound {
                log_write_error(&self.0, &error);
            }
        }
    }
}

fn write_json_inner<T: serde::Serialize + ?Sized>(path: &Path, value: &T) -> Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let data = serde_json::to_vec_pretty(value)?;
    #[cfg(windows)]
    let deadline = Instant::now() + Duration::from_millis(175);
    // Older versions used the same temporary name for every caller.
    let _ = std::fs::remove_file(path.with_extension("json.tmp"));
    static NEXT_TEMP: AtomicU32 = AtomicU32::new(0);
    let stage = || {
        for _ in 0..8 {
            let id = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
            let candidate = path.with_extension(format!("json.{}.{id}.tmp", std::process::id()));
            match StagedWrite::new(candidate, &data) {
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                result => return result,
            }
        }
        Err(io::Error::from(io::ErrorKind::AlreadyExists))
    };
    #[cfg(windows)]
    let stage = || retry_write_access(deadline, stage);
    let staged = stage()?;
    match std::fs::rename(&staged.0, path) {
        Ok(()) => {
            staged.renamed();
            Ok(())
        }
        #[cfg(windows)]
        Err(error) if is_write_access_error(&error) => {
            if let Ok(metadata) = std::fs::symlink_metadata(path) {
                let mut permissions = metadata.permissions();
                if metadata.is_file() && permissions.readonly() {
                    #[allow(clippy::permissions_set_readonly_false)] // Windows attribute only
                    permissions.set_readonly(false);
                    retry_write_access(deadline, || {
                        std::fs::set_permissions(path, permissions.clone())
                    })?;
                }
            }
            match retry_write_access(deadline, || std::fs::rename(&staged.0, path)) {
                Ok(()) => {
                    staged.renamed();
                    Ok(())
                }
                Err(error) if is_write_access_error(&error) => {
                    // The replacement is fully staged. Never enter this path for disk-full
                    // or other errors, and never truncate the destination on open.
                    replace_in_place(path, &data, |file, contents| file.write_all(contents))?;
                    Ok(())
                }
                Err(error) => Err(error.into()),
            }
        }
        Err(error) => Err(error.into()),
    }
}

#[cfg(windows)]
fn is_write_access_error(error: &io::Error) -> bool {
    // 17 (not same device): packaged apps see AppData through a redirected layer.
    matches!(error.raw_os_error(), Some(5 | 17 | 32 | 33))
}

#[cfg(windows)]
fn retry_write_access<T>(
    deadline: Instant,
    mut write: impl FnMut() -> io::Result<T>,
) -> io::Result<T> {
    loop {
        match write() {
            Err(error) if is_write_access_error(&error) => {
                let budget = deadline.saturating_duration_since(Instant::now());
                if budget.is_zero() {
                    return Err(error);
                }
                std::thread::sleep(budget.min(Duration::from_millis(25)));
            }
            result => return result,
        }
    }
}

#[cfg(windows)]
fn replace_in_place(
    path: &Path,
    data: &[u8],
    mut write: impl FnMut(&mut std::fs::File, &[u8]) -> io::Result<()>,
) -> io::Result<()> {
    use std::io::{Read, Seek, SeekFrom};
    use std::os::windows::fs::OpenOptionsExt;
    let mut options = std::fs::OpenOptions::new();
    options.read(true).write(true).share_mode(0);
    match std::fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() => {
            let mut file = options.open(path)?;
            let mut previous = Vec::new();
            file.read_to_end(&mut previous)?;
            if data.len() > previous.len() {
                // Grow first so allocation errors can surface before overwriting.
                file.set_len(data.len() as u64)?;
            }
            let mut overwrite = |contents: &[u8]| -> io::Result<()> {
                file.seek(SeekFrom::Start(0))?;
                write(&mut file, contents)?;
                file.set_len(contents.len() as u64)
            };
            if let Err(error) = overwrite(data) {
                if let Err(restore_error) = overwrite(&previous) {
                    log_write_error(path, &restore_error);
                }
                return Err(error);
            }
            Ok(())
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            let mut file = options.create_new(true).open(path)?;
            let result = write(&mut file, data);
            drop(file);
            if result.is_err() {
                if let Err(error) = std::fs::remove_file(path) {
                    log_write_error(path, &error);
                }
            }
            result
        }
        Ok(_) => Err(io::Error::from(io::ErrorKind::InvalidInput)),
        Err(error) => Err(error),
    }
}

pub fn load_profiles() -> Vec<Profile> {
    let mut dir = app_dir();
    dir.push("profiles.json");
    load_document(&dir)
}

pub fn save_profiles(profiles: &[Profile]) -> Result<()> {
    let mut dir = app_dir();
    dir.push("profiles.json");
    write_json(&dir, profiles)
}

pub(crate) fn remove_profile(id: &str, remaining: &[Profile]) -> Result<()> {
    let dir = app_dir();
    #[cfg(not(test))]
    if std::env::var_os("IPTV_DEMO").is_none() {
        for legacy in legacy_profile_dirs().filter(|legacy| legacy != &dir) {
            scrub_profile_files(&legacy, id, true)?;
        }
    }
    scrub_profile_files(&dir, id, false)?;
    // Keep an empty file when the last profile is removed so legacy migration
    // cannot mistake this for an untouched installation.
    write_json(&dir.join("profiles.json"), remaining)
}

fn scrub_profile_files(dir: &std::path::Path, id: &str, legacy: bool) -> Result<()> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        let Some(suffix) = name
            .to_str()
            .and_then(|name| name.strip_prefix("profiles.json."))
        else {
            continue;
        };
        // A crash may leave staged credentials from the primary file or a backup.
        let suffix = suffix.strip_prefix("json.").unwrap_or(suffix);
        let unique = suffix
            .strip_suffix(".tmp")
            .and_then(|s| s.split_once('.'))
            .is_some_and(|(pid, counter)| {
                pid.parse::<u32>().is_ok() && counter.parse::<u32>().is_ok()
            });
        if suffix == "tmp" || suffix == "unreadable" || unique {
            std::fs::remove_file(entry.path())?;
        }
    }
    for name in ["profiles.json", "profiles.json.bak", "profiles.bak"] {
        if name == "profiles.json" && !legacy {
            continue;
        }
        let path = dir.join(name);
        let bytes = match std::fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        };
        let mut profiles: Vec<Profile> = serde_json::from_slice(&bytes)?;
        let old_len = profiles.len();
        profiles.retain(|p| p.id != id);
        if profiles.len() != old_len {
            write_json(&path, &profiles)?;
        }
    }
    Ok(())
}

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct StoredSettings {
    #[serde(flatten)]
    settings: Settings,
    #[serde(default)]
    live_format_automatic: bool,
}

pub fn load_settings() -> Settings {
    let mut dir = app_dir();
    dir.push("settings.json");
    let stored: StoredSettings = load_document(&dir);
    let mut s = stored.settings;
    // Same range as the players. Catalog requests multiply this value by ten.
    s.network_timeout_s = s.network_timeout_s.clamp(5, 120);
    if stored.live_format_automatic {
        s.live_format = crate::types::LiveFormat::Automatic;
    }
    // Older versions always stored an explicit "Dark". The theme now follows
    // Windows by default, so migrate once (the user can still pick Dunkel/Hell).
    if s.settings_version < 1 {
        s.theme = crate::types::Theme::System;
        s.settings_version = 1;
    }
    // v2: MX Player became the default. v1 wrote `player_backend` to disk on
    // every save even when nobody touched the setting, and its default was
    // `Mpv`. `#[serde(default)]` only helps files that are MISSING the key,
    // not files that contain `"player_backend":"Mpv"`, so a one-time switch is
    // needed. Users who deliberately chose the internal player can re-select
    // it in Einstellungen → Player; the bumped version means this runs once.
    if s.settings_version < 2 {
        if s.player_backend == crate::types::PlayerBackend::Mpv {
            s.player_backend = crate::types::PlayerBackend::MxPlayer;
        }
        s.settings_version = 2;
    }
    #[cfg(target_os = "ios")]
    if s.settings_version < 4 {
        s.live_format = crate::types::LiveFormat::Hls;
        s.settings_version = 4;
    }
    if s.settings_version < 5 {
        if s.settings_mode == crate::types::SettingsMode::Easy {
            s.automatic_playback();
        }
        s.settings_version = 5;
    }
    if s.settings_version < 6 {
        if s.theme == crate::types::Theme::System {
            s.theme = crate::types::Theme::Warm;
        }
        if s.player_backend == crate::types::PlayerBackend::MxPlayerIntegrated {
            s.player_backend = crate::types::PlayerBackend::Mpv;
        }
        if s.player_backend == crate::types::PlayerBackend::MxPlayerFallback {
            s.player_backend = crate::types::PlayerBackend::MxPlayer;
        }
        s.settings_version = 6;
    }
    // MPEG-TS became the visible default. "Standard" meant nobody had chosen a
    // format. Apple's own player cannot open MPEG-TS, so it keeps its playlist.
    if s.settings_version < 7 {
        let apple_player = cfg!(target_os = "ios")
            && (s.ios_native_player
                || s.ios_playback_engine == crate::types::IosPlaybackEngine::Apple);
        if s.live_format == crate::types::LiveFormat::Automatic && !apple_player {
            s.live_format = crate::types::LiveFormat::default();
        }
        s.settings_version = 7;
    }
    s
}

pub fn save_settings(s: &Settings) -> Result<()> {
    use crate::types::LiveFormat;
    let mut dir = app_dir();
    dir.push("settings.json");
    let mut settings = s.clone();
    let live_format_automatic = s.live_format == LiveFormat::Automatic;
    if live_format_automatic {
        settings.live_format = if s.live_format.extension() == "m3u8" {
            LiveFormat::Hls
        } else {
            LiveFormat::Ts
        };
    }
    write_json(
        &dir,
        &StoredSettings {
            settings,
            live_format_automatic,
        },
    )
}

pub fn load_favorites() -> HashSet<String> {
    let mut dir = app_dir();
    dir.push("favorites.json");
    read_json(&dir).unwrap_or_default()
}

pub fn save_favorites(favs: &HashSet<String>) -> Result<()> {
    let mut dir = app_dir();
    dir.push("favorites.json");
    write_json(&dir, favs)
}

pub fn load_progress() -> HashMap<String, u64> {
    let mut dir = app_dir();
    dir.push("progress.json");
    read_json(&dir).unwrap_or_default()
}

pub fn save_progress(p: &HashMap<String, u64>) -> Result<()> {
    let mut dir = app_dir();
    dir.push("progress.json");
    write_json(&dir, p)
}

pub fn load_durations() -> HashMap<String, u64> {
    read_json(&app_dir().join("durations.json")).unwrap_or_default()
}
pub fn save_durations(values: &HashMap<String, u64>) -> Result<()> {
    write_json(&app_dir().join("durations.json"), values)
}

pub fn load_history() -> Vec<crate::types::HistEntry> {
    let mut dir = app_dir();
    dir.push("history.json");
    read_json(&dir).unwrap_or_default()
}

pub fn save_history(h: &[crate::types::HistEntry]) -> Result<()> {
    let mut dir = app_dir();
    dir.push("history.json");
    write_json(&dir, h)
}

#[derive(Default, serde::Deserialize, serde::Serialize)]
#[serde(default)]
pub struct ProfileData {
    pub favorites: HashSet<String>,
    pub progress: HashMap<String, u64>,
    pub durations: HashMap<String, u64>,
    pub history: Vec<crate::types::HistEntry>,
}
pub(crate) fn sport_teams(id: &str) -> Vec<crate::sport::Team> {
    read_json(&profile_data_path(id).with_extension("sport.json")).unwrap_or_default()
}
/// None shows every league.
pub(crate) fn sport_leagues(id: &str) -> Option<Vec<String>> {
    read_json(&profile_data_path(id).with_extension("leagues.json")).flatten()
}
pub(crate) fn save_sport_leagues(id: &str, leagues: &Option<Vec<String>>) -> Result<()> {
    write_json(
        &profile_data_path(id).with_extension("leagues.json"),
        leagues,
    )
}
pub(crate) fn save_sport_teams(id: &str, teams: &[crate::sport::Team]) -> Result<()> {
    write_json(&profile_data_path(id).with_extension("sport.json"), teams)
}

pub(crate) fn profile_data_path(id: &str) -> PathBuf {
    let digest = ring::digest::digest(&ring::digest::SHA256, id.as_bytes());
    let name: String = digest.as_ref().iter().map(|b| format!("{b:02x}")).collect();
    app_dir().join("profile-data").join(format!("{name}.json"))
}

// Keep only the latest sampled second. The UI never waits for a checkpoint's
// file I/O and a lifecycle callback needs neither App nor a decoder handle.
struct ProgressUpdate {
    path: PathBuf,
    key: String,
    position: u64,
    duration: Option<u64>,
}

static PENDING_PROGRESS: std::sync::Mutex<Vec<ProgressUpdate>> = std::sync::Mutex::new(Vec::new());
static PROFILE_WRITES: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(crate) fn queue_progress(path: &Path, key: &str, position: u64, duration: Option<u64>) {
    let mut pending = PENDING_PROGRESS.lock().unwrap_or_else(|e| e.into_inner());
    pending.retain(|update| update.path != path);
    pending.push(ProgressUpdate {
        path: path.to_owned(),
        key: key.to_owned(),
        position,
        duration,
    });
}

pub(crate) fn flush_progress() {
    // Take the sample *after* serializing with full saves. Otherwise a delayed
    // worker could undo "play from beginning", a sync or a profile switch.
    let _writer = PROFILE_WRITES.lock().unwrap_or_else(|e| e.into_inner());
    let updates = std::mem::take(&mut *PENDING_PROGRESS.lock().unwrap_or_else(|e| e.into_inner()));
    for update in updates {
        if let Some(mut data) = read_json::<ProfileData>(&update.path) {
            data.progress.insert(update.key.clone(), update.position);
            if let Some(duration) = update.duration {
                data.durations.insert(update.key.clone(), duration);
            }
            if write_json(&update.path, &data).is_ok() {
                continue;
            }
        } else {
            STORAGE_FAILED.store(true, Ordering::Relaxed);
        }
        // A later lifecycle callback can retry even if playback is paused.
        // Never put an older second back in front of a new sample.
        let mut pending = PENDING_PROGRESS.lock().unwrap_or_else(|e| e.into_inner());
        if !pending.iter().any(|newer| newer.path == update.path) {
            pending.push(update);
        }
    }
}

#[cfg(any(target_os = "android", target_os = "ios", feature = "ios-check"))]
pub(crate) fn flush_progress_async() {
    if !PENDING_PROGRESS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_empty()
    {
        let _ = std::thread::Builder::new().spawn(flush_progress);
    }
}

pub fn load_profile_data(id: &str, legacy_owner_hint: Option<&str>) -> Result<ProfileData> {
    let path = profile_data_path(id);
    match read_checked(&path) {
        Ok(Some(data)) => return Ok(data),
        Ok(None) => {}
        Err(error) => {
            // Damaged data is set aside, so only this session stays unsaved.
            let _ = read_or_set_aside::<ProfileData>(&path);
            return Err(error.into());
        }
    }
    let dir = app_dir();
    let owner_path = dir.join("legacy-profile-owner.json");
    let owner = match read_checked::<String>(&owner_path) {
        Ok(Some(owner)) => owner,
        // Without a readable owner nobody but the default profile may inherit.
        Err(error) if error.kind() == io::ErrorKind::InvalidData => {
            legacy_owner_hint.unwrap_or_default().to_owned()
        }
        Err(error) => return Err(error.into()),
        Ok(None) => {
            let owner = legacy_owner_hint.unwrap_or(id).to_owned();
            write_json(&owner_path, &owner)?;
            owner
        }
    };
    let data = if owner == id {
        ProfileData {
            favorites: read_or_set_aside(&dir.join("favorites.json"))?.unwrap_or_default(),
            progress: read_or_set_aside(&dir.join("progress.json"))?.unwrap_or_default(),
            durations: read_or_set_aside(&dir.join("durations.json"))?.unwrap_or_default(),
            history: read_or_set_aside(&dir.join("history.json"))?.unwrap_or_default(),
        }
    } else {
        ProfileData::default()
    };
    save_profile_data(
        id,
        &data.favorites,
        &data.progress,
        &data.durations,
        &data.history,
    )?;
    Ok(data)
}
pub fn save_profile_data(
    id: &str,
    favorites: &HashSet<String>,
    progress: &HashMap<String, u64>,
    durations: &HashMap<String, u64>,
    history: &[crate::types::HistEntry],
) -> Result<()> {
    #[derive(serde::Serialize)]
    struct Snapshot<'a> {
        favorites: &'a HashSet<String>,
        progress: &'a HashMap<String, u64>,
        durations: &'a HashMap<String, u64>,
        history: &'a [crate::types::HistEntry],
    }
    let path = profile_data_path(id);
    let _writer = PROFILE_WRITES.lock().unwrap_or_else(|e| e.into_inner());
    PENDING_PROGRESS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|update| update.path != path);
    write_json(
        &path,
        &Snapshot {
            favorites,
            progress,
            durations,
            history,
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn automatic_stream_format_survives_save_without_changing_the_legacy_extension() {
        use crate::types::LiveFormat;
        let mut settings = Settings {
            live_format: LiveFormat::Automatic,
            ..Settings::default()
        };
        save_settings(&settings).unwrap();
        assert_eq!(load_settings().live_format, LiveFormat::Automatic);
        let legacy: Settings = read_json(&app_dir().join("settings.json")).unwrap();
        assert_ne!(legacy.live_format, LiveFormat::Automatic);
        assert_eq!(
            legacy.live_format.extension(),
            settings.live_format.extension()
        );
        // Before version 7 "automatic" was the untouched default.
        settings.settings_version = 6;
        settings.theme = crate::types::Theme::Warm;
        save_settings(&settings).unwrap();
        let updated = load_settings();
        assert_eq!(updated.live_format, LiveFormat::Ts);
        assert_eq!(updated.theme, crate::types::Theme::Warm);
        settings.live_format = LiveFormat::Hls;
        save_settings(&settings).unwrap();
        assert_eq!(load_settings().live_format, LiveFormat::Hls);
    }

    #[test]
    fn profile_data_migrates_legacy_once_and_never_leaks_matching_provider_ids() {
        let favorites = HashSet::from(["live:1".to_string()]);
        save_favorites(&favorites).unwrap();
        save_progress(&HashMap::from([("vod:1".into(), 77)])).unwrap();
        let legacy = std::fs::read(app_dir().join("favorites.json")).unwrap();
        let first = load_profile_data("first-provider", Some("first-provider")).unwrap();
        assert!(first.favorites.contains("live:1"));
        assert_eq!(first.progress.get("vod:1"), Some(&77));
        let second = load_profile_data("second-provider", Some("second-provider")).unwrap();
        assert!(second.favorites.is_empty());
        assert!(second.progress.is_empty());
        save_profile_data(
            "second-provider",
            &HashSet::from(["vod:1".into()]),
            &HashMap::from([("vod:1".into(), 999)]),
            &HashMap::new(),
            &[],
        )
        .unwrap();
        assert_eq!(
            load_profile_data("first-provider", None)
                .unwrap()
                .progress
                .get("vod:1"),
            Some(&77)
        );
        assert_eq!(
            load_profile_data("second-provider", None)
                .unwrap()
                .progress
                .get("vod:1"),
            Some(&999)
        );
        assert_eq!(
            std::fs::read(app_dir().join("favorites.json")).unwrap(),
            legacy
        );
    }

    fn temp_file(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "dado-store-{}-{}-{}.json",
            std::process::id(),
            label,
            nanos
        ))
    }

    #[test]
    fn missing_file_is_a_normal_first_start() {
        let path = temp_file("missing");
        let _ = std::fs::remove_file(&path);
        let parsed: Option<Vec<String>> = read_json(&path);
        assert!(parsed.is_none());
    }

    #[cfg(windows)]
    #[test]
    fn write_recovers_from_a_readonly_destination() {
        let path = temp_file("readonly");
        std::fs::write(&path, b"old value").unwrap();
        let mut permissions = std::fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&path, permissions).unwrap();
        let result = write_json_inner(&path, &"new value");
        let content = std::fs::read(&path).unwrap();
        let mut permissions = std::fs::metadata(&path).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)] // Windows attribute only
        permissions.set_readonly(false);
        std::fs::set_permissions(&path, permissions).unwrap();
        std::fs::remove_file(&path).unwrap();
        result.unwrap();
        assert_eq!(content, b"\"new value\"");
    }

    #[cfg(windows)]
    #[test]
    fn write_recovers_when_the_conventional_temp_is_a_directory() {
        let path = temp_file("blocked-temp");
        let blocked = path.with_extension("json.tmp");
        std::fs::create_dir(&blocked).unwrap();
        let result = write_json_inner(&path, &42);
        std::fs::remove_dir(&blocked).unwrap();
        result.unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"42");
        std::fs::remove_file(&path).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn locked_destination_keeps_the_old_content_and_removes_the_staging_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let path = temp_file("locked");
        std::fs::write(&path, b"keep this").unwrap();
        let guard = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        assert!(write_json_inner(&path, &"new value").is_err());
        drop(guard);
        assert_eq!(std::fs::read(&path).unwrap(), b"keep this");
        assert!(!path.with_extension("json.tmp").exists());
        std::fs::remove_file(&path).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn disk_full_is_not_retried_and_a_partial_direct_write_restores_the_original() {
        let path = temp_file("disk-full");
        let previous = b"original settings";
        std::fs::write(&path, previous).unwrap();
        let mut attempts = 0;
        let result = retry_write_access(Instant::now() + Duration::from_secs(1), || {
            attempts += 1;
            Err::<(), _>(io::Error::from_raw_os_error(112))
        });
        assert_eq!(result.unwrap_err().raw_os_error(), Some(112));
        assert_eq!(attempts, 1);
        assert_eq!(std::fs::read(&path).unwrap(), previous);

        let mut first = true;
        let result = replace_in_place(&path, b"longer replacement settings", |file, contents| {
            if std::mem::take(&mut first) {
                file.write_all(&contents[..4])?;
                return Err(io::Error::from_raw_os_error(112));
            }
            file.write_all(contents)
        });
        assert_eq!(result.unwrap_err().raw_os_error(), Some(112));
        assert_eq!(std::fs::read(&path).unwrap(), previous);
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn locked_profiles_and_settings_are_never_replaced_with_defaults() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = app_dir();
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["profiles.json", "settings.json"] {
            let content = if name == "profiles.json" { "[]" } else { "{}" };
            std::fs::write(dir.join(name), content).unwrap();
            let lock = std::fs::OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(dir.join(name))
                .unwrap();
            let profiles = load_profiles();
            let settings = load_settings();
            drop(lock);
            let saved = match name {
                "profiles.json" => save_profiles(&profiles),
                _ => save_settings(&settings),
            };
            assert!(saved.is_err());
            assert_eq!(std::fs::read_to_string(dir.join(name)).unwrap(), content);
            load_profiles();
            load_settings();
            save_profiles(&[]).unwrap();
            save_settings(&settings).unwrap();
        }
    }

    #[test]
    fn damaged_documents_are_kept_aside_and_do_not_block_saving() {
        let dir = app_dir();
        std::fs::create_dir_all(&dir).unwrap();
        for bad in [b"".as_slice(), br#"[{"id":"incomplete"#] {
            std::fs::write(dir.join("profiles.json"), bad).unwrap();
            assert!(load_profiles().is_empty());
            let aside = dir.join("profiles.json.unreadable");
            assert_eq!(std::fs::read(&aside).unwrap(), bad);
            save_profiles(&[]).unwrap();
            // It may hold credentials: removing a profile removes it as well.
            scrub_profile_files(&dir, "incomplete", true).unwrap();
            assert!(!aside.exists());
        }
        std::fs::write(dir.join("settings.json"), b"{").unwrap();
        save_settings(&load_settings()).unwrap();

        load_profile_data("damaged", None).unwrap();
        std::fs::write(profile_data_path("damaged"), b"{").unwrap();
        assert!(load_profile_data("damaged", None).is_err());
        assert!(load_profile_data("damaged", None).is_ok());
    }

    #[test]
    fn broken_legacy_owner_never_gives_a_new_profile_another_profiles_history() {
        save_progress(&HashMap::from([("vod:5".into(), 300)])).unwrap();
        let owner = app_dir().join("legacy-profile-owner.json");
        std::fs::write(&owner, b"\"original").unwrap();
        let progress = |id| {
            load_profile_data(id, Some("original"))
                .unwrap()
                .progress
                .len()
        };
        assert_eq!(progress("other"), 0);
        assert_eq!(progress("original"), 1);
    }

    #[test]
    fn corrupt_legacy_history_keeps_the_other_data_and_a_copy() {
        let dir = app_dir();
        std::fs::create_dir_all(&dir).unwrap();
        save_progress(&HashMap::from([("vod:8".into(), 90)])).unwrap();
        std::fs::write(dir.join("history.json"), b"[").unwrap();
        let data = load_profile_data("owner", None).unwrap();
        assert_eq!(data.progress["vod:8"], 90);
        assert!(data.history.is_empty());
        assert_eq!(
            std::fs::read(dir.join("history.json.unreadable")).unwrap(),
            b"["
        );
    }

    #[test]
    fn concurrent_json_writes_do_not_steal_another_writers_temporary_file() {
        let path = temp_file("competing");
        let start = std::sync::Barrier::new(4);
        std::thread::scope(|scope| {
            for n in 0..4 {
                let path = &path;
                let start = &start;
                scope.spawn(move || {
                    let value = vec![n; 1024];
                    start.wait();
                    for _ in 0..16 {
                        write_json_inner(path, &value).unwrap();
                    }
                });
            }
        });
        let end: Vec<u8> = read_json(&path).unwrap();
        assert_eq!(end.len(), 1024);
        assert!(end.iter().all(|n| *n == end[0]));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn background_save_retries_the_last_sample_after_a_temporary_lock() {
        use std::os::windows::fs::OpenOptionsExt;
        let id = "paused";
        load_profile_data(id, None).unwrap();
        let path = profile_data_path(id);
        let lock = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        queue_progress(&path, "ep:1:3", 75, None);
        queue_progress(&path, "ep:1:3", 76, Some(3600));
        flush_progress();
        drop(lock);
        // No subsequent frame before the lifecycle callback.
        flush_progress();
        let data = load_profile_data(id, None).unwrap();
        assert_eq!(data.progress.get("ep:1:3"), Some(&76));
        assert_eq!(data.durations.get("ep:1:3"), Some(&3600));
    }

    #[test]
    fn explicit_save_supersedes_a_pending_episode_checkpoint() {
        let id = "restart";
        load_profile_data(id, None).unwrap();
        queue_progress(&profile_data_path(id), "ep:1:2", 350, Some(4200));
        save_profile_data(
            id,
            &HashSet::from(["vod:4".into()]),
            &HashMap::new(),
            &HashMap::new(),
            &[],
        )
        .unwrap();
        flush_progress();
        let data = load_profile_data(id, None).unwrap();
        assert!(data.progress.is_empty());
        assert!(data.favorites.contains("vod:4"));
    }

    #[test]
    fn write_replaces_a_stale_temp_file() {
        let path = temp_file("stale");
        let stale = path.with_extension("json.tmp");
        std::fs::write(&stale, b"left by a crash").unwrap();
        write_json_inner(&path, &7).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"7");
        assert!(!stale.exists());
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn corrupted_json_falls_back_without_panicking() {
        let path = temp_file("corrupt");
        std::fs::write(&path, b"{\"profiles\": [ this is not json").unwrap();
        let parsed: Option<Vec<String>> = read_json(&path);
        assert!(parsed.is_none());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn writes_are_atomic_and_can_overwrite_an_existing_file() {
        let path = temp_file("roundtrip");
        let tmp = path.with_extension("json.tmp");

        write_json(&path, &vec!["a".to_string(), "b".to_string()]).unwrap();
        let loaded: Vec<String> = read_json(&path).unwrap();
        assert_eq!(loaded, vec!["a".to_string(), "b".to_string()]);
        assert!(!tmp.exists(), "temporary file must be renamed away");

        write_json(&path, &vec!["c".to_string()]).unwrap();
        let loaded: Vec<String> = read_json(&path).unwrap();
        assert_eq!(loaded, vec!["c".to_string()]);
        assert!(!tmp.exists());

        let _ = std::fs::remove_file(&path);
    }
}
