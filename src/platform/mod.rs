//! Plattform-Abstraktion für dado-player.
//!
//! Bündelt alles, was sich zwischen Desktop (Windows), Android und iOS
//! unterscheidet: die Video-Ausgabefläche, die Engine-Auswahl und kleine
//! System-Helfer. Die Zielplattform wählt per `cfg` den passenden Adapter.

use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(any(windows, target_os = "android", target_os = "ios"))]
pub(crate) mod multiview;

/// A login text field currently owns the keyboard.
///
/// Set once per frame by `ui::mobile::login` from the real `TextEdit`
/// responses, so `App` can tell "the user is typing" apart from "the user is
/// navigating with a D-pad". `ctx.wants_keyboard_input()` is not precise
/// enough here: it is true for *any* focused widget, including the focused
/// "Abbrechen" button in the delete dialog.
static TEXT_FOCUS: AtomicBool = AtomicBool::new(false);

pub fn set_text_focus(v: bool) {
    TEXT_FOCUS.store(v, Ordering::Relaxed);
}

pub fn text_focus() -> bool {
    TEXT_FOCUS.load(Ordering::Relaxed)
}

pub fn open_url(ctx: &egui::Context, url: &str) {
    #[cfg(target_os = "android")]
    {
        if android::jni_bridge::open_url(url) {
            return;
        }
    }
    ctx.open_url(egui::OpenUrl::new_tab(url));
}

/// Open a validated trailer only on user activation. egui's OpenUrl does not
/// report launch failures, so use the system result where it is available.
pub(crate) fn open_trailer(_ctx: &egui::Context, url: &str) -> bool {
    #[cfg(target_os = "android")]
    return android::jni_bridge::open_url(url);
    #[cfg(windows)]
    {
        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(
                window: isize,
                operation: *const u16,
                file: *const u16,
                args: *const u16,
                directory: *const u16,
                show: i32,
            ) -> isize;
        }
        let wide: Vec<u16> = url.encode_utf16().chain([0]).collect();
        let null = std::ptr::null();
        // SAFETY: NUL-terminated UTF-16 lives through the call. Null uses
        // the default handler, with neither arguments nor working directory.
        unsafe { ShellExecuteW(0, null, wide.as_ptr(), null, null, 1) > 32 }
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        open_url(_ctx, url);
        true
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn copy_device_address(address: &str) -> bool {
    #[cfg(target_os = "android")]
    return android::jni_bridge::copy_device_address(address).is_ok();
    #[cfg(target_os = "ios")]
    return ios::bridge::copy_device_address(address);
}

#[cfg(target_os = "android")]
pub mod android;
#[cfg(any(test, target_os = "android"))]
pub(crate) mod android_input;
// `ios-check` compiles the iOS module on a non-iOS host purely for type
// checking; it is not wired into the platform facade in that case (see the
// `pub use` block below).
#[cfg(any(target_os = "ios", feature = "ios-check"))]
pub mod ios;
#[cfg(any(target_os = "android", target_os = "windows"))]
pub(crate) mod vlc;
#[cfg(target_os = "windows")]
pub mod windows;

// System-Fassade (theme/cursor/DPI/Rect) – re-exportiert pro Ziel aus dem
// passenden OS-Modul, damit `app.rs` plattformneutral greifen kann.
pub mod sys;

// Plattformneutrale Einstiegspunkte – delegieren je nach Ziel an das
// passende OS-Modul, damit `app.rs` keinen `cfg`-Code enthalten muss.
#[cfg(target_os = "android")]
pub use android::acquire_surface;
#[cfg(target_os = "ios")]
pub use ios::acquire_surface;
#[cfg(target_os = "windows")]
pub use windows::acquire_surface;

/// Plattform-neutrale Beschreibung der nativen Video-Ausgabefläche.
///
/// Pro Zielplattform existiert nur die jeweils passende Variante (die anderen
/// sind per `cfg` auskommentiert, damit sie off-target nicht kompilieren).
pub enum VideoSurface {
    #[cfg(target_os = "windows")]
    Hwnd(isize),
    #[cfg(target_os = "android")]
    ANativeWindow(*mut std::ffi::c_void),
    #[cfg(target_os = "ios")]
    UIView(*mut std::ffi::c_void),
}

/// System insets in physical pixels.
#[derive(Clone, Copy, Default)]
pub struct Insets {
    pub top: f32,
    pub bottom: f32,
    pub left: f32,
    pub right: f32,
    /// Soft-keyboard height (already contained in `bottom`).
    pub ime: f32,
}

/// Hand the soft keyboard the text that is already in the focused field.
/// No-op on desktop, where the IME is driven by winit.
pub fn seed_ime(_text: &str) {
    #[cfg(target_os = "android")]
    {
        android::insets::seed(_text);
    }
}

/// Tell Android which keyboard to raise for the field that just gained focus.
/// `input_type` is an `android.text.InputType` bitmask. No-op on desktop.
pub fn set_input_type(_input_type: i32) {
    #[cfg(target_os = "android")]
    {
        android::insets::set_input_type(_input_type);
    }
}

/// Status bar, gesture bar, cutout and keyboard insets. Android and iOS report
/// real values; the desktop window has no system chrome.
pub fn insets() -> Insets {
    #[cfg(target_os = "android")]
    {
        android::insets::current()
    }
    #[cfg(target_os = "ios")]
    {
        ios::insets()
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        Insets::default()
    }
}

/// A key from a TV remote / D-pad / hardware navigation cluster.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RemoteKey {
    #[cfg(target_os = "android")]
    Device(i32),
    Up,
    Down,
    Left,
    Right,
    Ok,
    Back,
    PlayPause,
    Recall,
    Red,
    Green,
    Yellow,
    Blue,
}

/// Is this a television device?
///
/// On Android the answer comes from `UiModeManager.getCurrentModeType()`, which
/// Java pushes into the JNI bridge from `GameActivity.onCreate` — Rust cannot
/// reach that service on its own. On desktop `IPTV_TV_DEVICE` is the QA hook;
/// the user-facing override lives in `Settings::tv_mode`.
pub fn tv_device() -> bool {
    #[cfg(target_os = "android")]
    {
        android::jni_bridge::tv_device()
    }
    #[cfg(not(target_os = "android"))]
    {
        std::env::var("IPTV_TV_DEVICE").is_ok()
    }
}

pub fn has_touchscreen() -> bool {
    #[cfg(target_os = "android")]
    {
        android::jni_bridge::has_touchscreen()
    }
    #[cfg(not(target_os = "android"))]
    {
        true
    }
}

pub fn tv_scaled() -> bool {
    #[cfg(target_os = "android")]
    {
        android::jni_bridge::tv_scaled()
    }
    #[cfg(not(target_os = "android"))]
    {
        false
    }
}

#[cfg(target_os = "android")]
pub(crate) fn set_tv_scaled(v: bool) {
    android::jni_bridge::set_tv_scaled(v);
}

/// Computes the egui `zoom_factor` for Android displays so projectors and TV
/// boxes without a real touchscreen — or displays whose unzoomed logical short
/// side exceeds 820 dp — render at roughly 960×540 logical points while phones
/// and regular tablets stay at `1.0`.
#[cfg(any(target_os = "android", test))]
pub(crate) fn android_display_zoom(
    unzoomed_w_dp: f32,
    unzoomed_h_dp: f32,
    native_ppp: f32,
    has_touchscreen: bool,
) -> f32 {
    if !unzoomed_w_dp.is_finite()
        || !unzoomed_h_dp.is_finite()
        || !native_ppp.is_finite()
        || unzoomed_w_dp <= 0.0
        || unzoomed_h_dp <= 0.0
        || native_ppp <= 0.0
    {
        return 1.0;
    }
    let short_dp = unzoomed_w_dp.min(unzoomed_h_dp);
    let long_dp = unzoomed_w_dp.max(unzoomed_h_dp);
    if has_touchscreen && short_dp <= 820.0 {
        return 1.0;
    }
    let phys_long = long_dp * native_ppp;
    let phys_short = short_dp * native_ppp;
    let target_ppp = (phys_long / 960.0).min(phys_short / 540.0).max(native_ppp);
    (target_ppp / native_ppp).clamp(1.0, 4.0)
}

#[cfg(test)]
#[test]
fn android_display_zoom_scales_projectors_without_changing_phones_or_tablets() {
    let approx = |a: f32, b: f32| (a - b).abs() < 0.01;
    // Phone 2400x1080 @ 420 dpi (native_ppp=2.625, touch=true) -> unchanged.
    assert!(approx(android_display_zoom(914.3, 411.4, 2.625, true), 1.0));
    // Tablet 2560x1600 @ 320 dpi (native_ppp=2.0, touch=true) -> unchanged.
    assert!(approx(android_display_zoom(1280.0, 800.0, 2.0, true), 1.0));
    // 1080p projector @ 160 dpi (without touch OR with touch) -> zoom 2.0 (~960x540).
    assert!(approx(
        android_display_zoom(1920.0, 1080.0, 1.0, false),
        2.0
    ));
    assert!(approx(android_display_zoom(1920.0, 1080.0, 1.0, true), 2.0));
    // 720p projector @ 160 dpi (no touch) -> zoom 1.333 (~960x540).
    assert!(approx(
        android_display_zoom(1280.0, 720.0, 1.0, false),
        1280.0 / 960.0
    ));
    // 1080p TV @ 320 dpi (no touch) -> zoom 1.0 (no double scaling).
    assert!(approx(android_display_zoom(960.0, 540.0, 2.0, false), 1.0));
    // 720p tablet with touch -> unchanged.
    assert!(approx(android_display_zoom(1280.0, 720.0, 1.0, true), 1.0));
    // 1080p tvdpi (213 dpi, no touch) -> reaches 960x540.
    let tvdpi = 213.0 / 160.0;
    let z = android_display_zoom(1920.0 / tvdpi, 1080.0 / tvdpi, tvdpi, false);
    assert!(approx(tvdpi * z, 2.0));
}

/// Drain all remote keys queued since the last frame. Always empty on desktop.
pub fn drain_remote_keys() -> Vec<RemoteKey> {
    #[cfg(target_os = "android")]
    {
        android::jni_bridge::drain_keys()
    }
    #[cfg(not(target_os = "android"))]
    {
        Vec::new()
    }
}
