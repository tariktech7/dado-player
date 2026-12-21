//! Linux desktop entry point (x86_64, Ubuntu 22.04+ / Debian 12).

use crate::app;
use eframe::egui;
use tokio::runtime::Runtime;

const READY_ENV: &str = "DADO_READY_FILE";

pub fn run() -> eframe::Result<()> {
    // Prefer X11/XWayland so libmpv can embed video directly via `wid`.
    // winit 0.29 ignores `WINIT_UNIX_BACKEND` and picks Wayland whenever
    // `WAYLAND_DISPLAY` or `WAYLAND_SOCKET` is non-empty, so clear them for this
    // process when an X11/XWayland DISPLAY is available.
    // Users who want to test pure Wayland (UI-only) can set DADO_ALLOW_WAYLAND=1.
    let has_x11_display = std::env::var_os("DISPLAY").is_some_and(|v| !v.is_empty());
    if has_x11_display && std::env::var_os("DADO_ALLOW_WAYLAND").is_none() {
        // Empty instead of unset: libwayland falls back to `wayland-0` when the
        // variable is missing, and mpv would then open its own Wayland window.
        std::env::set_var("WAYLAND_DISPLAY", "");
        std::env::remove_var("WAYLAND_SOCKET");
    }

    if std::env::var_os("DADO_DEBUG").is_some() {
        eprintln!("Dado Player Linux starting (pid={})", std::process::id());
    }

    // Warn clearly if system libmpv is missing, without crashing the UI shell
    // (demo mode / login / settings remain usable and explain what to install).
    if let Err(message) = crate::mpv::check_library_available() {
        eprintln!("[mpv] {message}");
    }

    let rt = Runtime::new().expect("tokio runtime");

    let mut viewport = egui::ViewportBuilder::default()
        .with_inner_size([1280.0, 760.0])
        .with_min_inner_size([880.0, 540.0])
        .with_app_id("dado-player");
    if let Some(icon) = app_icon() {
        viewport = viewport.with_icon(icon);
    }

    let renderer = match std::env::var("DADO_RENDERER").ok().as_deref() {
        Some("wgpu") | Some("vulkan") => eframe::Renderer::Wgpu,
        Some("glow") => eframe::Renderer::Glow,
        // Use OpenGL (glow) by default on Linux for maximum compatibility
        // across X11, XWayland, Mesa, older GPUs and headless Xvfb.
        _ => eframe::Renderer::Glow,
    };

    let options = eframe::NativeOptions {
        renderer,
        viewport,
        ..Default::default()
    };

    let ready_file = std::env::var_os(READY_ENV).map(std::path::PathBuf::from);
    eframe::run_native(
        "Dado Player",
        options,
        Box::new(move |_cc| {
            Box::new(LinuxApp {
                inner: app::App::new(rt),
                ready: ready_file,
                exit_after_ready: std::env::var_os("DADO_EXIT_AFTER_READY").is_some(),
            })
        }),
    )
}

struct LinuxApp {
    inner: app::App,
    ready: Option<std::path::PathBuf>,
    exit_after_ready: bool,
}

impl eframe::App for LinuxApp {
    fn update(&mut self, ctx: &egui::Context, frame: &mut eframe::Frame) {
        self.inner.update(ctx, frame);
        if let Some(path) = self.ready.take() {
            let _ = std::fs::write(path, b"ready\n");
            if self.exit_after_ready {
                ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            }
        }
    }
}

fn app_icon() -> Option<egui::IconData> {
    let bytes = include_bytes!("../../../assets/icon.png");
    let img = image::load_from_memory(bytes).ok()?.to_rgba8();
    let (width, height) = img.dimensions();
    Some(egui::IconData {
        rgba: img.into_raw(),
        width,
        height,
    })
}
