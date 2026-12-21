//! X11 child window used to embed libmpv via `wid` on Linux (X11 / XWayland).
//!
//! Loads `libX11.so.6` and optionally `libXext.so.6` (X Shape extension) at
//! runtime through `libloading`, so no extra link-time dependency is added.
//!
//! - Player chrome/popovers are revealed through `XShapeCombineRectangles`
//!   (`ShapeBounding = full - holes`), mirroring the Windows `SetWindowRgn`
//!   implementation without resizing the mpv window.
//! - When XShape 1.1+ is available, `ShapeInput` is set to empty so all mouse
//!   and pointer events pass through directly to the main eframe/winit window.
//! - A scoped X11 error handler ignores `BadWindow`/`BadDrawable`/`BadMatch`
//!   for our own display handles so closing during teardown never aborts.
//! - If `libXext.so.6` is unavailable, the surface keeps working without
//!   cutouts or click-through shaping.

use libloading::Library;
use std::ffi::{c_char, c_int, c_uint, c_ulong, c_void};
use std::ptr;
use std::sync::atomic::{AtomicPtr, Ordering};
use std::sync::{Mutex, Once, OnceLock};

const SHAPE_BOUNDING: c_int = 0;
const SHAPE_INPUT: c_int = 2;
const SHAPE_SET: c_int = 0;
const SHAPE_UNSORTED: c_int = 0;

const X_BAD_WINDOW: u8 = 3;
const X_BAD_MATCH: u8 = 8;
const X_BAD_DRAWABLE: u8 = 9;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct XRectangle {
    x: i16,
    y: i16,
    width: u16,
    height: u16,
}

#[repr(C)]
struct XErrorEvent {
    type_: c_int,
    display: *mut c_void,
    resourceid: c_ulong,
    serial: c_ulong,
    error_code: u8,
    request_code: u8,
    minor_code: u8,
}

type XErrorHandler = Option<unsafe extern "C" fn(*mut c_void, *mut XErrorEvent) -> c_int>;
type XSetErrorHandler = unsafe extern "C" fn(XErrorHandler) -> XErrorHandler;
type XOpenDisplay = unsafe extern "C" fn(*const c_char) -> *mut c_void;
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
type XSync = unsafe extern "C" fn(*mut c_void, c_int) -> c_int;

type XShapeQueryExtension = unsafe extern "C" fn(*mut c_void, *mut c_int, *mut c_int) -> c_int;
type XShapeQueryVersion = unsafe extern "C" fn(*mut c_void, *mut c_int, *mut c_int) -> c_int;
type XShapeCombineRectangles = unsafe extern "C" fn(
    *mut c_void,
    c_ulong,
    c_int,
    c_int,
    c_int,
    *const XRectangle,
    c_int,
    c_int,
    c_int,
);
type XShapeCombineMask =
    unsafe extern "C" fn(*mut c_void, c_ulong, c_int, c_int, c_int, c_ulong, c_int);

static TRACKED_DISPLAYS: OnceLock<Mutex<Vec<usize>>> = OnceLock::new();
static INSTALL_ERROR_HANDLER: Once = Once::new();
static PREV_ERROR_HANDLER: AtomicPtr<c_void> = AtomicPtr::new(ptr::null_mut());

fn tracked_displays() -> &'static Mutex<Vec<usize>> {
    TRACKED_DISPLAYS.get_or_init(|| Mutex::new(Vec::new()))
}

fn register_display(display: *mut c_void) {
    if let Ok(mut list) = tracked_displays().lock() {
        let key = display as usize;
        if !list.contains(&key) {
            list.push(key);
        }
    }
}

fn unregister_display(display: *mut c_void) {
    if let Ok(mut list) = tracked_displays().lock() {
        let key = display as usize;
        list.retain(|&entry| entry != key);
    }
}

unsafe extern "C" fn x_error_handler(display: *mut c_void, event: *mut XErrorEvent) -> c_int {
    if !event.is_null() {
        let code = (*event).error_code;
        let is_ours = tracked_displays()
            .try_lock()
            .map(|list| list.contains(&(display as usize)))
            .unwrap_or(false);
        if is_ours && matches!(code, X_BAD_WINDOW | X_BAD_DRAWABLE | X_BAD_MATCH) {
            if std::env::var_os("DADO_DEBUG").is_some() {
                eprintln!(
                    "[x11] ignored benign teardown/shape error code={} req={}",
                    code,
                    (*event).request_code
                );
            }
            return 0;
        }
    }
    let prev = PREV_ERROR_HANDLER.load(Ordering::Relaxed);
    if !prev.is_null() {
        let handler: unsafe extern "C" fn(*mut c_void, *mut XErrorEvent) -> c_int =
            std::mem::transmute(prev);
        return handler(display, event);
    }
    0
}

fn ensure_error_handler(set_error_handler: XSetErrorHandler) {
    INSTALL_ERROR_HANDLER.call_once(|| unsafe {
        let prev = set_error_handler(Some(x_error_handler));
        let ptr = prev.map(|f| f as *mut c_void).unwrap_or(ptr::null_mut());
        PREV_ERROR_HANDLER.store(ptr, Ordering::Relaxed);
    });
}

struct XShape {
    _lib: Library,
    combine_rectangles: XShapeCombineRectangles,
    combine_mask: XShapeCombineMask,
    has_input_shape: bool,
}

impl XShape {
    fn load(display: *mut c_void) -> Option<Self> {
        unsafe {
            let lib = Library::new("libXext.so.6")
                .or_else(|_| Library::new("libXext.so"))
                .ok()?;
            let query_ext: XShapeQueryExtension = *lib.get(b"XShapeQueryExtension\0").ok()?;
            let query_ver: XShapeQueryVersion = *lib.get(b"XShapeQueryVersion\0").ok()?;
            let combine_rectangles: XShapeCombineRectangles =
                *lib.get(b"XShapeCombineRectangles\0").ok()?;
            let combine_mask: XShapeCombineMask = *lib.get(b"XShapeCombineMask\0").ok()?;

            let mut ev_base: c_int = 0;
            let mut err_base: c_int = 0;
            if query_ext(display, &mut ev_base, &mut err_base) == 0 {
                return None;
            }
            let mut major: c_int = 0;
            let mut minor: c_int = 0;
            let has_input_shape =
                query_ver(display, &mut major, &mut minor) != 0 && (major > 1 || minor >= 1);
            Some(Self {
                _lib: lib,
                combine_rectangles,
                combine_mask,
                has_input_shape,
            })
        }
    }
}

struct X11 {
    _lib: Library,
    display: *mut c_void,
    window: c_ulong,
    size: (i32, i32),
    holes: Vec<(i32, i32, i32, i32)>,
    xshape: Option<XShape>,
    close_display: XCloseDisplay,
    map_window: XMapWindow,
    unmap_window: XUnmapWindow,
    move_resize: XMoveResizeWindow,
    destroy_window: XDestroyWindow,
    flush: XFlush,
    sync: XSync,
}

impl X11 {
    unsafe fn apply_cutouts(&self) {
        let Some(shape) = &self.xshape else {
            return;
        };
        let (width, height) = self.size;
        if self.holes.is_empty() || width <= 0 || height <= 0 {
            // Reset bounding shape to the default full window rectangle.
            (shape.combine_mask)(
                self.display,
                self.window,
                SHAPE_BOUNDING,
                0,
                0,
                0,
                SHAPE_SET,
            );
            return;
        }
        let rects = compute_visible_rects(width, height, &self.holes);
        if rects.is_empty() {
            (shape.combine_rectangles)(
                self.display,
                self.window,
                SHAPE_BOUNDING,
                0,
                0,
                ptr::null(),
                0,
                SHAPE_SET,
                SHAPE_UNSORTED,
            );
        } else {
            (shape.combine_rectangles)(
                self.display,
                self.window,
                SHAPE_BOUNDING,
                0,
                0,
                rects.as_ptr(),
                rects.len() as c_int,
                SHAPE_SET,
                SHAPE_UNSORTED,
            );
        }
    }
}

unsafe impl Send for X11 {}

/// Compute disjoint visible rectangles for `[0, width) x [0, height)` after
/// subtracting all positive-sized `holes` (`(x, y, w, h)`).
fn compute_visible_rects(
    width: i32,
    height: i32,
    holes: &[(i32, i32, i32, i32)],
) -> Vec<XRectangle> {
    if width <= 0 || height <= 0 {
        return Vec::new();
    }
    let mut regions: Vec<(i32, i32, i32, i32)> = vec![(0, 0, width, height)];
    for &(hx, hy, hw, hh) in holes {
        if hw <= 0 || hh <= 0 {
            continue;
        }
        let hx0 = hx.clamp(0, width);
        let hy0 = hy.clamp(0, height);
        let hx1 = hx.saturating_add(hw).clamp(0, width);
        let hy1 = hy.saturating_add(hh).clamp(0, height);
        if hx1 <= hx0 || hy1 <= hy0 {
            continue;
        }
        let mut next = Vec::with_capacity(regions.len() + 3);
        for (rx0, ry0, rx1, ry1) in regions {
            if hx1 <= rx0 || hx0 >= rx1 || hy1 <= ry0 || hy0 >= ry1 {
                next.push((rx0, ry0, rx1, ry1));
                continue;
            }
            if hy0 > ry0 {
                next.push((rx0, ry0, rx1, hy0));
            }
            if hy1 < ry1 {
                next.push((rx0, hy1, rx1, ry1));
            }
            let my0 = ry0.max(hy0);
            let my1 = ry1.min(hy1);
            if my1 > my0 {
                if hx0 > rx0 {
                    next.push((rx0, my0, hx0, my1));
                }
                if hx1 < rx1 {
                    next.push((hx1, my0, rx1, my1));
                }
            }
        }
        regions = next;
        if regions.is_empty() {
            break;
        }
    }

    regions
        .into_iter()
        .filter_map(|(x0, y0, x1, y1)| {
            let x = x0.clamp(i16::MIN as i32, i16::MAX as i32) as i16;
            let y = y0.clamp(i16::MIN as i32, i16::MAX as i32) as i16;
            let w = (x1 - x0).clamp(0, u16::MAX as i32) as u16;
            let h = (y1 - y0).clamp(0, u16::MAX as i32) as u16;
            (w > 0 && h > 0).then_some(XRectangle {
                x,
                y,
                width: w,
                height: h,
            })
        })
        .collect()
}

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
            let sync: XSync = *lib.get(b"XSync\0").ok()?;
            let set_error_handler: XSetErrorHandler = *lib.get(b"XSetErrorHandler\0").ok()?;

            ensure_error_handler(set_error_handler);

            let display = open_display(ptr::null());
            if display.is_null() {
                return None;
            }
            register_display(display);

            let window = create_window(display, parent_win, 0, 0, 1, 1, 0, 0, 0);
            if window == 0 {
                sync(display, 0);
                unregister_display(display);
                close_display(display);
                return None;
            }

            let xshape = XShape::load(display);
            if let Some(shape) = &xshape {
                if shape.has_input_shape {
                    // Empty input shape: all pointer clicks/moves/wheel go
                    // straight to the main eframe/winit window underneath.
                    (shape.combine_rectangles)(
                        display,
                        window,
                        SHAPE_INPUT,
                        0,
                        0,
                        ptr::null(),
                        0,
                        SHAPE_SET,
                        SHAPE_UNSORTED,
                    );
                }
            } else if std::env::var_os("DADO_DEBUG").is_some() {
                eprintln!("[x11] libXext/XShape unavailable; overlay cutouts disabled");
            }

            flush(display);
            Some(Self {
                window,
                state: Mutex::new(X11 {
                    _lib: lib,
                    display,
                    window,
                    size: (1, 1),
                    holes: Vec::new(),
                    xshape,
                    close_display,
                    map_window,
                    unmap_window,
                    move_resize,
                    destroy_window,
                    flush,
                    sync,
                }),
            })
        }
    }

    pub fn native_handle(&self) -> isize {
        self.window as isize
    }

    pub fn position(&self, x: i32, y: i32, w: i32, h: i32) {
        if let Ok(mut x11) = self.state.lock() {
            unsafe {
                let width = w.max(1);
                let height = h.max(1);
                let size_changed = x11.size != (width, height);
                x11.size = (width, height);
                (x11.move_resize)(
                    x11.display,
                    x11.window,
                    x,
                    y,
                    width as c_uint,
                    height as c_uint,
                );
                if size_changed && !x11.holes.is_empty() {
                    x11.apply_cutouts();
                }
                (x11.map_window)(x11.display, x11.window);
                (x11.flush)(x11.display);
            }
        }
    }

    pub fn set_overlay_cutouts(&self, holes: &[(i32, i32, i32, i32)]) {
        if let Ok(mut x11) = self.state.lock() {
            x11.holes.clear();
            x11.holes.extend_from_slice(holes);
            unsafe {
                x11.apply_cutouts();
                (x11.flush)(x11.display);
            }
        }
    }

    pub fn hide(&self) {
        if let Ok(mut x11) = self.state.lock() {
            x11.holes.clear();
            unsafe {
                x11.apply_cutouts();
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
                // Process any late BadWindow/BadDrawable synchronously while
                // this display handle is still registered with x_error_handler.
                (x11.sync)(x11.display, 0);
                unregister_display(x11.display);
                (x11.close_display)(x11.display);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn area(rects: &[XRectangle]) -> u64 {
        rects
            .iter()
            .map(|r| u64::from(r.width) * u64::from(r.height))
            .sum()
    }

    #[test]
    fn empty_holes_returns_full_rect() {
        let rects = compute_visible_rects(1280, 720, &[]);
        assert_eq!(
            rects,
            vec![XRectangle {
                x: 0,
                y: 0,
                width: 1280,
                height: 720,
            }]
        );
    }

    #[test]
    fn top_and_bottom_bars_leave_middle_band() {
        let rects = compute_visible_rects(1280, 720, &[(0, 0, 1280, 60), (0, 600, 1280, 120)]);
        assert_eq!(
            rects,
            vec![XRectangle {
                x: 0,
                y: 60,
                width: 1280,
                height: 540,
            }]
        );
    }

    #[test]
    fn side_and_overlapping_holes_preserve_exact_area() {
        let holes = [
            (-10, 0, 110, 100),  // clipped to [0..100, 0..100] = 10_000
            (50, 50, 100, 100),  // overlaps 50x50 = 2_500; total union = 17_500
            (0, 0, 0, 50),       // ignored
            (500, 500, 100, 10), // outside 300x200 -> ignored
        ];
        let rects = compute_visible_rects(300, 200, &holes);
        assert_eq!(area(&rects), 300 * 200 - 17_500);
    }

    #[test]
    fn full_coverage_hole_returns_empty() {
        let rects = compute_visible_rects(640, 360, &[(0, 0, 640, 360)]);
        assert!(rects.is_empty());
    }
}
