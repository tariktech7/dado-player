//! LibVLC 3 backend shared by Windows and Android.
use crate::types::{DesktopAspect, Settings};
use libloading::Library;
use std::cell::{Cell, RefCell};
use std::ffi::{c_char, c_int, c_uint, c_void, CStr, CString};
#[cfg(windows)]
use std::ptr::null;
use std::ptr::NonNull;
use std::time::{Duration, Instant};

type Handle = *mut c_void;

#[cfg(all(windows, feature = "windows-store"))]
type EventCallback = unsafe extern "C" fn(*const c_void, *mut c_void);

#[cfg(all(windows, feature = "windows-store"))]
const MEDIA_PLAYER_PLAYING: c_int = 0x104;

#[cfg(all(windows, feature = "windows-store"))]
#[derive(Default)]
struct TileAudioWake {
    playing: std::sync::atomic::AtomicBool,
    context: std::sync::OnceLock<egui::Context>,
}

#[cfg(all(windows, feature = "windows-store"))]
#[derive(Default)]
struct TileAudio {
    wake: TileAudioWake,
    volume: Cell<c_int>,
    needs_apply: Cell<bool>,
}

#[cfg(all(windows, feature = "windows-store"))]
impl TileAudio {
    fn apply(&self, set: impl FnOnce(c_int) -> bool) {
        use std::sync::atomic::Ordering;

        if self.wake.playing.swap(false, Ordering::AcqRel) || self.needs_apply.get() {
            self.needs_apply.set(!set(self.volume.get()));
        }
    }
}

#[cfg(all(windows, feature = "windows-store"))]
unsafe extern "C" fn tile_playing(_: *const c_void, flag: *mut c_void) {
    use std::sync::atomic::Ordering;

    // VLC can invoke listeners under its internal locks. Signal the UI thread
    // to reapply audio there, without calling back into VLC from the listener.
    let wake = unsafe { &*flag.cast::<TileAudioWake>() };
    wake.playing.store(true, Ordering::Release);
    if let Some(ctx) = wake.context.get() {
        ctx.request_repaint();
    }
}

/// Longest network buffer VLC fills on Windows before it shows the first frame.
#[cfg(target_os = "windows")]
const WINDOWS_START_BUFFER_MS: u64 = 1500;

#[cfg(all(windows, feature = "windows-store"))]
pub(crate) const STORE_START_BUFFER_TENTHS: u64 = WINDOWS_START_BUFFER_MS / 100;

#[cfg(all(windows, feature = "windows-store"))]
#[derive(Clone, Copy)]
struct SeekRequest {
    target: f64,
    requested: Instant,
    submitted: bool,
}

#[cfg(all(windows, feature = "windows-store"))]
#[derive(Default)]
struct StoreSeek {
    pending: Option<SeekRequest>,
    resume_floor: Option<f64>,
}

#[cfg(all(windows, feature = "windows-store"))]
impl StoreSeek {
    const TOLERANCE: f64 = 1.0;

    fn request(&mut self, seconds: f64, now: Instant, resume: bool) {
        if !seconds.is_finite() {
            return;
        }
        let target = seconds.max(0.0);
        self.pending = Some(SeekRequest {
            target,
            requested: now,
            submitted: false,
        });
        if resume {
            self.resume_floor = Some(target);
        }
    }

    fn poll(&mut self, actual: Option<f64>, seekable: bool, now: Instant) -> Option<f64> {
        if let Some(request) = &mut self.pending {
            if request.submitted
                && actual
                    .is_some_and(|position| (position - request.target).abs() <= Self::TOLERANCE)
            {
                self.pending = None;
                self.resume_floor = None;
            } else if now.duration_since(request.requested) >= Duration::from_secs(10) {
                self.pending = None;
            } else if !request.submitted && seekable {
                request.submitted = true;
                return Some(request.target);
            }
        }
        if self.pending.is_none()
            && self
                .resume_floor
                .is_some_and(|floor| actual.is_some_and(|position| position >= floor))
        {
            self.resume_floor = None;
        }
        None
    }

    fn can_save_progress(&self) -> bool {
        self.pending.is_none() && self.resume_floor.is_none()
    }
}

#[cfg(all(windows, feature = "windows-store"))]
fn store_language_options(settings: &Settings) -> Vec<CString> {
    let audio = crate::types::language_key(&settings.audio_language);
    let sub = crate::types::language_key(&settings.subtitle_language);
    let is_code = |code: &str| {
        matches!(code.len(), 2 | 3) && code.bytes().all(|byte| byte.is_ascii_lowercase())
    };
    let mut options = Vec::new();
    if is_code(&audio) {
        options.push(CString::new(format!(":audio-language={audio}")).unwrap());
    }
    let sub = if !settings.subtitles_enabled {
        ":sub-language=none".to_owned()
    } else if is_code(&sub) {
        format!(":sub-language={sub},any")
    } else {
        ":sub-language=any".to_owned()
    };
    options.push(CString::new(sub).unwrap());
    options
}

#[cfg(all(windows, feature = "windows-store"))]
fn store_subtitle_font_option(size: f32) -> CString {
    let size = size.clamp(20.0, 120.0).round() as u32;
    CString::new(format!("--freetype-fontsize={size}")).unwrap()
}

#[repr(C)]
struct TrackDescription {
    id: c_int,
    name: *const c_char,
    next: *mut TrackDescription,
}

macro_rules! api {
    ($($(#[$attr:meta])* $field:ident: $symbol:ident => fn($($arg:ty),*) $(-> $ret:ty)?;)+) => {
        struct Api {
            $($(#[$attr])* $field: unsafe extern "C" fn($($arg),*) $(-> $ret)?,)+
            _library: Library,
        }
        impl Api {
            fn new(library: Library) -> Result<Self, libloading::Error> {
                Ok(Self {
                    $($(#[$attr])* $field: unsafe { *library.get(concat!(stringify!($symbol), "\0").as_bytes())? },)+
                    _library: library,
                })
            }
        }
    };
}

api! {
    new: libvlc_new => fn(c_int, *const *const c_char) -> Handle;
    release: libvlc_release => fn(Handle);
    player_new: libvlc_media_player_new => fn(Handle) -> Handle;
    player_release: libvlc_media_player_release => fn(Handle);
    media_new: libvlc_media_new_location => fn(Handle, *const c_char) -> Handle;
    media_option: libvlc_media_add_option => fn(Handle, *const c_char);
    media_release: libvlc_media_release => fn(Handle);
    set_media: libvlc_media_player_set_media => fn(Handle, Handle);
    play: libvlc_media_player_play => fn(Handle) -> c_int;
    stop: libvlc_media_player_stop => fn(Handle);
    pause: libvlc_media_player_set_pause => fn(Handle, c_int);
    get_time: libvlc_media_player_get_time => fn(Handle) -> i64;
    set_time: libvlc_media_player_set_time => fn(Handle, i64);
    get_length: libvlc_media_player_get_length => fn(Handle) -> i64;
    get_state: libvlc_media_player_get_state => fn(Handle) -> c_int;
    seekable: libvlc_media_player_is_seekable => fn(Handle) -> c_int;
    fps: libvlc_media_player_get_fps => fn(Handle) -> f32;
    size: libvlc_video_get_size => fn(Handle, c_uint, *mut c_uint, *mut c_uint) -> c_int;
    #[cfg(target_os = "android")]
    set_rate: libvlc_media_player_set_rate => fn(Handle, f32) -> c_int;
    set_volume: libvlc_audio_set_volume => fn(Handle, c_int) -> c_int;
    #[cfg(all(windows, feature = "windows-store"))]
    get_mute: libvlc_audio_get_mute => fn(Handle) -> c_int;
    #[cfg(all(windows, feature = "windows-store"))]
    set_mute: libvlc_audio_set_mute => fn(Handle, c_int);
    #[cfg(all(windows, feature = "windows-store"))]
    event_manager: libvlc_media_player_event_manager => fn(Handle) -> Handle;
    #[cfg(all(windows, feature = "windows-store"))]
    event_attach: libvlc_event_attach => fn(Handle, c_int, EventCallback, *mut c_void) -> c_int;
    #[cfg(all(windows, feature = "windows-store"))]
    event_detach: libvlc_event_detach => fn(Handle, c_int, EventCallback, *mut c_void);
    audio: libvlc_audio_get_track => fn(Handle) -> c_int;
    sub: libvlc_video_get_spu => fn(Handle) -> c_int;
    set_audio: libvlc_audio_set_track => fn(Handle, c_int) -> c_int;
    set_sub: libvlc_video_set_spu => fn(Handle, c_int) -> c_int;
    set_video: libvlc_video_set_track => fn(Handle, c_int) -> c_int;
    audio_tracks: libvlc_audio_get_track_description => fn(Handle) -> *mut TrackDescription;
    sub_tracks: libvlc_video_get_spu_description => fn(Handle) -> *mut TrackDescription;
    free_tracks: libvlc_track_description_list_release => fn(*mut TrackDescription);
    aspect: libvlc_video_set_aspect_ratio => fn(Handle, *const c_char);
    crop: libvlc_video_set_crop_geometry => fn(Handle, *const c_char);
    mouse: libvlc_video_set_mouse_input => fn(Handle, c_uint);
    key: libvlc_video_set_key_input => fn(Handle, c_uint);
    dialog_callbacks: libvlc_dialog_set_callbacks => fn(Handle, *const DialogCallbacks, *mut c_void);
    dialog_action: libvlc_dialog_post_action => fn(Handle, c_int) -> c_int;
    dialog_dismiss: libvlc_dialog_dismiss => fn(Handle) -> c_int;
}

/// `libvlc_dialog_cbs` from LibVLC 3. VLC asks through these when it needs a
/// decision, most importantly whether to trust a server whose TLS certificate
/// it cannot verify. Without them every such question is answered "abort".
#[repr(C)]
struct DialogCallbacks {
    error: unsafe extern "C" fn(*mut c_void, *const c_char, *const c_char),
    login: unsafe extern "C" fn(
        *mut c_void,
        Handle,
        *const c_char,
        *const c_char,
        *const c_char,
        bool,
    ),
    question: unsafe extern "C" fn(
        *mut c_void,
        Handle,
        *const c_char,
        *const c_char,
        c_int,
        *const c_char,
        *const c_char,
        *const c_char,
    ),
    progress: unsafe extern "C" fn(
        *mut c_void,
        Handle,
        *const c_char,
        *const c_char,
        bool,
        f32,
        *const c_char,
    ),
    cancel: unsafe extern "C" fn(*mut c_void, Handle),
    update: unsafe extern "C" fn(*mut c_void, Handle, f32, *const c_char),
}

type DialogAnswer = unsafe extern "C" fn(Handle, c_int) -> c_int;
type DialogDismiss = unsafe extern "C" fn(Handle) -> c_int;
static DIALOG_REPLY: std::sync::OnceLock<(DialogAnswer, DialogDismiss)> =
    std::sync::OnceLock::new();

static DIALOGS: DialogCallbacks = DialogCallbacks {
    error: dialog_error,
    login: dialog_login,
    question: dialog_question,
    progress: dialog_progress,
    cancel: dialog_cancel,
    update: dialog_update,
};

/// Answers a dialog off VLC's thread: VLC may hold its dialog lock while it
/// calls us, and the answer takes the same lock.
fn reply_dialog(id: Handle, action: Option<c_int>) {
    let Some(&(answer, dismiss)) = DIALOG_REPLY.get() else {
        return;
    };
    let id = id as usize;
    let _ = std::thread::Builder::new()
        .name("vlc-dialog".into())
        .spawn(move || unsafe {
            match action {
                Some(action) => answer(id as Handle, action),
                None => dismiss(id as Handle),
            };
        });
}

unsafe extern "C" fn dialog_error(_: *mut c_void, _: *const c_char, _: *const c_char) {}

unsafe extern "C" fn dialog_login(
    _: *mut c_void,
    id: Handle,
    _: *const c_char,
    _: *const c_char,
    _: *const c_char,
    _: bool,
) {
    reply_dialog(id, None);
}

/// The certificate question comes in two steps, "Abort / View certificate"
/// and then "Abort / Accept 24 hours / Accept permanently". With certificate
/// checks turned off in the settings (the default, as for mpv) the first
/// action is taken both times; otherwise the connection is refused.
unsafe extern "C" fn dialog_question(
    accept: *mut c_void,
    id: Handle,
    _: *const c_char,
    _: *const c_char,
    _: c_int,
    _: *const c_char,
    action: *const c_char,
    _: *const c_char,
) {
    let accept = !accept.is_null()
        && unsafe { &*(accept as *const std::sync::atomic::AtomicBool) }
            .load(std::sync::atomic::Ordering::Relaxed);
    reply_dialog(id, (accept && !action.is_null()).then_some(1));
}

unsafe extern "C" fn dialog_progress(
    _: *mut c_void,
    _: Handle,
    _: *const c_char,
    _: *const c_char,
    _: bool,
    _: f32,
    _: *const c_char,
) {
}

unsafe extern "C" fn dialog_cancel(_: *mut c_void, id: Handle) {
    reply_dialog(id, None);
}

unsafe extern "C" fn dialog_update(_: *mut c_void, _: Handle, _: f32, _: *const c_char) {}

/// Loads LibVLC once on a background thread so its plugin scan runs before
/// the first channel is opened. A first start of the Store package took over
/// 20 s here because Windows checks each of the ~360 plugin DLLs; afterwards a
/// new instance in the same process starts in well under a second.
#[cfg(target_os = "windows")]
pub(crate) fn prewarm() {
    let _ = std::thread::Builder::new()
        .name("vlc-prewarm".into())
        .spawn(|| {
            let Ok(api) = load_windows_library()
                .and_then(|library| Api::new(library).map_err(|err| err.to_string()))
            else {
                return;
            };
            let args = instance_args();
            let instance = unsafe { (api.new)(args.len() as c_int, args.as_ptr()) };
            if !instance.is_null() {
                unsafe { (api.release)(instance) };
            }
        });
}

#[cfg(target_os = "windows")]
fn load_windows_library() -> Result<Library, String> {
    let executable = std::env::current_exe().map_err(|err| err.to_string())?;
    let runtime = executable.parent().ok_or("VLC: fehlender Programmpfad")?;
    if !runtime.join("plugins/access/libhttp_plugin.dll").is_file() {
        return Err("VLC: Die mitgelieferten Plugins fehlen.".into());
    }
    // Search for libvlccore next to the bundled libvlc, then system DLLs.
    unsafe {
        libloading::os::windows::Library::load_with_flags(
            runtime.join("libvlc.dll"),
            0x00000100 | 0x00001000,
        )
    }
    .map(Library::from)
    .map_err(|err| format!("LibVLC: {err}"))
}

fn instance_args() -> Vec<*const c_char> {
    vec![
        c"--no-video-title-show".as_ptr(),
        c"--no-osd".as_ptr(),
        c"--ignore-config".as_ptr(),
        #[cfg(target_os = "android")]
        c"--audio-time-stretch".as_ptr(),
    ]
}

pub(crate) struct Vlc {
    api: Api,
    instance: NonNull<c_void>,
    player: NonNull<c_void>,
    options: RefCell<Vec<CString>>,
    network_cache_ms: Cell<u64>,
    #[cfg(not(all(windows, feature = "windows-store")))]
    pending_seek: Cell<Option<(f64, Instant)>>,
    #[cfg(all(windows, feature = "windows-store"))]
    seek: RefCell<StoreSeek>,
    video_disabled: Cell<bool>,
    paused: Cell<bool>,
    pending_volume: Cell<Option<c_int>>,
    #[cfg(all(windows, feature = "windows-store"))]
    tile_audio: Option<Box<TileAudio>>,
    /// Read by VLC's dialog thread: accept unverifiable TLS certificates.
    accept_insecure: Box<std::sync::atomic::AtomicBool>,
    aspect: Cell<DesktopAspect>,
    window_ratio: Cell<Option<(u32, u32)>>,
    #[cfg(target_os = "android")]
    frames: Box<frames::Frames>,
    #[cfg(target_os = "android")]
    texture: RefCell<Option<egui::TextureHandle>>,
}

impl Vlc {
    pub(crate) fn new(window: isize, settings: &Settings) -> Result<Self, String> {
        Self::new_player(window, settings, false)
    }

    #[cfg(target_os = "android")]
    pub(crate) fn new_multiview(settings: &Settings) -> Result<Self, String> {
        Self::new_player(0, settings, true)
    }

    #[cfg(all(windows, feature = "windows-store"))]
    pub(crate) fn new_store_tile(window: isize, settings: &Settings) -> Result<Self, String> {
        let mut player = Self::new_player(window, settings, true)?;
        let audio = Box::new(TileAudio::default());
        let status = unsafe {
            (player.api.event_attach)(
                (player.api.event_manager)(player.ptr()),
                MEDIA_PLAYER_PLAYING,
                tile_playing,
                std::ptr::from_ref(&audio.wake).cast_mut().cast(),
            )
        };
        if status != 0 {
            return Err("VLC: Multiview-Audio konnte nicht eingerichtet werden.".into());
        }
        player.tile_audio = Some(audio);
        Ok(player)
    }

    #[cfg(all(windows, feature = "windows-store"))]
    pub(crate) fn set_tile_repaint_context(&self, ctx: &egui::Context) {
        if let Some(audio) = &self.tile_audio {
            audio.wake.context.get_or_init(|| ctx.clone());
        }
    }

    fn new_player(window: isize, settings: &Settings, _multiview: bool) -> Result<Self, String> {
        #[cfg(target_os = "windows")]
        let library = load_windows_library()?;
        #[cfg(target_os = "android")]
        let library = {
            let _ = window;
            crate::platform::android::jni_bridge::prepare_vlc()?;
            unsafe { Library::new("libvlc.so") }.map_err(|err| format!("LibVLC: {err}"))?
        };
        let api = Api::new(library).map_err(|err| format!("LibVLC: {err}"))?;
        let args = instance_args();
        #[cfg(all(windows, feature = "windows-store"))]
        let font = store_subtitle_font_option(settings.sub_size);
        #[cfg(all(windows, feature = "windows-store"))]
        let args = {
            let mut args = args;
            // The renderer inherits the size from the instance, including reused video outputs.
            args.push(font.as_ptr());
            if _multiview {
                // DirectSound controls each output buffer independently. The default
                // MMDevice output can share the process audio session between tiles.
                args.extend([c"--aout=directsound".as_ptr(), c"--no-volume-save".as_ptr()]);
            }
            args
        };
        let instance = NonNull::new(unsafe { (api.new)(args.len() as c_int, args.as_ptr()) })
            .ok_or("LibVLC konnte nicht initialisiert werden.")?;
        let Some(player) = NonNull::new(unsafe { (api.player_new)(instance.as_ptr()) }) else {
            unsafe { (api.release)(instance.as_ptr()) };
            return Err("VLC-Player konnte nicht erstellt werden.".into());
        };
        let this = Self {
            api,
            instance,
            player,
            options: RefCell::new(Vec::new()),
            network_cache_ms: Cell::new(0),
            #[cfg(not(all(windows, feature = "windows-store")))]
            pending_seek: Cell::new(None),
            #[cfg(all(windows, feature = "windows-store"))]
            seek: RefCell::new(StoreSeek::default()),
            video_disabled: Cell::new(false),
            paused: Cell::new(false),
            pending_volume: Cell::new(None),
            #[cfg(all(windows, feature = "windows-store"))]
            tile_audio: None,
            accept_insecure: Box::new(std::sync::atomic::AtomicBool::new(!settings.tls_verify)),
            aspect: Cell::new(DesktopAspect::Auto),
            window_ratio: Cell::new(None),
            #[cfg(target_os = "android")]
            frames: Box::new(frames::Frames::new(_multiview)),
            #[cfg(target_os = "android")]
            texture: RefCell::new(None),
        };
        #[cfg(target_os = "windows")]
        unsafe {
            type SetWindow = unsafe extern "C" fn(Handle, Handle);
            let set_window = this
                .api
                ._library
                .get::<SetWindow>(b"libvlc_media_player_set_hwnd\0")
                .map_err(|err| err.to_string())?;
            set_window(this.ptr(), window as Handle);
        }
        #[cfg(target_os = "android")]
        this.frames.attach(&this.api._library, this.ptr())?;
        unsafe {
            (this.api.mouse)(this.ptr(), 0);
            (this.api.key)(this.ptr(), 0);
        }
        let _ = DIALOG_REPLY.set((this.api.dialog_action, this.api.dialog_dismiss));
        unsafe {
            (this.api.dialog_callbacks)(
                this.instance.as_ptr(),
                &DIALOGS,
                &*this.accept_insecure as *const std::sync::atomic::AtomicBool as *mut c_void,
            );
        }
        this.configure(settings);
        #[cfg(target_os = "android")]
        if !_multiview {
            crate::platform::android::pip::register_vlc(
                this.ptr(),
                this.api.pause,
                this.api.set_rate,
            );
        }
        Ok(this)
    }

    fn ptr(&self) -> Handle {
        self.player.as_ptr()
    }

    pub(crate) fn configure(&self, settings: &Settings) {
        self.network_cache_ms.set(settings.cache_secs * 1000);
        self.accept_insecure
            .store(!settings.tls_verify, std::sync::atomic::Ordering::Relaxed);
        let mut options = Vec::new();
        // Same identity as the mpv engine. Without it VLC announces itself as
        // "VLC/3.x", which some providers refuse, so the VLC-only Store build
        // failed where the regular build played.
        let agent = match settings.user_agent.trim() {
            "" => "Mozilla/5.0 (Dado-Player)",
            custom => custom,
        };
        if let Ok(agent) = CString::new(format!(":http-user-agent={agent}")) {
            options.push(agent);
        }
        // mpv reconnects a dropped HTTP movie/episode download by itself; VLC
        // only does so when asked, otherwise long files stop mid-playback.
        options.push(c":http-reconnect".to_owned());
        #[cfg(all(windows, feature = "windows-store"))]
        options.extend(store_language_options(settings));
        #[cfg(target_os = "android")]
        options.push(c":avcodec-hw=none".to_owned());
        *self.options.borrow_mut() = options;
        self.set_desktop_aspect(settings.desktop_aspect);
    }

    pub(crate) fn load_at(&self, url: &str, seconds: f64) {
        let cache = self.network_cache_ms.get();
        // VLC uses network caching as a presentation delay. Keeping many
        // seconds between demuxing and audio output makes rate changes jump
        // the clock and leaves old-rate audio waiting to be played.
        #[cfg(target_os = "android")]
        let cache = cache.min(1000);
        // On Windows the setting is the mpv read-ahead (45 s by default). VLC
        // instead waits that long before the first frame, which made the
        // Store build (VLC only) take 15 s or more per channel and never start
        // large movie files. VLC keeps reading ahead while it plays.
        #[cfg(target_os = "windows")]
        let cache = cache.min(WINDOWS_START_BUFFER_MS);
        self.open(url, seconds, cache);
    }

    #[cfg(target_os = "android")]
    pub(crate) fn load_live(&self, url: &str) {
        self.open(url, 0.0, self.network_cache_ms.get());
    }

    fn open(&self, url: &str, seconds: f64, cache: u64) {
        self.stop();
        #[cfg(target_os = "android")]
        self.texture.borrow_mut().take();
        let Ok(url) = CString::new(url) else {
            return;
        };
        let media = unsafe { (self.api.media_new)(self.instance.as_ptr(), url.as_ptr()) };
        if media.is_null() {
            return;
        }
        unsafe {
            let cache = CString::new(format!(":network-caching={cache}")).unwrap();
            (self.api.media_option)(media, cache.as_ptr());
            for option in self.options.borrow().iter() {
                (self.api.media_option)(media, option.as_ptr());
            }
            if self.video_disabled.get() {
                (self.api.media_option)(media, c":no-video".as_ptr());
            }
            (self.api.set_media)(self.ptr(), media);
            (self.api.media_release)(media);
            #[cfg(all(windows, feature = "windows-store"))]
            if let Some(audio) = &self.tile_audio {
                audio.needs_apply.set(true);
                self.apply_volume();
            }
            (self.api.play)(self.ptr());
        }
        self.apply_aspect();
        if seconds > 0.0 {
            #[cfg(all(windows, feature = "windows-store"))]
            self.seek
                .borrow_mut()
                .request(seconds, Instant::now(), true);
            #[cfg(not(all(windows, feature = "windows-store")))]
            self.seek_absolute(seconds);
        }
    }

    pub(crate) fn stop(&self) {
        #[cfg(target_os = "android")]
        self.set_speed(1.0);
        #[cfg(not(all(windows, feature = "windows-store")))]
        self.pending_seek.set(None);
        #[cfg(all(windows, feature = "windows-store"))]
        self.seek.replace(StoreSeek::default());
        self.paused.set(false);
        unsafe {
            (self.api.stop)(self.ptr());
        }
        #[cfg(target_os = "android")]
        self.frames.clear();
    }
    pub(crate) fn disable_video(&self) {
        self.video_disabled.set(true);
        unsafe {
            (self.api.set_video)(self.ptr(), -1);
        }
    }
    pub(crate) fn enable_video(&self) {
        self.video_disabled.set(false);
    }
    pub(crate) fn set_pause(&self, paused: bool) {
        self.paused.set(paused);
        unsafe {
            (self.api.pause)(self.ptr(), paused as c_int);
        }
    }
    pub(crate) fn toggle_pause(&self) {
        self.set_pause(!self.paused());
    }
    pub(crate) fn paused(&self) -> bool {
        self.paused.get()
    }
    pub(crate) fn set_volume(&self, volume: i64) {
        let volume = volume.clamp(0, 100) as c_int;
        #[cfg(all(windows, feature = "windows-store"))]
        if let Some(audio) = &self.tile_audio {
            audio.volume.set(volume);
            audio.needs_apply.set(true);
            self.apply_volume();
            return;
        }
        self.pending_volume.set(Some(volume));
        self.apply_volume();
    }

    fn apply_volume(&self) {
        #[cfg(all(windows, feature = "windows-store"))]
        if let Some(audio) = &self.tile_audio {
            audio.apply(|volume| unsafe {
                let player = self.ptr();
                if volume > 0 && (self.api.set_volume)(player, volume) != 0 {
                    return false;
                }
                let muted = c_int::from(volume == 0);
                (self.api.set_mute)(player, muted);
                (self.api.get_mute)(player) == muted
            });
            return;
        }
        if let Some(volume) = self.pending_volume.get() {
            if unsafe { (self.api.set_volume)(self.ptr(), volume) } == 0 {
                self.pending_volume.set(None);
            }
        }
    }

    #[cfg(target_os = "android")]
    pub(crate) fn set_speed(&self, speed: f32) {
        crate::platform::android::pip::set_rate(self.ptr(), speed);
    }
    pub(crate) fn duration(&self) -> f64 {
        unsafe { (self.api.get_length)(self.ptr()) }.max(0) as f64 / 1000.0
    }
    #[cfg(all(windows, feature = "windows-store"))]
    pub(crate) fn position(&self) -> f64 {
        self.apply_volume();
        let time = unsafe { (self.api.get_time)(self.ptr()) };
        let actual = (time >= 0).then_some(time as f64 / 1000.0);
        let mut seek = self.seek.borrow_mut();
        if seek.pending.is_some() || seek.resume_floor.is_some() {
            let seekable = actual.is_some()
                && seek.pending.is_some_and(|request| !request.submitted)
                && unsafe { (self.api.seekable)(self.ptr()) } != 0;
            if let Some(target) = seek.poll(actual, seekable, Instant::now()) {
                unsafe { (self.api.set_time)(self.ptr(), (target * 1000.0) as i64) };
            }
        }
        actual.unwrap_or(0.0)
    }

    #[cfg(all(windows, feature = "windows-store"))]
    pub(crate) fn can_save_progress(&self) -> bool {
        self.seek.borrow().can_save_progress()
    }

    #[cfg(not(all(windows, feature = "windows-store")))]
    pub(crate) fn position(&self) -> f64 {
        self.apply_volume();
        if let Some((seconds, requested)) = self.pending_seek.get() {
            if requested.elapsed() > Duration::from_secs(10) {
                self.pending_seek.set(None);
            } else if unsafe { (self.api.seekable)(self.ptr()) } != 0 {
                self.pending_seek.set(None);
                unsafe {
                    (self.api.set_time)(self.ptr(), (seconds * 1000.0) as i64);
                }
                return seconds;
            } else {
                return seconds;
            }
        }
        unsafe { (self.api.get_time)(self.ptr()) }.max(0) as f64 / 1000.0
    }
    pub(crate) fn seek_absolute(&self, seconds: f64) {
        #[cfg(all(windows, feature = "windows-store"))]
        self.seek
            .borrow_mut()
            .request(seconds, Instant::now(), false);
        #[cfg(not(all(windows, feature = "windows-store")))]
        if seconds.is_finite() {
            self.pending_seek
                .set(Some((seconds.max(0.0), Instant::now())));
        }
    }
    pub(crate) fn seek_relative(&self, seconds: f64) {
        #[cfg(all(windows, feature = "windows-store"))]
        let queued = self.seek.borrow().pending.map(|request| request.target);
        #[cfg(not(all(windows, feature = "windows-store")))]
        let queued = self.pending_seek.get().map(|(pos, _)| pos);
        let base = queued.unwrap_or_else(|| self.position());
        self.seek_absolute(base + seconds);
    }
    pub(crate) fn set_desktop_aspect(&self, aspect: DesktopAspect) {
        self.aspect.set(aspect);
        self.apply_aspect();
    }
    pub(crate) fn set_video_size(&self, width: u32, height: u32) {
        let ratio = (width > 0 && height > 0).then_some((width, height));
        if self.window_ratio.replace(ratio) != ratio {
            self.apply_aspect();
        }
    }
    fn apply_aspect(&self) {
        #[cfg(target_os = "windows")]
        {
            let ratio = self
                .window_ratio
                .get()
                .and_then(|(w, h)| CString::new(format!("{w}:{h}")).ok());
            let ratio = ratio.as_ref().map_or(null(), |v| v.as_ptr());
            let mode = self.aspect.get();
            unsafe {
                (self.api.aspect)(
                    self.ptr(),
                    if mode == DesktopAspect::Stretch {
                        ratio
                    } else {
                        null()
                    },
                );
                (self.api.crop)(
                    self.ptr(),
                    if mode == DesktopAspect::Fill {
                        ratio
                    } else {
                        null()
                    },
                );
            }
        }
    }
    pub(crate) fn cache_time(&self) -> f64 {
        0.0
    }
    pub(crate) fn fps(&self) -> f64 {
        unsafe { (self.api.fps)(self.ptr()) }.max(0.0) as f64
    }
    fn dimensions(&self) -> (i64, i64) {
        let (mut width, mut height) = (0, 0);
        unsafe {
            (self.api.size)(self.ptr(), 0, &mut width, &mut height);
        }
        (width.into(), height.into())
    }
    pub(crate) fn width(&self) -> i64 {
        self.dimensions().0
    }
    pub(crate) fn height(&self) -> i64 {
        self.dimensions().1
    }
    pub(crate) fn video_codec(&self) -> String {
        String::new()
    }
    pub(crate) fn audio_codec(&self) -> String {
        String::new()
    }
    pub(crate) fn container(&self) -> String {
        String::new()
    }
    pub(crate) fn ended(&self) -> bool {
        // libvlc_Ended from the stable LibVLC 3 public state enum.
        unsafe { (self.api.get_state)(self.ptr()) == 6 }
    }
    pub(crate) fn error(&self) -> bool {
        // libvlc_Error from the stable LibVLC 3 public state enum.
        unsafe { (self.api.get_state)(self.ptr()) == 7 }
    }
    pub(crate) fn current_audio(&self) -> i64 {
        unsafe { (self.api.audio)(self.ptr()) }.into()
    }
    pub(crate) fn current_sub(&self) -> i64 {
        unsafe { (self.api.sub)(self.ptr()) }.into()
    }
    pub(crate) fn set_audio_track(&self, id: i64) {
        unsafe {
            (self.api.set_audio)(self.ptr(), id as c_int);
        }
    }
    pub(crate) fn set_sub_track(&self, id: i64) {
        unsafe {
            (self.api.set_sub)(self.ptr(), id as c_int);
        }
    }
    pub(crate) fn disable_sub(&self) {
        self.set_sub_track(-1);
    }
    pub(crate) fn track_list_json(&self) -> Option<String> {
        let mut tracks = Vec::new();
        for (kind, query) in [
            ("audio", self.api.audio_tracks),
            ("sub", self.api.sub_tracks),
        ] {
            let head = unsafe { query(self.ptr()) };
            let mut next = head;
            while let Some(track) = unsafe { next.as_ref() } {
                if track.id >= 0 && !track.name.is_null() {
                    let title = unsafe { CStr::from_ptr(track.name) }.to_string_lossy();
                    tracks.push(serde_json::json!({"type": kind, "id": track.id, "title": title}));
                }
                next = track.next;
            }
            if !head.is_null() {
                unsafe {
                    (self.api.free_tracks)(head);
                }
            }
        }
        serde_json::to_string(&tracks).ok()
    }

    #[cfg(target_os = "android")]
    pub(crate) fn paint(&self, ui: &egui::Ui, viewport: egui::Rect) {
        let mut texture = self.texture.borrow_mut();
        if let Some(image) = self.frames.take() {
            if let Some(texture) = texture.as_mut() {
                texture.set(image, egui::TextureOptions::LINEAR);
            } else {
                *texture = Some(ui.ctx().load_texture(
                    "vlc-frame",
                    image,
                    egui::TextureOptions::LINEAR,
                ));
            }
        }
        let Some(texture) = texture.as_ref() else {
            return;
        };
        let scale = viewport.size() / texture.size_vec2();
        let size = match self.aspect.get() {
            DesktopAspect::Stretch => viewport.size(),
            DesktopAspect::Fill => texture.size_vec2() * scale.x.max(scale.y),
            _ => texture.size_vec2() * scale.x.min(scale.y),
        };
        ui.painter().with_clip_rect(viewport).image(
            texture.id(),
            egui::Rect::from_center_size(viewport.center(), size),
            egui::Rect::from_min_max(egui::Pos2::ZERO, egui::pos2(1.0, 1.0)),
            egui::Color32::WHITE,
        );
    }
}

impl Drop for Vlc {
    fn drop(&mut self) {
        #[cfg(all(windows, feature = "windows-store"))]
        if let Some(audio) = &self.tile_audio {
            unsafe {
                (self.api.event_detach)(
                    (self.api.event_manager)(self.ptr()),
                    MEDIA_PLAYER_PLAYING,
                    tile_playing,
                    std::ptr::from_ref(&audio.wake).cast_mut().cast(),
                );
            }
        }
        #[cfg(target_os = "android")]
        crate::platform::android::pip::unregister(self.ptr());
        self.stop();
        unsafe {
            (self.api.player_release)(self.ptr());
            (self.api.release)(self.instance.as_ptr());
        }
    }
}

#[cfg(target_os = "android")]
#[path = "vlc_frames.rs"]
mod frames;

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::ptr::null_mut;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, MSG, PM_REMOVE, WS_POPUP,
    };

    #[cfg(feature = "windows-store")]
    #[test]
    fn tile_audio_reapplies_the_latest_focus_after_playing_and_retries() {
        let tile = TileAudio::default();
        let mut applied = Vec::new();
        tile.volume.set(65);
        tile.needs_apply.set(true);
        tile.apply(|volume| {
            applied.push(volume);
            true
        });
        tile.volume.set(0);
        tile.needs_apply.set(true);
        tile.apply(|volume| {
            applied.push(volume);
            true
        });
        unsafe {
            tile_playing(
                std::ptr::null(),
                std::ptr::from_ref(&tile.wake).cast_mut().cast(),
            );
        }
        tile.apply(|volume| {
            applied.push(volume);
            false
        });
        tile.apply(|volume| {
            applied.push(volume);
            true
        });
        tile.apply(|_| panic!("a settled output must not be changed every frame"));
        assert_eq!(applied, [65, 0, 0, 0]);
    }

    #[cfg(feature = "windows-store")]
    #[test]
    #[ignore = "requires the packaged Windows LibVLC runtime and DirectSound output"]
    fn windows_store_tiles_control_mute_independently() {
        let settings = Settings::default();
        let left = Vlc::new_store_tile(0, &settings).unwrap();
        let right = Vlc::new_store_tile(0, &settings).unwrap();
        let mute = |tile: &Vlc| unsafe { (tile.api.get_mute)(tile.ptr()) };

        left.set_volume(0);
        right.set_volume(0);
        assert_eq!((mute(&left), mute(&right)), (1, 1));
        left.set_volume(65);
        assert_eq!((mute(&left), mute(&right)), (0, 1));
        left.set_volume(0);
        right.set_volume(65);
        assert_eq!((mute(&left), mute(&right)), (1, 0));
    }

    #[cfg(feature = "windows-store")]
    #[test]
    fn store_resume_keeps_history_until_the_media_clock_confirms_seek() {
        let now = Instant::now();
        let mut seek = StoreSeek::default();
        seek.request(120.0, now, true);
        assert_eq!(seek.poll(Some(2.0), false, now), None);
        assert!(!seek.can_save_progress());
        assert_eq!(seek.poll(Some(3.0), true, now), Some(120.0));
        assert_eq!(seek.poll(Some(3.0), true, now), None);
        assert!(!seek.can_save_progress());

        let expired = now + Duration::from_secs(10);
        assert_eq!(seek.poll(Some(8.0), true, expired), None);
        assert!(seek.pending.is_none());
        assert!(!seek.can_save_progress());

        seek.request(15.0, expired, false);
        assert_eq!(seek.poll(Some(8.0), true, expired), Some(15.0));
        assert!(!seek.can_save_progress());
        assert_eq!(seek.poll(Some(15.1), true, expired), None);
        assert!(seek.can_save_progress());
    }

    #[cfg(feature = "windows-store")]
    #[test]
    fn store_seek_waits_for_seekability_and_tracks_the_latest_target() {
        let now = Instant::now();
        let mut seek = StoreSeek::default();
        seek.request(75.0, now, true);
        assert_eq!(seek.poll(None, false, now), None);
        assert_eq!(seek.poll(Some(0.0), true, now), Some(75.0));
        seek.request(85.0, now, false);
        assert_eq!(seek.poll(Some(75.0), true, now), Some(85.0));
        assert_eq!(seek.poll(Some(75.0), true, now), None);
        assert!(!seek.can_save_progress());
        assert_eq!(seek.poll(Some(85.0), true, now), None);
        assert!(seek.can_save_progress());
    }

    #[cfg(feature = "windows-store")]
    #[test]
    fn store_vlc_options_use_language_aliases_and_text_subtitle_size() {
        let mut settings = Settings {
            audio_language: "deu".into(),
            subtitle_language: "en-US".into(),
            subtitles_enabled: true,
            ..Settings::default()
        };
        let options = store_language_options(&settings);
        assert_eq!(options[0].as_c_str(), c":audio-language=de");
        assert_eq!(options[1].as_c_str(), c":sub-language=en,any");
        settings.subtitles_enabled = false;
        assert_eq!(
            store_language_options(&settings)[1].as_c_str(),
            c":sub-language=none"
        );
        assert_eq!(
            store_subtitle_font_option(48.0).as_c_str(),
            c"--freetype-fontsize=48"
        );
        assert_eq!(
            store_subtitle_font_option(140.0).as_c_str(),
            c"--freetype-fontsize=120"
        );
    }

    /// Plays `url` in a hidden window and reports whether VLC decoded video
    /// and reached the 2 s seek target within 12 s.
    fn plays_and_seeks(url: &str, settings: &Settings) -> bool {
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        let window = unsafe {
            CreateWindowExW(
                0,
                class.as_ptr(),
                null(),
                WS_POPUP,
                0,
                0,
                640,
                360,
                null_mut(),
                null_mut(),
                null_mut(),
                null(),
            )
        };
        assert!(!window.is_null());

        let player = Vlc::new(window as isize, settings).unwrap();
        player.load_at(url, 2.0);
        player.set_volume(0);

        let deadline = Instant::now() + Duration::from_secs(12);
        let mut decoded_and_seeked = false;
        while Instant::now() < deadline {
            let mut msg: MSG = unsafe { std::mem::zeroed() };
            while unsafe { PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) } != 0 {
                unsafe { DispatchMessageW(&msg) };
            }
            player.position();
            if player.duration() > 2.0
                && player.width() > 0
                && unsafe { (player.api.get_time)(player.ptr()) } >= 2_000
            {
                decoded_and_seeked = true;
                break;
            }
            if player.error() {
                break;
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        drop(player);
        unsafe { DestroyWindow(window) };
        decoded_and_seeked
    }

    #[test]
    #[ignore = "requires the packaged Windows LibVLC runtime beside the test binary"]
    fn windows_vlc_plays_and_seeks() {
        let clip =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("ios/Resources/Playback.mp4");
        let url = reqwest::Url::from_file_path(clip).unwrap();
        assert!(plays_and_seeks(url.as_str(), &Settings::default()));
    }

    /// `DADO_VLC_TLS_URL` points at the clip on an HTTPS server with a
    /// self-signed certificate. Like mpv, VLC plays it unless certificate
    /// checks are switched on in the settings.
    #[test]
    #[ignore = "requires the packaged Windows LibVLC runtime and DADO_VLC_TLS_URL"]
    fn windows_vlc_follows_the_certificate_setting() {
        let url = std::env::var("DADO_VLC_TLS_URL").expect("DADO_VLC_TLS_URL");
        let mut settings = Settings::default();
        assert!(!settings.tls_verify);
        // Strict first: VLC remembers an accepted certificate for the rest of
        // the process.
        settings.tls_verify = true;
        assert!(
            !plays_and_seeks(&url, &settings),
            "certificate check ignored"
        );
        settings.tls_verify = false;
        assert!(
            plays_and_seeks(&url, &settings),
            "self-signed server refused"
        );
    }
}
