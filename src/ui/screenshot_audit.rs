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
    let only = std::env::var("DADO_UI_CAPTURE_ONLY").unwrap_or_default();
    let theme = std::env::var("DADO_UI_CAPTURE_THEME")
        .ok()
        .map(|name| serde_json::from_value(name.into()).expect("theme name"));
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
                ("startup", View::Login),
                ("login", View::Login),
                ("login-saved", View::Login),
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
                if !only.is_empty() && !only.split(',').any(|part| part == name) {
                    continue;
                }
                let mut app = fixture(layout);
                app.view = view;
                if let Some(theme) = theme {
                    app.settings.theme = theme;
                }
                if let Some(section) = name.strip_prefix("settings-") {
                    app.settings_section = Some(
                        super::settings::section_index(section).expect("Windows settings section"),
                    );
                }
                match name {
                    "startup" => {
                        app.active_profile = None;
                        app.startup_login = true;
                    }
                    "login" => app.active_profile = None,
                    "login-saved" => {
                        app.active_profile = None;
                        app.profiles = vec![
                            crate::types::Profile::new("Wohnzimmer", ProfileKind::Xtream),
                            crate::types::Profile::new("Zweites Profil", ProfileKind::M3u),
                        ];
                    }
                    "live-selected" => app.live_selected = Some(1),
                    "movie-detail" => app.selected_movie = Some(1000),
                    "movie-description" => {
                        app.selected_movie = Some(1000);
                        app.description_open = Some(("Der letzte Zug".into(), DESCRIPTION.into()));
                    }
                    "series-detail" => {
                        app.selected_series = Some(2000);
                        app.title_infos.insert(
                            (true, 2000),
                            crate::types::TitleInfo {
                                year: "2024".into(),
                                genre: "Drama, Thriller".into(),
                                rating: "7.8".into(),
                                plot: [DESCRIPTION; 4].join(" "),
                                backdrop: "https://art.invalid/wide.jpg".into(),
                                trailer: Some("https://example.invalid/demo.mp4".into()),
                                cast: [
                                    "Mira Lehn",
                                    "Deniz Eren",
                                    "Léa Richard",
                                    "Luca Alti",
                                    "Ali Kaya",
                                    "Ina Berger",
                                    "Emre Öz",
                                ]
                                .map(|name| crate::types::CastMember {
                                    name: name.into(),
                                    role: "Kim".into(),
                                    photo: None,
                                    credit: None,
                                })
                                .into(),
                                ..Default::default()
                            },
                        );
                    }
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
                app.apply_appearance(&ctx, 0.0);
                if name == "series-detail" {
                    let scene = scene(2001, 1280, 720);
                    let texture = ctx.load_texture("scene", scene, egui::TextureOptions::LINEAR);
                    app.images
                        .textures
                        .insert("backdrop:series:2000".into(), texture);
                }
                if name == "home" {
                    // One size shows the film's scene, the other the poster that replaces it.
                    let wide = size[0] == 1280;
                    let (key, image) = if wide {
                        ("hero:vod:1000", scene(2001, 1280, 720))
                    } else {
                        ("poster:hero:vod:1000", scene(1000, 480, 720))
                    };
                    let info = crate::types::TitleInfo {
                        backdrop: if wide {
                            "https://art.invalid/wide.jpg"
                        } else {
                            ""
                        }
                        .into(),
                        ..Default::default()
                    };
                    app.title_infos.insert((false, 1000), info);
                    app.library.movies[0].cover = "https://art.invalid/poster.jpg".into();
                    let texture = ctx.load_texture(key, image, egui::TextureOptions::LINEAR);
                    app.images.glows.insert(key.into(), texture.clone());
                    app.images.textures.insert(key.into(), texture);
                }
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
fn windows_support_evidence() {
    let directory = PathBuf::from(std::env::var_os("DADO_UI_CAPTURE_DIR").unwrap());
    std::fs::create_dir_all(&directory).unwrap();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let capture = runtime.block_on(Capture::new());
    assert!(
        !crate::licensing::enabled(),
        "Windows must never ask for a license"
    );
    let visible = |frame: &egui::FullOutput, label: &str| {
        frame.shapes.iter().any(|clipped| {
            let egui::Shape::Text(text) = &clipped.shape else {
                return false;
            };
            text.galley.job.text == label
                && clipped.clip_rect.contains_rect(text.visual_bounding_rect())
        })
    };
    for size in [[640, 320], [768, 384], [1280, 720]] {
        for layout in [InterfaceLayout::Classic, InterfaceLayout::Modern] {
            let name = match layout {
                InterfaceLayout::Classic => "klassisch",
                InterfaceLayout::Modern => "modern",
                InterfaceLayout::Cinema => "kino",
            };
            for (view, section, file) in [
                (View::Home, None, "start"),
                (
                    View::Settings,
                    super::settings::section_index("license"),
                    "unterstuetzen",
                ),
            ] {
                let mut app = fixture(layout);
                app.view = view;
                app.settings_section = section;
                app.settings.language = crate::types::AppLanguage::De;
                let ctx = audit_context();
                let mut frame = egui::FullOutput::default();
                for tick in 0..5 {
                    frame.append(draw_frame(&ctx, &mut app, size, tick, vec![]));
                }
                for label in [
                    "7 Tage kostenlos testen",
                    "Freischaltung abrufen",
                    "paypal.me/TarikCiftci · @TarikCiftci",
                ] {
                    assert!(
                        !visible(&frame, label),
                        "{label} shown in {name} {file} at {size:?}"
                    );
                }
                if section.is_some() || matches!(layout, InterfaceLayout::Classic) {
                    assert!(
                        visible(&frame, "☕ Spendier mir einen Kaffee"),
                        "support button missing in {name} {file} at {size:?}"
                    );
                }
                capture.save(
                    &ctx,
                    frame,
                    size,
                    &directory.join(format!("{}-{}-{}.png", size[0], name, file)),
                );
            }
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
            if app.startup_login {
                app.startup_screen(ctx);
                return;
            }
            super::mobile::focus::begin(
                &[],
                1,
                false,
                app.description_open.is_some() || app.league_filter_open(),
                true,
            );
            super::desktop::show(app, ctx);
            super::library::description_dialog(app, ctx);
            super::sport::league_dialog(app, ctx);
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

/// A drawn landscape, so artwork can be judged without anybody's pictures.
fn scene(seed: u32, width: usize, height: usize) -> egui::ColorImage {
    type Scenes = std::collections::HashMap<(u32, usize), egui::ColorImage>;
    static DRAWN: std::sync::Mutex<Option<Scenes>> = std::sync::Mutex::new(None);
    let seed = seed % 24;
    DRAWN
        .lock()
        .unwrap()
        .get_or_insert_with(Default::default)
        .entry((seed, width))
        .or_insert_with(|| draw_scene(seed, width, height))
        .clone()
}

fn draw_scene(seed: u32, width: usize, height: usize) -> egui::ColorImage {
    let hue = |shift: f32, saturation: f32, value: f32| {
        egui::Color32::from(egui::ecolor::Hsva::new(
            (seed as f32 * 0.137 + shift).fract(),
            saturation,
            value,
            1.0,
        ))
    };
    let (top, sky, hill, front) = (
        egui::Rgba::from(hue(0.0, 0.75, 0.3)),
        egui::Rgba::from(hue(0.08, 0.55, 0.85)),
        hue(0.02, 0.6, 0.3),
        hue(0.02, 0.6, 0.14),
    );
    let sun = (0.3 + (seed % 5) as f32 * 0.1, 0.36);
    let mut image = egui::ColorImage::new([width, height], egui::Color32::BLACK);
    for y in 0..height {
        for x in 0..width {
            let (u, v) = (x as f32 / width as f32, y as f32 / height as f32);
            let wave = |base: f32, size: f32, speed: f32| {
                base + size * ((u * speed + seed as f32).sin() + (u * speed * 2.3).cos() * 0.5)
            };
            let away = (u - sun.0).hypot((v - sun.1) * height as f32 / width as f32);
            image[(x, y)] = if v > wave(0.86, 0.04, 9.0) {
                front
            } else if v > wave(0.7, 0.07, 5.0) {
                hill
            } else if away < 0.09 {
                egui::Color32::from_gray(240)
            } else {
                (top * (1.0 - v) + sky * v).into()
            };
        }
    }
    image
}

/// The "Kino" fixture: enough titles, artwork and progress to fill every row.
fn cinema_fixture(ctx: &egui::Context) -> App {
    let mut app = fixture(InterfaceLayout::Cinema);
    let names: Vec<String> = app.library.movies.iter().map(|m| m.name.clone()).collect();
    let sample = app.library.movies[0].clone();
    let categories: Vec<String> = app
        .library
        .vod_categories
        .iter()
        .map(|category| category.id.clone())
        .collect();
    app.library.movies = (0..600u32)
        .map(|at| crate::types::VodMovie {
            id: 1000 + at,
            name: format!(
                "DE - {}{} ({}){}",
                names[at as usize % names.len()],
                if at < names.len() as u32 {
                    String::new()
                } else {
                    format!(" {}", at / names.len() as u32 + 1)
                },
                2010 + at % 16,
                if at % 7 == 0 { " 4K" } else { "" }
            ),
            cover: "https://art.invalid/poster.jpg".into(),
            category_id: categories[at as usize % categories.len()].clone(),
            rating: format!("{:.1}", 5.0 + (at * 37 % 45) as f32 / 10.0),
            added: Some(chrono::Utc::now().timestamp() - i64::from(at) * 3600),
            ..sample.clone()
        })
        .collect();
    for series in &mut app.library.series {
        series.cover = "https://art.invalid/poster.jpg".into();
        series.rating = "7.9".into();
    }
    for channel in &mut app.library.channels {
        channel.logo = "https://art.invalid/logo.png".into();
    }
    app.history.clear();
    app.favorites.clear();
    for (key, position, total) in [("vod:1003", 1800, 6000), ("ep:2001:9001", 900, 2700)] {
        app.progress.insert(key.into(), position);
        app.durations.insert(key.into(), total);
        app.history.push(crate::types::HistEntry {
            key: key.into(),
            title: "Zuletzt".into(),
            sub: String::new(),
            ts: chrono::Utc::now().timestamp(),
        });
    }
    for key in ["live:1", "live:2", "live:3", "vod:1005", "series:2002"] {
        app.favorites.insert(key.into());
    }
    let mut put = |key: String, image: egui::ColorImage| {
        let texture = ctx.load_texture(&key, image, egui::TextureOptions::LINEAR);
        app.images.textures.insert(key, texture);
    };
    for id in 1000..1060u32 {
        put(format!("card:vod:{id}"), scene(id, 160, 240));
        put(format!("poster:false:{id}"), scene(id, 160, 240));
        put(format!("detail:vod:{id}"), scene(id, 320, 480));
        put(format!("backdrop:vod:{id}"), scene(id, 640, 360));
    }
    put("card:ep:2001:9001".into(), scene(2001, 160, 240));
    for id in 2000..2010u32 {
        put(format!("card:series:{id}"), scene(id, 160, 240));
        put(format!("detail:series:{id}"), scene(id, 320, 480));
        put(format!("backdrop:series:{id}"), scene(id, 640, 360));
    }
    for id in 1..12u32 {
        put(format!("card:live:{id}"), scene(id, 200, 100));
    }
    let info = crate::types::TitleInfo {
        year: "2024".into(),
        genre: "Drama, Thriller".into(),
        minutes: 112,
        rating: "7.8".into(),
        plot: DESCRIPTION.into(),
        backdrop: "https://art.invalid/wide.jpg".into(),
        ..Default::default()
    };
    for id in 1000..1060 {
        let mut info = info.clone();
        if id == 1005 {
            info.backdrop.clear();
        }
        app.title_infos.insert((false, id), info);
    }
    for id in 2000..2010 {
        app.title_infos.insert((true, id), info.clone());
    }
    app
}

#[test]
#[ignore = "writes screenshot evidence; run explicitly with DADO_UI_CAPTURE_DIR"]
fn cinema_evidence() {
    let directory = PathBuf::from(std::env::var_os("DADO_UI_CAPTURE_DIR").unwrap());
    std::fs::create_dir_all(&directory).unwrap();
    let only = std::env::var("DADO_UI_CAPTURE_ONLY").unwrap_or_default();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let capture = runtime.block_on(Capture::new());
    for size in [[768, 384], [1920, 1080]] {
        for (name, view, down) in [
            ("home", View::Home, 0),
            ("home-rows", View::Home, 3),
            ("home-top", View::Home, 3),
            ("home-top-end", View::Home, 3),
            ("movies", View::Movies, 0),
            ("movies-grid", View::Movies, 0),
            ("series", View::Series, 0),
            ("live", View::Live, 0),
            ("search", View::Search, 0),
            ("search-empty", View::Search, 0),
            ("favorites", View::Favorites, 0),
            ("history", View::Continue, 0),
            ("movie-detail", View::Movies, 0),
            ("movie-detail-poster", View::Movies, 0),
            ("movie-detail-cast", View::Movies, 0),
            ("series-detail", View::Series, 0),
            ("series-choice", View::Series, 0),
            ("settings", View::Settings, 0),
            ("settings-general", View::Settings, 0),
        ] {
            if !only.is_empty() && !only.split(',').any(|part| part == name) {
                continue;
            }
            let ctx = audit_context();
            crate::theme::apply_cinema(&ctx);
            // The remote control remembers its place across pictures.
            super::mobile::focus::begin(&[], 0, true, false, true);
            super::mobile::focus::end();
            let mut app = cinema_fixture(&ctx);
            app.view = view;
            match name {
                "movies-grid" => app.kino_grid = true,
                "search" => app.search_q = "der".into(),
                "movie-detail" => app.selected_movie = Some(1003),
                "movie-detail-poster" => app.selected_movie = Some(1005),
                "movie-detail-cast" => {
                    app.selected_movie = Some(1003);
                    let info = app.title_infos.get_mut(&(false, 1003)).unwrap();
                    info.plot = [DESCRIPTION; 6].join(" ");
                    info.trailer = Some("https://example.invalid/demo.mp4".into());
                    info.cast = [
                        "Mira Lehn",
                        "Deniz Eren",
                        "Léa Richard",
                        "Luca Alti",
                        "Ali Kaya",
                        "Ina Berger",
                        "Emre Öz",
                        "Timo Reis",
                        "Emma Nord",
                        "Anna Bach",
                        "Uwe Kunz",
                        "Luc Martin",
                    ]
                    .iter()
                    .enumerate()
                    .map(|(i, name)| crate::types::CastMember {
                        name: (*name).into(),
                        role: ["Kim", "Tom", "Sophie", "Alex"][i % 4].into(),
                        photo: None,
                        credit: None,
                    })
                    .collect();
                }
                "series-detail" => app.selected_series = Some(2001),
                "series-choice" => {
                    app.selected_series = Some(2001);
                    let episode = app.series_resume_target(2001).unwrap().0.id;
                    let key = format!("ep:2001:{episode}");
                    app.progress.insert(key.clone(), 600);
                    app.durations.insert(key.clone(), 1800);
                    app.ask_resume(&key);
                }
                "settings-general" => {
                    app.settings_section = super::settings::section_index("general");
                }
                _ => {}
            }
            let mut frame = egui::FullOutput::default();
            for tick in 0..6 {
                frame.append(cinema_frame(&ctx, &mut app, size, tick, &[]));
            }
            let right = if name == "home-top-end" { 9 } else { 0 };
            for step in 0..down + right {
                let keys = [if step < down {
                    crate::platform::RemoteKey::Down
                } else {
                    crate::platform::RemoteKey::Right
                }];
                frame.append(cinema_frame(&ctx, &mut app, size, 6 + step * 5, &keys));
                for tick in 1..5 {
                    frame.append(cinema_frame(&ctx, &mut app, size, 6 + step * 5 + tick, &[]));
                }
            }
            let path = directory.join(format!("kino-{}-{name}.png", size[0]));
            capture.save(&ctx, frame, size, &path);
        }
    }
}

fn cinema_frame(
    ctx: &egui::Context,
    app: &mut App,
    size: [u32; 2],
    tick: u32,
    keys: &[crate::platform::RemoteKey],
) -> egui::FullOutput {
    ctx.run(
        egui::RawInput {
            screen_rect: Some(egui::Rect::from_min_size(
                egui::Pos2::ZERO,
                egui::vec2(size[0] as f32, size[1] as f32),
            )),
            time: Some(f64::from(tick) * 0.1),
            ..Default::default()
        },
        |ctx| {
            super::mobile::focus::begin(keys, app.view as u64 + 1, false, false, true);
            super::desktop::show(app, ctx);
            super::continue_watching::resume_dialog(app, ctx);
            super::mobile::focus::end();
        },
    )
}

#[test]
#[ignore = "writes sport screenshot evidence with synthetic listings"]
fn sport_evidence() {
    let directory = PathBuf::from(std::env::var_os("DADO_UI_CAPTURE_DIR").unwrap());
    std::fs::create_dir_all(&directory).unwrap();
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let capture = rt.block_on(Capture::new());
    for (style, layout) in [
        ("classic", InterfaceLayout::Classic),
        ("modern", InterfaceLayout::Modern),
        ("kino", InterfaceLayout::Cinema),
    ] {
        for size in [[768, 384], [1280, 720]] {
            for (name, detail) in [
                ("sport", false),
                ("sport-match", true),
                ("sport-filter", false),
            ] {
                let ctx = audit_context();
                if layout == InterfaceLayout::Cinema {
                    crate::theme::apply_cinema(&ctx);
                }
                let mut app = fixture(layout);
                super::sport::sample(&mut app, detail);
                if name == "sport-filter" {
                    super::sport::sample_filter(&mut app);
                }
                let mut frame = egui::FullOutput::default();
                for tick in 0..5 {
                    frame.append(draw_frame(&ctx, &mut app, size, tick, vec![]));
                }
                capture.save(
                    &ctx,
                    frame,
                    size,
                    &directory.join(format!("{style}-{}-{name}.png", size[0])),
                );
            }
        }
    }
}
