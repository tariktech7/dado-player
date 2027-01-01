//! Plays a film trailer inside the app. No other app and no browser is opened.
//!
//! The page on Dado Connect frames YouTube's official player. It gets a web view of
//! its own without any bridge and reports its state through the document title.
//! Where no web view can play it, a code for the phone is shown instead.
use crate::{app::App, types::AppLanguage};
use egui::Context;
#[cfg(any(target_os = "android", target_os = "ios"))]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(windows)]
const PAGE: &str = "https://dado-connect.dado-licensing.workers.dev/trailer?v=";

/// The host reports from its own thread that the trailer did not start.
#[cfg(any(target_os = "android", target_os = "ios"))]
static FAILED: AtomicBool = AtomicBool::new(false);
#[cfg(any(target_os = "android", target_os = "ios"))]
pub(crate) fn host_failed() {
    FAILED.store(true, Ordering::Relaxed);
}

#[derive(Default)]
pub struct Trailer {
    id: String,
    #[cfg(windows)]
    window: Option<windows::Window>,
    /// The code of the dialog that is open in `App::description_open`.
    pub code: Option<qrcodegen::QrCode>,
}

pub(crate) fn valid(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

pub(crate) fn open(app: &mut App, ctx: &Context, id: &str) {
    if !valid(id) {
        return;
    }
    app.trailer.id = id.to_owned();
    #[cfg(target_os = "android")]
    let opened = crate::platform::android::jni_bridge::open_trailer(id);
    #[cfg(target_os = "ios")]
    let opened = crate::platform::ios::bridge::open_trailer(id);
    #[cfg(windows)]
    let opened = {
        app.trailer.window = Some(windows::Window::default());
        true
    };
    #[cfg(not(any(windows, target_os = "android", target_os = "ios")))]
    let opened = false;
    if !opened {
        show_code(app);
    }
    ctx.request_repaint();
}

fn show_code(app: &mut App) {
    let url = format!("https://www.youtube.com/watch?v={}", app.trailer.id);
    app.trailer.code = qrcodegen::QrCode::encode_text(&url, qrcodegen::QrCodeEcc::Medium).ok();
    let (title, text) = words(app.settings.language);
    app.description_open = Some((title.into(), text.into()));
}

fn words(language: AppLanguage) -> (&'static str, &'static str) {
    (
        language.text("Trailer ansehen", "Watch trailer"),
        language.text(
            "Der Trailer startet hier nicht? Scanne den Code mit dem Handy.",
            "The trailer does not start here? Scan the code with your phone.",
        ),
    )
}

/// The code of the open dialog, drawn by `ui::library::description_dialog`.
pub(crate) fn code_ui(ui: &mut egui::Ui, code: &qrcodegen::QrCode, side: f32) {
    let (rect, _) = ui.allocate_exact_size(egui::vec2(side, side), egui::Sense::hover());
    let modules = code.size() as f32 + 8.0;
    let dot = side / modules;
    ui.painter().rect_filled(rect, 0.0, egui::Color32::WHITE);
    for y in 0..code.size() {
        for x in 0..code.size() {
            if code.get_module(x, y) {
                let at = rect.min + egui::vec2(x as f32 + 4.0, y as f32 + 4.0) * dot;
                ui.painter().rect_filled(
                    // A hair of overlap closes the seams between modules.
                    egui::Rect::from_min_size(at, egui::Vec2::splat(dot + 0.3)),
                    0.0,
                    egui::Color32::BLACK,
                );
            }
        }
    }
}

/// True while the trailer covers the app.
pub(crate) fn show(app: &mut App, ctx: &Context, frame: &mut eframe::Frame) -> bool {
    if app.description_open.is_none() {
        app.trailer.code = None;
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (ctx, frame);
        if FAILED.swap(false, Ordering::Relaxed) {
            show_code(app);
        }
        false
    }
    #[cfg(windows)]
    {
        let Some(window) = app.trailer.window.as_mut() else {
            return false;
        };
        let back = app.settings.language.text("‹ Zurück", "‹ Back");
        match window.show(ctx, frame, &app.trailer.id, back) {
            windows::State::Open => return true,
            windows::State::Failed => show_code(app),
            windows::State::Closed => {}
        }
        app.trailer.window = None;
        ctx.request_repaint();
        false
    }
    #[cfg(not(any(windows, target_os = "android", target_os = "ios")))]
    {
        let _ = (ctx, frame);
        false
    }
}

#[cfg(windows)]
mod windows {
    use super::PAGE;
    use egui::{Context, Key};
    use std::{
        cell::Cell,
        rc::Rc,
        time::{Duration, Instant},
    };
    use windows_sys::Win32::UI::{
        Input::KeyboardAndMouse::GetAsyncKeyState, WindowsAndMessaging::GetForegroundWindow,
    };
    use wry::dpi::{PhysicalPosition, PhysicalSize};

    const BAR: f32 = 56.0;
    /// A trailer that has not started by then will not start.
    const WAIT: Duration = Duration::from_secs(30);
    const ESCAPE: i32 = 0x1B;

    #[derive(Clone, Copy, PartialEq)]
    enum Report {
        Waiting,
        Playing,
        Failed,
        Ended,
    }
    #[derive(PartialEq)]
    pub enum State {
        Open,
        Failed,
        Closed,
    }
    pub struct Window {
        // Dropped before the context that holds its browser.
        view: Option<wry::WebView>,
        _context: Option<wry::WebContext>,
        report: Rc<Cell<Report>>,
        since: Instant,
        bounds: [i32; 4],
    }
    impl Default for Window {
        fn default() -> Self {
            Self {
                view: None,
                _context: None,
                report: Rc::new(Cell::new(Report::Waiting)),
                since: Instant::now(),
                bounds: [0; 4],
            }
        }
    }

    impl Window {
        pub fn show(
            &mut self,
            ctx: &Context,
            frame: &mut eframe::Frame,
            id: &str,
            back: &str,
        ) -> State {
            let mut close = ctx.input(|i| {
                i.key_pressed(Key::Escape)
                    || i.key_pressed(Key::Backspace)
                    || i.viewport().close_requested()
            });
            let toggle = ctx.input(|i| i.key_pressed(Key::Space) || i.key_pressed(Key::Enter));
            egui::CentralPanel::default()
                .frame(egui::Frame::none().fill(egui::Color32::BLACK))
                .show(ctx, |ui| {
                    let button = egui::Rect::from_min_size(
                        ui.max_rect().min + egui::vec2(12.0, 8.0),
                        egui::vec2(120.0, BAR - 16.0),
                    );
                    let text = egui::RichText::new(back)
                        .size(18.0)
                        .color(egui::Color32::WHITE);
                    let fill = egui::Color32::from_gray(48);
                    close |= ui.put(button, egui::Button::new(text).fill(fill)).clicked();
                });
            // A click into the picture moves the keyboard there.
            if let Some(own) = crate::platform::acquire_surface(frame) {
                // SAFETY: both calls only read global input state.
                close |= unsafe {
                    GetForegroundWindow() as isize == own && GetAsyncKeyState(ESCAPE) < 0
                };
            }
            if close {
                return State::Closed;
            }
            let scale = ctx.pixels_per_point();
            let screen = ctx.screen_rect();
            let bounds = [
                0,
                (BAR * scale).round() as i32,
                (screen.width() * scale).round() as i32,
                ((screen.height() - BAR) * scale).round().max(1.0) as i32,
            ];
            let rect = || wry::Rect {
                position: PhysicalPosition::new(bounds[0], bounds[1]).into(),
                size: PhysicalSize::new(bounds[2] as u32, bounds[3] as u32).into(),
            };
            if let Some(view) = &self.view {
                if bounds != self.bounds {
                    let _ = view.set_bounds(rect());
                }
                if toggle {
                    let _ = view.evaluate_script("window.postMessage('dado-trailer:toggle','*')");
                }
            } else {
                let mut context = wry::WebContext::new(Some(crate::store::web_view_dir()));
                let report = self.report.clone();
                let wake = ctx.clone();
                let page = format!("{PAGE}{id}");
                let allowed = page.clone();
                let built = wry::WebViewBuilder::new_with_web_context(&mut context)
                    .with_bounds(rect())
                    .with_background_color((0, 0, 0, 255))
                    .with_autoplay(true)
                    .with_incognito(true)
                    .with_general_autofill_enabled(false)
                    .with_hotkeys_zoom(false)
                    .with_focused(false)
                    // Links of the player never leave for another page or window.
                    .with_navigation_handler(move |url| url == allowed)
                    .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
                    .with_download_started_handler(|_, _| false)
                    .with_document_title_changed_handler(move |title| {
                        let next = match title.as_str() {
                            "dado-trailer:playing" => Report::Playing,
                            "dado-trailer:error" => Report::Failed,
                            "dado-trailer:ended" => Report::Ended,
                            _ => return,
                        };
                        report.set(next);
                        wake.request_repaint();
                    })
                    .with_url(&page)
                    .build_as_child(&*frame);
                match built {
                    Ok(view) => self.view = Some(view),
                    Err(error) => {
                        log::warn!("trailer: {error}");
                        return State::Failed;
                    }
                }
                self._context = Some(context);
            }
            self.bounds = bounds;
            ctx.request_repaint_after(Duration::from_millis(60));
            match self.report.get() {
                Report::Failed => State::Failed,
                Report::Ended => State::Closed,
                Report::Waiting if self.since.elapsed() > WAIT => State::Failed,
                _ => State::Open,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_a_plain_video_id_is_opened() {
        assert!(super::valid("AbC_ef-1234"));
        for id in [
            "",
            "AbC_ef-123",
            "AbC_ef-12345",
            "AbC_ef-123&",
            "ÄbC_ef-123",
        ] {
            assert!(!super::valid(id), "{id}");
        }
    }
}
