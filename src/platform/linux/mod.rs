//! Linux platform adapter (x86_64, Ubuntu 22.04+ / Debian 12).
//!
//! Video embedding via libmpv `wid` requires an X11 window ID (native X11 or
//! XWayland). Pure Wayland surfaces do not expose an integer `wid` to libmpv,
//! so `entry.rs` defaults to the X11/XWayland backend unless the user
//! explicitly sets `DADO_ALLOW_WAYLAND=1`.

pub mod entry;
pub mod video_surface;

use eframe::Frame;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};

/// Return the X11 window ID (Xlib or XCB) for libmpv `wid` embedding.
/// Returns `None` on pure Wayland surfaces.
pub fn acquire_surface(frame: &mut Frame) -> Option<isize> {
    if let Ok(wh) = frame.window_handle() {
        return match wh.as_raw() {
            RawWindowHandle::Xlib(w) if w.window != 0 => Some(w.window as isize),
            RawWindowHandle::Xcb(w) => Some(w.window.get() as isize),
            _ => None,
        };
    }
    None
}
