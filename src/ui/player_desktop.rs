//! Samsung-style Windows controls. Native mpv keeps the same video rectangle
//! while the composited panes appear, change, and hide.
use crate::app::App;
#[cfg(windows)]
use crate::platform::windows::player_overlay::cursor_inside;
use crate::types::{DesktopAspect, PlayKind};
use egui::{
    pos2, vec2, Align, Align2, Color32, Context, FontId, Id, LayerId, Layout, Order, Rect, Sense,
    Stroke, Ui,
};
use std::sync::OnceLock;
use std::time::Duration;

struct Palette {
    panel: Color32,
    button: Color32,
    primary: Color32,
    border: Color32,
    focus: Color32,
    text: Color32,
    muted: Color32,
}

impl Palette {
    /// "Schwarz" and "Kino" keep their greys over the picture as well.
    const GREY: Palette = Palette {
        panel: Color32::from_rgba_premultiplied(15, 16, 19, 240),
        button: Color32::from_rgb(0x20, 0x22, 0x27),
        primary: Color32::from_rgb(0x3A, 0x3D, 0x45),
        border: Color32::from_rgba_premultiplied(38, 38, 38, 38),
        focus: Color32::WHITE,
        text: Color32::from_rgb(0xF4, 0xF5, 0xF7),
        muted: crate::theme::CINEMA_MUTED,
    };

    fn of(ui: &Ui) -> &'static Self {
        if crate::theme::is_cinema(ui.visuals()) {
            &Self::GREY
        } else {
            Self::shared()
        }
    }

    fn shared() -> &'static Self {
        static COLORS: OnceLock<Palette> = OnceLock::new();
        COLORS.get_or_init(|| {
            let a = super::desktop::appearance();
            let parse = |hex: &str| Color32::from_hex(hex).expect("bundled player palette");
            Self {
                panel: parse(&a.player_panel_color),
                button: parse(&a.player_button_color),
                primary: parse(&a.player_primary_color),
                border: parse(&a.player_border_color),
                focus: parse(&a.player_focus_color),
                text: parse(&a.player_text_color),
                muted: parse(&a.player_muted_color),
            }
        })
    }
}

fn pane<R>(
    ctx: &Context,
    name: &'static str,
    rect: Rect,
    scale: f32,
    render: impl FnOnce(&mut Ui) -> R,
) -> (R, (LayerId, Rect)) {
    let id = Id::new(("desktop-player", name));
    let layer = LayerId::new(Order::Foreground, id);
    let result = egui::Area::new(id)
        .order(Order::Foreground)
        .fixed_pos(rect.min)
        .constrain(false)
        .movable(false)
        .show(ctx, |area| {
            area.set_min_size(rect.size());
            area.set_clip_rect(rect);
            let p = Palette::of(area);
            if !matches!(name, "transport" | "live-back") {
                area.painter().rect(
                    rect.shrink(1.0),
                    super::desktop::appearance().player_corner_radius * scale,
                    p.panel,
                    Stroke::new(1.0_f32, p.border),
                );
            }
            render(area)
        })
        .inner;
    (result, (layer, rect))
}

fn button(
    ui: &mut Ui,
    id: impl std::hash::Hash,
    rect: Rect,
    label: &str,
    size: f32,
    primary: bool,
) -> bool {
    let response = ui.interact(rect, ui.id().with(id), Sense::click());
    let p = Palette::of(ui);
    let focused = if crate::ui::mobile::focus::active() {
        crate::ui::mobile::focus::focused_id() == Some(response.id)
    } else {
        response.has_focus()
    };
    let ink = if focused {
        Color32::from_rgb(12, 33, 52)
    } else {
        p.text
    };
    if response.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }
    ui.painter().rect(
        rect,
        size * 0.48,
        if focused {
            p.focus
        } else if primary {
            p.primary
        } else {
            p.button
        },
        if focused {
            Stroke::new(2.0_f32, p.text)
        } else if response.hovered() {
            Stroke::new(2.0_f32, p.focus)
        } else {
            Stroke::new(1.0_f32, p.border)
        },
    );
    let center = rect.center();
    let half = size * 0.34;
    match label {
        "▶" => {
            ui.painter().add(egui::Shape::convex_polygon(
                vec![
                    center + vec2(-half * 0.7, -half),
                    center + vec2(half, 0.0),
                    center + vec2(-half * 0.7, half),
                ],
                ink,
                Stroke::NONE,
            ));
        }
        "⏸" => {
            for x in [-half * 0.48, half * 0.48] {
                ui.painter().rect_filled(
                    Rect::from_center_size(center + vec2(x, 0.0), vec2(half * 0.55, half * 2.0)),
                    1.0,
                    ink,
                );
            }
        }
        _ => {
            ui.painter()
                .with_clip_rect(rect.shrink2(vec2(4.0, 0.0)))
                .text(
                    center,
                    Align2::CENTER_CENTER,
                    label,
                    FontId::proportional(size),
                    ink,
                );
        }
    };
    if label == "▶" || label == "⏸" {
        response.widget_info(|| {
            egui::WidgetInfo::labeled(
                egui::WidgetType::Button,
                if label == "▶" { "Play" } else { "Pause" },
            )
        });
    }
    crate::ui::mobile::focus::clicked_with_custom_ring(ui, &response)
}

fn live_back(
    ctx: &Context,
    rect: Rect,
    scale: f32,
    language: crate::types::AppLanguage,
) -> (bool, (LayerId, Rect)) {
    pane(ctx, "live-back", rect, scale, |ui| {
        button(
            ui,
            "live-back",
            rect,
            language.text("← Zurück", "← Back"),
            22.0 * scale,
            false,
        )
    })
}

fn line(ui: &Ui, at: egui::Pos2, width: f32, text: &str, size: f32, bold: bool) {
    if width > 0.0 {
        super::mobile::components::draw_line(
            ui,
            at,
            text,
            if bold {
                super::mobile::tokens::bold(size)
            } else {
                FontId::proportional(size)
            },
            if bold {
                Palette::of(ui).text
            } else {
                Palette::of(ui).muted
            },
            width,
        );
    }
}

fn player_scrim(ctx: &Context, full: Rect, height: f32, color: Color32) -> (LayerId, Rect) {
    let layer = LayerId::new(Order::Middle, Id::new("player-scrim"));
    let bounds = Rect::from_min_max(
        pos2(full.left(), (full.bottom() - height).max(full.top())),
        full.max,
    );
    let mut mesh = egui::Mesh::default();
    for (position, color) in [(0.0, Color32::TRANSPARENT), (0.64, color), (1.0, color)] {
        let y = bounds.top() + bounds.height() * position;
        mesh.colored_vertex(pos2(bounds.left(), y), color);
        mesh.colored_vertex(pos2(bounds.right(), y), color);
    }
    for first in [0, 2] {
        mesh.add_triangle(first, first + 1, first + 2);
        mesh.add_triangle(first + 2, first + 1, first + 3);
    }
    ctx.layer_painter(layer)
        .with_clip_rect(bounds)
        .add(egui::Shape::mesh(mesh));
    ctx.move_to_top(layer);
    (layer, bounds)
}

fn live_hints(
    ui: &mut Ui,
    app: &App,
    bounds: Rect,
    scale: f32,
    marked: bool,
    handheld: bool,
) -> Option<egui::Key> {
    let language = app.settings.language;
    let keys = [egui::Key::F1, egui::Key::F2, egui::Key::F3, egui::Key::F4];
    let appearance = super::desktop::appearance();
    let labels = appearance.remote_shortcuts.each_ref().map(|shortcut| {
        let label = match shortcut.key.as_str() {
            "F2" => language.text("Senderliste", "Channel list"),
            "F4" => language.text("Bildformat", "Aspect ratio"),
            _ => language.text(&shortcut.de, &shortcut.en),
        };
        if cfg!(windows) && !handheld {
            format!("{} {label}", shortcut.key)
        } else {
            label.into()
        }
    });
    let painter = ui.painter();
    let ink = Palette::of(ui).text;
    let measure = |factor| {
        labels.each_ref().map(|label| {
            painter.layout_no_wrap(
                label.clone(),
                super::mobile::tokens::bold(appearance.live_shortcut_font * factor),
                ink,
            )
        })
    };
    let padding = 36.0;
    let nominal = measure(scale);
    let required = nominal.iter().map(|label| label.size().x).sum::<f32>()
        + (padding * 4.0 + 24.0 * 3.0) * scale;
    let scale = scale * (bounds.width() / required).min(1.0);
    let measured = measure(scale);
    let used = measured
        .iter()
        .map(|label| label.size().x + padding * scale)
        .sum::<f32>();
    let gap = ((bounds.width() - used) / 3.0).max(0.0);
    let mut x = bounds.left();
    let mut action = None;
    for (slot, (shortcut, key)) in appearance.remote_shortcuts.iter().zip(keys).enumerate() {
        let galley = &measured[slot];
        let width = galley.size().x + padding * scale;
        let rect = Rect::from_min_size(pos2(x, bounds.top()), vec2(width, bounds.height()));
        x += width + gap;
        let hit_rect = if handheld {
            rect.expand2(vec2(gap / 2.0, 0.0)).intersect(bounds)
        } else {
            rect
        };
        let response = ui.interact(hit_rect, ui.id().with(key), Sense::click());
        response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, &labels[slot]));
        if response.hovered() {
            ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
            ui.painter()
                .rect_filled(rect, 7.0 * scale, Color32::from_white_alpha(24));
        }
        let color = Color32::from_hex(&shortcut.color).expect("bundled shortcut color");
        let radius = appearance.live_shortcut_dot * 0.5 * scale;
        let dot = pos2(rect.left() + 12.0 * scale, rect.center().y);
        painter.circle_filled(dot, radius, color);
        if key == egui::Key::F3 && marked {
            painter.circle_stroke(dot, radius + 3.0 * scale, Stroke::new(scale, color));
        }
        painter.galley(
            pos2(
                rect.left() + 29.0 * scale,
                rect.center().y - galley.size().y * 0.5,
            ),
            galley.clone(),
            ink,
        );
        if crate::ui::mobile::focus::clicked(ui, &response) {
            action = Some(key);
        }
    }
    action
}

fn aspect_label(value: DesktopAspect, language: crate::types::AppLanguage) -> &'static str {
    match value {
        DesktopAspect::Auto => language.text("Automatisch", "Automatic"),
        DesktopAspect::Fit => language.text("Einpassen", "Fit"),
        DesktopAspect::Fill => language.text("Ausfüllen", "Fill"),
        DesktopAspect::Stretch => language.text("Strecken", "Stretch"),
    }
}

fn popup_row(
    ctx: &Context,
    name: &'static str,
    bottom: Rect,
    scale: f32,
    entries: &[(&str, f32, bool)],
) -> (Option<usize>, (LayerId, Rect)) {
    let a = super::desktop::appearance();
    let pad = a.player_popup_padding * scale;
    let gap = a.player_popup_gap * scale;
    let height = a.player_button_height * scale;
    let width = entries.iter().map(|(_, w, _)| w * scale).sum::<f32>()
        + gap * entries.len().saturating_sub(1) as f32
        + 2.0 * pad;
    let y = bottom.top() - a.player_popup_offset * scale - height - 2.0 * pad;
    let rect = Rect::from_min_size(
        pos2(bottom.center().x - width * 0.5, y),
        vec2(width, height + 2.0 * pad),
    );
    pane(ctx, name, rect, scale, |ui| {
        crate::ui::mobile::focus::begin_modal(0);
        let mut x = rect.left() + pad;
        let mut selection = None;
        if name == "aspect"
            && ctx.data_mut(|data| {
                let id = Id::new("desktop-aspect-focus");
                let requested = data.get_temp::<bool>(id).unwrap_or(false);
                data.remove::<bool>(id);
                requested
            })
        {
            ui.memory_mut(|memory| memory.request_focus(ui.id().with(0_usize)));
        }
        for (index, &(label, width, selected)) in entries.iter().enumerate() {
            let bounds = Rect::from_min_size(pos2(x, y + pad), vec2(width * scale, height));
            if button(
                ui,
                index,
                bounds,
                label,
                a.player_button_font * scale,
                selected,
            ) {
                selection = Some(index);
            }
            x += width * scale + gap;
        }
        selection
    })
}

pub(crate) fn menus_open(ctx: &Context) -> bool {
    ctx.data(|data| {
        data.get_temp::<bool>(Id::new("desktop-player-aspect-menu"))
            .unwrap_or(false)
    })
}

pub(crate) fn toggle_aspect_shortcut(app: &mut App, ctx: &Context) {
    let id = Id::new("desktop-player-aspect-menu");
    let open = !ctx.data(|data| data.get_temp::<bool>(id).unwrap_or(false));
    dismiss_menus(app, ctx);
    if open {
        ctx.data_mut(|data| {
            data.insert_temp(id, true);
            data.insert_temp(Id::new("desktop-aspect-focus"), true);
        });
    }
    app.ui_activity = ctx.input(|input| input.time);
    app.player_reveal = false;
}

fn open_demo_player_menu(app: &mut App, ctx: &Context) {
    if std::env::var_os("IPTV_DEMO").is_none() {
        return;
    }
    let Ok(view) = std::env::var("IPTV_DEMO_VIEW") else {
        return;
    };
    if !matches!(
        view.as_str(),
        "player-aspect" | "player-audio" | "player-subtitles"
    ) {
        return;
    }
    let first = ctx.data_mut(|data| {
        let opened = Id::new("demo-player-menu-opened");
        if data.get_temp::<bool>(opened).unwrap_or(false) {
            return false;
        }
        data.insert_temp(opened, true);
        true
    });
    if first {
        match view.as_str() {
            "player-aspect" => toggle_aspect_shortcut(app, ctx),
            "player-audio" => app.audio_menu_open = true,
            "player-subtitles" => app.sub_menu_open = true,
            _ => return,
        }
        eprintln!("QA opened player menu: {view}");
    }
}

pub(crate) fn dismiss_menus(app: &mut App, ctx: &Context) -> bool {
    let mut active = app.audio_menu_open || app.sub_menu_open;
    app.audio_menu_open = false;
    app.sub_menu_open = false;
    ctx.data_mut(|data| {
        let id = Id::new("desktop-player-aspect-menu");
        active |= data.get_temp::<bool>(id).unwrap_or(false);
        data.insert_temp(id, false);
        data.remove::<f64>(Id::new("player-aspect-toast"));
    });
    active
}

pub(crate) fn cycle_live_aspect(app: &mut App, ctx: &Context) {
    let aspect = match app.settings.desktop_aspect {
        DesktopAspect::Auto => DesktopAspect::Fit,
        DesktopAspect::Fit | DesktopAspect::Fill => DesktopAspect::Stretch,
        DesktopAspect::Stretch => DesktopAspect::Auto,
    };
    apply_aspect(app, ctx, aspect);
}

fn apply_aspect(app: &mut App, ctx: &Context, aspect: DesktopAspect) {
    let changed = app.settings.desktop_aspect != aspect;
    app.settings.desktop_aspect = aspect;
    if let Some(player) = &app.player {
        player.mpv.set_desktop_aspect(aspect);
    }
    app.save_settings_now();
    let now = ctx.input(|input| input.time);
    app.ui_activity = now;
    app.player_reveal = false;
    if changed {
        ctx.data_mut(|data| data.insert_temp(Id::new("player-aspect-toast"), now + 1.0));
        ctx.request_repaint();
    }
}

pub fn show(app: &mut App, ui: &mut Ui) {
    let ctx = ui.ctx().clone();
    let full = ui.available_rect_before_wrap();
    if !cfg!(target_os = "ios") {
        ui.painter().rect_filled(full, 0.0, Color32::BLACK);
    }
    let Some(item) = app.current_play.clone() else {
        return;
    };
    let live = item.kind == PlayKind::Live;
    let ppp = ctx.pixels_per_point();
    let a = super::desktop::appearance();
    let safe = super::desktop::safe_rect(&ctx, false).intersect(full);
    let handheld = super::desktop::handheld();
    let s = super::desktop::scale(&ctx)
        .max(if handheld {
            0.84
        } else if cfg!(windows) {
            0.66
        } else {
            0.54
        })
        .min(safe.width() / 610.0)
        .min(safe.height() / if handheld { 370.0 } else { 480.0 });
    let top_size = vec2(
        (safe.width() - 2.0 * a.player_top_inset_x * s).min(a.player_top_max_width * s),
        a.player_top_height * s,
    );
    let title = Rect::from_center_size(
        pos2(
            safe.left() + a.player_top_inset_x * s + top_size.x / 2.0,
            safe.top()
                + if handheld {
                    8.0
                } else {
                    a.player_top_inset_y * s
                }
                + top_size.y / 2.0,
        ),
        top_size,
    );
    let back_bounds = Rect::from_min_size(
        title.min,
        vec2(
            137.0 * s,
            if handheld {
                (44.0 * s).max(44.0)
            } else {
                44.0 * s
            },
        ),
    );
    let handheld_live = live && handheld;
    let live_scale = if handheld_live {
        (safe.height() / 800.0).clamp(0.42, 0.54)
    } else {
        s
    };
    let stacked_live = live && (handheld_live || safe.width() / s < 1640.0);
    let live_row_height = a.live_controls_height * live_scale;
    let hint_height = if handheld_live { 44.0 } else { 48.0 * s };
    let bottom_size = vec2(
        if live {
            safe.width() * 0.92
        } else {
            (safe.width() - 2.0 * a.player_controls_inset_x * s)
                .min(a.player_controls_max_width * s)
        },
        if live {
            live_row_height + if stacked_live { hint_height } else { 0.0 }
        } else {
            a.player_controls_height * s
        },
    );
    let bottom = Rect::from_center_size(
        pos2(
            safe.center().x,
            safe.bottom()
                - if handheld {
                    8.0
                } else if live {
                    20.0 * s
                } else {
                    a.player_controls_inset_y * s
                }
                - bottom_size.y / 2.0,
        ),
        bottom_size,
    );
    let radio = app.is_radio(&item.progress_key);
    #[cfg(windows)]
    let video = app.player.as_ref().map(|p| p.surface.native_handle());
    #[cfg(target_os = "android")]
    app.paint_android_video(ui, full);
    app.position_video(
        if radio {
            Rect::from_min_size(pos2(-50.0, -50.0), vec2(1.0, 1.0))
        } else {
            full
        },
        ppp,
    );
    if radio {
        super::player::draw_radio_card(app, ui, full);
    }
    let time = ctx.input(|i| i.time);
    let keep = std::env::var_os("DADO_KEEP_UI").is_some();
    if keep {
        open_demo_player_menu(app, &ctx);
    }
    let aspect_menu = Id::new("desktop-player-aspect-menu");
    let mut aspect_open = ctx.data(|data| data.get_temp(aspect_menu)).unwrap_or(false);
    #[cfg(windows)]
    let hovering_controls = app.player_chrome
        && video.is_some_and(|handle| {
            cursor_inside(handle, if live { back_bounds } else { title }, ppp)
                || cursor_inside(handle, bottom, ppp)
        });
    #[cfg(not(windows))]
    let hovering_controls = false;
    let top = if live { back_bounds } else { title };
    let seek_id = Id::new(("player-seek", &item.progress_key));
    let touch_controls = if handheld_live {
        Rect::from_min_size(bottom.min, vec2(bottom.width(), hint_height))
    } else {
        bottom
    };
    let pointer_activity = if handheld {
        app.player_chrome
            && ctx.input(|input| {
                input.pointer.any_down()
                    && input
                        .pointer
                        .interact_pos()
                        .is_some_and(|pos| top.contains(pos) || touch_controls.contains(pos))
            })
    } else {
        app.note_pointer_activity() || ctx.input(|i| i.pointer.any_down())
    };
    if app.ui_activity == -1.0
        || pointer_activity
        || ctx.is_being_dragged(seek_id)
        || hovering_controls
        || app.audio_menu_open
        || app.sub_menu_open
        || aspect_open
    {
        app.ui_activity = time;
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let boosting = if handheld {
        let blocked = [
            if app.player_chrome {
                top
            } else {
                Rect::NOTHING
            },
            if app.player_chrome {
                touch_controls
            } else {
                Rect::NOTHING
            },
        ];
        let modal = app.parental.open || app.audio_menu_open || app.sub_menu_open || aspect_open;
        super::player_gestures::frame(app, &ctx, safe, live, &blocked, modal)
    } else {
        false
    };
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let boosting = false;
    if boosting {
        app.ui_activity = f64::NEG_INFINITY;
    }
    let remaining = crate::release_info::CONTROLS_HIDE_SECONDS - (time - app.ui_activity);
    let reveal_only = std::mem::take(&mut app.player_reveal);
    let visible = (keep || remaining > 0.0) && !reveal_only && !boosting;
    app.player_chrome = visible;
    let error = app
        .player_error
        .clone()
        .or_else(|| platform_error(app.settings.language));
    if !visible && error.is_none() {
        #[cfg(windows)]
        app.desktop_overlay.hide();
        app.set_video_cutouts(&[]);
        app.audio_menu_open = false;
        app.sub_menu_open = false;
        app.player_menu_navigation = false;
        dismiss_menus(app, &ctx);
        crate::ui::mobile::focus::clear_activation();
        ctx.set_cursor_icon(egui::CursorIcon::None);
        return;
    }
    if !keep && remaining > 0.0 {
        ctx.request_repaint_after(Duration::from_secs_f64(remaining));
    }

    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let mut layers = Vec::with_capacity(4);
    {
        let scrim = Color32::from_hex(&a.live_scrim_color).expect("bundled live scrim color");
        let scrim = if crate::theme::is_cinema(&ctx.style().visuals) {
            Color32::from_black_alpha(scrim.a())
        } else {
            scrim
        };
        let height = if handheld_live {
            full.bottom() - bottom.top() + 40.0
        } else {
            (a.live_scrim_height + if stacked_live { 76.0 } else { 0.0 }) * s
        };
        layers.push(player_scrim(&ctx, full, height, scrim));
    }
    if live {
        let (back, layer) = live_back(&ctx, back_bounds, s, language);
        if back {
            dismiss_menus(app, &ctx);
            app.back_from_player();
            return;
        }
        layers.push(layer);
    } else {
        let (back, layer) = pane(&ctx, "top", title, s, |ui| {
            let center = title.center().y;
            let control = |offset: f32, width: f32| {
                Rect::from_min_size(
                    pos2(title.left() + offset * s, center - 20.0 * s),
                    vec2(width, 40.0) * s,
                )
            };
            let back = button(
                ui,
                "back",
                control(12.0, 113.0),
                t("← Zurück", "← Back"),
                22.0 * s,
                false,
            );
            let favorite_x = title.width() / s - if cfg!(windows) { 108.0 } else { 54.0 };
            if !app.playing_trailer() {
                let favorite = app.is_favorite(&item.progress_key);
                let favorite_rect = control(favorite_x, 42.0);
                if button(ui, "favorite", favorite_rect, "", 24.0 * s, favorite) {
                    app.toggle_favorite(&item.progress_key);
                }
                let marked = app.is_favorite(&item.progress_key);
                super::draw_favorite_star(
                    ui,
                    favorite_rect.center(),
                    (13.0 * s).max(6.0),
                    marked,
                    if marked {
                        Color32::from_rgb(255, 211, 107)
                    } else {
                        Palette::of(ui).text
                    },
                );
            }
            #[cfg(windows)]
            if button(
                ui,
                "fullscreen",
                control(title.width() / s - 54.0, 42.0),
                "⛶",
                22.0 * s,
                false,
            ) {
                app.fullscreen = !app.fullscreen;
                ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(app.fullscreen));
            }
            let label = if item.kind == PlayKind::Episode {
                t("SERIE", "SERIES")
            } else {
                t("FILM", "MOVIE")
            };
            let left = title.left() + 144.0 * s;
            let available = (favorite_x - 160.0) * s;
            line(
                ui,
                pos2(left, center - 12.0 * s),
                available,
                label,
                15.0 * s,
                false,
            );
            line(
                ui,
                pos2(left, center + 9.0 * s),
                available,
                &item.title,
                25.0 * s,
                true,
            );
            back
        });
        if back {
            dismiss_menus(app, &ctx);
            app.back_from_player();
            return;
        }
        layers.push(layer);
    }

    let (position, duration, paused) = app
        .player
        .as_ref()
        .map(|player| (player.position, player.duration, player.paused))
        .unwrap_or_default();
    let next = app.next_episode(&item.progress_key);
    let play_icon = if paused { "▶" } else { "⏸" };
    let (action, layer) = pane(&ctx, "transport", bottom, s, |ui| {
        if ctx.data_mut(|data| {
            let id = Id::new("player-focus-transport");
            let focus = data.get_temp::<bool>(id).unwrap_or(false);
            data.remove::<bool>(id);
            focus
        }) {
            crate::ui::mobile::focus::request_id(ui.id().with(if live {
                4_usize
            } else {
                1_usize
            }));
        }
        let mut action = None;
        if !live {
            let mut controls = vec![
                (4, "Audio", 78.0),
                (3, t("Bildformat", "Aspect ratio"), 118.0),
            ];
            if next.is_some() {
                controls.push((5, t("Nächste Folge", "Next episode"), 132.0));
            }
            let gap = 7.0;
            let total = controls
                .iter()
                .map(|&(_, _, width)| width + gap)
                .sum::<f32>()
                - gap;
            let mut x = bottom.right() - (total + 12.0) * s;
            let row_y = bottom.bottom() - 43.0 * s;
            for (i, name, width) in controls {
                let r = Rect::from_min_size(pos2(x, row_y), vec2(width, 34.0) * s);
                if button(
                    ui,
                    i,
                    r,
                    name,
                    a.player_button_font * 0.88 * s,
                    i == 3 && aspect_open,
                ) {
                    action = Some(i);
                }
                x += (width + gap) * s;
            }
        }
        if live {
            let s = live_scale;
            let utc = chrono::Utc::now().timestamp();
            let channel_id = item
                .progress_key
                .strip_prefix("live:")
                .and_then(|id| id.parse::<u32>().ok());
            let channel = channel_id
                .and_then(|id| app.library.channels.iter().find(|entry| entry.id == id))
                .map(|entry| (entry.id, entry.num, entry.logo.clone()));
            let y = if stacked_live {
                bottom.bottom() - live_row_height * 0.5
            } else {
                bottom.center().y
            };
            let hints_left = bottom.right() - (if cfg!(windows) { 855.0 } else { 740.0 }) * s;
            let hint_min = if stacked_live {
                bottom.left()
            } else {
                hints_left
            };
            let hint_top = if stacked_live {
                bottom.top()
            } else {
                y - 24.0 * s
            };
            let hint_bounds = Rect::from_min_max(
                pos2(hint_min, hint_top),
                pos2(bottom.right(), hint_top + hint_height),
            );
            let mut title_left = bottom.left() + 4.0 * s;
            if let Some((_, number, _)) = &channel {
                if *number != 0 {
                    let galley = ui.painter().layout_no_wrap(
                        number.to_string(),
                        super::mobile::tokens::bold(a.live_number_font * s),
                        Palette::of(ui).text,
                    );
                    let width = galley.size().x;
                    ui.painter().galley(
                        pos2(title_left, y - galley.size().y * 0.5),
                        galley,
                        Palette::of(ui).text,
                    );
                    title_left += width + 26.0 * s;
                }
            }
            if let Some((id, _, logo)) = channel.filter(|(_, _, logo)| !logo.is_empty()) {
                let rect = Rect::from_center_size(
                    pos2(title_left + a.live_logo_width * s * 0.5, y),
                    vec2(a.live_logo_width, a.live_logo_height) * s,
                );
                super::mobile::components::thumb(
                    app,
                    ui,
                    &format!("logo:{id}"),
                    &logo,
                    rect,
                    &item.title,
                );
                title_left += (a.live_logo_width + 26.0) * s;
            }
            let title_right = if stacked_live {
                bottom.right()
            } else {
                hints_left
            };
            let available = (title_right - title_left - 14.0 * s).max(1.0);
            let now = channel_id
                .and_then(|id| app.epg_for(id))
                .and_then(|entries| {
                    entries
                        .iter()
                        .find(|entry| entry.start <= utc && utc < entry.end)
                });
            if let Some(now) = now {
                line(
                    ui,
                    pos2(title_left, y - 23.0 * s),
                    available,
                    &item.title,
                    a.live_title_font * s,
                    true,
                );
                line(
                    ui,
                    pos2(title_left, y + 27.0 * s),
                    available,
                    &now.title,
                    a.live_programme_font * s,
                    false,
                );
            } else {
                line(
                    ui,
                    pos2(title_left, y),
                    available,
                    &item.title,
                    a.live_title_font * s,
                    true,
                );
            }
            return live_hints(
                ui,
                app,
                hint_bounds,
                s,
                app.is_favorite(&item.progress_key),
                handheld_live,
            )
            .map(|key| match key {
                egui::Key::F1 => 8,
                egui::Key::F2 => 6,
                egui::Key::F3 => 7,
                _ => 9,
            });
        }
        let y = bottom.top() + 29.0 * s;
        let play = Rect::from_center_size(pos2(bottom.left() + 39.0 * s, y), vec2(51.0, 36.0) * s);
        if button(ui, 1_usize, play, play_icon, a.player_button_font * s, true) {
            action = Some(1);
        }
        let track = Rect::from_min_max(
            pos2(bottom.left() + 188.0 * s, y - 4.0 * s),
            pos2(bottom.right() - 130.0 * s, y + 4.0 * s),
        );
        let mut scrub = None;
        if duration.is_finite() && duration > 0.0 && track.is_positive() {
            let hit_height = if cfg!(target_os = "android") {
                44.0
            } else if handheld {
                40.0
            } else {
                28.0 * s
            };
            let hit = ui.interact(
                Rect::from_center_size(track.center(), vec2(track.width(), hit_height)),
                seek_id,
                if handheld && !cfg!(target_os = "android") {
                    Sense::drag()
                } else {
                    Sense::click_and_drag()
                },
            );
            let cancelled = ctx.input(|input| {
                !input.focused
                    || input.events.iter().any(|event| {
                        matches!(
                            event,
                            egui::Event::Touch {
                                phase: egui::TouchPhase::Cancel,
                                ..
                            }
                        )
                    })
            });
            if let Some(pointer) = hit.interact_pointer_pos().filter(|_| !cancelled) {
                let target = scrub_time(track, pointer.x, duration);
                if handheld && hit.dragged() {
                    scrub = Some(target);
                }
                if hit.clicked() || hit.drag_stopped() {
                    if let Some(player) = &app.player {
                        player.mpv.seek_absolute(target);
                        if handheld {
                            ctx.data_mut(|data| data.insert_temp(seek_id, (target, time + 1.0)));
                        }
                    }
                }
            }
        }
        let pending = ctx.data(|data| data.get_temp::<(f64, f64)>(seek_id));
        let settling = pending.filter(|(target, expires)| {
            handheld && time < *expires && (target - position).abs() > 0.8
        });
        if pending.is_some() && settling.is_none() {
            ctx.data_mut(|data| data.remove::<(f64, f64)>(seek_id));
        }
        let displayed_position = scrub
            .or(settling.map(|(target, _)| target))
            .unwrap_or(position);
        let start = match scrub {
            Some(target) => scrub_label(target),
            None => super::fmt_time(displayed_position),
        };
        let end = super::fmt_time(duration);
        line(
            ui,
            pos2(bottom.left() + 78.0 * s, y),
            102.0 * s,
            &start,
            23.0 * s,
            false,
        );
        line(
            ui,
            pos2(bottom.right() - 115.0 * s, y),
            100.0 * s,
            &end,
            23.0 * s,
            false,
        );
        let fraction = if duration > 0.0 {
            (displayed_position / duration) as f32
        } else {
            0.0
        }
        .clamp(0.0, 1.0);
        let p = Palette::of(ui);
        ui.painter()
            .rect_filled(track, 3.0 * s, p.muted.gamma_multiply(0.7));
        ui.painter().rect_filled(
            Rect::from_min_size(track.min, vec2(track.width() * fraction, track.height())),
            3.0 * s,
            p.focus,
        );
        if duration > 0.0 {
            let thumb = pos2(track.left() + track.width() * fraction, y);
            ui.painter().circle_filled(
                thumb,
                if scrub.is_some() { 8.0 * s } else { 6.0 * s },
                p.text,
            );
            if scrub.is_some() {
                let size = vec2(
                    (110.0 * s).max(88.0).min(safe.width()),
                    (30.0 * s).max(28.0),
                );
                let x = thumb
                    .x
                    .clamp(safe.left() + size.x / 2.0, safe.right() - size.x / 2.0);
                let badge =
                    Rect::from_center_size(pos2(x, thumb.y - size.y / 2.0 - 16.0 * s), size);
                let painter = ctx.layer_painter(ui.layer_id());
                painter.rect_filled(badge, size.y / 2.0, Color32::from_black_alpha(224));
                painter.text(
                    badge.center(),
                    Align2::CENTER_CENTER,
                    start,
                    super::mobile::tokens::medium((17.0 * s).max(15.0)),
                    Color32::WHITE,
                );
            }
        }
        action
    });
    layers.push(layer);
    match action {
        Some(1) => {
            if let Some(player) = &app.player {
                player.mpv.toggle_pause();
            }
        }
        Some(3) => {
            aspect_open = !aspect_open;
            app.audio_menu_open = false;
            app.sub_menu_open = false;
            if aspect_open {
                ctx.data_mut(|data| data.insert_temp(Id::new("desktop-aspect-focus"), true));
            }
        }
        Some(4) => {
            app.audio_menu_open = true;
            aspect_open = false;
        }
        Some(5) => {
            if let Some(next) = next {
                if app.untracked_playback {
                    app.play_untracked(next);
                } else {
                    app.play(next);
                }
            }
        }
        Some(6) => {
            dismiss_menus(app, &ctx);
            app.open_live_list();
            return;
        }
        Some(7) => app.toggle_favorite(&item.progress_key),
        Some(8) => {
            dismiss_menus(app, &ctx);
            super::parental::open_management(app);
            return;
        }
        Some(9) => cycle_live_aspect(app, &ctx),
        _ => {}
    }
    if aspect_open {
        let aspects = [
            DesktopAspect::Auto,
            DesktopAspect::Fit,
            DesktopAspect::Fill,
            DesktopAspect::Stretch,
        ];
        let entries = aspects.map(|value| {
            (
                aspect_label(value, language),
                140.0,
                app.settings.desktop_aspect == value,
            )
        });
        let (selected, layer) = popup_row(&ctx, "aspect", bottom, s, &entries);
        layers.push(layer);
        if let Some(value) = selected.and_then(|index| aspects.get(index).copied()) {
            apply_aspect(app, &ctx, value);
            aspect_open = false;
        }
    }
    ctx.data_mut(|data| data.insert_temp(aspect_menu, aspect_open));
    if app.audio_menu_open || app.sub_menu_open {
        layers.push(track_menu(app, &ctx, title, bottom, s));
    }
    let aspect_toast = Id::new("player-aspect-toast");
    if let Some(until) = ctx.data(|data| data.get_temp::<f64>(aspect_toast)) {
        if until > time {
            ctx.request_repaint_after(Duration::from_secs_f64(until - time));
            let size = vec2((242.0 * s).max(140.0), (54.0 * s).max(34.0));
            let rect = Rect::from_center_size(
                pos2(safe.center().x, safe.top() + safe.height() * 0.14),
                size,
            );
            let (_, layer) = pane(&ctx, "aspect-toast", rect, s, |ui| {
                ui.painter().text(
                    rect.center(),
                    Align2::CENTER_CENTER,
                    aspect_label(app.settings.desktop_aspect, language),
                    FontId::proportional((28.0 * s).max(17.0)),
                    Palette::of(ui).text,
                );
            });
            layers.push(layer);
        } else {
            ctx.data_mut(|data| data.remove::<f64>(aspect_toast));
        }
    }
    if let Some(error) = &error {
        let rect = Rect::from_center_size(full.center(), vec2(820.0, 132.0) * s);
        let (_, layer) = pane(&ctx, "error", rect, s, |ui| {
            line(
                ui,
                rect.left_center() + vec2(28.0 * s, 0.0),
                rect.width() - 56.0 * s,
                error,
                25.0 * s,
                true,
            );
        });
        layers.push(layer);
    }
    #[cfg(windows)]
    let composited = !app.palette_open
        && video.is_some_and(|handle| app.desktop_overlay.paint(&ctx, handle, &layers));
    #[cfg(windows)]
    if composited {
        app.set_video_cutouts(&[]);
    } else {
        // If the window system cannot composite a layer, keep every player
        // control usable with the existing native video region mechanism.
        let holes: Vec<_> = layers
            .iter()
            .filter(|(layer, _)| layer.id != Id::new("player-scrim"))
            .map(|(_, r)| {
                let origin = (r.min - full.min) * ppp;
                (
                    (origin.x.round() as i32),
                    (origin.y.round() as i32),
                    (r.width() * ppp).round() as i32,
                    (r.height() * ppp).round() as i32,
                )
            })
            .collect();
        app.set_video_cutouts(&holes);
    }
}

fn scrub_time(track: Rect, x: f32, duration: f64) -> f64 {
    f64::from(((x - track.left()) / track.width()).clamp(0.0, 1.0)) * duration
}

fn scrub_label(seconds: f64) -> String {
    let seconds = seconds.max(0.0) as u64;
    format!(
        "{:02}:{:02}:{:02}",
        seconds / 3600,
        seconds / 60 % 60,
        seconds % 60
    )
}

fn platform_error(_language: crate::types::AppLanguage) -> Option<String> {
    #[cfg(target_os = "android")]
    return crate::platform::android::render::last_error();
    #[cfg(target_os = "ios")]
    return crate::platform::ios::bridge::playback_error(_language, false);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    None
}

fn track_menu(
    app: &mut App,
    ctx: &Context,
    title: Rect,
    bottom: Rect,
    scale: f32,
) -> (LayerId, Rect) {
    let s = scale.min(bottom.width() / 660.0);
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let padding = 18.0 * s;
    let gap = 12.0 * s;
    let header_height = 48.0 * s;
    let row_height = 44.0 * s;
    let track_count = app.player.as_ref().map_or(0, |player| {
        if app.sub_menu_open {
            player.sub_tracks.len()
        } else {
            player.audio_tracks.len()
        }
    });
    let content_top = padding + header_height + gap;
    let wanted =
        content_top + (track_count + 1) as f32 * row_height + track_count as f32 * gap + padding;
    let available =
        (bottom.top() - title.bottom() - 30.0 * s).max(content_top + row_height + padding);
    let h = wanted.min(available).min(450.0 * s);
    let rect = Rect::from_min_size(
        pos2(bottom.center().x - 330.0 * s, bottom.top() - h - 14.0 * s),
        vec2(660.0 * s, h),
    );
    let (_, layer) = pane(ctx, "tracks", rect, s, |ui| {
        crate::ui::mobile::focus::begin_modal(0);
        let button_width = (rect.width() - 2.0 * padding - 2.0 * gap) / 3.0;
        let tab = |index: f32| {
            Rect::from_min_size(
                rect.min + vec2(padding + index * (button_width + gap), padding),
                vec2(button_width, header_height),
            )
        };
        let font_size = 23.0 * s;
        if button(
            ui,
            "audio",
            tab(0.0),
            t("Ton", "Audio"),
            font_size,
            app.audio_menu_open,
        ) {
            app.audio_menu_open = true;
            app.sub_menu_open = false;
        }
        if button(
            ui,
            "subtitles",
            tab(1.0),
            t("Untertitel", "Subtitles"),
            font_size,
            app.sub_menu_open,
        ) {
            app.audio_menu_open = false;
            app.sub_menu_open = true;
        }
        if button(
            ui,
            "close",
            tab(2.0),
            t("Schließen", "Close"),
            font_size,
            false,
        ) {
            app.audio_menu_open = false;
            app.sub_menu_open = false;
        }
        let area = Rect::from_min_max(
            rect.min + vec2(padding, content_top),
            rect.max - vec2(padding, padding),
        );
        let mut content = ui.child_ui(area, Layout::top_down(Align::Min));
        content.spacing_mut().item_spacing.y = gap;
        content.spacing_mut().interact_size.y = row_height;
        for style in [egui::TextStyle::Body, egui::TextStyle::Button] {
            if let Some(font) = content.style_mut().text_styles.get_mut(&style) {
                font.size = font_size;
            }
        }
        let visuals = content.visuals_mut();
        let p = Palette::of(ui);
        visuals.override_text_color = Some(p.text);
        for (widget, color) in [
            (&mut visuals.widgets.inactive, p.button),
            (&mut visuals.widgets.hovered, p.primary),
            (&mut visuals.widgets.active, p.primary),
        ] {
            widget.bg_fill = color;
            widget.weak_bg_fill = color;
            widget.fg_stroke.color = p.text;
            widget.bg_stroke = Stroke::new(1.0_f32, p.focus);
            widget.rounding = 8.0.into();
        }
        egui::ScrollArea::vertical()
            .max_height(area.height())
            .show(&mut content, |ui| {
                if app.audio_menu_open {
                    let changed = ui
                        .horizontal(|ui| {
                            let label = ui.add_sized(
                                [area.width() * 0.30, row_height],
                                egui::Label::new(t("Lautstärke", "Volume")),
                            );
                            ui.spacing_mut().slider_width =
                                (ui.available_width() - 72.0 * s).max(1.0);
                            let slider = ui
                                .add(egui::Slider::new(&mut app.volume, 0..=100))
                                .labelled_by(label.id);
                            let delta = crate::ui::mobile::focus::slider(ui, &slider);
                            app.volume = (app.volume + i64::from(delta)).clamp(0, 100);
                            slider.changed() || delta != 0
                        })
                        .inner;
                    if changed {
                        if let Some(player) = &app.player {
                            player.mpv.set_volume(app.volume);
                        }
                    }
                }
                if let Some(player) = &app.player {
                    let subtitles = app.sub_menu_open;
                    if subtitles {
                        let off = ui.add_sized(
                            [ui.available_width(), row_height],
                            egui::SelectableLabel::new(player.current_sub == 0, t("Aus", "Off")),
                        );
                        if crate::ui::mobile::focus::clicked(ui, &off) {
                            player.mpv.disable_sub();
                        }
                    }
                    let (tracks, selected) = if subtitles {
                        (&player.sub_tracks, player.current_sub)
                    } else {
                        (&player.audio_tracks, player.current_audio)
                    };
                    for track in tracks {
                        let row = ui.add_sized(
                            [ui.available_width(), row_height],
                            egui::SelectableLabel::new(track.id == selected, track.label()),
                        );
                        if crate::ui::mobile::focus::clicked(ui, &row) {
                            if subtitles {
                                player.mpv.set_sub_track(track.id);
                            } else {
                                player.mpv.set_audio_track(track.id);
                            }
                        }
                    }
                }
            });
    });
    layer
}

#[cfg(test)]
mod tests {
    use super::*;

    fn luminance(rgb: [f64; 3]) -> f64 {
        rgb.into_iter()
            .zip([0.2126, 0.7152, 0.0722])
            .map(|(c, w)| {
                w * if c <= 0.04045 {
                    c / 12.92
                } else {
                    ((c + 0.055) / 1.055).powf(2.4)
                }
            })
            .sum()
    }

    #[test]
    fn all_player_labels_keep_contrast_over_the_brightest_backdrop() {
        for p in [Palette::shared(), &Palette::GREY] {
            let rgb = |color: Color32| {
                let [r, g, b, _] = color.to_srgba_unmultiplied();
                [r, g, b].map(|value| f64::from(value) / 255.0)
            };
            let alpha = f64::from(p.panel.a()) / 255.0;
            assert!(alpha > 0.7 && alpha < 0.95);
            // White maximizes every RGB channel after compositing.
            let bright_scene = rgb(p.panel).map(|value| value * alpha + (1.0 - alpha));
            for (foreground, background) in [
                (p.muted, bright_scene),
                (p.text, bright_scene),
                (p.text, rgb(p.button)),
                (p.text, rgb(p.primary)),
            ] {
                let ratio = (luminance(rgb(foreground)) + 0.05) / (luminance(background) + 0.05);
                assert!(ratio > 4.5, "player text contrast: {ratio:.2}");
            }
        }
    }
}
