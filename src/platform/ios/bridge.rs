//! iOS bridge: the C ABI declared in `ios/Sources/DadoHost/include/DadoBridge.h`.
//!
//! Two directions, and the naming encodes which:
//!
//! * `dado_app_*` — defined **here**, called by Swift.
//! * `dado_host_*` — declared **here**, implemented in Swift.
//!
//! Nothing in this file may assume the host has finished launching: UIKit can
//! call into us before the first frame, and Rust can call into the host before
//! the video view exists. Every entry point therefore degrades to a safe
//! default instead of unwrapping.

use std::ffi::{c_char, CStr};
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::{Mutex, OnceLock};

/// Environment pushed from UIKit. Points, not pixels.
#[derive(Clone, Copy)]
pub struct IosEnv {
    pub top: f64,
    pub bottom: f64,
    pub left: f64,
    pub right: f64,
    /// Keyboard overlap, already contained in `bottom`.
    pub ime: f64,
    pub dark: bool,
    pub scale: f64,
    /// Root view bounds in points. Used for aspect-ratio math only.
    pub width: f64,
    pub height: f64,
}

impl IosEnv {
    const fn new() -> Self {
        // A sensible pre-layout default: dark, 1x, no insets. UIKit corrects
        // this on the first `viewDidLayoutSubviews`; until then the UI must not
        // be laid out as if the whole screen were safe area on a notched phone,
        // but it also must not panic.
        IosEnv {
            top: 0.0,
            bottom: 0.0,
            left: 0.0,
            right: 0.0,
            ime: 0.0,
            dark: true,
            scale: 1.0,
            width: 0.0,
            height: 0.0,
        }
    }
}

static ENV: Mutex<IosEnv> = Mutex::new(IosEnv::new());

/// Returns the native player alert as UTF-8 JSON in the host's buffer.
#[no_mangle]
pub unsafe extern "C" fn dado_app_playback_error(
    code: i32,
    output: *mut u8,
    capacity: usize,
) -> usize {
    let language = crate::store::load_settings().language;
    let hint = match code {
        -1001 => language.text(
            "Der Stream hat zu lange zum Laden gebraucht.",
            "The stream took too long to load.",
        ),
        -1200 | -1202 | -1203 => language.text(
            "Der Anbieter meldet ein ungültiges HTTPS-Zertifikat.",
            "The provider reported an invalid HTTPS certificate.",
        ),
        _ => language.text(
            "Der Stream konnte nicht geladen werden. Prüfe HLS-Format und Anbieteradresse.",
            "The stream could not load. Check the HLS format and provider address.",
        ),
    };
    let message = language
        .text("{hint} Fehler {code}.", "{hint} Error {code}.")
        .replace("{code}", &code.to_string())
        .replace("{hint}", hint);
    let title = language.text("Wiedergabe fehlgeschlagen", "Playback failed");
    let back = language.text("Zurück", "Back");
    let Ok(data) = serde_json::to_vec(&(title, message, back)) else {
        return 0;
    };
    if !output.is_null() && data.len() <= capacity {
        // Swift supplies a writable, non-overlapping buffer of this capacity.
        unsafe { std::ptr::copy_nonoverlapping(data.as_ptr(), output, data.len()) };
    }
    data.len()
}

/// Latest environment snapshot. Cheap enough to call per frame.
pub fn env() -> IosEnv {
    *ENV.lock().unwrap_or_else(|e| e.into_inner())
}

/// Has UIKit reported a real layout yet? Used to distinguish "no insets because
/// there are none" from "no insets because we have not been told".
static LAYOUT_SEEN: AtomicBool = AtomicBool::new(false);

pub fn layout_seen() -> bool {
    LAYOUT_SEEN.load(Ordering::Relaxed)
}

// ---------------------------------------------------------------- host API ---

extern "C" {
    #[cfg(target_os = "ios")]
    fn dado_host_scan_sync_qr();
    #[cfg(target_os = "ios")]
    fn dado_host_open_trailer(id: *const c_char);
    fn dado_host_motion_active(active: i32);
    fn dado_host_copy_device_address(address: *const c_char);
    fn dado_host_options(json: *const c_char);
    fn dado_host_aspect(mode: i32);
    fn dado_host_native_player(enabled: i32);
    fn dado_host_tracks(buffer: *mut c_char, capacity: i32) -> i32;
    fn dado_host_current_track(kind: i32) -> i64;
    fn dado_host_select_track(kind: i32, id: i64);
    fn dado_host_attach();
    fn dado_host_video_frame(x: f64, y: f64, w: f64, h: f64);
    fn dado_host_video_visible(visible: i32);
    fn dado_host_fullscreen_video(visible: i32);
    fn dado_host_load(url: *const c_char, target: i32);
    fn dado_host_is_loading() -> i32;
    fn dado_host_error_code() -> i32;
    fn dado_host_stop();
    fn dado_host_pause(paused: i32);
    fn dado_host_seek(secs: f64);
    fn dado_host_volume(vol: i32);
    fn dado_host_brightness(requested: f32) -> f32;
    fn dado_host_speed(speed: f32);
    fn dado_host_position() -> f64;
    fn dado_host_duration() -> f64;
    fn dado_host_cache_time() -> f64;
    fn dado_host_paused() -> i32;
    fn dado_host_eof() -> i32;
    fn dado_host_width() -> i64;
    fn dado_host_height() -> i64;
    fn dado_host_fps() -> f64;
}

#[cfg(target_os = "ios")]
pub(crate) fn scan_sync_qr() {
    unsafe { dado_host_scan_sync_qr() };
}

#[cfg(target_os = "ios")]
pub(crate) fn open_trailer(id: &str) -> bool {
    let Ok(id) = std::ffi::CString::new(id) else {
        return false;
    };
    unsafe { dado_host_open_trailer(id.as_ptr()) };
    true
}

#[cfg(target_os = "ios")]
#[no_mangle]
pub extern "C" fn dado_app_trailer_failed() {
    crate::trailer::host_failed();
    if let Some(ctx) = PLAYBACK_CONTEXT.get() {
        ctx.request_repaint();
    }
}

#[cfg(target_os = "ios")]
#[no_mangle]
pub unsafe extern "C" fn dado_app_sync_scan(value: *const c_char) {
    if value.is_null() {
        return;
    }
    let value = unsafe { std::ffi::CStr::from_ptr(value) };
    if let Ok(text) = value.to_str() {
        crate::device_sync::receive_scan(text.to_owned());
        if let Some(ctx) = PLAYBACK_CONTEXT.get() {
            ctx.request_repaint();
        }
    }
}

/// Create the host video view. Safe to call repeatedly, including every frame —
/// the host returns immediately once the view exists.
///
/// There is deliberately no shadow state on this side. An earlier version cached
/// the last frame rect to avoid redundant calls, which broke as soon as the host
/// created its view *late* (it retries until UIKit has a window): the cache said
/// "already sent" while the fresh view sat at full-screen size. Deduplication
/// lives in `VideoHost.setFrame`/`setVisible` instead, where the real view's
/// current state is known. One C call per frame is a direct jump, not worth
/// caching incorrectly.
pub fn attach() {
    unsafe { dado_host_attach() }
}

pub fn copy_device_address(address: &str) -> bool {
    let Ok(address) = std::ffi::CString::new(address) else {
        return false;
    };
    unsafe { dado_host_copy_device_address(address.as_ptr()) };
    true
}

pub fn native_player(enabled: bool) {
    unsafe { dado_host_native_player(enabled as i32) }
}

pub fn set_aspect(aspect: crate::types::DesktopAspect) {
    use crate::types::DesktopAspect;
    let mode = match aspect {
        DesktopAspect::Auto | DesktopAspect::Fit => 0,
        DesktopAspect::Fill => 1,
        DesktopAspect::Stretch => 2,
    };
    unsafe { dado_host_aspect(mode) };
}

pub fn configure(settings: &crate::types::Settings) {
    let value = serde_json::json!({"buffer":settings.cache_secs.clamp(5,600),"timeout":settings.network_timeout_s.clamp(5,120),"subtitleSize":settings.sub_size.clamp(20.0,120.0),"userAgent":settings.user_agent,"engine":settings.ios_playback_engine});
    if let Ok(json) = std::ffi::CString::new(value.to_string()) {
        unsafe { dado_host_options(json.as_ptr()) };
    }
}

pub fn tracks() -> Option<String> {
    let capacity = unsafe { dado_host_tracks(std::ptr::null_mut(), 0) };
    if !(1..=262144).contains(&capacity) {
        return None;
    }
    let mut buffer = vec![0u8; capacity as usize];
    let written = unsafe { dado_host_tracks(buffer.as_mut_ptr().cast(), capacity) };
    if written < 1 || written > capacity {
        return None;
    }
    buffer.truncate(written as usize - 1);
    String::from_utf8(buffer).ok()
}
pub fn current_track(kind: i32) -> i64 {
    unsafe { dado_host_current_track(kind) }
}
pub fn select_track(kind: i32, id: i64) {
    unsafe { dado_host_select_track(kind, id) }
}

/// Place the video view. Quantisation to half a point keeps sub-pixel jitter out
/// of UIKit; the host drops frames that are already current.
pub fn video_frame(x: f32, y: f32, w: f32, h: f32) {
    unsafe { dado_host_video_frame(x as f64, y as f64, w as f64, h as f64) }
}

pub fn video_visible(visible: bool) {
    unsafe { dado_host_video_visible(visible as i32) }
}

pub fn fullscreen_video(visible: bool) {
    unsafe { dado_host_fullscreen_video(visible as i32) }
}

#[repr(i32)]
pub enum PlaybackTarget {
    OnDemand = 0,
    Preview = 1,
    Live = 2,
}

pub fn load(url: &str, target: PlaybackTarget) {
    // A `CString` would fail on interior NULs; provider URLs are percent-encoded
    // so this is defensive, not expected. Refusing to load is better than
    // truncating the URL silently.
    let Ok(c) = std::ffi::CString::new(url) else {
        eprintln!("dado: refusing to load a URL containing a NUL byte");
        return;
    };
    unsafe { dado_host_load(c.as_ptr(), target as i32) }
}

pub fn is_loading() -> bool {
    unsafe { dado_host_is_loading() != 0 }
}

pub fn playback_error(language: crate::types::AppLanguage, preview: bool) -> Option<String> {
    let code = unsafe { dado_host_error_code() };
    let message = match (code, preview) {
        (0, _) => return None,
        (-1001, true) => language.text(
            "Der Sender hat zu lange zum Laden gebraucht.",
            "The channel took too long to load.",
        ),
        (_, true) => language.text(
            "Die Sendervorschau konnte nicht geladen werden.",
            "The channel preview could not be loaded.",
        ),
        (-1001, false) => language.text(
            "Der Stream hat zu lange zum Laden gebraucht.",
            "The stream took too long to load.",
        ),
        _ => language.text(
            "Wiedergabe fehlgeschlagen. Streamformat und Verbindung prüfen.",
            "Playback failed. Check the stream format and connection.",
        ),
    };
    Some(if code == -1001 || preview {
        message.to_owned()
    } else {
        format!("{message} ({code})")
    })
}

pub fn stop() {
    unsafe { dado_host_stop() }
}

pub fn set_pause(paused: bool) {
    unsafe { dado_host_pause(paused as i32) }
}

pub fn seek(secs: f64) {
    unsafe { dado_host_seek(secs.max(0.0)) }
}

pub fn set_volume(vol: i64) {
    unsafe { dado_host_volume(vol.clamp(0, 100) as i32) }
}

pub fn player_brightness(requested: f32) -> Option<f32> {
    Some(unsafe { dado_host_brightness(requested) })
}

pub fn set_speed(speed: f32) {
    unsafe { dado_host_speed(speed) }
}

pub fn position() -> f64 {
    unsafe { dado_host_position() }
}

pub fn duration() -> f64 {
    unsafe { dado_host_duration() }
}

pub fn cache_time() -> f64 {
    unsafe { dado_host_cache_time() }
}

pub fn paused() -> bool {
    unsafe { dado_host_paused() != 0 }
}

pub fn eof() -> bool {
    unsafe { dado_host_eof() != 0 }
}

pub fn video_size() -> (i64, i64) {
    unsafe { (dado_host_width(), dado_host_height()) }
}

pub fn fps() -> f64 {
    unsafe { dado_host_fps() }
}

// ------------------------------------------------------------- rust exports ---

/// Absolute path of the writable app directory. Called by Swift before
/// `dado_app_start`.
///
/// `directories` resolves `config_dir()` from `HOME`/`XDG_CONFIG_HOME` on Unix,
/// and returns `None` on iOS because there is no `$HOME`. Pointing those at the
/// sandbox before anything reads a path is the same trick the Android port uses
/// (`jni_bridge::apply_storage_env`) and keeps `store.rs` platform-neutral.
///
/// The pointer lint is allowed deliberately: this is a C entry point, so the
/// signature cannot be `unsafe` in a way that means anything to the caller, and
/// the host passes a NUL-terminated string it owns for the duration of the call.
#[allow(clippy::not_unsafe_ptr_arg_deref)]
#[no_mangle]
pub extern "C" fn dado_app_set_storage_dir(path: *const c_char) {
    if path.is_null() {
        return;
    }
    let Ok(s) = unsafe { CStr::from_ptr(path) }.to_str() else {
        eprintln!("dado: storage dir was not valid UTF-8");
        return;
    };
    if s.is_empty() {
        return;
    }
    // Edition 2021: `set_var` is safe (it only became `unsafe` in 2024).
    std::env::set_var("HOME", s);
    std::env::set_var("XDG_CONFIG_HOME", s);
    // Belt and braces: `ProjectDirs::from("com", "Tarik", "Dado-Player")` appends
    // its own bundle-ish subpath under the config root, which is exactly what we
    // want inside the sandbox.
}

/// Push safe-area insets, appearance and scale from UIKit.
#[no_mangle]
pub extern "C" fn dado_app_set_env(
    top: f64,
    bottom: f64,
    left: f64,
    right: f64,
    ime: f64,
    dark: i32,
    scale: f64,
    width: f64,
    height: f64,
) {
    let mut env = ENV.lock().unwrap_or_else(|e| e.into_inner());
    env.top = top.max(0.0);
    env.bottom = bottom.max(0.0);
    env.left = left.max(0.0);
    env.right = right.max(0.0);
    env.ime = ime.max(0.0);
    env.dark = dark != 0;
    // A zero or absurd scale would divide-by-zero every geometry calculation
    // downstream. UIKit always reports 1..3; clamp to that and fall back to 1.
    env.scale = if scale.is_finite() && (0.5..=4.0).contains(&scale) {
        scale
    } else {
        1.0
    };
    env.width = if width.is_finite() && width > 0.0 {
        width
    } else {
        0.0
    };
    env.height = if height.is_finite() && height > 0.0 {
        height
    } else {
        0.0
    };
    drop(env);
    LAYOUT_SEEN.store(true, Ordering::Relaxed);
}

/// Report whether the UI currently owns the keyboard.
///
/// Forwards to the shared flag in `platform::mod` rather than keeping a second
/// copy: the login screen sets that one, and a private duplicate here would read
/// `false` forever.
pub fn set_text_focus(v: bool) {
    crate::platform::set_text_focus(v);
}

pub fn text_focus() -> bool {
    crate::platform::text_focus()
}

/// Current software-keyboard overlap in points, 0 when hidden.
pub fn ime_inset() -> f64 {
    env().ime
}

#[cfg(target_os = "ios")]
mod native_fields {
    use std::collections::HashMap;
    use std::ffi::{c_char, CStr, CString};
    use std::sync::Mutex;
    use std::sync::{LazyLock, OnceLock};
    static VALUES: LazyLock<Mutex<HashMap<u64, String>>> = LazyLock::new(Default::default);
    static FINISHED: Mutex<Option<(u64, bool)>> = Mutex::new(None);
    static CTX: OnceLock<egui::Context> = OnceLock::new();
    extern "C" {
        fn dado_host_edit(
            id: u64,
            title: *const c_char,
            value: *const c_char,
            kind: i32,
            x: f64,
            y: f64,
            w: f64,
            h: f64,
            mode: i32,
            dark: i32,
        );
    }
    pub fn edit(ui: &egui::Ui, resp: &egui::Response, title: &str, value: &str, kind: i32) {
        CTX.get_or_init(|| ui.ctx().clone());
        let id = resp.id.value();
        let order_key = egui::Id::new("inline-order");
        let frame = ui.ctx().frame_nr();
        ui.ctx().data_mut(|d| {
            let order = d.get_temp_mut_or_default::<(u64, Vec<egui::Id>)>(order_key);
            if order.0 != frame {
                order.0 = frame;
                order.1.clear();
            }
            order.1.push(resp.id);
        });
        let finished = {
            let mut pending = FINISHED.lock().unwrap();
            if pending.as_ref().is_some_and(|(key, _)| *key == id) {
                pending.take()
            } else {
                None
            }
        };
        if let Some((_, next)) = finished {
            if next {
                let previous = ui
                    .ctx()
                    .data(|d| d.get_temp::<Vec<egui::Id>>(egui::Id::new("inline-last")))
                    .unwrap_or_default();
                if let Some(following) = previous.iter().skip_while(|x| **x != resp.id).nth(1) {
                    ui.memory_mut(|m| m.request_focus(*following));
                } else {
                    resp.surrender_focus();
                }
            } else {
                resp.surrender_focus();
            }
            return;
        }
        let visible = resp.rect.intersect(ui.clip_rect());
        // A keyboard animation can clip the field for a frame before Rust
        // scrolls it into view. Keep its native responder alive offscreen.
        let r = if visible.is_positive() && visible.height() >= 22.0 {
            visible
        } else {
            egui::Rect::from_min_size(
                egui::pos2(resp.rect.left(), -resp.rect.height()),
                resp.rect.size(),
            )
        };
        let mode = if !resp.has_focus() {
            -1
        } else if resp.clicked() || resp.gained_focus() {
            1
        } else {
            0
        };
        if resp.has_focus() {
            let frame = ui.ctx().frame_nr();
            ui.ctx()
                .data_mut(|d| d.insert_temp(egui::Id::new("inline-frame"), frame));
        }
        if let (Ok(t), Ok(v)) = (CString::new(title), CString::new(value)) {
            unsafe {
                dado_host_edit(
                    id,
                    t.as_ptr(),
                    v.as_ptr(),
                    kind,
                    r.left() as f64,
                    r.top() as f64,
                    r.width() as f64,
                    r.height() as f64,
                    mode,
                    ui.visuals().dark_mode as i32,
                )
            }
        }
    }
    pub fn end_frame(ctx: &egui::Context) {
        let moving = ctx.requested_repaint_last_frame()
            || ctx.input(|i| {
                i.pointer.any_down()
                    || i.smooth_scroll_delta.length_sq() > 0.01
                    || !i.events.is_empty()
            });
        unsafe {
            super::dado_host_motion_active(i32::from(moving));
        }

        let frame = ctx.frame_nr();
        ctx.data_mut(|d| {
            if let Some((seen, order)) =
                d.get_temp::<(u64, Vec<egui::Id>)>(egui::Id::new("inline-order"))
            {
                if seen == frame {
                    d.insert_temp(egui::Id::new("inline-last"), order);
                }
            }
        });
        if ctx.data(|d| d.get_temp::<u64>(egui::Id::new("inline-frame"))) != Some(frame) {
            unsafe {
                dado_host_edit(0, c"".as_ptr(), c"".as_ptr(), 0, 0., 0., 0., 0., -1, 0);
            }
        }
    }
    #[no_mangle]
    pub unsafe extern "C" fn dado_app_edited(id: u64, value: *const c_char) {
        if !value.is_null() {
            VALUES
                .lock()
                .unwrap()
                .insert(id, CStr::from_ptr(value).to_string_lossy().into_owned());
        }
        if let Some(ctx) = CTX.get() {
            ctx.request_repaint();
        }
    }
    #[no_mangle]
    pub extern "C" fn dado_app_edit_finished(id: u64, next: i32) {
        *FINISHED.lock().unwrap() = Some((id, next != 0));
        if let Some(ctx) = CTX.get() {
            ctx.request_repaint();
        }
    }
    pub fn edited(id: u64) -> Option<String> {
        VALUES.lock().unwrap().remove(&id)
    }
}
#[cfg(target_os = "ios")]
pub use native_fields::{edit, edited, end_frame};

static PLAYER_CLOSED: AtomicBool = AtomicBool::new(false);
static PLAYER_GESTURE_CANCELLED: AtomicBool = AtomicBool::new(false);
static LIVE_CHANNEL_STEP: AtomicI32 = AtomicI32::new(0);
static PLAYBACK_CONTEXT: OnceLock<egui::Context> = OnceLock::new();

pub fn register_playback_context(ctx: &egui::Context) {
    let _ = PLAYBACK_CONTEXT.get_or_init(|| ctx.clone());
}

#[no_mangle]
pub extern "C" fn dado_app_player_closed() {
    PLAYER_CLOSED.store(true, Ordering::Relaxed);
    if let Some(ctx) = PLAYBACK_CONTEXT.get() {
        ctx.request_repaint();
    }
}
pub fn take_player_closed() -> bool {
    PLAYER_CLOSED.swap(false, Ordering::Relaxed)
}

#[no_mangle]
pub extern "C" fn dado_app_cancel_player_gesture() {
    // VideoView.lostForeground is called even if egui gets no further frame.
    crate::store::flush_progress_async();
    PLAYER_GESTURE_CANCELLED.store(true, Ordering::Relaxed);
}

pub fn take_player_gesture_cancelled() -> bool {
    PLAYER_GESTURE_CANCELLED.swap(false, Ordering::Relaxed)
}

#[no_mangle]
pub extern "C" fn dado_app_step_live_channel(delta: i32) {
    LIVE_CHANNEL_STEP.fetch_add(delta.signum(), Ordering::Relaxed);
    if let Some(ctx) = PLAYBACK_CONTEXT.get() {
        ctx.request_repaint();
    }
}

pub fn take_live_channel_step() -> i32 {
    LIVE_CHANNEL_STEP.swap(0, Ordering::Relaxed)
}

#[cfg(target_os = "ios")]
pub(crate) fn episode_frame(
    url: &str,
    _settings: &crate::types::Settings,
    cancel: &std::sync::atomic::AtomicBool,
) -> Option<egui::ColorImage> {
    unsafe extern "C" {
        fn dado_host_episode_frame(
            source: *const std::ffi::c_char,
            bytes: *mut u8,
            width: i32,
            height: i32,
            moments: *const f64,
            count: i32,
        ) -> i32;
    }
    let moments = crate::release_info::EPISODE_PREVIEW_SECONDS;
    let source = std::ffi::CString::new(url).ok()?;
    let size = [320, 180];
    let mut bytes = vec![0; size[0] * size[1] * 4];
    if cancel.load(std::sync::atomic::Ordering::Relaxed)
        || unsafe {
            dado_host_episode_frame(
                source.as_ptr(),
                bytes.as_mut_ptr(),
                size[0] as i32,
                size[1] as i32,
                moments.as_ptr(),
                moments.len() as i32,
            )
        } != 1
    {
        return None;
    }
    let pixels = bytes
        .chunks_exact(4)
        .map(|pixel| egui::Color32::from_rgb(pixel[0], pixel[1], pixel[2]))
        .collect();
    Some(egui::ColorImage { size, pixels })
}
