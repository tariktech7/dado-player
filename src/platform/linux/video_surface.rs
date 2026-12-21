//! X11 child window used to embed libmpv via `wid` on Linux (X11 / XWayland).
//!
//! Loads `libX11.so.6` at runtime through `libloading`, so no extra link-time
//! dependency is introduced. Each surface owns a lightweight child window
//! parented to the eframe host window and cleans it up on `Drop`.

use libloading::Library;
use std::ffi::{c_int, c_uint, c_ulong, c_void};
use std::ptr;
use std::sync::Mutex;

type XOpenDisplay = unsafe extern "C" fn(*const std::ffi::c_char) -> *mut c_void;
type XCloseDisplay = unsafe extern "C" fn(*mut c_void) -> c_int;
type XCreateSimpleWindow = unsafe extern "C" fn(
    *mut c_void,
    c_ulong,
    c_int,
    c_int,
    c_uint,
    c_uint,
    c_uint,
    c_ulong,
    c_ulong,
) -> c_ulong;
type XMapWindow = unsafe extern "C" fn(*mut c_void, c_ulong) -> c_int;
type XUnmapWindow = unsafe extern "C" fn(*mut c_void, c_ulong) -> c_int;
type XMoveResizeWindow =
    unsafe extern "C" fn(*mut c_void, c_ulong, c_int, c_int, c_uint, c_uint) -> c_int;
type XDestroyWindow = unsafe extern "C" fn(*mut c_void, c_ulong) -> c_int;
type XFlush = unsafe extern "C" fn(*mut c_void) -> c_int;

struct X11 {
    _lib: Library,
    display: *mut c_void,
    window: c_ulong,
    close_display: XCloseDisplay,
    map_window: XMapWindow,
    unmap_window: XUnmapWindow,
    move_resize: XMoveResizeWindow,
    destroy_window: XDestroyWindow,
    flush: XFlush,
}

unsafe impl Send for X11 {}

pub struct VideoSurface {
    window: c_ulong,
    state: Mutex<X11>,
}

impl VideoSurface {
    pub fn create(parent: *mut c_void) -> Option<Self> {
        let parent_win = parent as usize as c_ulong;
        if parent_win == 0 {
            return None;
        }
        unsafe {
            let lib = Library::new("libX11.so.6")
                .or_else(|_| Library::new("libX11.so"))
                .ok()?;
            let open_display: XOpenDisplay = *lib.get(b"XOpenDisplay\0").ok()?;
            let close_display: XCloseDisplay = *lib.get(b"XCloseDisplay\0").ok()?;
            let create_window: XCreateSimpleWindow = *lib.get(b"XCreateSimpleWindow\0").ok()?;
            let map_window: XMapWindow = *lib.get(b"XMapWindow\0").ok()?;
            let unmap_window: XUnmapWindow = *lib.get(b"XUnmapWindow\0").ok()?;
            let move_resize: XMoveResizeWindow = *lib.get(b"XMoveResizeWindow\0").ok()?;
            let destroy_window: XDestroyWindow = *lib.get(b"XDestroyWindow\0").ok()?;
            let flush: XFlush = *lib.get(b"XFlush\0").ok()?;

            let display = open_display(ptr::null());
            if display.is_null() {
                return None;
            }
            let window = create_window(display, parent_win, 0, 0, 1, 1, 0, 0, 0);
            if window == 0 {
                close_display(display);
                return None;
            }
            flush(display);
            Some(Self {
                window,
                state: Mutex::new(X11 {
                    _lib: lib,
                    display,
                    window,
                    close_display,
                    map_window,
                    unmap_window,
                    move_resize,
                    destroy_window,
                    flush,
                }),
            })
        }
    }

    pub fn native_handle(&self) -> isize {
        self.window as isize
    }

    pub fn position(&self, x: i32, y: i32, w: i32, h: i32) {
        if let Ok(x11) = self.state.lock() {
            unsafe {
                let width = w.max(1) as c_uint;
                let height = h.max(1) as c_uint;
                (x11.move_resize)(x11.display, x11.window, x, y, width, height);
                (x11.map_window)(x11.display, x11.window);
                (x11.flush)(x11.display);
            }
        }
    }

    pub fn set_overlay_cutouts(&self, _holes: &[(i32, i32, i32, i32)]) {
        // Not implemented on X11 child windows.
    }

    pub fn hide(&self) {
        if let Ok(x11) = self.state.lock() {
            unsafe {
                (x11.unmap_window)(x11.display, x11.window);
                (x11.flush)(x11.display);
            }
        }
    }
}

impl Drop for VideoSurface {
    fn drop(&mut self) {
        if let Ok(x11) = self.state.lock() {
            unsafe {
                (x11.unmap_window)(x11.display, x11.window);
                (x11.destroy_window)(x11.display, x11.window);
                (x11.flush)(x11.display);
                (x11.close_display)(x11.display);
            }
        }
    }
}
