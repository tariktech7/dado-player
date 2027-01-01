//! The "Kino" layout: a stage with wide artwork and poster rows for films and
//! series, one slim navigation bar on top. Live TV, settings and the category
//! grid keep the quick Classic columns below the same bar.
//!
//! Every page is a list of rows. Only rows and cards near the visible part are
//! touched in a frame, so the size of the catalogue does not matter.
mod data;

use super::{
    classic, desktop, home,
    mobile::{
        components::{self, Icon},
        focus, tokens,
    },
};
use crate::{
    app::{App, View},
    theme,
    types::{InterfaceLayout, PlayItem, PlayKind, TitleInfo},
};
use data::{Card, Feature, Kind, More, Page, Row};
use egui::{
    pos2, vec2, Align, Align2, Color32, Context, FontId, Id, Layout, Mesh, Pos2, Rect, Rounding,
    Sense, Shape, Stroke, Ui, Vec2,
};
use std::sync::Arc;

const INK: Color32 = theme::CINEMA_BG;
const GLIDE_SECONDS: f64 = 0.24;

pub(crate) fn enabled(app: &App) -> bool {
    app.settings.interface_layout == InterfaceLayout::Cinema
}

/// The current view is a page of poster rows.
pub(crate) fn rows(app: &App) -> bool {
    enabled(app)
        && match app.view {
            View::Home | View::Search | View::Favorites => true,
            View::Movies | View::Series => !app.kino_grid && app.catalog_detail().is_none(),
            _ => false,
        }
}

pub(crate) fn close_grid(app: &mut App) -> bool {
    let open = enabled(app) && app.kino_grid && matches!(app.view, View::Movies | View::Series);
    if open {
        app.kino_grid = false;
    }
    open
}

#[derive(Debug)]
enum Action {
    Title(bool, u32),
    Resume(String),
    Channel(u32),
    Category(bool, String),
    History,
    PlayFeature,
}

struct Metrics {
    scale: f32,
    card: f32,
    touch: bool,
    /// Whole window, artwork reaches its edges.
    window: Rect,
    /// Text and cards start and end here.
    left: f32,
    right: f32,
    nav: Rect,
}

impl Metrics {
    fn new(screen: Rect, window: Rect, scale: f32) -> Self {
        let touch = desktop::handheld();
        let inset = desktop::handheld_size(64.0 * scale, 18.0);
        let height = desktop::handheld_size(76.0 * scale, 46.0);
        Self {
            scale,
            card: if touch { (scale * 1.3).max(0.5) } else { scale },
            touch,
            window,
            left: screen.left() + inset,
            right: screen.right() - inset,
            nav: Rect::from_min_size(
                pos2(screen.left() + inset, screen.top()),
                vec2((screen.width() - 2.0 * inset).max(1.0), height),
            ),
        }
    }
    fn text(&self, size: f32, handheld: f32) -> f32 {
        desktop::handheld_type((size * self.scale).max(11.0), handheld)
    }
    fn card_size(&self, kind: Kind) -> Vec2 {
        self.card
            * match kind {
                Kind::Poster => vec2(208.0, 312.0),
                Kind::Top => vec2(336.0, 312.0),
                Kind::Channel => vec2(328.0, 184.0),
            }
    }
    fn step(&self, kind: Kind) -> f32 {
        self.card_size(kind).x + 16.0 * self.card
    }
    /// Free space around the cards, so a raised card is not cut off.
    fn air(&self) -> f32 {
        13.0 * self.card
    }
    fn heading(&self) -> f32 {
        self.text(28.0, 17.0) * 1.5
    }
    fn caption(&self, kind: Kind) -> f32 {
        let line = self.text(19.0, 13.0) * 1.35;
        match kind {
            Kind::Poster => line + 6.0 * self.card,
            Kind::Top => 0.0,
            Kind::Channel => line * 1.95 + 6.0 * self.card,
        }
    }
    fn row_height(&self, kind: Kind) -> f32 {
        self.heading()
            + self.card_size(kind).y
            + self.caption(kind)
            + 2.0 * self.air()
            + 22.0 * self.card
    }
    fn width(&self) -> f32 {
        self.right - self.left
    }
}

/// A scroll movement on its way to the focused card.
#[derive(Clone, Copy)]
struct Glide {
    from: f32,
    to: f32,
    started: f64,
}

fn start_glide(ctx: &Context, id: Id, from: f32, to: f32) {
    if (from - to).abs() < 0.5 {
        return;
    }
    let started = if desktop::reduced_motion(ctx) {
        f64::NEG_INFINITY
    } else {
        ctx.input(|input| input.time)
    };
    ctx.data_mut(|data| data.insert_temp(id, Glide { from, to, started }));
    ctx.request_repaint();
}

fn glide(ctx: &Context, id: Id) -> Option<f32> {
    let step = ctx.data(|data| data.get_temp::<Glide>(id))?;
    let passed = ((ctx.input(|input| input.time) - step.started) / GLIDE_SECONDS).min(1.0) as f32;
    if passed >= 1.0 {
        ctx.data_mut(|data| data.remove::<Glide>(id));
        return Some(step.to);
    }
    ctx.request_repaint();
    Some(egui::lerp(
        step.from..=step.to,
        1.0 - (1.0 - passed).powi(3),
    ))
}

/// Card or button that holds the focus, and where it stands.
#[derive(Clone, Copy, PartialEq)]
struct Held {
    id: Id,
    row: usize,
    column: usize,
}
fn held_key(page: Id) -> Id {
    page.with("held")
}

/// Registers a control and says whether it was activated and holds the focus.
fn activate(app: &App, ui: &Ui, response: &egui::Response) -> (bool, bool) {
    if response.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }
    if app.shared_remote_navigation() {
        let clicked = focus::clicked_with_custom_ring(ui, response);
        (clicked, focus::focused_id() == Some(response.id))
    } else {
        (response.clicked(), response.has_focus())
    }
}

fn shade(ui: &Ui, rect: Rect, colors: [Color32; 4]) {
    let mut mesh = Mesh::default();
    for (point, color) in [
        rect.left_top(),
        rect.right_top(),
        rect.right_bottom(),
        rect.left_bottom(),
    ]
    .into_iter()
    .zip(colors)
    {
        mesh.colored_vertex(point, color);
    }
    mesh.add_triangle(0, 1, 2);
    mesh.add_triangle(0, 2, 3);
    ui.painter().add(Shape::mesh(mesh));
}

/// Several colour steps from one side to the other. `at` runs from 0 to 1.
fn fade(ui: &Ui, rect: Rect, steps: &[(f32, f32)], horizontal: bool) {
    let ground = crate::theme::scene(ui);
    let ink = |alpha: f32| ground.gamma_multiply(alpha);
    for pair in steps.windows(2) {
        let [(a, from), (b, to)] = [pair[0], pair[1]];
        let (from, to) = (ink(from), ink(to));
        if horizontal {
            let x = |at| egui::lerp(rect.left()..=rect.right(), at);
            shade(
                ui,
                Rect::from_min_max(pos2(x(a), rect.top()), pos2(x(b), rect.bottom())),
                [from, to, to, from],
            );
        } else {
            let y = |at| egui::lerp(rect.top()..=rect.bottom(), at);
            shade(
                ui,
                Rect::from_min_max(pos2(rect.left(), y(a)), pos2(rect.right(), y(b))),
                [from, from, to, to],
            );
        }
    }
}

/// Fills `rect` with the picture and cuts off what does not fit.
pub(super) fn paint_cover(
    ui: &Ui,
    texture: &egui::TextureHandle,
    rect: Rect,
    rounding: f32,
    tint: Color32,
) {
    let size = texture.size_vec2();
    let ratio = rect.aspect_ratio() / (size.x / size.y).max(0.01);
    let visible = vec2(ratio.min(1.0), ratio.recip().min(1.0));
    let uv = Rect::from_center_size(
        pos2(0.5, 0.4_f32.clamp(visible.y * 0.5, 1.0 - visible.y * 0.5)),
        visible,
    );
    let mut shape = egui::epaint::RectShape::filled(rect, rounding, tint);
    shape.fill_texture_id = texture.id();
    shape.uv = uv;
    ui.painter().add(shape);
}

/// Requests a picture and returns how far it has faded in.
fn picture(app: &mut App, ui: &Ui, key: &str, url: &str) -> Option<(egui::TextureHandle, f32)> {
    let texture = app.image(key).cloned();
    if texture.is_none() && !url.is_empty() {
        app.request_image(key.to_owned(), url.to_owned());
    }
    let shown =
        ui.ctx()
            .animate_bool_with_time(Id::new(("kino-picture", key)), texture.is_some(), 0.2);
    texture.map(|texture| (texture, shown))
}

pub(super) fn show(
    app: &mut App,
    ui: &mut Ui,
    screen: Rect,
    window: Rect,
    scale: f32,
) -> Option<Rect> {
    let m = Metrics::new(screen, window, scale);
    ui.ctx()
        .request_repaint_after(std::time::Duration::from_secs(30));
    let mut preview = None;
    let mut solid = 1.0;
    if rows(app) {
        solid = page(app, ui, &m);
        if app.view != View::Search {
            let notice =
                Rect::from_min_size(pos2(m.left, m.nav.bottom() + 6.0), vec2(m.width(), 80.0));
            let mut host =
                ui.child_ui_with_id_source(notice, Layout::top_down(Align::Min), "kino-notice");
            super::catalog_banner(app, &mut host);
        }
    } else {
        let edge = desktop::handheld_size(22.0 * scale, 8.0);
        let gap = desktop::handheld_size(10.0 * scale, 6.0);
        let mut body = Rect::from_min_max(
            pos2(screen.left() + edge, m.nav.bottom() + gap),
            pos2(screen.right() - edge, screen.bottom() - edge),
        );
        if app.view == View::Live {
            preview = super::live::show_desktop(app, ui, body, scale, 0.0);
        } else {
            if back_row(app, ui, body, scale) {
                body.min.y += desktop::handheld_size(48.0 * scale, 40.0) + gap;
            }
            let view = app.view;
            focus::set_zone(1);
            desktop::column(ui, body, "kino-content", 0.0, |ui| {
                ui.push_id(("kino", view as u64), |ui| desktop::section(app, ui, view));
            });
        }
    }
    navigation(app, ui, &m, solid);
    preview
}

/// One step back above lists that were opened from somewhere else.
fn back_row(app: &mut App, ui: &mut Ui, body: Rect, scale: f32) -> bool {
    let language = app.settings.language;
    let label = if app.view != View::Settings {
        language.text("‹ Zurück", "‹ Back")
    } else if app.settings_section.is_none() {
        return false;
    } else if app.adding_profile {
        language.text("‹ Profile", "‹ Profiles")
    } else if app.profiles_from_home {
        language.text("‹ Zurück", "‹ Back")
    } else {
        language.text("‹ Alle Einstellungen", "‹ All settings")
    };
    let height = desktop::handheld_size(48.0 * scale, 40.0);
    let rect = Rect::from_min_size(body.min, vec2(body.width(), height));
    focus::set_zone(1);
    let clicked = desktop::column(ui, rect, "kino-back", 0.0, |ui| {
        let response = desktop::compact_back_button(ui, label, height);
        if app.shared_remote_navigation() {
            focus::clicked_with_custom_ring(ui, &response)
        } else {
            response.clicked()
        }
    });
    if clicked {
        classic::back(app, ui.ctx());
    }
    true
}

type CachedPage = (u64, Arc<Page>);
fn cached(ui: &Ui, key: Id, signature: u64, build: impl FnOnce() -> Page) -> Arc<Page> {
    if let Some((old, page)) = ui.data(|data| data.get_temp::<CachedPage>(key)) {
        if old == signature {
            return page;
        }
    }
    let page = Arc::new(build());
    ui.data_mut(|data| data.insert_temp(key, (signature, page.clone())));
    page
}

/// Draws a page of rows. Returns how solid the navigation bar has to be.
fn page(app: &mut App, ui: &mut Ui, m: &Metrics) -> f32 {
    let view = app.view;
    let id = Id::new(("kino-page", view as u64));
    let mut area = m.window;
    let mut found = None;
    if view == View::Search {
        let (top, page) = search_field(app, ui, m);
        area.min.y = top;
        found = page;
    }
    let content = found.unwrap_or_else(|| {
        app.request_charts();
        cached(ui, id.with("content"), data::signature(app, view), || {
            data::page(app, view)
        })
    });
    let search = view == View::Search;
    if content.rows.is_empty() && content.feature.is_none() {
        empty(app, ui, m, area);
        return 1.0;
    }
    let nav = m.nav.bottom() - m.window.top();
    let hero = content
        .feature
        .as_ref()
        .map(|_| (m.window.height() * if m.touch { 0.8 } else { 0.66 }).max(nav + 150.0));
    let lead = if search {
        6.0 * m.scale
    } else {
        hero.unwrap_or(nav + 20.0 * m.scale)
    };
    let keep_free = if search { 6.0 * m.scale } else { nav + 6.0 };
    let mut tops = Vec::with_capacity(content.rows.len());
    let mut total = lead;
    for row in &content.rows {
        tops.push(total);
        total += m.row_height(row.kind);
    }
    total += (m.window.bottom() - m.nav.bottom()).max(0.0) * 0.08;
    let limit = (total - area.height()).max(0.0);

    let mut host = ui.child_ui_with_id_source(area, Layout::top_down(Align::Min), id);
    host.set_clip_rect(area.intersect(ui.clip_rect()));
    if m.touch {
        home::prepare_swipe(&host);
    }
    let glide_id = id.with("glide");
    let mut scroll = home::home_scroll(&host, "kino-scroll", false, area.height())
        .auto_shrink([false, false])
        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden);
    if let Some(offset) = glide(ui.ctx(), glide_id) {
        scroll = scroll.vertical_scroll_offset(offset.clamp(0.0, limit));
    }
    let before = ui.data(|data| data.get_temp::<Held>(held_key(id)));
    let mut held = None;
    let mut action = None;
    let output = scroll.show_viewport(&mut host, |ui, _| {
        ui.set_min_size(vec2(area.width(), total));
        ui.spacing_mut().item_spacing = Vec2::ZERO;
        let origin = ui.max_rect().min;
        if let (Some(feature), Some(height)) = (&content.feature, hero) {
            focus::set_row(0);
            let rect = Rect::from_min_size(origin, vec2(area.width(), height));
            stage(app, ui, m, feature, rect, before, &mut held, &mut action);
        }
        let near = focus::current_row();
        for (index, row) in content.rows.iter().enumerate() {
            let number = index + 1;
            let rect = Rect::from_min_size(
                origin + vec2(0.0, tops[index]),
                vec2(area.width(), m.row_height(row.kind)),
            );
            // The next row must exist before the focus can move there.
            let reachable = near.is_some_and(|row| row.abs_diff(number) <= 1);
            if !reachable && !rect.intersects(ui.clip_rect().expand2(vec2(0.0, 40.0))) {
                continue;
            }
            focus::set_row(number);
            draw_row(
                app,
                ui,
                m,
                row,
                number,
                rect,
                before,
                &mut held,
                &mut action,
            );
        }
    });
    let offset = output.state.offset.y;
    if let Some(held) = held.filter(|_| focus::active()) {
        if before != Some(held) {
            ui.data_mut(|data| data.insert_temp(held_key(id), held));
            let row = held.row.checked_sub(1).and_then(|row| tops.get(row));
            let target = row.map_or(0.0, |top| (top - keep_free).clamp(0.0, limit));
            start_glide(ui.ctx(), glide_id, offset, target);
        }
    }
    if let Some(action) = action {
        perform(app, action, content.feature.as_ref());
        ui.ctx().request_repaint();
    }
    if search {
        1.0
    } else if hero.is_some() {
        (offset / (nav * 1.5)).clamp(0.0, 1.0)
    } else {
        1.0
    }
}

fn perform(app: &mut App, action: Action, feature: Option<&Feature>) {
    let title = |app: &mut App, series: bool, id: u32| {
        let target = if series { View::Series } else { View::Movies };
        let from = app.view;
        app.catalog_focus_play = !desktop::handheld();
        if series {
            app.open_series(id);
        } else {
            app.navigate(target);
            app.selected_movie = Some(id);
            app.ask_resume(&format!("vod:{id}"));
        }
        app.kino_return = (from != target).then_some(from);
    };
    match action {
        Action::Title(series, id) => title(app, series, id),
        Action::Resume(key) => app.play_history_key(&key),
        Action::Channel(id) => {
            if let Some(item) = app.resolve_play(&format!("live:{id}")) {
                app.start_preview(item);
                app.navigate(View::Live);
            }
        }
        Action::Category(series, category) => {
            if series {
                app.series_cat = category;
            } else {
                app.vod_cat = category;
            }
            app.navigate(if series { View::Series } else { View::Movies });
            app.kino_grid = true;
        }
        Action::History => app.navigate(View::Continue),
        Action::PlayFeature => {
            let Some(feature) = feature else { return };
            if !feature.series {
                if let Some(item) = app.resolve_play(&format!("vod:{}", feature.id)) {
                    app.play_selected(PlayItem {
                        kind: PlayKind::Vod,
                        ..item
                    });
                }
            } else if app.series_resume_target(feature.id).is_some() {
                app.play_series_resume(feature.id);
            } else {
                title(app, true, feature.id);
            }
        }
    }
}

fn empty(app: &App, ui: &mut Ui, m: &Metrics, area: Rect) {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let (icon, title, body) = match app.view {
        View::Search => (
            Icon::Search,
            t("Keine passenden Titel", "No matching titles"),
            t(
                "Versuche einen anderen Suchbegriff.",
                "Try a different search term.",
            ),
        ),
        View::Favorites => (
            Icon::Star,
            t("Meine Liste", "My list"),
            t(
                "Speichere Filme, Serien und Sender mit dem Herz oder Stern. Sie erscheinen dann hier.",
                "Save movies, series and channels with the heart or star. They will appear here.",
            ),
        ),
        _ => (
            Icon::Film,
            t("Hier ist noch nichts", "Nothing here yet"),
            t(
                "Deine Wiedergabeliste enthält dafür keine Titel.",
                "Your playlist has no titles for this page.",
            ),
        ),
    };
    let rect = Rect::from_min_max(
        pos2(m.left, area.top().max(m.nav.bottom())),
        pos2(m.right, area.bottom()),
    );
    let mut host = ui.child_ui_with_id_source(rect, Layout::top_down(Align::Min), "kino-empty");
    components::empty_state(&mut host, icon, title, body, None);
}

fn facts(app: &App, name: &str, own_rating: &str, info: Option<&TitleInfo>) -> String {
    let (_, year, quality) = data::title_parts(name);
    let mut parts = Vec::new();
    if let Some(info) = info {
        parts.push(if info.year.is_empty() {
            year
        } else {
            info.year.clone()
        });
        parts.push(info.genre.clone());
        if info.minutes > 0 {
            parts.push(
                app.settings
                    .language
                    .text("{count} Min.", "{count} min")
                    .replace("{count}", &info.minutes.to_string()),
            );
        }
    } else {
        parts.push(year);
    }
    parts.push(quality);
    let value = info
        .and_then(|info| data::rating(&info.rating))
        .or_else(|| data::rating(own_rating));
    if let Some(value) = value {
        parts.push(format!("★ {value:.1}"));
    }
    parts.retain(|part| !part.is_empty());
    parts.join("  ·  ")
}

/// Facts line for the shared title page.
pub(super) fn title_facts(
    app: &App,
    series: bool,
    id: u32,
    name: &str,
    info: &TitleInfo,
) -> String {
    let own = if series {
        app.library
            .series
            .iter()
            .find(|item| item.id == id)
            .map(|item| item.rating.clone())
    } else {
        app.library
            .movies
            .iter()
            .find(|item| item.id == id)
            .map(|item| item.rating.clone())
    };
    facts(app, name, &own.unwrap_or_default(), Some(info))
}
/// Rating from 0 to 10, year and genre of a title. What is unknown stays empty.
pub(super) fn title_facts_parts(
    app: &App,
    id: u32,
    name: &str,
    info: Option<&TitleInfo>,
    series: bool,
) -> (Option<f32>, String, String) {
    let own = if series {
        let mut all = app.library.series.iter();
        all.find(|item| item.id == id).map(|item| &item.rating)
    } else {
        let mut all = app.library.movies.iter();
        all.find(|item| item.id == id).map(|item| &item.rating)
    };
    let rating = info
        .and_then(|info| data::rating(&info.rating))
        .or_else(|| own.and_then(|rating| data::rating(rating)));
    let year = info.map(|info| info.year.clone()).unwrap_or_default();
    (
        rating,
        if year.is_empty() {
            data::title_parts(name).1
        } else {
            year
        },
        info.map(|info| info.genre.clone()).unwrap_or_default(),
    )
}
/// The poster at the right edge of a title page that has no wide picture.
pub(super) fn poster_aside(app: &mut App, ui: &Ui, key: &str, cover: &str, area: Rect) {
    let height = area.height().min(area.width() * 0.42);
    let rect = Rect::from_min_size(
        pos2(area.right() - height / 1.5, area.top()),
        vec2(height / 1.5, height),
    );
    let url = data::sized_art(cover, 780);
    if let Some((texture, shown)) = picture(app, ui, &format!("detail:{key}"), &url) {
        paint_cover(
            ui,
            &texture,
            rect,
            10.0,
            Color32::WHITE.gamma_multiply(shown),
        );
    }
}
/// Keeps text readable on any picture that fills a title page.
pub(super) fn title_shades(ui: &Ui, bounds: Rect) {
    fade(
        ui,
        bounds,
        &[(0.0, 0.96), (0.35, 0.78), (0.7, 0.22), (1.0, 0.0)],
        true,
    );
    fade(
        ui,
        bounds,
        &[(0.0, 0.35), (0.25, 0.0), (0.6, 0.45), (1.0, 1.0)],
        false,
    );
}

/// Quiet translucent buttons next to the white main button.
pub(super) fn button_style(ui: &mut Ui) {
    let ink = |strength| crate::theme::scene_ink(ui, strength);
    let [quiet, bright] = [ink(0.17), ink(0.27)];
    let widgets = &mut ui.visuals_mut().widgets;
    for (widget, fill) in [
        (&mut widgets.inactive, quiet),
        (&mut widgets.hovered, bright),
        (&mut widgets.active, bright),
    ] {
        widget.weak_bg_fill = fill;
        widget.bg_stroke = Stroke::NONE;
        widget.expansion = 0.0;
    }
}

/// Title, facts and description. The block stands on `area.bottom()`, grows
/// upwards and shortens the description when the page is low.
pub(super) fn title_copy(
    ui: &Ui,
    area: Rect,
    eyebrow: Option<&str>,
    [title, facts, plot]: [&str; 3],
    [title_size, fact_size, plot_size]: [f32; 3],
    max_lines: usize,
) {
    let width = area.width();
    if width <= 0.0 || area.height() < title_size {
        return;
    }
    let bright = Color32::from_rgb(0xDF, 0xE2, 0xE8);
    let heading = |rows| {
        let font = tokens::bold(title_size);
        components::wrap(ui, title, font, Color32::WHITE, width, rows)
    };
    let mut title = heading(2);
    let facts_height = if facts.is_empty() {
        0.0
    } else {
        fact_size * 1.8
    };
    if title.size().y + facts_height > area.height() {
        title = heading(1);
    }
    let mut reserved = title.size().y + plot_size * 0.6;
    if !facts.is_empty() {
        reserved += fact_size * 1.8;
    }
    if eyebrow.is_some() {
        reserved += fact_size * 1.5;
    }
    let mut bottom = area.bottom();
    let mut line = |galley: Arc<egui::Galley>, gap: f32| {
        bottom -= galley.size().y;
        ui.painter()
            .galley(pos2(area.left(), bottom), galley, Color32::WHITE);
        bottom -= gap;
    };
    let lines = ((area.height() - reserved) / (plot_size * 1.45)).floor();
    if !plot.is_empty() && lines >= 1.0 {
        let galley = components::wrap(
            ui,
            plot,
            tokens::reg(plot_size),
            Color32::from_rgb(0xD3, 0xD7, 0xDF),
            width,
            (lines as usize).min(max_lines),
        );
        line(galley, plot_size * 0.6);
    }
    if !facts.is_empty() {
        let galley = components::fit(ui, facts, tokens::medium(fact_size), bright, width);
        line(galley, fact_size * 0.4);
    }
    line(title, fact_size * 0.1);
    if let Some(eyebrow) = eyebrow {
        let font = tokens::bold(fact_size * 0.88);
        line(
            components::fit(ui, eyebrow, font, theme::accent(ui), width),
            0.0,
        );
    }
}

pub(super) fn clean_title(name: &str) -> String {
    data::title_parts(name).0
}
/// Title and year for a lookup, without what providers add to a name.
pub(crate) fn title_and_year(name: &str) -> (String, String) {
    let (title, year, _) = data::title_parts(name);
    (title, year)
}
pub(crate) fn backdrop(info: &TitleInfo) -> String {
    // The picture of the provider only steps in when no better one was found.
    if info.pending() && !crate::client::sharp_art(&info.backdrop) {
        return String::new();
    }
    data::sized_art(&info.backdrop, 1280)
}
/// The picture for an episode from its provider, in a size that fits a card.
pub(super) fn episode_art(url: &str) -> String {
    data::sized_art(url, 780)
}

#[allow(clippy::too_many_arguments)]
fn stage(
    app: &mut App,
    ui: &mut Ui,
    m: &Metrics,
    feature: &Feature,
    rect: Rect,
    before: Option<Held>,
    held: &mut Option<Held>,
    action: &mut Option<Action>,
) {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let key = format!(
        "{}:{}",
        if feature.series { "series" } else { "vod" },
        feature.id
    );
    let visible = rect.intersects(ui.clip_rect());
    let info = app.detail_info(feature.series, feature.id);
    let title_size = m.text(66.0, 27.0);
    let button_height = if cfg!(target_os = "android") {
        desktop::handheld_size(64.0 * m.scale, 44.0).max(44.0)
    } else {
        desktop::handheld_size(64.0 * m.scale, 42.0)
    };
    let button_top = rect.bottom() - button_height - desktop::handheld_size(48.0 * m.scale, 16.0);
    if visible {
        let art = info.as_ref().map(backdrop).unwrap_or_default();
        if !art.is_empty() {
            let width = (rect.width() * 0.74).max(rect.height() * 1.2);
            let height = (width * 9.0 / 16.0).min(rect.height() * 1.12);
            let wide =
                Rect::from_min_size(pos2(rect.right() - width, rect.top()), vec2(width, height));
            if let Some((texture, shown)) = picture(app, ui, &format!("backdrop:{key}"), &art) {
                paint_cover(
                    ui,
                    &texture,
                    wide,
                    0.0,
                    Color32::WHITE.gamma_multiply(shown),
                );
            }
            // One pixel more than the picture, so no bright edge stays.
            let cover = wide.expand(1.0);
            fade(
                ui,
                cover,
                &[(0.0, 1.0), (0.22, 0.82), (0.52, 0.25), (0.75, 0.0)],
                true,
            );
            fade(
                ui,
                cover,
                &[(0.32, 0.0), (0.48, 0.2), (0.78, 0.88), (1.0, 1.0)],
                false,
            );
        } else if info.as_ref().is_some_and(|info| !info.pending()) {
            let top = m.nav.bottom() - m.window.top() + 14.0 * m.scale;
            let height = (rect.height() - top - 40.0 * m.scale).max(60.0);
            let poster = Rect::from_min_size(
                pos2(m.right - height / 1.5 - 60.0 * m.scale, rect.top() + top),
                vec2(height / 1.5, height),
            );
            if let Some((texture, shown)) = picture(
                app,
                ui,
                &format!("detail:{key}"),
                &data::sized_art(&feature.cover, 780),
            ) {
                paint_cover(
                    ui,
                    &texture,
                    poster,
                    10.0 * m.card,
                    Color32::WHITE.gamma_multiply(shown),
                );
            }
        }
        // Text stands on the buttons and grows upwards.
        let width = (m.width() * if m.touch { 0.62 } else { 0.5 }).min(900.0 * m.scale.max(0.7));
        let plot = info
            .as_ref()
            .map(|info| info.plot.as_str())
            .filter(|plot| !plot.is_empty())
            .unwrap_or(&feature.plot);
        let fact = facts(app, &feature.name, &feature.rating, info.as_ref());
        let eyebrow = if feature.series {
            t("NEUE SERIE", "NEW SERIES")
        } else {
            t("NEUER FILM", "NEW MOVIE")
        };
        title_copy(
            ui,
            Rect::from_min_max(
                pos2(m.left, m.nav.bottom() - m.window.top() + rect.top()),
                pos2(
                    m.left + width,
                    button_top - desktop::handheld_size(26.0 * m.scale, 10.0),
                ),
            ),
            Some(eyebrow),
            [&clean_title(&feature.name), &fact, plot],
            [title_size, m.text(23.0, 14.0), m.text(25.0, 14.0)],
            3,
        );
    }
    let resume = if feature.series {
        app.series_resume_target(feature.id)
            .is_some_and(|(_, position)| position > 0)
    } else {
        app.resume_position(&key).is_some()
    };
    let play = if resume {
        format!("▶ {}", t("Fortsetzen", "Continue"))
    } else {
        t("▶ Abspielen", "▶ Play").to_owned()
    };
    let mut buttons = vec![
        (play.as_str(), Action::PlayFeature),
        (
            t("Mehr Infos", "More info"),
            Action::Title(feature.series, feature.id),
        ),
    ];
    if app.view != View::Home {
        buttons.push((
            t("Alle Kategorien", "All categories"),
            Action::Category(feature.series, "all".into()),
        ));
    }
    let font = tokens::medium(m.text(25.0, 15.0));
    let mut x = m.left;
    for (column, (label, chosen)) in buttons.into_iter().enumerate() {
        let galley = ui
            .painter()
            .layout_no_wrap(label.to_owned(), font.clone(), Color32::WHITE);
        let size = vec2(galley.size().x + button_height * 0.95, button_height);
        let area = Rect::from_min_size(pos2(x, button_top), size);
        x += size.x + 14.0 * m.scale.max(0.6);
        let id = ui.id().with(("kino-stage", column));
        let response = ui.interact(area, id, Sense::click());
        response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, label));
        if before.is_some_and(|held| held.id == id) {
            focus::prefer_entry(id);
        }
        desktop::remember_favorite_target(&response, &key);
        let (clicked, focused) = activate(app, ui, &response);
        if focused {
            *held = Some(Held { id, row: 0, column });
        }
        if clicked {
            *action = Some(chosen);
        }
        let primary = column == 0;
        let (fill, ink) = if primary {
            let hover = if response.hovered() { 225 } else { 255 };
            (Color32::from_gray(hover), INK)
        } else {
            let hover = if response.hovered() { 70 } else { 44 };
            (Color32::from_white_alpha(hover), Color32::WHITE)
        };
        let rounding = Rounding::same(8.0 * m.scale.max(0.7));
        ui.painter().rect_filled(area, rounding, fill);
        if focused {
            focus_frame(ui, area, 8.0 * m.scale.max(0.7), m.scale);
        }
        let at = area.center() - galley.size() * 0.5;
        ui.painter()
            .galley_with_override_text_color(at, galley, ink);
    }
}

/// The white frame around whatever holds the focus.
fn focus_frame(ui: &Ui, rect: Rect, rounding: f32, scale: f32) {
    let gap = (5.0 * scale).max(3.0);
    ui.painter().rect_stroke(
        rect.expand(gap),
        rounding + gap,
        Stroke::new((3.5 * scale).max(2.0), Color32::WHITE),
    );
}

#[allow(clippy::too_many_arguments)]
fn draw_row(
    app: &mut App,
    ui: &mut Ui,
    m: &Metrics,
    row: &Row,
    number: usize,
    rect: Rect,
    before: Option<Held>,
    held: &mut Option<Held>,
    action: &mut Option<Action>,
) {
    let language = app.settings.language;
    let show_all = language.text("Alle anzeigen", "Show all");
    let over = !m.touch && ui.rect_contains_pointer(rect);
    let here = focus::current_row() == Some(number);
    let more = |more: &More| match more {
        More::Category(series, id) => Action::Category(*series, id.clone()),
        More::History => Action::History,
    };
    let bright = here || over;
    let color = if bright {
        Color32::WHITE
    } else {
        Color32::from_rgb(0xC9, 0xCD, 0xD6)
    };
    let heading = components::fit(
        ui,
        &row.title,
        tokens::medium(m.text(28.0, 17.0)),
        color,
        m.width() * 0.8,
    );
    let heading_rect = Rect::from_min_size(
        pos2(m.left, rect.top() + (m.heading() - heading.size().y) * 0.4),
        heading.size(),
    );
    ui.painter().galley(heading_rect.min, heading, color);
    if let Some(target) = &row.more {
        // For mouse and touch. The remote finds the same step after the last card.
        let label = format!("{show_all}  ›");
        let font = tokens::medium(m.text(19.0, 14.0));
        let galley = ui.painter().layout_no_wrap(label, font, theme::accent(ui));
        let link = Rect::from_min_size(
            pos2(
                heading_rect.right() + 22.0 * m.scale.max(0.6),
                heading_rect.center().y - galley.size().y * 0.5,
            ),
            galley.size(),
        );
        if bright || m.touch {
            let expand_y = if cfg!(target_os = "android") {
                ((44.0 - link.height()) * 0.5).max(8.0)
            } else {
                8.0
            };
            let response = ui.interact(
                link.expand2(vec2(10.0, expand_y)),
                ui.id().with(("kino-all", &row.id)),
                Sense::click(),
            );
            if response.hovered() {
                ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
            }
            ui.painter().galley(link.min, galley, Color32::WHITE);
            if response.clicked() {
                *action = Some(more(target));
            }
        }
    }

    let size = m.card_size(row.kind);
    let step = m.step(row.kind);
    let count = row.cards.len() + usize::from(row.more.is_some());
    let strip = Rect::from_min_size(
        pos2(rect.left(), rect.top() + m.heading()),
        vec2(rect.width(), size.y + m.caption(row.kind) + 2.0 * m.air()),
    );
    let mut host = ui.child_ui_with_id_source(
        strip,
        Layout::top_down(Align::Min),
        ("kino-row", row.id.as_str()),
    );
    host.set_clip_rect(strip.intersect(ui.clip_rect()));
    let inset = m.left - rect.left();
    let width = inset + count as f32 * step + (rect.right() - m.right);
    let limit = (width - strip.width()).max(0.0);
    let glide_id = host.id().with("glide");
    let mut scroll = home::home_scroll(&host, "strip", true, strip.height())
        .auto_shrink([false, false])
        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden);
    if let Some(offset) = glide(ui.ctx(), glide_id) {
        scroll = scroll.horizontal_scroll_offset(offset.clamp(0.0, limit));
    }
    let mut moved = None;
    let output = scroll.show_viewport(&mut host, |ui, viewport| {
        ui.set_min_size(vec2(width, strip.height()));
        let origin = ui.max_rect().min + vec2(inset, m.air());
        let first = (((viewport.left() - inset) / step).floor() - 1.0).max(0.0) as usize;
        let last =
            ((((viewport.right() - inset) / step).ceil() + 1.0).max(0.0) as usize).min(count);
        let kept = before
            .filter(|held| held.row == number)
            .map(|held| held.column.saturating_sub(1)..(held.column + 2).min(count))
            .unwrap_or(0..0);
        for column in (first..last).chain(kept.filter(|at| !(first..last).contains(at))) {
            let area = Rect::from_min_size(origin + vec2(column as f32 * step, 0.0), size);
            let card = row.cards.get(column);
            let id = match card {
                Some(card) => ui.id().with(card.key.as_str()),
                None => ui.id().with("kino-more"),
            };
            let response = ui.interact(area, id, Sense::click());
            response.widget_info(|| {
                egui::WidgetInfo::labeled(
                    egui::WidgetType::Button,
                    card.map_or(show_all, |card| card.title.as_str()),
                )
            });
            if before.is_some_and(|held| held.id == id && held.row == number) {
                focus::prefer_entry(id);
            }
            if let Some(card) = card {
                desktop::remember_favorite_target(&response, &card.key);
            }
            let (clicked, focused) = activate(app, ui, &response);
            if focused {
                let now = Held {
                    id,
                    row: number,
                    column,
                };
                *held = Some(now);
                if before != Some(now) {
                    moved = Some(column);
                }
            }
            match card {
                Some(card) => {
                    if clicked {
                        *action = open(card);
                    }
                    if ui.is_rect_visible(area.expand(size.x * 0.1)) {
                        draw_card(app, ui, m, row.kind, card, column, area, &response, focused);
                    }
                }
                None => {
                    if clicked {
                        *action = row.more.as_ref().map(more);
                    }
                    let fill = if response.hovered() {
                        Color32::from_rgb(0x2C, 0x31, 0x3C)
                    } else {
                        theme::CINEMA_CARD
                    };
                    let picture = Rect::from_min_size(area.min, size);
                    ui.painter().rect_filled(picture, 8.0 * m.card, fill);
                    ui.painter().text(
                        picture.center(),
                        Align2::CENTER_CENTER,
                        show_all,
                        tokens::medium(m.text(22.0, 14.0)),
                        Color32::WHITE,
                    );
                    if focused {
                        focus_frame(ui, picture, 8.0 * m.card, m.card);
                    }
                }
            }
        }
    });
    let offset = output.state.offset.x;
    if let Some(column) = moved {
        // Keep the neighbour in sight, so the row shows that it goes on.
        let left = column as f32 * step;
        let right = left + step + inset + step * 0.5;
        let target = if left - step * 0.5 < offset {
            left - step * 0.5
        } else if right > offset + strip.width() {
            right - strip.width()
        } else {
            offset
        };
        start_glide(ui.ctx(), glide_id, offset, target.clamp(0.0, limit));
    }
    if over && limit > 0.0 {
        turn_page(ui, m, strip, size.y, offset, limit, step, glide_id);
    }
}

/// Arrows at the ends of a row for the mouse.
#[allow(clippy::too_many_arguments)]
fn turn_page(
    ui: &Ui,
    m: &Metrics,
    strip: Rect,
    height: f32,
    offset: f32,
    limit: f32,
    step: f32,
    glide_id: Id,
) {
    let width = (m.left - strip.left()).max(36.0);
    let by = (((strip.width() - width) / step).floor() - 1.0).max(1.0) * step;
    for (forward, shown) in [(false, offset > 1.0), (true, offset < limit - 1.0)] {
        if !shown {
            continue;
        }
        let left = if forward {
            strip.right() - width
        } else {
            strip.left()
        };
        let area = Rect::from_min_size(pos2(left, strip.top() + m.air()), vec2(width, height));
        let response = ui.interact(area, glide_id.with(forward), Sense::click());
        let alpha = if response.hovered() { 225 } else { 150 };
        ui.painter().rect_filled(
            area,
            0.0,
            Color32::from_rgba_unmultiplied(11, 12, 15, alpha),
        );
        let (c, r) = (area.center(), width * 0.16);
        let side = if forward { 1.0 } else { -1.0 };
        ui.painter().add(Shape::line(
            vec![
                c + vec2(-r * 0.5 * side, -r),
                c + vec2(r * 0.5 * side, 0.0),
                c + vec2(-r * 0.5 * side, r),
            ],
            Stroke::new((3.5 * m.scale).max(2.0), Color32::WHITE),
        ));
        if response.hovered() {
            ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
        }
        if response.clicked() {
            let target = offset + if forward { by } else { -by };
            start_glide(ui.ctx(), glide_id, offset, target.clamp(0.0, limit));
        }
    }
}

fn open(card: &Card) -> Option<Action> {
    let (kind, id) = card.key.split_once(':')?;
    match kind {
        "ep" => Some(Action::Resume(card.key.clone())),
        "live" => id.parse().ok().map(Action::Channel),
        "series" => id.parse().ok().map(|id| Action::Title(true, id)),
        _ => id.parse().ok().map(|id| Action::Title(false, id)),
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_card(
    app: &mut App,
    ui: &Ui,
    m: &Metrics,
    kind: Kind,
    card: &Card,
    column: usize,
    area: Rect,
    response: &egui::Response,
    focused: bool,
) {
    let bright = focused || response.hovered();
    let raised = ui
        .ctx()
        .animate_bool_with_time(response.id.with("raised"), bright, 0.12);
    let mut frame = area;
    if kind == Kind::Top {
        frame.min.x += 128.0 * m.card;
        let space = Rect::from_min_max(
            pos2(area.left() - 16.0 * m.card, area.top()),
            frame.left_bottom(),
        );
        rank(ui, m, column + 1, space);
    }
    let frame = frame.expand(raised * 5.0 * m.card);
    let rounding = 8.0 * m.card;
    ui.painter()
        .rect_filled(frame, rounding, theme::CINEMA_CARD);
    let image = picture(app, ui, &card.image, &card.cover);
    if kind == Kind::Channel {
        channel(app, ui, m, card, frame, image, bright);
    } else {
        let shown = image.as_ref().map_or(0.0, |(_, shown)| *shown);
        if shown < 1.0 {
            let text = components::wrap(
                ui,
                &card.title,
                tokens::medium(m.text(20.0, 13.0)),
                Color32::from_rgb(0xD3, 0xD7, 0xDF),
                frame.width() * 0.84,
                4,
            );
            ui.painter()
                .galley(frame.center() - text.size() * 0.5, text, Color32::WHITE);
        }
        if let Some((texture, shown)) = &image {
            paint_cover(
                ui,
                texture,
                frame,
                rounding,
                Color32::WHITE.gamma_multiply(*shown),
            );
        }
        let progress = progress(app, &card.key);
        if progress > 0.0 {
            bar(ui, m, frame, progress);
        }
        if kind == Kind::Poster {
            caption(ui, m, area, &[(&card.title, bright)]);
        }
    }
    if focused {
        focus_frame(ui, frame, rounding, m.card);
    }
}

fn progress(app: &App, key: &str) -> f32 {
    let position = app.get_progress(key) as f32;
    match app.durations.get(key) {
        Some(duration) if *duration > 0 && position > 0.0 => {
            (position / *duration as f32).clamp(0.02, 1.0)
        }
        _ => 0.0,
    }
}

fn bar(ui: &Ui, m: &Metrics, frame: Rect, progress: f32) {
    let inset = 10.0 * m.card;
    let height = (6.0 * m.card).max(3.0);
    let track = Rect::from_min_max(
        pos2(frame.left() + inset, frame.bottom() - inset - height),
        pos2(frame.right() - inset, frame.bottom() - inset),
    );
    ui.painter()
        .rect_filled(track, height, Color32::from_black_alpha(150));
    ui.painter()
        .rect_filled(track, height, Color32::from_white_alpha(90));
    let mut done = track;
    done.set_width(track.width() * progress);
    ui.painter().rect_filled(done, height, theme::accent(ui));
}

fn caption(ui: &Ui, m: &Metrics, area: Rect, lines: &[(&str, bool)]) {
    let size = m.text(19.0, 13.0);
    let mut y = area.bottom() + m.air() * 0.5 + 6.0 * m.card;
    for (text, bright) in lines {
        let color = if *bright {
            Color32::WHITE
        } else {
            theme::muted(ui)
        };
        let galley = components::fit(ui, text, tokens::reg(size), color, area.width());
        let height = galley.size().y;
        ui.painter().galley(pos2(area.left(), y), galley, color);
        y += height;
    }
}

fn channel(
    app: &mut App,
    ui: &Ui,
    m: &Metrics,
    card: &Card,
    frame: Rect,
    image: Option<(egui::TextureHandle, f32)>,
    bright: bool,
) {
    let logo = Rect::from_center_size(frame.center(), frame.size() * vec2(0.62, 0.62));
    if let Some((texture, shown)) = &image {
        ui.painter().image(
            texture.id(),
            super::contain_rect(logo, texture.size_vec2()),
            Rect::from_min_max(Pos2::ZERO, pos2(1.0, 1.0)),
            Color32::WHITE.gamma_multiply(*shown),
        );
    } else {
        ui.painter().text(
            frame.center(),
            Align2::CENTER_CENTER,
            card.title.chars().take(2).collect::<String>(),
            tokens::bold(frame.height() * 0.3),
            theme::muted(ui),
        );
    }
    let language = app.settings.language;
    let mut programme = language.text("Live-TV", "Live TV").to_owned();
    if let Some(id) = card
        .key
        .strip_prefix("live:")
        .and_then(|id| id.parse::<u32>().ok())
    {
        app.request_epg(id);
        let now = chrono::Utc::now().timestamp();
        let current = app
            .epg_for(id)
            .and_then(|list| list.iter().find(|item| item.start <= now && now < item.end));
        if let Some(entry) = current {
            programme = entry.title.clone();
            let part = (now - entry.start) as f32 / (entry.end - entry.start).max(1) as f32;
            bar(ui, m, frame, part);
        }
    }
    let area = Rect::from_center_size(frame.center(), m.card_size(Kind::Channel));
    caption(ui, m, area, &[(&card.title, true), (&programme, bright)]);
}

/// Large outlined number in the space between two top ten posters.
fn rank(ui: &Ui, m: &Metrics, place: usize, space: Rect) {
    // Two digits are smaller, overlap a little and keep clear of the raised poster.
    let (size, overlap, aside) = if place < 10 {
        (222.0, 0.0, 0.0)
    } else {
        (156.0, 13.0, 4.0)
    };
    let font = FontId::new(size * m.card, tokens::bold(1.0).family);
    let overlap = overlap * m.card;
    let digits: Vec<_> = place
        .to_string()
        .chars()
        .map(|digit| {
            ui.painter()
                .layout_no_wrap(digit.to_string(), font.clone(), Color32::WHITE)
        })
        .collect();
    let total = digits.iter().map(|d| d.mesh_bounds.width()).sum::<f32>()
        - overlap * (digits.len() - 1) as f32;
    let mut left = space.center().x - total * 0.5 - aside * m.card;
    let width = (3.0 * m.card).max(1.3);
    for galley in digits {
        let bounds = galley.mesh_bounds;
        let at = pos2(
            left - bounds.left(),
            space.bottom() - 6.0 * m.card - bounds.bottom(),
        );
        left += bounds.width() - overlap;
        for step in 0..12 {
            let angle = step as f32 * std::f32::consts::TAU / 12.0;
            ui.painter().galley_with_override_text_color(
                at + width * Vec2::angled(angle),
                galley.clone(),
                Color32::from_rgb(0x7D, 0x86, 0x96),
            );
        }
        ui.painter()
            .galley_with_override_text_color(at, galley, INK);
    }
}

/// Search field above the results. Returns where the rows begin.
fn search_field(app: &mut App, ui: &mut Ui, m: &Metrics) -> (f32, Option<Arc<Page>>) {
    let height = desktop::handheld_size(62.0 * m.scale, 44.0);
    let rect = Rect::from_min_size(
        pos2(m.left, m.nav.bottom() + 14.0 * m.scale),
        vec2(m.width().min(900.0 * m.scale.max(0.6)), height),
    );
    let language = app.settings.language;
    let hint = language.text("Filme, Serien, Sender", "Movies, series, channels");
    let remote = app.shared_remote_navigation();
    focus::set_row(0);
    let mut host = ui.child_ui_with_id_source(rect, Layout::top_down(Align::Min), "kino-search");
    host.spacing_mut().interact_size.y = height;
    let response = desktop::search_field(&mut host, &mut app.search_q, hint, remote, height);
    if take_search_request(ui) {
        response.request_focus();
        focus::request_id(response.id);
    }
    let query = app.search_q.trim().to_owned();
    let top = rect.bottom() + 12.0 * m.scale;
    if query.is_empty() {
        return (top, None);
    }
    let generation = app.catalog_generation();
    type Index = (u64, Arc<data::SearchIndex>);
    let key = Id::new("kino-search-index");
    let index = ui
        .data(|data| data.get_temp::<Index>(key))
        .filter(|(old, _)| *old == generation)
        .map(|(_, index)| index)
        .unwrap_or_else(|| {
            let index = Arc::new(data::search_index(app));
            ui.data_mut(|data| data.insert_temp(key, (generation, index.clone())));
            index
        });
    let signature = egui::util::hash((&query, generation, language.code()));
    let page = cached(ui, Id::new("kino-search-page"), signature, || {
        data::search(app, &index, &query)
    });
    (top, Some(page))
}

fn take_search_request(ui: &Ui) -> bool {
    ui.data_mut(|data| {
        let id = Id::new("header-search-request");
        let requested = data.get_temp::<bool>(id).unwrap_or(false);
        data.remove::<bool>(id);
        requested
    })
}

#[derive(Clone, Copy, PartialEq)]
enum Tool {
    Settings,
    Multiview,
    Refresh,
    Clock,
}

fn navigation(app: &mut App, ui: &mut Ui, m: &Metrics, solid: f32) {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let bar = Rect::from_min_max(m.window.min, pos2(m.window.right(), m.nav.bottom()));
    if solid < 1.0 {
        let soft = Rect::from_min_size(bar.min, vec2(bar.width(), bar.height() * 1.5));
        fade(ui, soft, &[(0.0, 0.78), (1.0, 0.0)], false);
    }
    if solid > 0.0 && rows(app) {
        ui.painter()
            .rect_filled(bar, 0.0, INK.gamma_multiply(solid * 0.97));
    }
    focus::set_header_zone();
    let row = m.nav;
    let middle = row.center().y;
    let height = if cfg!(target_os = "android") {
        (50.0 * m.scale).max(44.0).min(row.height())
    } else {
        desktop::handheld_size(50.0 * m.scale, 38.0).min(row.height())
    };
    let gap = 4.0 * m.scale.max(0.6);
    let font = tokens::medium(m.text(23.0, 15.0));
    let mut pad = if m.touch { 11.0 } else { 20.0 * m.scale };

    // Brand
    let mark = desktop::handheld_size(40.0 * m.scale, 28.0);
    let mark_rect =
        Rect::from_center_size(pos2(row.left() + mark * 0.5, middle), Vec2::splat(mark));
    let mut host = ui.child_ui(mark_rect, Layout::top_down(Align::Min));
    super::brand_mark(&mut host, mark);
    let mut left = mark_rect.right() + 12.0 * m.scale;
    if !m.touch {
        let galley = ui.painter().layout_no_wrap(
            "Dado Player".to_owned(),
            tokens::bold(m.text(24.0, 16.0)),
            Color32::WHITE,
        );
        let size = galley.size();
        ui.painter()
            .galley(pos2(left, middle - size.y * 0.5), galley, Color32::WHITE);
        left += size.x + 14.0 * m.scale;
    }
    #[cfg(target_os = "windows")]
    {
        let cup = Rect::from_center_size(pos2(left + height * 0.5, middle), Vec2::splat(height));
        let mut host = ui.child_ui(
            cup,
            Layout::centered_and_justified(egui::Direction::TopDown),
        );
        let widgets = &mut host.visuals_mut().widgets;
        for widget in [
            &mut widgets.inactive,
            &mut widgets.hovered,
            &mut widgets.active,
        ] {
            widget.rounding = Rounding::same(height * 0.5);
            widget.bg_stroke = Stroke::NONE;
        }
        widgets.inactive.weak_bg_fill = Color32::TRANSPARENT;
        super::support::sized_button(&mut host, true, m.text(27.0, 19.0), language);
        left += height + 8.0 * m.scale;
    }

    // Tabs
    let tabs = [
        (View::Home, t("Startseite", "Home")),
        (View::Series, t("Serien", "Series")),
        (View::Movies, t("Filme", "Movies")),
        (View::Live, t("Live TV", "Live TV")),
        (View::Favorites, t("Meine Liste", "My list")),
        (View::Sport, t("Sport", "Sports")),
    ]
    .map(|(view, label)| {
        let galley = ui
            .painter()
            .layout_no_wrap(label.to_owned(), font.clone(), Color32::WHITE);
        (view, label, galley)
    });
    let words: f32 = tabs.iter().map(|(_, _, galley)| galley.size().x).sum();
    let tabs_width = |pad: f32| height + gap + words + tabs.len() as f32 * (2.0 * pad + gap);

    // Tools on the right give way before the tabs do.
    let field = match app.view {
        View::Live | View::Settings => true,
        View::Movies | View::Series => app.kino_grid,
        _ => false,
    };
    let mut field_width = if field {
        (290.0 * m.scale).max(118.0)
    } else {
        0.0
    };
    let clock = ui.painter().layout_no_wrap(
        app.settings
            .clock_format
            .format(chrono::Utc::now().timestamp()),
        font.clone(),
        Color32::WHITE,
    );
    let mut tools = vec![Tool::Settings, Tool::Multiview, Tool::Refresh, Tool::Clock];
    let refresh_label = t("Liste aktualisieren", "Refresh library");
    let refresh_words = ui.painter().layout_no_wrap(
        refresh_label.to_owned(),
        tokens::medium(m.text(20.0, 14.0)),
        Color32::WHITE,
    );
    let refresh_mark = height * 0.52;
    let refresh_wide = refresh_mark + height * 0.16 + refresh_words.size().x + height * 0.7;
    let room = row.right() - left;
    let base = |tool: &Tool| match tool {
        Tool::Clock => clock.size().x + 14.0 * m.scale,
        _ => height + gap,
    };
    // The words are the first to go when the row gets tight.
    let worded = tabs_width(pad)
        + tools.iter().map(base).sum::<f32>()
        + (refresh_wide - height)
        + field_width
        + 10.0 * m.scale
        <= room;
    let refresh_width = if worded { refresh_wide } else { height };
    let used = |tools: &[Tool], field: f32| {
        let words = if tools.contains(&Tool::Refresh) {
            refresh_width - height
        } else {
            0.0
        };
        tools.iter().map(base).sum::<f32>() + words + field + 10.0 * m.scale
    };
    while tools.len() > 1 && tabs_width(pad) + used(&tools, field_width) > room {
        tools.pop();
    }
    if tabs_width(pad) + used(&tools, field_width) > room {
        let spare = room - used(&tools, field_width) - tabs_width(0.0);
        pad = (spare / (2.0 * tabs.len() as f32)).clamp(4.0, pad);
        field_width = field_width.min((room - used(&tools, 0.0) - tabs_width(pad)).max(60.0));
    }

    let mut next = None;
    let wanted = tabs_width(pad);
    let right_edge = row.right() - used(&tools, field_width);
    let mut x = (m.window.center().x - wanted * 0.5)
        .min(right_edge - wanted)
        .max(left);
    let search = Rect::from_min_size(pos2(x, middle - height * 0.5), Vec2::splat(height));
    if nav_button(
        app,
        ui,
        search,
        "search",
        t("Suche", "Search"),
        |ui, ink| {
            components::icon(ui, search.shrink(height * 0.17), Icon::Search, ink);
        },
    ) {
        next = Some(View::Search);
    }
    x += height + gap;
    for (view, label, galley) in tabs {
        let area = Rect::from_min_size(
            pos2(x, middle - height * 0.5),
            vec2(galley.size().x + 2.0 * pad, height),
        );
        x += area.width() + gap;
        if nav_button(app, ui, area, view, label, |ui, ink| {
            let at = area.center() - galley.size() * 0.5;
            ui.painter()
                .galley_with_override_text_color(at, galley, ink);
        }) {
            next = Some(view);
        }
    }

    let mut x = row.right();
    let has = |tool| tools.contains(&tool);
    if has(Tool::Clock) {
        let size = clock.size();
        x -= size.x;
        ui.painter().galley(
            pos2(x, middle - size.y * 0.5),
            clock.clone(),
            Color32::WHITE,
        );
        x -= 14.0 * m.scale;
    }
    let mut slot = |shown: bool, width: f32| {
        shown.then(|| {
            x -= width;
            let area = Rect::from_min_size(pos2(x, middle - height * 0.5), vec2(width, height));
            x -= gap;
            area
        })
    };
    let settings = slot(true, height);
    let refresh = slot(has(Tool::Refresh), refresh_width);
    let multiview = slot(has(Tool::Multiview), height);
    if let Some(area) = multiview {
        if nav_button(app, ui, area, "multiview", "Multiview", |ui, ink| {
            multiview_icon(ui, area.shrink(height * 0.27), ink);
        }) {
            app.close_preview();
            app.multiview = Some(super::multiview::Multiview::default());
            ui.ctx().request_repaint();
        }
    }
    if let Some(area) = refresh {
        let id = ui.id().with("kino-refresh-icon");
        let state = &*app;
        if nav_button(state, ui, area, "refresh", refresh_label, |ui, ink| {
            let content = if worded {
                refresh_mark + height * 0.16 + refresh_words.size().x
            } else {
                refresh_mark
            };
            let left = area.center().x - content * 0.5;
            let mark = Rect::from_min_size(
                pos2(left, middle - refresh_mark * 0.5),
                Vec2::splat(refresh_mark),
            );
            desktop::refresh_icon(state, ui, mark, ink, id);
            if worded {
                let at = pos2(
                    left + refresh_mark + height * 0.16,
                    middle - refresh_words.size().y * 0.5,
                );
                ui.painter()
                    .galley_with_override_text_color(at, refresh_words.clone(), ink);
            }
        }) {
            app.refresh_catalog();
        }
    }
    if let Some(area) = settings {
        let label = t("Einstellungen", "Settings");
        if nav_button(app, ui, area, View::Settings, label, |ui, ink| {
            components::icon(ui, area.shrink(height * 0.17), Icon::Settings, ink);
        }) {
            next = Some(View::Settings);
        }
    }
    if field {
        let area = Rect::from_min_max(
            pos2(x - field_width, middle - height * 0.5),
            pos2(x - 6.0 * m.scale, middle + height * 0.5),
        );
        let remote = app.shared_remote_navigation();
        let mut host = ui.child_ui_with_id_source(area, Layout::top_down(Align::Min), "kino-field");
        host.spacing_mut().interact_size.y = height;
        let query = match app.view {
            View::Live => &mut app.live_q,
            View::Movies => &mut app.catalog_queries[0],
            View::Series => &mut app.catalog_queries[1],
            _ => &mut app.settings_q,
        };
        let response =
            desktop::search_field(&mut host, query, t("Suchen", "Search"), remote, height);
        if take_search_request(ui) {
            response.request_focus();
            focus::request_id(response.id);
        }
    }

    let Some(view) = next else { return };
    if view == app.view && rows(app) {
        // The tab of the open page leads back to its top.
        let page = Id::new(("kino-page", view as u64));
        ui.data_mut(|data| data.remove::<Held>(held_key(page)));
        start_glide(ui.ctx(), page.with("glide"), f32::MAX, 0.0);
    }
    app.kino_grid = false;
    if view == View::Settings {
        app.settings_section = None;
    }
    app.navigate(view);
    if view == View::Search {
        ui.data_mut(|data| data.insert_temp(Id::new("header-search-request"), true));
    }
    ui.ctx().request_repaint();
}

/// Whether a navigation entry stands for the open view.
trait Entry: std::hash::Hash + Copy {
    fn selected(self, view: View) -> bool;
}
impl Entry for View {
    fn selected(self, view: View) -> bool {
        self == view || (self == View::Favorites && view == View::Continue)
    }
}
impl Entry for &str {
    fn selected(self, view: View) -> bool {
        self == "search" && view == View::Search
    }
}

fn nav_button(
    app: &App,
    ui: &Ui,
    area: Rect,
    entry: impl Entry,
    label: &str,
    paint: impl FnOnce(&Ui, Color32),
) -> bool {
    let response = ui.interact(area, ui.id().with(("kino-nav", entry)), Sense::click());
    response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, label));
    let selected = entry.selected(app.view);
    if selected {
        focus::set_header_entry(response.id);
    }
    let (clicked, focused) = activate(app, ui, &response);
    let (fill, ink) = if focused {
        (Color32::WHITE, INK)
    } else if selected {
        (Color32::from_white_alpha(40), Color32::WHITE)
    } else if response.hovered() {
        (Color32::from_white_alpha(24), Color32::WHITE)
    } else {
        (Color32::TRANSPARENT, Color32::from_rgb(0xC9, 0xCD, 0xD6))
    };
    ui.painter().rect_filled(area, area.height() * 0.5, fill);
    paint(ui, ink);
    clicked
}

fn multiview_icon(ui: &Ui, rect: Rect, ink: Color32) {
    let rect = Rect::from_center_size(rect.center(), vec2(rect.width(), rect.width() * 0.74));
    let stroke = Stroke::new((rect.width() * 0.09).max(1.4), ink);
    ui.painter().rect_stroke(rect, 2.0, stroke);
    ui.painter().vline(rect.center().x, rect.y_range(), stroke);
    ui.painter().hline(rect.x_range(), rect.center().y, stroke);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        platform::RemoteKey,
        types::{Category, HistEntry, Series, VodMovie},
    };
    use std::time::{Duration, Instant};

    struct Stage {
        app: App,
        ctx: Context,
        size: Vec2,
        time: f64,
    }

    impl Stage {
        fn new(size: Vec2) -> Self {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            let mut app = App::new(runtime);
            app.load_demo();
            app.settings.interface_layout = InterfaceLayout::Cinema;
            app.active_profile.as_mut().unwrap().kind = crate::types::ProfileKind::M3u;
            let ctx = Context::default();
            crate::fonts::install(&ctx);
            theme::apply_cinema(&ctx);
            Self {
                app,
                ctx,
                size,
                time: 0.0,
            }
        }

        /// 30,000 films and 10,000 series in 120 categories each.
        fn fill(&mut self) {
            let (movie, series) = (
                self.app.library.movies[0].clone(),
                self.app.library.series[0].clone(),
            );
            let categories = |kind: &str| -> Vec<Category> {
                (0..120)
                    .map(|at| Category {
                        id: at.to_string(),
                        name: format!("{kind} {at}"),
                    })
                    .collect()
            };
            self.app.library.vod_categories = categories("Filme");
            self.app.library.series_categories = categories("Serien");
            self.app.library.movies = (0..30_000)
                .map(|at| VodMovie {
                    id: at,
                    name: format!("DE - Film {at} (2024)"),
                    cover: "https://art.invalid/poster.jpg".into(),
                    category_id: (at % 120).to_string(),
                    added: Some(i64::from(at)),
                    rating: "7.5".into(),
                    ..movie.clone()
                })
                .collect();
            self.app.library.series = (0..10_000)
                .map(|at| Series {
                    id: at,
                    name: format!("Serie {at}"),
                    cover: "https://art.invalid/poster.jpg".into(),
                    category_id: (at % 120).to_string(),
                    added: Some(i64::from(at)),
                    ..series.clone()
                })
                .collect();
        }

        fn frame(&mut self, keys: &[RemoteKey]) -> (Duration, egui::FullOutput) {
            self.frame_with(keys, Vec::new())
        }

        fn click(&mut self, at: Pos2) {
            let button = |pressed| egui::Event::PointerButton {
                pos: at,
                button: egui::PointerButton::Primary,
                pressed,
                modifiers: Default::default(),
            };
            for events in [
                vec![egui::Event::PointerMoved(at)],
                vec![button(true)],
                vec![button(false)],
            ] {
                self.frame_with(&[], events);
            }
            for _ in 0..8 {
                self.frame(&[]);
            }
        }

        /// Where a text is painted, if it is on screen.
        fn find(&mut self, wanted: &str) -> Option<Rect> {
            let output = self.frame(&[]).1;
            output
                .shapes
                .iter()
                .find_map(|clipped| match &clipped.shape {
                    Shape::Text(text) if text.galley.text() == wanted => {
                        let rect = text.visual_bounding_rect();
                        clipped.clip_rect.intersects(rect).then_some(rect)
                    }
                    _ => None,
                })
        }

        fn frame_with(
            &mut self,
            keys: &[RemoteKey],
            events: Vec<egui::Event>,
        ) -> (Duration, egui::FullOutput) {
            self.time += 0.05;
            let input = egui::RawInput {
                screen_rect: Some(Rect::from_min_size(Pos2::ZERO, self.size)),
                time: Some(self.time),
                events,
                ..Default::default()
            };
            let started = Instant::now();
            let app = &mut self.app;
            let output = self.ctx.run(input, |ctx| {
                let screen = app.view as u64 * 4
                    + u64::from(app.kino_grid) * 2
                    + u64::from(app.catalog_detail().is_some())
                    + 1;
                focus::begin(keys, screen, false, false, true);
                desktop::show(app, ctx);
                focus::end();
            });
            (started.elapsed(), output)
        }

        fn press(&mut self, key: RemoteKey) -> Duration {
            let mut slowest = self.frame(&[key]).0;
            for _ in 0..7 {
                slowest = slowest.max(self.frame(&[]).0);
            }
            slowest
        }

        fn held(&self) -> Option<Held> {
            let page = Id::new(("kino-page", self.app.view as u64));
            self.ctx.data(|data| data.get_temp::<Held>(held_key(page)))
        }

        fn focused_rect(&self) -> Rect {
            let id = focus::focused_id().expect("something holds the focus");
            self.ctx.read_response(id).expect("the control exists").rect
        }
    }

    #[test]
    fn big_catalogue_is_walked_row_by_row_and_stays_quick() {
        let mut stage = Stage::new(vec2(1920.0, 1080.0));
        stage.fill();
        stage.app.view = View::Movies;
        let first = stage.frame(&[]).0;
        for _ in 0..5 {
            stage.frame(&[]);
        }
        let screen = Rect::from_min_size(Pos2::ZERO, stage.size);
        let mut slowest = Duration::ZERO;
        let mut total = Duration::ZERO;
        for step in 1..=60 {
            let took = stage.press(RemoteKey::Down);
            slowest = slowest.max(took);
            total += took;
            assert_eq!(stage.held().unwrap().row, step, "Down skipped a row");
            let rect = stage.focused_rect();
            assert!(
                screen.contains_rect(rect),
                "row {step} is off screen: {rect:?}"
            );
        }
        for step in 1..=30 {
            let took = stage.press(RemoteKey::Right);
            slowest = slowest.max(took);
            assert_eq!(stage.held().unwrap().column, step);
            let rect = stage.focused_rect();
            assert!(
                screen.contains_rect(rect),
                "card {step} is off screen: {rect:?}"
            );
        }
        println!(
            "kino 30k: first frame {first:?}, slowest key frame {slowest:?}, mean {:?}",
            total / 60
        );
        // Unoptimised test build. A frame that touched the catalogue takes seconds.
        assert!(slowest < Duration::from_millis(250), "{slowest:?}");
    }

    #[test]
    fn a_title_leads_back_to_the_card_it_was_opened_from() {
        for view in [View::Home, View::Movies] {
            let mut stage = Stage::new(vec2(1920.0, 1080.0));
            stage.fill();
            stage.app.view = view;
            for _ in 0..4 {
                stage.frame(&[]);
            }
            while stage
                .held()
                .is_none_or(|held| held.row < if view == View::Home { 4 } else { 2 })
            {
                stage.press(RemoteKey::Down);
            }
            stage.press(RemoteKey::Right);
            let before = stage.held().unwrap();
            stage.press(RemoteKey::Ok);
            assert!(stage.app.catalog_detail().is_some(), "no title opened");
            assert!(stage.app.close_catalog_detail());
            for _ in 0..8 {
                stage.frame(&[]);
            }
            assert!(stage.app.view == view);
            assert!(stage.held() == Some(before));
            assert_eq!(focus::focused_id(), Some(before.id));
        }
    }

    #[test]
    fn up_reaches_the_open_tab_and_categories_close_step_by_step() {
        let mut stage = Stage::new(vec2(1920.0, 1080.0));
        stage.fill();
        stage.app.view = View::Movies;
        for _ in 0..4 {
            stage.frame(&[]);
        }
        // The first key only shows where the focus is.
        stage.press(RemoteKey::Left);
        assert_eq!(stage.held().unwrap().row, 0);
        stage.press(RemoteKey::Up);
        let tab = stage.focused_rect();
        assert!(tab.top() < 80.0, "Up did not reach the navigation: {tab:?}");
        stage.press(RemoteKey::Right);
        stage.press(RemoteKey::Ok);
        assert!(
            stage.app.view == View::Live,
            "the open tab was not next to Live"
        );

        stage.app.navigate(View::Movies);
        for _ in 0..4 {
            stage.frame(&[]);
        }
        for _ in 0..2 {
            stage.press(RemoteKey::Right);
        }
        stage.press(RemoteKey::Ok);
        assert!(stage.app.kino_grid);
        let ctx = stage.ctx.clone();
        classic::back(&mut stage.app, &ctx);
        assert!(!stage.app.kino_grid && stage.app.view == View::Movies);
        classic::back(&mut stage.app, &ctx);
        assert!(stage.app.view == View::Home);
    }

    #[test]
    fn mouse_turns_rows_scrolls_the_page_and_opens_titles() {
        let mut stage = Stage::new(vec2(1920.0, 1080.0));
        stage.fill();
        // Without ratings there is no top ten that repeats the names.
        for movie in &mut stage.app.library.movies {
            movie.rating.clear();
        }
        stage.app.view = View::Movies;
        for _ in 0..4 {
            stage.frame(&[]);
        }
        // The wheel moves the page although the pointer is above a row.
        let over = pos2(900.0, 1000.0);
        stage.frame_with(&[], vec![egui::Event::PointerMoved(over)]);
        let wheel = egui::Event::Scroll(vec2(0.0, -620.0));
        stage.frame_with(&[], vec![wheel]);
        for _ in 0..20 {
            stage.frame(&[]);
        }
        let heading = stage.find("Neue Filme").expect("the row is visible");
        assert!(heading.top() < 700.0, "the page did not move: {heading:?}");

        // The arrow at the right edge brings the next cards.
        let first = stage.find("Film 29999").expect("newest film first");
        stage.click(pos2(1890.0, first.top() - 100.0));
        assert!(stage.find("Film 29999").is_none(), "the row did not move");
        let next = stage.find("Film 29990").expect("the next cards are here");
        stage.click(next.center() - vec2(0.0, 120.0));
        assert_eq!(stage.app.catalog_detail(), Some((false, 29_990)));
    }

    #[test]
    fn every_page_draws_unique_controls_at_all_sizes() {
        for size in [
            vec2(740.0, 340.0),
            vec2(1280.0, 800.0),
            vec2(1920.0, 1080.0),
        ] {
            let mut stage = Stage::new(size);
            stage.app.history.clear();
            stage.app.history.push(HistEntry {
                key: "vod:1003".into(),
                ts: 1,
                title: String::new(),
                sub: String::new(),
            });
            for (view, query, grid, title) in [
                (View::Home, "", false, None),
                (View::Movies, "", false, None),
                (View::Movies, "", true, None),
                (View::Movies, "", false, Some(1003)),
                (View::Series, "", false, None),
                (View::Search, "", false, None),
                (View::Search, "der", false, None),
                (View::Search, "gibt es nicht", false, None),
                (View::Favorites, "", false, None),
                (View::Continue, "", false, None),
                (View::Live, "", false, None),
                (View::Settings, "", false, None),
            ] {
                stage.app.view = view;
                stage.app.search_q = query.into();
                stage.app.kino_grid = grid;
                stage.app.selected_movie = title;
                let mut texts = Vec::new();
                for _ in 0..4 {
                    texts = stage
                        .frame(&[])
                        .1
                        .shapes
                        .iter()
                        .filter_map(|clipped| match &clipped.shape {
                            Shape::Text(text) => Some(text.galley.text().to_owned()),
                            _ => None,
                        })
                        .collect();
                }
                assert!(texts.len() > 3, "empty page");
                assert!(
                    !texts.iter().any(|text| text.contains("use of widget ID")),
                    "two controls share an id at {size:?}, {query}: {texts:?}"
                );
            }
        }
    }
}
