use crate::app::{App, ContinueTab, View};
use crate::types::{Episode, InterfaceLayout, PlayItem, PlayKind, ProfileKind};
use eframe::egui_wgpu;
use std::path::{Path, PathBuf};

struct Capture {
    device: wgpu::Device,
    queue: wgpu::Queue,
}

impl Capture {
    async fn new() -> Self {
        let instance = wgpu::Instance::default();
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions::default())
            .await
            .expect("Windows graphics adapter for offscreen rendering");
        eprintln!("Screenshot adapter: {:?}", adapter.get_info());
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor::default(), None)
            .await
            .expect("offscreen graphics device");
        Self { device, queue }
    }

    fn save(&self, ctx: &egui::Context, frame: egui::FullOutput, size: [u32; 2], path: &Path) {
        let [width, height] = size;
        let stride = width * 4;
        assert_eq!(stride % wgpu::COPY_BYTES_PER_ROW_ALIGNMENT, 0);
        let extent = wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        };
        let format = wgpu::TextureFormat::Rgba8Unorm;
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: extent,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let target = texture.create_view(&Default::default());
        let mut renderer = egui_wgpu::Renderer::new(&self.device, format, None, 1);
        let mesh = ctx.tessellate(frame.shapes, frame.pixels_per_point);
        assert!(!mesh.is_empty(), "empty UI for {}", path.display());
        for (id, delta) in frame.textures_delta.set {
            renderer.update_texture(&self.device, &self.queue, id, &delta);
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let screen = egui_wgpu::ScreenDescriptor {
            size_in_pixels: size,
            pixels_per_point: frame.pixels_per_point,
        };
        let prepared =
            renderer.update_buffers(&self.device, &self.queue, &mut encoder, &mesh, &screen);
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &target,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            renderer.render(&mut pass, &mesh, &screen);
        }
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: u64::from(stride) * u64::from(height),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        encoder.copy_texture_to_buffer(
            texture.as_image_copy(),
            wgpu::ImageCopyBuffer {
                buffer: &buffer,
                layout: wgpu::ImageDataLayout {
                    offset: 0,
                    bytes_per_row: Some(stride),
                    rows_per_image: None,
                },
            },
            extent,
        );
        self.queue
            .submit(prepared.into_iter().chain([encoder.finish()]));
        let slice = buffer.slice(..);
        let (send, receive) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            send.send(result).unwrap()
        });
        self.device.poll(wgpu::Maintain::Wait);
        receive.recv().unwrap().unwrap();
        let pixels = slice.get_mapped_range();
        image::save_buffer(path, &pixels, width, height, image::ColorType::Rgba8).unwrap();
    }
}

const DESCRIPTION: &str = "Ein Zug fährt kurz vor Mitternacht ab. Zwei Reisende lernen sich auf der Fahrt kennen und müssen entscheiden, ob sie am nächsten Bahnhof aussteigen.";

fn fixture(layout: InterfaceLayout) -> App {
    let mut app = App::new(
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap(),
    );
    app.load_demo();
    app.active_profile.as_mut().unwrap().kind = ProfileKind::M3u;
    app.settings.interface_layout = layout;
    app.favorites.insert("series:2000".into());
    for channel in &mut app.library.channels {
        channel.stream_url.clear();
    }
    for movie in &mut app.library.movies {
        movie.stream_url.clear();
        movie.plot = DESCRIPTION.into();
    }
    for series in &app.library.series {
        app.series_episodes.insert(
            series.id,
            (0..15)
                .map(|index| Episode {
                    preview: String::new(),
                    id: 9000 + index,
                    series_id: series.id,
                    season: 1 + index / 5,
                    episode: 1 + index % 5,
                    title: format!("Folge {}", 1 + index % 5),
                    container_extension: "mp4".into(),
                    stream_url: String::new(),
                })
                .collect(),
        );
    }
    app.live_cat = "all".into();
    app.vod_cat = "all".into();
    app.series_cat = "all".into();
    app
}

#[test]
#[ignore = "writes screenshot evidence; run explicitly with DADO_UI_CAPTURE_DIR"]
fn windows_catalogue_evidence() {
    let directory = PathBuf::from(std::env::var_os("DADO_UI_CAPTURE_DIR").unwrap());
    std::fs::create_dir_all(&directory).unwrap();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let capture = runtime.block_on(Capture::new());
    for (layout_name, layout) in [
        ("classic", InterfaceLayout::Classic),
        ("modern", InterfaceLayout::Modern),
    ] {
        for size in [[1280, 720], [1920, 1080]] {
            for (name, view) in [
                ("login", View::Login),
                ("home", View::Home),
                ("live", View::Live),
                ("live-selected", View::Live),
                ("movies", View::Movies),
                ("movie-detail", View::Movies),
                ("movie-description", View::Movies),
                ("series", View::Series),
                ("series-detail", View::Series),
                ("search", View::Search),
                ("favorites", View::Favorites),
                ("favorites-movies", View::Favorites),
                ("favorites-series", View::Favorites),
                ("continue", View::Continue),
                ("continue-live", View::Continue),
                ("continue-series", View::Continue),
                ("settings", View::Settings),
                ("settings-general", View::Settings),
                ("settings-stream", View::Settings),
                ("settings-clock", View::Settings),
                ("settings-player", View::Settings),
                ("settings-playback", View::Settings),
                ("settings-audio", View::Settings),
                ("settings-profiles", View::Settings),
                ("settings-parental", View::Settings),
                ("settings-cache", View::Settings),
                ("settings-updates", View::Settings),
                ("settings-license", View::Settings),
                ("settings-advanced", View::Settings),
                ("live-player", View::Player),
                ("movie-player", View::Player),
                ("movie-player-aspect", View::Player),
                ("movie-player-audio", View::Player),
            ] {
                let mut app = fixture(layout);
                app.view = view;
                if let Some(section) = name.strip_prefix("settings-") {
                    app.settings_section = Some(
                        super::settings::section_index(section).expect("Windows settings section"),
                    );
                }
                match name {
                    "login" => app.active_profile = None,
                    "live-selected" => app.live_selected = Some(1),
                    "movie-detail" => app.selected_movie = Some(1000),
                    "movie-description" => {
                        app.selected_movie = Some(1000);
                        app.description_open = Some(("Der letzte Zug".into(), DESCRIPTION.into()));
                    }
                    "series-detail" => app.selected_series = Some(2000),
                    "search" => app.search_q = "Der".into(),
                    "favorites-movies" => app.favorite_section = 2,
                    "favorites-series" => app.favorite_section = 1,
                    "continue-live" => app.continue_tab = ContinueTab::Live,
                    "continue-series" => app.continue_tab = ContinueTab::Series,
                    "settings-profiles" => {
                        app.profiles = vec![
                            app.active_profile.as_ref().unwrap().clone(),
                            crate::types::Profile::new("Zweites Profil", ProfileKind::M3u),
                        ];
                    }
                    _ if view == View::Player => {
                        let live = name == "live-player";
                        let (title, kind, key) = if live {
                            (
                                app.library.channels[0].name.clone(),
                                PlayKind::Live,
                                "live:1",
                            )
                        } else {
                            ("Der letzte Zug".into(), PlayKind::Vod, "vod:1000")
                        };
                        app.current_play = Some(PlayItem {
                            title,
                            url: String::new(),
                            kind,
                            progress_key: key.into(),
                        });
                    }
                    _ => {}
                }
                let ctx = audit_context();
                if name == "movie-player-aspect" {
                    super::player_desktop::toggle_aspect_shortcut(&mut app, &ctx);
                } else if name == "movie-player-audio" {
                    app.audio_menu_open = true;
                }
                let mut frame = egui::FullOutput::default();
                for tick in 0..5 {
                    frame.append(draw_frame(&ctx, &mut app, size, tick, vec![]));
                }
                let path = directory.join(format!("{layout_name}-{}-{name}.png", size[0]));
                capture.save(&ctx, frame, size, &path);
            }
        }

        for size in [[768, 384], [1280, 720], [1920, 1080]] {
            for (section, name, label, nth) in [
                (
                    "general",
                    "layout",
                    if layout == InterfaceLayout::Classic {
                        "Klassisch"
                    } else {
                        "Modern"
                    },
                    0,
                ),
                ("general", "language", "Deutsch", 0),
                ("general", "theme", "Blau", 0),
                ("audio", "audio-language", "Automatisch", 0),
                ("audio", "subtitle-language", "Automatisch", 1),
                ("audio", "subtitle-size", "Normal", 0),
            ] {
                let mut app = fixture(layout);
                app.view = View::Settings;
                app.settings_section = super::settings::section_index(section);
                app.settings.language = crate::types::AppLanguage::De;
                app.settings.theme = crate::types::Theme::Warm;
                app.settings.sub_size = 32.0;
                let path = directory.join(format!("{layout_name}-{}-dropdown-{name}.png", size[0]));
                capture_dropdown(
                    &capture,
                    &mut app,
                    size,
                    (&format!("{label}  ▾"), nth),
                    &path,
                );
            }
        }
    }
}

#[test]
#[ignore = "writes screenshot evidence; run explicitly with DADO_UI_CAPTURE_DIR"]
fn windows_license_evidence() {
    let directory = PathBuf::from(std::env::var_os("DADO_UI_CAPTURE_DIR").unwrap());
    std::fs::create_dir_all(&directory).unwrap();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let capture = runtime.block_on(Capture::new());
    for size in [[640, 320], [768, 384], [1280, 720]] {
        let ctx = audit_context();
        let screen =
            egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(size[0] as f32, size[1] as f32));
        let mut frame = egui::FullOutput::default();
        for tick in 0..5 {
            frame.append(ctx.run(
                egui::RawInput {
                    screen_rect: Some(screen),
                    time: Some(f64::from(tick) * 0.1),
                    ..Default::default()
                },
                crate::licensing::blocked_screen,
            ));
        }
        let button_label = |frame: &egui::FullOutput, label: &str| {
            frame.shapes.iter().find_map(|clipped| {
                let egui::Shape::Text(text) = &clipped.shape else {
                    return None;
                };
                let bounds = text.visual_bounding_rect();
                (text.galley.job.text == label && clipped.clip_rect.contains_rect(bounds))
                    .then_some(bounds)
            })
        };
        let trial = button_label(&frame, "7 Tage kostenlos testen").expect("visible trial button");
        let activation =
            button_label(&frame, "Freischaltung abrufen").expect("visible activation button");
        assert!((trial.center().y - activation.center().y).abs() < 1.0);
        let panel = frame
            .shapes
            .iter()
            .find_map(|clipped| match &clipped.shape {
                egui::Shape::Rect(rect)
                    if rect.rounding.nw == 24.0
                        && rect.rect.contains_rect(trial)
                        && rect.rect.contains_rect(activation) =>
                {
                    Some(rect.rect)
                }
                _ => None,
            })
            .expect("visible license card");
        assert!(
            (panel.center().y - screen.center().y).abs() <= 2.0,
            "license card is off center at {size:?}: {panel:?}"
        );
        capture.save(
            &ctx,
            frame,
            size,
            &directory.join(format!("{}-lizenz-start.png", size[0])),
        );
        for layout in [InterfaceLayout::Classic, InterfaceLayout::Modern] {
            let mut app = fixture(layout);
            app.view = View::Settings;
            app.settings_section = super::settings::section_index("license");
            let ctx = audit_context();
            let mut frame = egui::FullOutput::default();
            for tick in 0..5 {
                frame.append(draw_frame(&ctx, &mut app, size, tick, vec![]));
            }
            let name = match layout {
                InterfaceLayout::Classic => "klassisch",
                InterfaceLayout::Modern => "modern",
            };
            for label in ["7 Tage kostenlos testen", "Freischaltung abrufen"] {
                assert!(
                    button_label(&frame, label).is_some(),
                    "{label} is clipped in {name} at {size:?}"
                );
            }
            capture.save(
                &ctx,
                frame,
                size,
                &directory.join(format!("{}-{}-lizenz-einstellungen.png", size[0], name)),
            );
        }
    }
}

fn audit_context() -> egui::Context {
    let ctx = egui::Context::default();
    crate::fonts::install(&ctx);
    crate::theme::apply(&ctx, false);
    crate::theme::apply_warm(&ctx);
    ctx
}

fn draw_frame(
    ctx: &egui::Context,
    app: &mut App,
    size: [u32; 2],
    tick: u32,
    events: Vec<egui::Event>,
) -> egui::FullOutput {
    ctx.run(
        egui::RawInput {
            screen_rect: Some(egui::Rect::from_min_size(
                egui::Pos2::ZERO,
                egui::vec2(size[0] as f32, size[1] as f32),
            )),
            time: Some(f64::from(tick) * 0.1),
            events,
            ..Default::default()
        },
        |ctx| {
            super::mobile::focus::begin(&[], 1, false, app.description_open.is_some(), true);
            super::desktop::show(app, ctx);
            super::library::description_dialog(app, ctx);
            super::mobile::focus::end();
        },
    )
}

fn capture_dropdown(
    capture: &Capture,
    app: &mut App,
    size: [u32; 2],
    (label, nth): (&str, usize),
    path: &Path,
) {
    let ctx = audit_context();
    let mut frame = egui::FullOutput::default();
    for tick in 0..5 {
        frame.append(draw_frame(&ctx, app, size, tick, vec![]));
    }
    let pointer = frame
        .shapes
        .iter()
        .filter_map(|clip| {
            if let egui::Shape::Text(text) = &clip.shape {
                let center = text.visual_bounding_rect().center();
                if text.galley.job.text == label && clip.clip_rect.contains(center) {
                    return Some(center);
                }
            }
            None
        })
        .nth(nth)
        .unwrap_or_else(|| {
            panic!(
                "missing visible control {label:?} #{nth} for {}",
                path.display()
            )
        });
    for (tick, pressed) in [(5, true), (6, false)] {
        frame.append(draw_frame(
            &ctx,
            app,
            size,
            tick,
            vec![
                egui::Event::PointerMoved(pointer),
                egui::Event::PointerButton {
                    pos: pointer,
                    button: egui::PointerButton::Primary,
                    pressed,
                    modifiers: egui::Modifiers::NONE,
                },
            ],
        ));
    }
    for tick in 7..10 {
        frame.append(draw_frame(&ctx, app, size, tick, vec![]));
    }
    assert!(
        ctx.memory(|memory| memory.any_popup_open()),
        "dropdown did not open for {}",
        path.display()
    );
    let last_short_option = match label {
        "Blau  ▾" => Some("System"),
        "Normal  ▾" => Some("Sehr groß"),
        _ => None,
    };
    let last_visible = last_short_option.is_none_or(|last| {
        frame.shapes.iter().any(|clip| {
            if let egui::Shape::Text(text) = &clip.shape {
                text.galley.job.text == last
                    && clip.clip_rect.contains_rect(text.visual_bounding_rect())
            } else {
                false
            }
        })
    });
    capture.save(&ctx, frame, size, path);
    assert!(last_visible, "last option clipped for {}", path.display());
}
