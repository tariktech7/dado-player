//! Desktop presentation of the Samsung shell, with native playback unchanged.
use crate::{
    app::{App, View},
    theme, ui,
};
use egui::{
    pos2, vec2, Align, Align2, Color32, Context, FontId, Id, LayerId, Layout, Order, Rect,
    RichText, Sense, Ui,
};
use serde::Deserialize;
use std::sync::OnceLock;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Appearance {
    pub reference_width: f32,
    pub navigation_expanded: f32,
    pub navigation_edge: f32,
    pub live_preview_edge: f32,
    pub navigation_collapsed: f32,
    pub category_width: f32,
    pub live_preview_width: f32,
    pub catalog_poster_width: f32,
    pub classic_category_share: f32,
    pub classic_poster_width: f32,
    pub classic_poster_row_height: f32,
    pub classic_live_category_share: f32,
    pub classic_live_preview_share: f32,
    pub classic_header_height: f32,
    pub control_radius: f32,
    pub settings_panel_radius: f32,
    pub settings_panel_width: f32,
    pub settings_body_font: f32,
    pub settings_control_height: f32,
    pub classic_dashboard_height: f32,
    pub classic_dashboard_icon_size: f32,
    pub classic_dashboard_title_size: f32,
    pub classic_dashboard_gap: f32,
    pub classic_action_height: f32,
    pub classic_dashboard_live_share: f32,
    pub classic_category_font: f32,
    pub classic_channel_font: f32,
    pub classic_gap: f32,
    pub navigation_row_height: f32,
    pub navigation_font: f32,
    pub heading_font: f32,
    pub catalog_heading_font: f32,
    pub channel_row_height: f32,
    pub channel_name_font: f32,
    pub epg_font: f32,
    pub navigation_duration_ms: f32,
    pub page_transition_ms: f32,
    pub page_transition_distance: f32,
    pub navigation_hover_close_ms: f64,
    pub refresh_feedback_ms: f32,
    pub refresh_spin_ms: f32,
    pub remote_shortcuts: [RemoteShortcut; 4],
    pub navigation_easing: [f32; 4],
    pub player_top_height: f32,
    pub player_controls_height: f32,
    pub player_top_inset_x: f32,
    pub player_top_inset_y: f32,
    pub player_controls_inset_x: f32,
    pub player_controls_inset_y: f32,
    pub player_panel_color: String,
    pub live_scrim_color: String,
    pub live_scrim_height: f32,
    pub live_controls_height: f32,
    pub live_logo_width: f32,
    pub live_logo_height: f32,
    pub live_number_font: f32,
    pub live_title_font: f32,
    pub live_programme_font: f32,
    pub live_shortcut_font: f32,
    pub live_shortcut_dot: f32,
    pub player_button_color: String,
    pub player_primary_color: String,
    pub player_focus_color: String,
    pub player_text_color: String,
    pub player_muted_color: String,
    pub player_top_max_width: f32,
    pub player_controls_max_width: f32,
    pub player_border_color: String,
    pub player_button_height: f32,
    pub player_button_font: f32,
    pub player_popup_padding: f32,
    pub player_popup_gap: f32,
    pub player_popup_offset: f32,
    pub player_corner_radius: f32,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteShortcut {
    pub(super) key: String,
    pub(super) color: String,
    pub(super) de: String,
    pub(super) en: String,
}
pub fn appearance() -> &'static Appearance {
    static A: OnceLock<Appearance> = OnceLock::new();
    A.get_or_init(|| {
        serde_json::from_str(include_str!("../../shared/shell-appearance.json"))
            .expect("bundled shell appearance")
    })
}
pub fn active(ctx: &Context) -> bool {
    ctx.data(|data| data.get_temp::<bool>(Id::new("shared-landscape-shell")))
        .unwrap_or_else(|| cfg!(windows) && !ui::mobile::active(ctx))
}
pub fn scale(ctx: &Context) -> f32 {
    let screen = safe_rect(ctx, false);
    (screen.width() / appearance().reference_width)
        .min(screen.height() / 840.0)
        .clamp(0.28, 1.25)
}

pub(super) fn browse_scale(ui: &Ui) -> f32 {
    if active(ui.ctx()) {
        scale(ui.ctx()).clamp(0.9, 1.25)
    } else {
        1.0
    }
}

pub(super) fn browse_column(ui: &mut Ui, content: impl FnOnce(&mut Ui)) {
    let width = (ui.ctx().screen_rect().width() * 0.68).clamp(640.0, 1180.0);
    let inset = if active(ui.ctx()) {
        ((ui.available_width() - width) * 0.5).max(0.0)
    } else {
        0.0
    };
    egui::Frame::none()
        .inner_margin(egui::Margin::symmetric(inset, 0.0))
        .show(ui, content);
}
pub(crate) fn safe_rect(ctx: &Context, keyboard: bool) -> Rect {
    let r = ctx.screen_rect();
    let i = crate::platform::insets();
    let ppp = ctx.pixels_per_point();
    let bottom = if keyboard {
        i.bottom
    } else {
        (i.bottom - i.ime).max(0.0)
    };
    Rect::from_min_max(
        pos2(r.left() + i.left / ppp, r.top() + i.top / ppp),
        pos2(
            (r.right() - i.right / ppp).max(r.left() + i.left / ppp + 1.0),
            (r.bottom() - bottom / ppp).max(r.top() + i.top / ppp + 1.0),
        ),
    )
}
pub(crate) fn handheld() -> bool {
    cfg!(any(target_os = "android", target_os = "ios"))
        && !crate::platform::tv_device()
        && !crate::platform::tv_scaled()
}

pub(super) fn handheld_type(size: f32, minimum: f32) -> f32 {
    if handheld() {
        (size * 1.25).max(minimum)
    } else {
        size
    }
}
pub(super) fn handheld_size(size: f32, minimum: f32) -> f32 {
    if handheld() {
        size.max(minimum)
    } else {
        size
    }
}
pub(crate) fn category_width(width: f32, scale: f32) -> f32 {
    handheld_size(appearance().category_width * scale, 128.0).min(width * 0.33)
}

pub(super) fn search_field(
    ui: &mut Ui,
    value: &mut String,
    hint: &str,
    remote: bool,
    height: f32,
) -> egui::Response {
    let font = handheld().then(|| FontId::proportional(15.0));
    let response = ui.add_sized(
        [ui.available_width().max(1.0), height],
        super::text_field(value, hint, font, |edit| edit),
    );
    if remote && ui::mobile::focus::clicked(ui, &response) {
        response.request_focus();
    }
    if response.has_focus() {
        ui.data_mut(|data| data.insert_temp(Id::new("desktop-search-editor"), response.id));
    }
    if response.gained_focus() {
        crate::platform::set_input_type(1);
        crate::platform::seed_ime(value);
    }
    #[cfg(target_os = "ios")]
    {
        if let Some(edited) = crate::platform::ios::bridge::edited(response.id.value()) {
            *value = edited;
        }
        crate::platform::ios::bridge::edit(ui, &response, hint, value, 0);
    }
    response
}

pub(super) fn browse_shortcuts(
    ui: &Ui,
    header: Rect,
    view: View,
    language: crate::types::AppLanguage,
) {
    let labels = match view {
        View::Live => [
            language.text("Elternsperre", "Parental lock"),
            language.text("Kategorien", "Categories"),
            language.text("Favorit", "Favorite"),
            language.text("Vollbild", "Fullscreen"),
        ],
        _ => [
            language.text("Elternsperre", "Parental lock"),
            language.text("Suche", "Search"),
            language.text("Favorit", "Favorite"),
            language.text("Sortierung", "Sort"),
        ],
    };
    let color = theme::muted(ui);
    let scale = scale(ui.ctx()).min(header.width() / 460.0).max(0.65);
    let painter = ui
        .painter()
        .with_clip_rect(header.intersect(ui.clip_rect()));
    let mut x = header.right();
    for (shortcut, label) in appearance().remote_shortcuts.iter().zip(labels).rev() {
        let label = if cfg!(windows) {
            format!("{} {label}", shortcut.key)
        } else {
            label.into()
        };
        let galley = painter.layout_no_wrap(label, FontId::proportional(18.0 * scale), color);
        x -= galley.size().x;
        painter.galley(
            pos2(x, header.center().y - galley.size().y * 0.5),
            galley,
            color,
        );
        x -= 12.0 * scale;
        let dot = Color32::from_hex(&shortcut.color).expect("bundled shortcut color");
        painter.circle_filled(pos2(x, header.center().y), 4.5 * scale, dot);
        x -= 15.0 * scale;
    }
}

fn ease(x: f32) -> f32 {
    let [x1, y1, x2, y2] = appearance().navigation_easing;
    let curve = |t: f32, a: f32, b: f32| {
        3.0 * (1.0 - t).powi(2) * t * a + 3.0 * (1.0 - t) * t * t * b + t.powi(3)
    };
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..16 {
        let t = (lo + hi) * 0.5;
        if curve(t, x1, x2) < x {
            lo = t;
        } else {
            hi = t;
        }
    }
    curve((lo + hi) * 0.5, y1, y2)
}
#[derive(Clone, Copy)]
struct Motion {
    target: f32,
    from: f32,
    started: f64,
}
impl Motion {
    fn offset(self, now: f64) -> f32 {
        let t = ((now - self.started) * 1000.0 / f64::from(appearance().navigation_duration_ms))
            .clamp(0.0, 1.0) as f32;
        if t >= 1.0 {
            0.0
        } else {
            self.from * (1.0 - ease(t))
        }
    }
    fn retarget(&mut self, target: f32, now: f64) {
        if (target - self.target).abs() > 0.1 {
            self.from = self.target + self.offset(now) - target;
            self.target = target;
            self.started = now;
        }
    }
}
fn motion(ctx: &Context, target: f32) -> f32 {
    let now = ctx.input(|i| i.time);
    let id = Id::new("desktop-shell-motion");
    let mut m = ctx.data(|d| d.get_temp::<Motion>(id)).unwrap_or(Motion {
        target,
        from: 0.0,
        started: now,
    });
    if handheld() || reduced_motion(ctx) {
        m = Motion {
            target,
            from: 0.0,
            started: now,
        };
    } else {
        m.retarget(target, now);
    }
    let offset = m.offset(now);
    if offset.abs() > 0.05 {
        ctx.request_repaint();
    }
    ctx.data_mut(|d| {
        d.insert_temp(id, m);
        d.insert_temp(Id::new("desktop-column-offset"), offset);
    });
    offset
}
pub fn reduced_motion(ctx: &Context) -> bool {
    #[cfg(target_os = "windows")]
    {
        let now = ctx.input(|i| i.time);
        let id = Id::new("desktop-reduced-motion");
        if let Some((when, value)) = ctx.data(|d| d.get_temp::<(f64, bool)>(id)) {
            if now - when < 1.0 {
                return value;
            }
        }
        let value = crate::platform::windows::sys::reduced_motion();
        ctx.data_mut(|d| d.insert_temp(id, (now, value)));
        value
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = ctx;
        false
    }
}
pub fn offset(ctx: &Context) -> f32 {
    ctx.data(|d| d.get_temp::<f32>(Id::new("desktop-column-offset")))
        .unwrap_or(0.0)
}
pub(super) fn page_offset(app: &App, ctx: &Context, scale: f32) -> f32 {
    let page = (app.view as u8, app.settings_section);
    let now = ctx.input(|input| input.time);
    let backwards = app.view == View::Home || (app.view == View::Settings && page.1.is_none());
    let reduce = reduced_motion(ctx);
    let (start, distance) = ctx.data_mut(|data| {
        let id = Id::new("desktop-page-transition");
        let (previous, start, distance) = data
            .get_temp::<((u8, Option<usize>), f64, f32)>(id)
            .unwrap_or((page, now, 0.0));
        let (start, distance) = if reduce {
            (now, 0.0)
        } else if previous != page {
            (now, if backwards { -1.0 } else { 1.0 })
        } else {
            (start, distance)
        };
        data.insert_temp(id, (page, start, distance));
        (start, distance)
    });
    let a = appearance();
    let remaining = (1.0 - ((now - start) * 1000.0) as f32 / a.page_transition_ms).clamp(0.0, 1.0);
    let dx = distance * a.page_transition_distance * scale.max(0.48) * remaining.powi(3);
    if dx.abs() > 0.05 {
        ctx.request_repaint();
        dx
    } else {
        0.0
    }
}

pub fn heading(ui: &mut Ui, text: &str) -> Rect {
    let s = scale(ui.ctx());
    let h = handheld_size(60.0 * s, 32.0);
    let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), h), Sense::hover());
    ui::mobile::components::draw_line(
        ui,
        pos2(r.left(), r.center().y),
        text,
        ui::mobile::tokens::bold(handheld_type(appearance().heading_font * s, 21.0)),
        ui.visuals().text_color(),
        r.width(),
    );
    r
}

pub(super) fn back_button(ui: &mut Ui, label: &str) -> egui::Response {
    let height = ui.spacing().interact_size.y;
    compact_back_button(ui, label, height)
}

pub(super) fn compact_back_button(ui: &mut Ui, label: &str, height: f32) -> egui::Response {
    let (fill, ink) = theme::primary(ui);
    let (accent, edge) = if theme::is_black(ui) {
        (fill, egui::Stroke::NONE)
    } else if theme::is_cinema(ui.visuals()) {
        (Color32::from_white_alpha(44), egui::Stroke::NONE)
    } else {
        let edge = egui::Stroke::new(1.5_f32, Color32::from_white_alpha(180));
        (fill, edge)
    };
    let response = ui
        .scope(|ui| {
            let scale = scale(ui.ctx());
            ui.spacing_mut().button_padding = vec2((12.0 * scale).max(8.0), 2.0);
            ui.spacing_mut().interact_size.y = height;
            ui.visuals_mut().widgets.hovered.expansion = 0.0;
            ui.visuals_mut().widgets.active.expansion = 0.0;
            ui.add(
                egui::Button::new(
                    egui::RichText::new(label)
                        .size(handheld_type(20.0 * scale, 15.0))
                        .strong()
                        .color(ink),
                )
                .fill(accent)
                .stroke(edge),
            )
        })
        .inner;
    if response.has_focus() || ui::mobile::focus::focused_id() == Some(response.id) {
        ui::mobile::focus::paint_ring(
            ui,
            response.rect,
            ui.style().interact(&response).rounding,
            2.5,
        );
    }
    response
}
pub fn catalog_heading(ui: &mut Ui, text: &str) -> Rect {
    let s = scale(ui.ctx());
    let h = handheld_size(40.0 * s, 30.0);
    let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), h), Sense::hover());
    ui::mobile::components::draw_line(
        ui,
        pos2(r.left(), r.center().y),
        text,
        ui::mobile::tokens::bold(handheld_type(appearance().catalog_heading_font * s, 19.0)),
        ui.visuals().text_color(),
        r.width(),
    );
    r
}
/// FLIP: calculate layout once at its destination, then translate its paint/input
/// layer. Text is never scaled and a reversal starts at the current position.
pub fn column<R>(
    ui: &mut Ui,
    rect: Rect,
    name: &str,
    dx: f32,
    render: impl FnOnce(&mut Ui) -> R,
) -> R {
    let content =
        if name.ends_with("categories") || name == "live-channels" || name == "catalog-posters" {
            rect.shrink(6.0 * scale(ui.ctx()))
        } else {
            rect
        };
    let paint_bounds = if name == "classic-header" {
        rect.expand(5.0)
    } else {
        rect
    };
    let clip = paint_bounds.intersect(ui.clip_rect());
    if handheld() {
        // Touch columns stay in one hit-test layer. An Area can retain a
        // previous frame's bounds after the navigation width changes.
        let mut child = ui.child_ui_with_id_source(
            content.translate(vec2(dx, 0.0)),
            Layout::top_down(Align::Min),
            name,
        );
        child.set_clip_rect(clip);
        return render(&mut child);
    }
    let layer = LayerId::new(Order::Middle, Id::new(("desktop-column", ui.id(), name)));
    ui.ctx().set_transform_layer(
        layer,
        egui::emath::TSTransform::from_translation(vec2(dx, 0.0)),
    );
    egui::Area::new(layer.id)
        .order(Order::Middle)
        .fixed_pos(rect.min)
        .constrain(false)
        .show(ui.ctx(), |area| {
            area.set_min_size(rect.size());
            // The rect is already known: skip Area's invisible measurement
            // frame so a freshly opened catalogue paints immediately.
            let mut child = Ui::new(ui.ctx().clone(), layer, layer.id, content, clip);
            render(&mut child)
        })
        .inner
}
fn style(ctx: &Context, s: f32) {
    let minimum_control_height = handheld_size(23.0, 44.0);
    ctx.style_mut(|style| {
        style.spacing.item_spacing = vec2(12.0 * s, 12.0 * s);
        style.spacing.interact_size.y = (48.0 * s).max(minimum_control_height);
        style.spacing.button_padding = vec2(16.0 * s, 9.0 * s);
        style.animation_time = appearance().navigation_duration_ms / 1000.0;
        let visuals = &mut style.visuals;
        let (fill, edge) = if theme::is_cinema(visuals) {
            (theme::CINEMA_CARD, Color32::from_white_alpha(18))
        } else if visuals.panel_fill == theme::normal_color("background") {
            (
                Color32::from_rgb(46, 83, 116),
                Color32::from_rgb(107, 151, 190),
            )
        } else if visuals.dark_mode {
            (
                Color32::from_rgb(39, 58, 81),
                Color32::from_rgb(86, 112, 143),
            )
        } else {
            (
                Color32::from_rgb(230, 239, 248),
                Color32::from_rgb(115, 142, 169),
            )
        };
        visuals.widgets.inactive.weak_bg_fill = fill;
        visuals.widgets.inactive.bg_stroke = egui::Stroke::new(1.0_f32, edge);
        let rounding = egui::Rounding::same((appearance().control_radius * s).max(10.0));
        visuals.widgets.inactive.rounding = rounding;
        visuals.widgets.hovered.rounding = rounding;
        visuals.widgets.active.rounding = rounding;
        visuals.widgets.open.rounding = rounding;
        for (kind, size) in [
            (egui::TextStyle::Body, 22.0),
            (egui::TextStyle::Button, 22.0),
            (egui::TextStyle::Small, 18.0),
            (egui::TextStyle::Heading, 32.0),
        ] {
            style.text_styles.insert(
                kind.clone(),
                if kind == egui::TextStyle::Heading {
                    ui::mobile::tokens::bold(handheld_type((size * s).max(12.0), 22.0))
                } else {
                    let minimum = if kind == egui::TextStyle::Small {
                        15.0
                    } else {
                        17.0
                    };
                    FontId::proportional(handheld_type((size * s).max(11.0), minimum))
                },
            );
        }
    });
}
#[derive(Clone, Copy, Default)]
enum NavigationHover {
    #[default]
    Closed,
    Inside,
    Leaving(f64),
}

impl NavigationHover {
    fn update(self, inside: bool, now: f64) -> Self {
        if inside {
            return Self::Inside;
        }
        match self {
            Self::Inside => Self::Leaving(now + appearance().navigation_hover_close_ms / 1000.0),
            Self::Leaving(deadline) if now < deadline => self,
            _ => Self::Closed,
        }
    }
}

fn navigation_is_collapsed(app: &App, ctx: &Context, compact: Rect, expanded: Rect) -> bool {
    if handheld() {
        return app.nav_collapsed;
    }
    let id = Id::new("desktop-navigation-hover");
    let previous = ctx
        .data(|data| data.get_temp::<NavigationHover>(id))
        .unwrap_or_default();
    let next = if app.nav_collapsed {
        let bounds = if matches!(previous, NavigationHover::Closed) {
            compact
        } else {
            expanded
        };
        let (inside, now) = ctx.input(|input| {
            (
                input
                    .pointer
                    .hover_pos()
                    .is_some_and(|pos| bounds.contains(pos)),
                input.time,
            )
        });
        let next = previous.update(inside, now);
        if let NavigationHover::Leaving(deadline) = next {
            ctx.request_repaint_after(std::time::Duration::from_secs_f64(deadline - now));
        }
        next
    } else {
        NavigationHover::Closed
    };
    ctx.data_mut(|data| data.insert_temp(id, next));
    app.nav_collapsed && matches!(next, NavigationHover::Closed)
}

fn handheld_content_scroll(ctx: &Context, body: Rect) -> bool {
    let key = Id::new("handheld-navigation-swipe");
    let events: Vec<_> = ctx.input(|input| {
        input
            .events
            .iter()
            .filter_map(|event| match event {
                egui::Event::PointerButton {
                    pos,
                    button: egui::PointerButton::Primary,
                    pressed,
                    ..
                } => Some((*pos, *pressed)),
                _ => None,
            })
            .collect()
    });
    ctx.data_mut(|data| {
        let mut close = false;
        for (pos, pressed) in events {
            if pressed {
                data.remove::<egui::Pos2>(key);
                if body.contains(pos) {
                    data.insert_temp(key, pos);
                }
            } else if let Some(origin) = data.get_temp::<egui::Pos2>(key) {
                data.remove::<egui::Pos2>(key);
                let delta = pos - origin;
                close |= delta.y.abs() > 14.0 && delta.y.abs() > delta.x.abs();
            }
        }
        close
    })
}

pub(crate) fn remember_favorite_target(response: &egui::Response, key: &str) {
    #[cfg(target_os = "android")]
    if response.secondary_clicked() {
        response
            .ctx
            .data_mut(|d| d.insert_temp(Id::new("context-favorite"), key.to_owned()));
    }
    if response.has_focus() || ui::mobile::focus::focused_id() == Some(response.id) {
        response.ctx.data_mut(|data| {
            data.insert_temp(
                Id::new("desktop-favorite-target"),
                (response.id, key.to_owned()),
            );
        });
    }
}

#[cfg(windows)]
pub(crate) fn handle_color_shortcut(app: &mut App, ctx: &Context) -> bool {
    let Some(key) = ctx.input(|input| {
        input.events.iter().find_map(|event| match event {
            egui::Event::Key {
                key,
                pressed: true,
                repeat: false,
                modifiers: egui::Modifiers::NONE,
                ..
            } if matches!(
                key,
                egui::Key::Escape | egui::Key::F1 | egui::Key::F2 | egui::Key::F3 | egui::Key::F4
            ) =>
            {
                Some(*key)
            }
            _ => None,
        })
    }) else {
        return false;
    };
    if crate::licensing::enabled() && !crate::licensing::allowed() {
        return false;
    }
    color_shortcut(app, ctx, key)
}

pub(crate) fn color_shortcut(app: &mut App, ctx: &Context, key: egui::Key) -> bool {
    if app.pending_delete.is_some() {
        return true;
    }
    let player = app.view == View::Player;
    let live_player = player
        && app
            .current_play
            .as_ref()
            .is_some_and(|item| item.kind == crate::types::PlayKind::Live);
    if !player && (app.active_profile.is_none() || !active(ctx)) {
        return false;
    }
    if app.parental.open
        || app.pending_resume.is_some()
        || app.description_open.is_some()
        || app.league_filter_open()
    {
        if key == egui::Key::Escape {
            if app.parental.open {
                app.parental.close();
            } else {
                app.clear_resume();
                app.description_open = None;
                app.close_league_filter();
            }
        }
        return true;
    }
    let focus_navigation = |app: &mut App| {
        app.nav_collapsed = false;
        ctx.data_mut(|data| data.insert_temp(Id::new("desktop-navigation-focus"), true));
    };
    let exit = Id::new("desktop-exit-prompt");
    if ctx
        .data(|data| data.get_temp::<bool>(exit))
        .unwrap_or(false)
    {
        if key == egui::Key::Escape {
            ctx.data_mut(|data| data.remove::<bool>(exit));
        }
        return true;
    }
    if key == egui::Key::Escape && app.view == View::Settings {
        if ui::settings::editing(ctx) {
            if let Some(id) = ctx.memory(|memory| memory.focused()) {
                ui::mobile::focus::adopt_id(id);
                ctx.memory_mut(|memory| memory.surrender_focus(id));
            }
            crate::platform::set_text_focus(false);
            ctx.request_repaint();
            return true;
        }
        if ui::settings::close_dropdown(ctx) || app.close_settings_section() {
            ctx.request_repaint();
            return true;
        }
    }
    match key {
        egui::Key::F1 => super::parental::open_management(app),
        egui::Key::Escape => {
            if app.close_sport_match() || app.close_settings_section() || app.close_catalog_detail()
            {
                ctx.request_repaint();
                return true;
            }
            if player {
                if !super::player_desktop::dismiss_menus(app, ctx) {
                    app.back_from_player();
                }
            } else if super::classic::enabled(app) {
                super::classic::back(app, ctx);
            } else {
                let focused = ui::mobile::focus::focused_id()
                    .or_else(|| ctx.memory(|memory| memory.focused()));
                let nav_focus =
                    ctx.data(|data| data.get_temp::<Id>(Id::new("desktop-nav-focused-id")));
                if nav_focus.is_some() && focused == nav_focus {
                    ctx.data_mut(|data| data.insert_temp(exit, true));
                } else {
                    focus_navigation(app);
                }
            }
        }
        egui::Key::F2 => {
            if app.view == View::Live {
                if let Some(id) =
                    ctx.data(|data| data.get_temp::<Id>(Id::new("live-category-shortcut")))
                {
                    ui::mobile::focus::queue_id(id);
                    ctx.request_repaint();
                }
                return true;
            }
            if super::kino::rows(app) && !live_player {
                app.navigate(View::Search);
                ctx.request_repaint();
                return true;
            }
            if matches!(app.view, View::Movies | View::Series) && app.catalog_detail().is_none() {
                ctx.data_mut(|data| data.insert_temp(Id::new("header-search-request"), true));
                ctx.request_repaint();
                return true;
            }
            if live_player {
                app.open_live_list();
                return true;
            }
            if player {
                app.back_from_player();
                if app.view == View::Live {
                    return true;
                }
                app.desktop_return_item = None;
            }
            app.navigate(View::Live);
            focus_navigation(app);
        }
        egui::Key::F3 => {
            let focused =
                ui::mobile::focus::focused_id().or_else(|| ctx.memory(|memory| memory.focused()));
            let target = if player {
                app.current_play
                    .as_ref()
                    .map(|item| item.progress_key.clone())
            } else {
                ctx.data(|data| data.get_temp::<(Id, String)>(Id::new("desktop-favorite-target")))
                    .filter(|(id, _)| Some(*id) == focused)
                    .map(|(_, key)| key)
                    .or_else(|| match app.view {
                        View::Live => app.live_selected.map(|id| format!("live:{id}")),
                        View::Movies => app.selected_movie.map(|id| format!("vod:{id}")),
                        View::Series => app.selected_series.map(|id| format!("series:{id}")),
                        _ => None,
                    })
            };
            if let Some(target) = target {
                app.toggle_favorite(&target);
                if player {
                    app.ui_activity = ctx.input(|input| input.time);
                    app.player_reveal = false;
                }
            }
        }
        egui::Key::F4 => {
            if live_player {
                super::player_desktop::cycle_live_aspect(app, ctx);
            } else if player {
                super::player_desktop::toggle_aspect_shortcut(app, ctx);
            } else if app.view == View::Live {
                if app.preview.is_some() {
                    app.promote_preview(true);
                }
            } else if matches!(app.view, View::Movies | View::Series)
                && !super::kino::rows(app)
                && app.catalog_detail().is_none()
            {
                let id = Id::new(("classic-catalog-sort", app.view == View::Series));
                ctx.data_mut(|data| {
                    let before = data.get_temp::<bool>(id).unwrap_or(false);
                    data.insert_temp(id, !before);
                });
                ctx.request_repaint();
            } else {
                app.navigate(View::Settings);
                focus_navigation(app);
            }
        }
        _ => unreachable!(),
    }
    ctx.request_repaint();
    true
}

pub(crate) fn exit_prompt(ctx: &Context) -> bool {
    ctx.data(|data| {
        data.get_temp::<bool>(Id::new("desktop-exit-prompt"))
            .unwrap_or(false)
    })
}

pub(super) fn section(app: &mut App, ui: &mut Ui, view: View) {
    match view {
        View::Home => ui::home::show(app, ui),
        View::Movies => ui::vod::show(app, ui),
        View::Series => ui::series::show(app, ui),
        View::Search => ui::search::show(app, ui),
        View::Favorites => ui::favorites::show(app, ui),
        View::Sport => ui::sport::show(app, ui),
        View::Continue => ui::continue_watching::show(app, ui),
        View::Settings => ui::settings::show(app, ui),
        _ => {}
    }
}

pub fn show(app: &mut App, ctx: &Context) {
    ctx.data_mut(|data| data.insert_temp(Id::new("shared-landscape-shell"), true));
    if app.view == View::Player && app.current_play.is_some() {
        egui::CentralPanel::default()
            .frame(egui::Frame::none())
            .show(ctx, |ui| {
                super::player_desktop::show(app, ui);
            });
        return;
    }
    if app.active_profile.is_none() {
        if cfg!(any(target_os = "android", target_os = "ios")) {
            ui::mobile::show_handheld_login(app, ctx);
        } else {
            ui::login::show(app, ctx);
        }
        return;
    }
    let a = appearance();
    let s = scale(ctx);
    style(ctx, s);
    let screen = safe_rect(ctx, true);
    let background = ctx.screen_rect();
    if let Some((series, id)) = app.catalog_detail() {
        egui::CentralPanel::default()
            .frame(egui::Frame::none())
            .show(ctx, |ui| {
                column(ui, background, "catalog-title-page", 0.0, |ui| {
                    ui.add_enabled_ui(app.pending_resume.is_none() && !app.parental.open, |ui| {
                        super::library::show_detail_page(app, ui, series, id);
                    });
                });
            });
        return;
    }
    let classic = super::classic::enabled(app);
    let expanded = handheld_size(a.navigation_expanded * s, 178.0);
    let collapsed = handheld_size(a.navigation_collapsed * s, 52.0);
    if !classic && app.shared_remote_navigation() && ui::mobile::focus::current_zone() == Some(0) {
        app.nav_collapsed = false;
    }
    let left = screen.left()
        + if handheld() {
            4.0
        } else {
            a.navigation_edge * s
        };
    let rail = |width| {
        Rect::from_min_max(
            pos2(left, screen.top()),
            pos2(left + width, screen.bottom()),
        )
    };
    let is_collapsed = !classic
        && if app.parental.open {
            app.nav_collapsed
        } else {
            navigation_is_collapsed(app, ctx, rail(collapsed), rail(expanded))
        };
    let target = if is_collapsed { collapsed } else { expanded };
    let dx = motion(ctx, target);
    let visual = target + dx;
    let pad = 24.0 * s;
    egui::CentralPanel::default()
        .frame(egui::Frame::none())
        .show(ctx, |ui| {
            let backdrop = ui.painter().add(egui::Shape::Noop);
            ui.set_enabled(!app.parental.open && app.pending_delete.is_none());
            if super::kino::enabled(app) {
                let preview = super::kino::show(app, ui, screen, background, s);
                #[cfg(any(windows, target_os = "android"))]
                if app.view == View::Home {
                    crate::licensing::checkout_footer(
                        ui,
                        screen.shrink(8.0),
                        app.settings.language,
                    );
                }
                ui.painter().set(
                    backdrop,
                    theme::ambient_shape(
                        ui,
                        background,
                        preview.filter(|_| cfg!(target_os = "ios")),
                    ),
                );
                return;
            }
            if classic {
                let edge = handheld_size(22.0 * s, 8.0);
                let canvas = screen.shrink(edge);
                let preview = super::classic::show(app, ui, canvas, s);
                #[cfg(any(windows, target_os = "android"))]
                if app.view == View::Home {
                    crate::licensing::checkout_footer(
                        ui,
                        screen.shrink(8.0),
                        app.settings.language,
                    );
                }
                ui.painter().set(
                    backdrop,
                    theme::ambient_shape(
                        ui,
                        background,
                        preview.filter(|_| cfg!(target_os = "ios")),
                    ),
                );
                return;
            }
            let nav = rail(visual);
            ui.painter().rect_filled(
                Rect::from_min_max(screen.min, nav.max),
                0.0,
                Color32::from_black_alpha(24),
            );
            ui::mobile::focus::set_zone(0);
            navigation(
                app,
                ui,
                nav,
                s,
                (visual - collapsed) / (expanded - collapsed),
                is_collapsed,
            );
            let mut body = Rect::from_min_max(
                pos2(left + target + pad, screen.top() + 14.0 * s),
                pos2(
                    screen.right()
                        - if handheld() {
                            4.0
                        } else if app.view == View::Live {
                            a.live_preview_edge * s
                        } else {
                            pad
                        },
                    (screen.bottom() - if handheld() { 5.0 } else { 30.0 * s })
                        .max(screen.top() + pad + 1.0),
                ),
            );
            let header_height = handheld_size(a.classic_header_height * s, 46.0);
            let header = Rect::from_min_size(body.min, vec2(body.width(), header_height));
            ui::mobile::focus::set_zone(1);
            super::classic::show_header(app, ui, header, s, false);
            body.min.y += header_height + 8.0 * s;
            if !app.parental.open
                && handheld()
                && handheld_content_scroll(ctx, body)
                && !app.nav_collapsed
            {
                app.nav_collapsed = true;
                ctx.request_repaint();
            }
            let view = app.view;
            let page_dx = page_offset(app, ctx, s);
            ui::mobile::focus::set_zone(1);
            let preview = if view == View::Live {
                ui::live::show_desktop(app, ui, body, s, dx + page_dx)
            } else {
                column(
                    ui,
                    body,
                    "content",
                    if matches!(view, View::Movies | View::Series) {
                        page_dx
                    } else {
                        dx + page_dx
                    },
                    |ui| {
                        ui.push_id(("section", view as u64), |ui| section(app, ui, view));
                    },
                );
                None
            };
            #[cfg(any(windows, target_os = "android"))]
            if app.view == View::Home {
                crate::licensing::checkout_footer(ui, screen.shrink(8.0), app.settings.language);
            }
            ui.painter().set(
                backdrop,
                theme::ambient_shape(ui, background, preview.filter(|_| cfg!(target_os = "ios"))),
            );
        });
    if exit_prompt(ctx) {
        let remote = app.shared_remote_navigation();
        if remote {
            ui::mobile::focus::begin_modal(0);
        }
        let t = |de, en| app.settings.language.text(de, en);
        let ((dismiss, quit), outside) = ui::centered_dialog(
            ctx,
            Id::new("desktop-exit-dialog"),
            520.0,
            |ui, width, _| {
                let font_size = (width / 30.0).clamp(14.0, 19.0);
                ui.vertical_centered(|ui| {
                    ui.label(
                        RichText::new(t("Dado Player beenden?", "Quit Dado Player?"))
                            .size(font_size * 1.35)
                            .strong(),
                    );
                });
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    let size = [(width - ui.spacing().item_spacing.x) * 0.5, 44.0];
                    let keep = ui.add_sized(
                        size,
                        egui::Button::new(
                            RichText::new(t("Weitersehen", "Keep watching")).size(font_size),
                        ),
                    );
                    let stop = ui.add_sized(
                        size,
                        egui::Button::new(RichText::new(t("Beenden", "Quit")).size(font_size)),
                    );
                    if remote {
                        (
                            ui::mobile::focus::clicked(ui, &keep),
                            ui::mobile::focus::clicked(ui, &stop),
                        )
                    } else {
                        (keep.clicked(), stop.clicked())
                    }
                })
                .inner
            },
        );
        if dismiss || quit || outside {
            ctx.data_mut(|data| data.remove::<bool>(Id::new("desktop-exit-prompt")));
        }
        if quit {
            ctx.send_viewport_cmd(egui::ViewportCommand::Close);
        }
    }
}
pub(super) fn refresh_icon(app: &App, ui: &Ui, rect: Rect, color: Color32, id: Id) {
    let a = appearance();
    let feedback = app.catalog_refresh_result.and_then(|(success, at)| {
        let remaining = a.refresh_feedback_ms / 1000.0 - at.elapsed().as_secs_f32();
        (remaining > 0.0).then(|| {
            ui.ctx()
                .request_repaint_after(std::time::Duration::from_secs_f32(remaining));
            success
        })
    });
    let motion = !reduced_motion(ui.ctx());
    let transition = if motion { 0.24 } else { 0.0 };
    let success = ui.ctx().animate_bool_with_time(
        id.with("refresh-success"),
        feedback == Some(true),
        transition,
    );
    let error = ui.ctx().animate_bool_with_time(
        id.with("refresh-error"),
        feedback == Some(false),
        transition,
    );
    let result = success.max(error);
    let time = ui.input(|input| input.time);
    let angle = if motion && app.catalog_refreshing {
        ui.ctx().request_repaint();
        (time * 1000.0 / f64::from(a.refresh_spin_ms) * std::f64::consts::TAU) as f32
    } else {
        0.0
    };
    let origin = rect.center();
    let size = rect.width() / 24.0;
    let draw = |points: &[(f32, f32)], angle: f32, scale: f32, tint: Color32| {
        let (sin, cos) = angle.sin_cos();
        let points = points
            .iter()
            .map(|&(x, y)| origin + vec2(cos * x - sin * y, sin * x + cos * y) * (size * scale))
            .collect();
        ui.painter().add(egui::Shape::line(
            points,
            egui::Stroke::new(1.8 * size, tint),
        ));
    };
    if result < 0.999 {
        let arc: Vec<_> = (0..=24)
            .map(|i| {
                let a = -0.46 - i as f32 * 5.36 / 24.0;
                (8.0 * a.cos(), 8.0 * a.sin())
            })
            .collect();
        let tint = color.gamma_multiply(1.0 - result);
        let rotation = angle + result * 0.61;
        draw(&arc, rotation, 1.0 - 0.45 * result, tint);
        draw(
            &[(8.0, -9.0), (8.0, -4.0), (3.0, -4.0)],
            rotation,
            1.0 - 0.45 * result,
            tint,
        );
    }
    if success > 0.001 {
        draw(
            &[(-7.0, 0.0), (-2.5, 4.5), (7.0, -5.0)],
            -0.44 * (1.0 - success),
            0.55 + 0.45 * success,
            Color32::from_rgb(133, 217, 160).gamma_multiply(success),
        );
    }
    if error > 0.001 {
        let tint = Color32::from_rgb(255, 155, 155).gamma_multiply(error);
        let rotation = -0.44 * (1.0 - error);
        let scale = 0.55 + 0.45 * error;
        draw(&[(-6.0, -6.0), (6.0, 6.0)], rotation, scale, tint);
        draw(&[(6.0, -6.0), (-6.0, 6.0)], rotation, scale, tint);
    }
}

fn navigation(app: &mut App, ui: &mut Ui, rect: Rect, s: f32, visibility: f32, is_collapsed: bool) {
    use ui::mobile::components::{icon, Icon};
    let mut nav = ui.child_ui_with_id_source(
        rect,
        Layout::top_down(Align::Min),
        "samsung-desktop-navigation",
    );
    nav.set_clip_rect(rect);
    let text = nav.visuals().text_color();
    let muted = theme::muted(&nav);
    let label_alpha = visibility.clamp(0.0, 1.0);
    let icon_x = rect.left() + handheld_size(40.0 * s, 26.0);
    let brand_y = rect.top() + handheld_size(53.0 * s, 25.0);
    let mark_size = handheld_size(44.0 * s, 30.0);
    let focus_requested = ui.data_mut(|data| {
        let id = Id::new("desktop-navigation-focus");
        let requested = data.get_temp::<bool>(id).unwrap_or(false);
        data.remove::<bool>(id);
        requested
    });
    let mark = Rect::from_center_size(pos2(icon_x, brand_y), egui::Vec2::splat(mark_size));
    let mut mark_ui = nav.child_ui(mark, Layout::top_down(Align::Min));
    ui::brand_mark(&mut mark_ui, mark_size);
    if handheld() {
        let row = Rect::from_min_max(rect.min, pos2(rect.right(), brand_y + 23.0));
        let toggle = nav.interact(
            row,
            nav.id().with("toggle-handheld-navigation"),
            Sense::click(),
        );
        if ui::mobile::focus::clicked(&nav, &toggle) {
            app.nav_collapsed = !app.nav_collapsed;
            nav.ctx().request_repaint();
        }
    }
    if label_alpha > 0.01 {
        nav.painter().text(
            pos2(rect.left() + handheld_size(76.0 * s, 50.0), brand_y),
            Align2::LEFT_CENTER,
            "Dado Player",
            ui::mobile::tokens::bold(handheld_type(27.0 * s, 18.0)),
            text.gamma_multiply(label_alpha),
        );
    }
    #[cfg(target_os = "windows")]
    {
        let badge = Rect::from_min_max(
            pos2(rect.left() + 8.0 * s, rect.top() + 82.0 * s),
            pos2(rect.right() - 8.0 * s, rect.top() + 104.0 * s),
        );
        let mut b = nav.child_ui(badge, Layout::top_down(Align::Min));
        // Shrinks with the window so it never covers the first navigation entry.
        super::support::sized_button(
            &mut b,
            is_collapsed || s < 0.8,
            (16.0 * s).clamp(9.0, 13.0),
            app.settings.language,
        );
    }
    let footer_height = if handheld() {
        if is_collapsed {
            6.0
        } else {
            52.0
        }
    } else {
        140.0 * s
    };
    let list_inset = if handheld() { 3.0 } else { 8.0 * s };
    let list_rect = Rect::from_min_max(
        pos2(
            rect.left() + list_inset,
            rect.top() + handheld_size(112.0 * s, 50.0),
        ),
        pos2(rect.right() - list_inset, rect.bottom() - footer_height),
    );
    let mut list = nav.child_ui(list_rect, Layout::top_down(Align::Min));
    list.set_clip_rect(list_rect.intersect(rect));
    let handheld_view_changed = handheld()
        && list.data_mut(|data| {
            let id = list.id().with("last-visible-navigation-view");
            let previous = data.get_temp::<View>(id);
            data.insert_temp(id, app.view);
            previous != Some(app.view)
        });
    egui::ScrollArea::vertical()
        .id_source("desktop-navigation-list")
        .auto_shrink([false, false])
        .show(&mut list, |nav| {
            nav.spacing_mut().item_spacing.y = 8.0 * s;
            let rows = [
                (
                    app.settings.language.text("Startseite", "Home"),
                    View::Home,
                    Icon::Home,
                ),
                ("Live TV", View::Live, Icon::Tv),
                (
                    app.settings.language.text("Filme", "Movies"),
                    View::Movies,
                    Icon::Film,
                ),
                (
                    app.settings.language.text("Serien", "Series"),
                    View::Series,
                    Icon::Series,
                ),
                (
                    app.settings.language.text("Fortsetzen", "Continue"),
                    View::Continue,
                    Icon::Play,
                ),
                (
                    app.settings.language.text("Favoriten", "Favorites"),
                    View::Favorites,
                    Icon::Star,
                ),
                (
                    app.settings.language.text("Sport", "Sports"),
                    View::Sport,
                    Icon::Ball,
                ),
                (
                    app.settings.language.text("Suche", "Search"),
                    View::Search,
                    Icon::Search,
                ),
                (
                    app.settings.language.text("Einstellungen", "Settings"),
                    View::Settings,
                    Icon::Settings,
                ),
            ];
            let language = app.settings.language;
            let refresh_label = language.text("Liste aktualisieren", "Refresh library");
            let spacing = nav.spacing().item_spacing.y;
            let show_history = app.settings.watch_history;
            let total_rows = (rows.len() + usize::from(show_history)) as f32;
            let row_height = handheld_size(
                (appearance().navigation_row_height * s - spacing)
                    .min(((list_rect.height() + spacing) / total_rows - spacing).max(23.0)),
                46.0,
            );
            for (label, view, symbol) in rows
                .into_iter()
                .filter(|(_, view, _)| *view != View::Continue || show_history)
                .map(|(label, view, icon)| (label, Some(view), icon))
                .chain(std::iter::once((refresh_label, None, Icon::Refresh)))
            {
                let (r, _) = nav
                    .allocate_exact_size(vec2(nav.available_width(), row_height), Sense::hover());
                let response = nav.interact(
                    r,
                    nav.id().with(view.map(|view| view as u64)),
                    Sense::click(),
                );
                let selected = view == Some(app.view);
                if selected && handheld_view_changed && !list_rect.contains_rect(r) {
                    response.scroll_to_me(Some(Align::Center));
                }
                if focus_requested && selected {
                    response.request_focus();
                    if app.shared_remote_navigation() {
                        ui::mobile::focus::request_id(response.id);
                    }
                    response.scroll_to_me(None);
                }
                if response.has_focus() || ui::mobile::focus::focused_id() == Some(response.id) {
                    nav.data_mut(|data| {
                        data.insert_temp(Id::new("desktop-nav-focused-id"), response.id)
                    });
                }
                let color = if selected { theme::accent(nav) } else { text };
                let icon_rect = Rect::from_center_size(
                    pos2(icon_x, r.center().y),
                    egui::Vec2::splat(handheld_size(30.0 * s, 22.0)),
                );
                let clip = nav.clip_rect();
                // Keep the row in the scroll layout and focus order, but hide
                // fragments of its icon and label at the handheld rail edges.
                let contents_visible = !handheld()
                    || (icon_rect.top() >= clip.top() && icon_rect.bottom() <= clip.bottom());
                let hover = nav.ctx().animate_bool_with_time(
                    response.id.with("hover"),
                    selected || response.hovered() || response.has_focus(),
                    if reduced_motion(nav.ctx()) { 0.0 } else { 0.12 },
                );
                if contents_visible && hover > 0.0 {
                    nav.painter().rect_filled(
                        r,
                        16.0 * s,
                        (if selected {
                            theme::selection_surface(nav)
                        } else {
                            theme::card_hover(nav)
                        })
                        .gamma_multiply(hover),
                    );
                }
                if contents_visible {
                    if view.is_none() {
                        refresh_icon(app, nav, icon_rect, color, response.id);
                    } else {
                        icon(nav, icon_rect, symbol, color);
                    }
                }
                if contents_visible && label_alpha > 0.01 {
                    let label_x = rect.left() + handheld_size(70.0 * s, 47.0);
                    ui::mobile::components::draw_line(
                        nav,
                        pos2(label_x, r.center().y),
                        label,
                        FontId::proportional(handheld_type(
                            (appearance().navigation_font * s).max(11.0),
                            16.0,
                        )),
                        color.gamma_multiply(label_alpha),
                        (r.right() - label_x - 8.0 * s).max(0.0),
                    );
                }
                let help = if view.is_none() {
                    if app.catalog_refreshing {
                        language.text("Wird aktualisiert …", "Refreshing …")
                    } else if app.catalog_refresh_result.is_some_and(|(_, at)| {
                        at.elapsed().as_millis() < appearance().refresh_feedback_ms as u128
                    }) {
                        app.catalog_refresh_notice.as_deref().unwrap_or(label)
                    } else {
                        label
                    }
                } else {
                    label
                };
                let response = response.on_hover_text(help);
                if if app.shared_remote_navigation() {
                    ui::mobile::focus::clicked(nav, &response)
                } else {
                    response.clicked()
                } {
                    app.nav_collapsed = false;
                    if let Some(view) = view {
                        app.view = view;
                    } else {
                        app.refresh_catalog();
                    }
                }
            }
        });
    let language = app.settings.language;
    if label_alpha > 0.01 {
        if handheld() {
            let footer = Rect::from_min_max(
                pos2(rect.left() + 6.0, list_rect.bottom() + 3.0),
                pos2(rect.right() - 6.0, rect.bottom() - 3.0),
            );
            let mut controls = nav.child_ui(footer, Layout::top_down(Align::Min));
            controls.set_clip_rect(footer);
            let logout = controls.add_sized(
                footer.size(),
                egui::Button::new(language.text("Abmelden", "Log out")),
            );
            if ui::mobile::focus::clicked(&controls, &logout) {
                app.logout();
            }
            return;
        }
        let name = app
            .active_profile
            .as_ref()
            .map(|p| p.name.as_str())
            .unwrap_or("");
        let footer = Rect::from_min_max(
            pos2(rect.left() + 20.0 * s, rect.bottom() - 130.0 * s),
            pos2(rect.right() - 12.0 * s, rect.bottom() - 12.0 * s),
        );
        let mut footer_ui = nav.child_ui(footer, Layout::top_down(Align::Min));
        footer_ui.label(
            egui::RichText::new(name)
                .color(muted.gamma_multiply(label_alpha))
                .size(18.0 * s),
        );
        footer_ui.label(
            egui::RichText::new(format!("Version {}", crate::release_info::RELEASE_NAME))
                .color(muted.gamma_multiply(label_alpha))
                .size(16.0 * s),
        );
        footer_ui.horizontal(|ui| {
            let logout = if cfg!(target_os = "android") {
                ui.add(
                    egui::Button::new(language.text("Abmelden", "Log out"))
                        .min_size(vec2(0.0, 44.0)),
                )
            } else {
                ui.small_button(language.text("Abmelden", "Log out"))
            };
            if ui::mobile::focus::clicked(ui, &logout) {
                app.logout();
            }
            let search = if cfg!(target_os = "android") {
                ui.add(egui::Button::new("⌕").min_size(egui::Vec2::splat(44.0)))
            } else {
                ui.small_button("⌕")
            }
            .on_hover_text(language.text("Schnellsuche · Strg+K", "Quick search · Ctrl+K"));
            if ui::mobile::focus::clicked(ui, &search) {
                app.nav_collapsed = false;
                app.palette_open = true;
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handheld_swipe_stays_with_its_starting_column() {
        let ctx = Context::default();
        let content = Rect::from_min_max(pos2(90.0, 0.0), pos2(600.0, 320.0));
        for (origin, end, closes) in [
            (pos2(112.0, 200.0), pos2(75.0, 80.0), true),
            (pos2(55.0, 200.0), pos2(112.0, 80.0), false),
            (pos2(112.0, 200.0), pos2(55.0, 199.0), false),
        ] {
            for (position, pressed) in [(origin, true), (end, false)] {
                let _ = ctx.run(
                    egui::RawInput {
                        events: vec![egui::Event::PointerButton {
                            pos: position,
                            button: egui::PointerButton::Primary,
                            pressed,
                            modifiers: egui::Modifiers::NONE,
                        }],
                        ..Default::default()
                    },
                    |ctx| assert_eq!(handheld_content_scroll(ctx, content), !pressed && closes),
                );
            }
        }
    }
    #[test]
    fn large_live_catalogue_keeps_layout_work_bounded_while_scrolling() {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .enable_all()
            .build()
            .unwrap();
        let mut app = App::new(rt);
        app.library = crate::demo::library();
        let template = app.library.channels[0].clone();
        app.library.channels = (0..20_000)
            .map(|i| {
                let mut c = template.clone();
                c.id = i;
                c.name = format!("Live Probe {i}");
                c.logo.clear();
                c
            })
            .collect();
        app.active_profile = Some(crate::types::Profile::new(
            "Fixture",
            crate::types::ProfileKind::M3u,
        ));
        app.view = View::Live;
        app.live_cat = "all".into();
        for (width, height) in [(1024.0, 640.0), (1440.0, 900.0), (1920.0, 1080.0)] {
            let ctx = Context::default();
            theme::apply(&ctx, false);
            theme::apply_warm(&ctx);
            for frame in 0..8 {
                super::super::live::take_row_count();
                let out = ctx.run(
                    egui::RawInput {
                        screen_rect: Some(Rect::from_min_size(
                            egui::Pos2::ZERO,
                            vec2(width, height),
                        )),
                        time: Some(frame as f64 / 120.0),
                        events: if frame == 0 {
                            vec![]
                        } else {
                            vec![
                                egui::Event::PointerMoved(pos2(width * 0.5, height * 0.5)),
                                egui::Event::Scroll(vec2(0.0, -240.0)),
                            ]
                        },
                        ..Default::default()
                    },
                    |ctx| show(&mut app, ctx),
                );
                let count = super::super::live::take_row_count();
                assert!(count > 0 && count < 100, "{count} rows laid out from 20000");
                assert!(!out.shapes.is_empty());
            }
        }
    }
    #[test]
    fn hovering_opens_temporarily_and_reentry_cancels_the_collapse() {
        let now = 1.0;
        let delay = appearance().navigation_hover_close_ms / 1000.0;
        let open = NavigationHover::Closed.update(true, now);
        assert!(matches!(open, NavigationHover::Inside));
        assert!(matches!(
            open.update(true, now + 2.0 * delay),
            NavigationHover::Inside
        ));

        let leaving = open.update(false, now);
        assert!(matches!(
            leaving.update(false, now + delay * 0.5),
            NavigationHover::Leaving(_)
        ));
        assert!(matches!(
            leaving.update(false, now + delay),
            NavigationHover::Closed
        ));

        let reentered = leaving.update(true, now + delay * 0.5);
        let left_again = reentered.update(false, now + delay);
        assert!(matches!(
            left_again.update(false, now + delay * 1.5),
            NavigationHover::Leaving(_)
        ));
        assert!(matches!(
            left_again.update(false, now + delay * 2.01),
            NavigationHover::Closed
        ));
    }
    #[test]
    fn reversing_navigation_keeps_the_current_visual_position_and_settles() {
        let mut motion = Motion {
            target: 276.0,
            from: 0.0,
            started: 0.0,
        };
        motion.retarget(80.0, 1.0);
        assert!((motion.target + motion.offset(1.0) - 276.0).abs() < 0.1);
        let before = motion.target + motion.offset(1.06);
        motion.retarget(276.0, 1.06);
        assert!((motion.target + motion.offset(1.06) - before).abs() < 0.1);
        assert_eq!(motion.offset(1.4), 0.0);
    }
}
