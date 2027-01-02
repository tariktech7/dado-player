mod classic;
pub mod continue_watching;
pub mod desktop;
pub mod favorites;
pub mod home;
pub(crate) mod kino;
pub mod library;
pub mod live;
pub mod login;
pub mod mobile;
pub(crate) mod multiview;
pub mod palette;
pub mod parental;
pub mod player;
pub(crate) mod player_desktop;
#[cfg(any(test, target_os = "android", target_os = "ios"))]
pub(crate) mod player_gestures;
#[cfg(all(test, windows))]
mod screenshot_audit;
pub mod search;
pub mod series;
pub mod settings;
pub(crate) mod sport;
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub mod support;
pub(crate) mod terms;
pub mod vod;

use crate::app::App;
use crate::theme;
use egui::{Align2, Color32, FontId, Response, RichText, Rounding, Sense, Stroke, Ui, Vec2};

pub(crate) const TEXT_FIELD_INSET: f32 = 12.0;

/// Case-insensitive substring match without allocating for ASCII inputs.
pub(crate) fn contains_case_insensitive(haystack: &str, needle_lower: &str) -> bool {
    if needle_lower.is_empty() {
        return true;
    }
    if haystack.is_ascii() && needle_lower.is_ascii() {
        let h = haystack.as_bytes();
        let n = needle_lower.as_bytes();
        return n.len() <= h.len()
            && h.windows(n.len()).any(|window| {
                window
                    .iter()
                    .zip(n)
                    .all(|(a, b)| a.to_ascii_lowercase() == *b)
            });
    }
    haystack.to_lowercase().contains(needle_lower)
}

pub(super) fn centered_dialog<R>(
    ctx: &egui::Context,
    id: egui::Id,
    max_width: f32,
    draw: impl FnOnce(&mut Ui, f32, f32) -> R,
) -> (R, bool) {
    let screen = ctx.screen_rect();
    let safe = desktop::safe_rect(ctx, false);
    let padding = if safe.height() < 370.0 { 14.0 } else { 24.0 };
    let width = (safe.width() - 4.0 * padding).clamp(1.0, max_width);
    let scrim = egui::Area::new(id.with("scrim"))
        .order(egui::Order::Foreground)
        .movable(false)
        .fixed_pos(screen.min)
        .show(ctx, |ui| {
            let (rect, response) = ui.allocate_exact_size(screen.size(), Sense::click());
            ui.painter()
                .rect_filled(rect, 0.0, Color32::from_black_alpha(170));
            response
        });
    let card = egui::Area::new(id)
        .order(egui::Order::Foreground)
        .anchor(Align2::CENTER_CENTER, safe.center() - screen.center())
        .constrain_to(safe)
        .movable(false);
    ctx.move_to_top(card.layer());
    let result = card.show(ctx, |ui| {
        egui::Frame::window(ui.style())
            .fill(ui.visuals().window_fill)
            .rounding(Rounding::same(18.0))
            .inner_margin(egui::Margin::same(padding))
            .show(ui, |ui| {
                ui.set_width(width);
                ui.spacing_mut().item_spacing = egui::vec2(12.0, 10.0);
                draw(ui, width, safe.height())
            })
            .inner
    });
    (result.inner, scrim.inner.clicked())
}

#[cfg(test)]
#[test]
fn dialog_distinguishes_an_action_from_a_scrim_click() {
    let ctx = egui::Context::default();
    let screen = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(768.0, 384.0));
    let frame = |events| egui::RawInput {
        screen_rect: Some(screen),
        events,
        ..Default::default()
    };
    let run = |events| {
        let mut center = egui::Pos2::ZERO;
        let mut result = (false, false);
        let _ = ctx.run(frame(events), |ctx| {
            result = centered_dialog(ctx, egui::Id::new("test-dialog"), 400.0, |ui, width, _| {
                let button = ui.add_sized([width, 44.0], egui::Button::new("Dismiss"));
                center = button.rect.center();
                button.clicked()
            });
        });
        (center, result)
    };
    let mut center = egui::Pos2::ZERO;
    for _ in 0..4 {
        center = run(vec![]).0;
    }
    let click = |pos, pressed| egui::Event::PointerButton {
        pos,
        button: egui::PointerButton::Primary,
        pressed,
        modifiers: egui::Modifiers::NONE,
    };
    let outside = egui::pos2(5.0, 5.0);
    for (pos, expected) in [(center, (true, false)), (outside, (false, true))] {
        run(vec![egui::Event::PointerMoved(pos), click(pos, true)]);
        assert_eq!(run(vec![click(pos, false)]).1, expected);
    }
}

pub(super) fn version_caption_height(ui: &Ui) -> f32 {
    (20.0 * desktop::scale(ui.ctx())).max(12.0) + 10.0
}

pub(super) fn version_caption(ui: &mut Ui, surface: egui::Rect) {
    let font_size = version_caption_height(ui) - 10.0;
    let rect = egui::Rect::from_min_max(
        egui::pos2(surface.left() + 8.0, surface.bottom() - font_size - 8.0),
        egui::pos2(surface.right() - 8.0, surface.bottom() - 4.0),
    );
    let color = theme::muted(ui);
    ui.child_ui(rect, egui::Layout::left_to_right(egui::Align::Center))
        .label(
            RichText::new(format!("Version {}", crate::release_info::RELEASE_NAME))
                .size(font_size)
                .color(color),
        );
}

pub(crate) fn centered_block<R>(
    ui: &mut Ui,
    id: impl std::hash::Hash,
    initial_height: f32,
    render: impl FnOnce(&mut Ui) -> R,
) -> R {
    let height_key = ui.id().with(("centered-block", id));
    let viewport_height = ui.available_height();
    let height = ui
        .data(|data| data.get_temp::<f32>(height_key))
        .unwrap_or(initial_height);
    ui.add_space(((viewport_height - height) * 0.5).max(0.0).floor());
    let block = ui.scope(render);
    let measured = block.response.rect.height();
    if (height - measured).abs() > 0.5 {
        ui.data_mut(|data| data.insert_temp(height_key, measured));
        ui.ctx().request_repaint();
    }
    block.inner
}

pub(crate) fn text_field<'a>(
    value: &'a mut String,
    hint: &'a str,
    font: Option<FontId>,
    configure: impl FnOnce(egui::TextEdit<'a>) -> egui::TextEdit<'a> + 'a,
) -> impl egui::Widget + 'a {
    move |ui: &mut Ui| {
        let font = font.unwrap_or_else(|| egui::TextStyle::Body.resolve(ui.style()));
        let edit = egui::TextEdit::singleline(value)
            .font(font.clone())
            .margin(egui::Margin::symmetric(TEXT_FIELD_INSET, 4.0))
            .vertical_align(egui::Align::Center);
        let output = configure(edit).show(ui);
        if !hint.is_empty() && output.galley.job.text.is_empty() {
            let rect = output.response.rect;
            let color = ui.visuals().weak_text_color();
            let painter = ui.painter().with_clip_rect(output.text_clip_rect);
            let galley = painter.layout_no_wrap(hint.into(), font, color);
            let pos = egui::pos2(
                rect.left() + TEXT_FIELD_INSET,
                rect.center().y - galley.size().y / 2.0,
            );
            painter.galley(pos, galley, color);
        }
        output.response
    }
}

#[cfg(test)]
#[test]
fn field_hint_and_value_share_the_same_inset_and_vertical_center() {
    fn position(text: &str, value: &str) -> (egui::Rect, egui::Rect) {
        let ctx = egui::Context::default();
        let mut value = value.to_owned();
        let mut bounds = egui::Rect::NOTHING;
        let output = ctx.run(egui::RawInput::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                bounds = ui
                    .add_sized(
                        [220.0, 60.0],
                        super::ui::text_field(&mut value, "Testwort", None, |edit| edit),
                    )
                    .rect;
            });
        });
        let ink = output
            .shapes
            .into_iter()
            .find_map(|entry| match entry.shape {
                egui::Shape::Text(shape) if shape.galley.job.text == text => {
                    Some(egui::Rect::from_min_size(shape.pos, shape.galley.size()))
                }
                _ => None,
            })
            .expect("visible input text");
        (bounds, ink)
    }

    for value in ["", "Testwort"] {
        let (field, text) = position("Testwort", value);
        assert!((text.left() - field.left() - TEXT_FIELD_INSET).abs() <= 1.0);
        assert!((text.center().y - field.center().y).abs() <= 1.0);
    }
}

/// Center an entire image without cropping or changing its aspect ratio.
pub fn contain_rect(bounds: egui::Rect, image_size: Vec2) -> egui::Rect {
    if image_size.x <= 0.0 || image_size.y <= 0.0 || !image_size.is_finite() {
        return egui::Rect::from_center_size(bounds.center(), Vec2::ZERO);
    }
    let scale = (bounds.width() / image_size.x).min(bounds.height() / image_size.y);
    egui::Rect::from_center_size(bounds.center(), image_size * scale)
}

/// Non-blocking status banner for a partial catalogue load.
///
/// A single failing Xtream endpoint used to abort the whole login. Now the
/// working areas are shown immediately; this banner names what is missing and
/// offers a one-tap refresh instead of the "log out and back in ten times"
/// workaround. It also shows the in-flight state while that refresh runs.
pub fn catalog_banner(app: &mut App, ui: &mut Ui) {
    let language = app.settings.language;
    let summary = if desktop::active(ui.ctx()) {
        app.library.catalog_issue_summary(language)
    } else if app.catalog_refreshing {
        language
            .text("Katalog wird erneut geladen…", "Reloading catalog…")
            .to_owned()
    } else {
        let issues = app.library.catalog_issue_summary(language);
        if issues.is_empty() {
            app.catalog_refresh_notice.clone().unwrap_or_default()
        } else {
            issues
        }
    };
    if summary.is_empty() {
        return;
    }

    egui::Frame::none()
        .fill(ui.visuals().widgets.noninteractive.bg_fill)
        .rounding(Rounding::same(8.0))
        .stroke(Stroke::new(1.0_f32, theme::RATING))
        .inner_margin(egui::Margin::symmetric(12.0, 9.0))
        .show(ui, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.label(RichText::new("!").size(13.0).strong().color(theme::RATING));
                ui.add(egui::Label::new(RichText::new(&summary).size(11.5)).wrap(true));
                if !app.catalog_refreshing && !app.library.catalog_issues.is_empty() {
                    let reload = ui.button(language.text("Erneut laden", "Reload"));
                    if mobile::focus::clicked(ui, &reload) {
                        app.refresh_catalog();
                    }
                    ui.ctx().request_repaint();
                }
            });
        });
    ui.add_space(8.0);
}

/// A small star toggle bound to a favorite key.
pub fn fav_button(app: &mut App, ui: &mut Ui, key: &str) -> Response {
    let marked = app.is_favorite(key);
    let min_size = if cfg!(target_os = "android") {
        44.0
    } else {
        40.0
    };
    let size = desktop::handheld_size((42.0 * desktop::scale(ui.ctx())).max(20.0), min_size).max(
        if cfg!(target_os = "android") {
            44.0
        } else {
            0.0
        },
    );
    let (rect, response) = ui.allocate_exact_size(Vec2::splat(size), Sense::click());
    let response = response.on_hover_text(if marked {
        "Favorit entfernen"
    } else {
        "Als Favorit markieren"
    });
    desktop::remember_favorite_target(&response, key);
    let clicked = if app.shared_remote_navigation() {
        mobile::focus::clicked(ui, &response)
    } else {
        response.clicked()
    };
    if clicked {
        app.toggle_favorite(key);
    }
    favorite_star(ui, rect.center(), size * 0.34, app.is_favorite(key));
    response
}

pub(super) fn favorite_star(ui: &Ui, center: egui::Pos2, radius: f32, marked: bool) {
    let color = if marked {
        if ui.visuals().dark_mode {
            Color32::from_rgb(255, 211, 107)
        } else {
            Color32::from_rgb(143, 83, 0)
        }
    } else {
        theme::muted(ui)
    };
    draw_favorite_star(ui, center, radius, marked, color);
}

pub(super) fn draw_favorite_star(
    ui: &Ui,
    center: egui::Pos2,
    radius: f32,
    marked: bool,
    color: Color32,
) {
    let points: Vec<_> = (0..10)
        .map(|i| {
            let angle = std::f32::consts::TAU * i as f32 / 10.0 - std::f32::consts::FRAC_PI_2;
            center + Vec2::angled(angle) * radius * if i % 2 == 0 { 1.0 } else { 0.46 }
        })
        .collect();
    if marked {
        let mut mesh = egui::Mesh::default();
        mesh.colored_vertex(center, color);
        for point in &points {
            mesh.colored_vertex(*point, color);
        }
        for i in 0..10 {
            mesh.add_triangle(0, i + 1, (i + 1) % 10 + 1);
        }
        ui.painter().add(egui::Shape::mesh(mesh));
    } else {
        ui.painter().add(egui::Shape::closed_line(
            points,
            Stroke::new((radius * 0.13).max(1.0), color),
        ));
    }
}

/// Show an image from the cache, requesting it lazily. Falls back to a placeholder.
pub fn image_or_placeholder(app: &mut App, ui: &mut Ui, key: &str, url: &str, size: Vec2) {
    if !url.is_empty() {
        app.request_image(key.to_string(), url.to_string());
        if let Some(tex) = app.image(key) {
            let (bounds, _) = ui.allocate_exact_size(size, Sense::hover());
            ui.painter().image(
                tex.id(),
                contain_rect(bounds, tex.size_vec2()),
                egui::Rect::from_min_max(egui::Pos2::ZERO, egui::pos2(1.0, 1.0)),
                Color32::WHITE,
            );
            return;
        }
    }
    let (rect, _resp) = ui.allocate_exact_size(size, Sense::hover());
    placeholder_rect(ui, rect);
}

fn placeholder_rect(ui: &Ui, rect: egui::Rect) {
    ui.painter()
        .rect_filled(rect, Rounding::same(8.0), ui.visuals().faint_bg_color);
    ui.painter().text(
        rect.center(),
        Align2::CENTER_CENTER,
        "IMG",
        FontId::proportional(12.0),
        ui.visuals().weak_text_color(),
    );
}

/// Clickable 2:3 poster used by the movie and series grids.
pub fn poster_badge(
    app: &mut App,
    ui: &mut Ui,
    key: &str,
    url: &str,
    size: Vec2,
    selected: bool,
    badge: Option<&str>,
) -> Response {
    let (rect, resp) = ui.allocate_exact_size(size, Sense::click());
    let rounding = Rounding::same(10.0);

    ui.painter()
        .rect_filled(rect, rounding, ui.visuals().faint_bg_color);

    if !url.is_empty() {
        app.request_image(key.to_string(), url.to_string());
        if let Some(tex) = app.image(key) {
            ui.painter().image(
                tex.id(),
                rect,
                egui::Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0)),
                Color32::WHITE,
            );
        } else {
            ui.painter().text(
                rect.center(),
                Align2::CENTER_CENTER,
                "…",
                FontId::proportional(16.0),
                ui.visuals().weak_text_color(),
            );
        }
    } else {
        ui.painter().text(
            rect.center(),
            Align2::CENTER_CENTER,
            "IMG",
            FontId::proportional(12.0),
            ui.visuals().weak_text_color(),
        );
    }

    // Corner pill, e.g. "★ 7.8". Painted over the artwork, dark enough to stay
    // readable on bright covers.
    if let Some(text) = badge.filter(|b| !b.trim().is_empty()) {
        let galley = ui.painter().layout_no_wrap(
            text.to_string(),
            FontId::proportional(10.5),
            theme::RATING,
        );
        let pad = Vec2::new(6.0, 3.0);
        let size = galley.size() + pad * 2.0;
        let pill = egui::Rect::from_min_size(
            egui::pos2(rect.right() - size.x - 6.0, rect.top() + 6.0),
            size,
        );
        ui.painter().rect_filled(
            pill,
            Rounding::same(size.y * 0.5),
            Color32::from_black_alpha(175),
        );
        ui.painter().galley(pill.min + pad, galley, theme::RATING);
    }

    if selected {
        ui.painter()
            .rect_stroke(rect, rounding, Stroke::new(2.0_f32, theme::accent(ui)));
    } else if resp.hovered() {
        ui.painter().rect_stroke(
            rect,
            rounding,
            Stroke::new(2.0_f32, theme::accent(ui).gamma_multiply(0.8)),
        );
    }

    if resp.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }
    resp
}

fn browse_poster_size(ui: &Ui) -> (f32, Vec2) {
    let scale = desktop::browse_scale(ui);
    let width = (156.0 * scale).min(ui.available_width()).max(1.0);
    (width, Vec2::new(width, width * 1.45))
}

fn browse_tab(ui: &mut Ui, selected: bool, label: &str) -> Response {
    let scale = desktop::browse_scale(ui);
    let height = (38.0 * scale).max(if cfg!(target_os = "android") {
        44.0
    } else {
        0.0
    });
    ui.add_sized(
        [92.0 * scale, height],
        egui::SelectableLabel::new(selected, RichText::new(label).size(15.0 * scale)),
    )
}

fn browse_channel_row(
    app: &mut App,
    ui: &mut Ui,
    (title, subtitle): (&str, &str),
    (image_key, image_url): (&str, &str),
    favorite: Option<&str>,
) -> bool {
    let scale = desktop::browse_scale(ui);
    let (rect, response) = ui.allocate_exact_size(
        Vec2::new(ui.available_width(), 66.0 * scale),
        Sense::click(),
    );
    response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, title));
    if let Some(key) = favorite {
        desktop::remember_favorite_target(&response, key);
    }
    let visuals = ui.style().interact(&response);
    let rounding = ui.visuals().widgets.inactive.rounding;
    let painter = ui.painter_at(rect);
    let (fill, stroke) = if favorite.is_some_and(|key| app.is_previewing(key)) {
        (
            theme::selection_surface(ui),
            Stroke::new(1.0_f32, theme::accent(ui)),
        )
    } else {
        (visuals.weak_bg_fill, visuals.bg_stroke)
    };
    painter.rect(rect, rounding, fill, stroke);
    if response.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }

    let padding = 12.0 * scale;
    let icon = 40.0 * scale;
    let icon_center = |x| egui::pos2(x, rect.center().y);
    let logo = egui::Rect::from_center_size(
        icon_center(rect.left() + padding + icon * 0.5),
        Vec2::splat(icon),
    );
    let mut logo_ui = ui.child_ui(logo, egui::Layout::left_to_right(egui::Align::Center));
    logo_ui.set_clip_rect(logo.intersect(ui.clip_rect()));
    image_or_placeholder(app, &mut logo_ui, image_key, image_url, logo.size());

    let actions_right = rect.right() - padding;
    let play_right = actions_right
        - if favorite.is_some() {
            48.0 * scale
        } else {
            0.0
        };
    let play =
        egui::Rect::from_center_size(icon_center(play_right - icon * 0.5), Vec2::splat(icon));
    painter.rect_filled(play, rounding, theme::selection_surface(ui));
    painter.text(
        play.center(),
        Align2::CENTER_CENTER,
        "▶",
        FontId::proportional(17.0 * scale),
        theme::accent(ui),
    );
    if let Some(key) = favorite {
        let actions = egui::Rect::from_min_max(
            egui::pos2(play_right, rect.top()),
            egui::pos2(actions_right, rect.bottom()),
        );
        let mut actions = ui.child_ui(actions, egui::Layout::right_to_left(egui::Align::Center));
        fav_button(app, &mut actions, key);
    }

    let text_left = logo.right() + padding;
    let text_width = (play.left() - padding - text_left).max(0.0);
    let text = painter.with_clip_rect(egui::Rect::from_min_size(
        egui::pos2(text_left, rect.top()),
        Vec2::new(text_width, rect.height()),
    ));
    let headline = mobile::components::wrap(
        ui,
        title,
        mobile::tokens::medium(17.0 * scale),
        ui.visuals().text_color(),
        text_width,
        1,
    );
    let subline = (!subtitle.is_empty()).then(|| {
        mobile::components::wrap(
            ui,
            subtitle,
            FontId::proportional(13.0 * scale),
            theme::muted(ui),
            text_width,
            1,
        )
    });
    let sub_height = subline
        .as_ref()
        .map_or(0.0, |line| line.size().y + 3.0 * scale);
    let top = rect.center().y - (headline.size().y + sub_height) * 0.5;
    let below = top + headline.size().y + 3.0 * scale;
    text.galley(
        egui::pos2(text_left, top),
        headline,
        ui.visuals().text_color(),
    );
    if let Some(line) = subline {
        text.galley(egui::pos2(text_left, below), line, theme::muted(ui));
    }
    ui.add_space(5.0 * scale);
    mobile::focus::clicked_with_rounding(ui, &response, rounding)
}

/// Prev/next pager used by every list view.
pub fn pager(ui: &mut Ui, page: &mut usize, pages: usize, count: usize, noun: &str) {
    let min_h = if cfg!(target_os = "android") {
        44.0
    } else {
        0.0
    };
    ui.horizontal(|ui| {
        let prev = ui.add_enabled(
            *page > 0,
            egui::Button::new("◀ Zurück").min_size(Vec2::new(0.0, min_h)),
        );
        if mobile::focus::clicked(ui, &prev) {
            *page = page.saturating_sub(1);
        }
        ui.add(egui::Label::new(
            RichText::new(format!("Seite {} / {}", *page + 1, pages.max(1))).size(13.0),
        ));
        let next = ui.add_enabled(
            *page + 1 < pages,
            egui::Button::new("Weiter ▶").min_size(Vec2::new(0.0, min_h)),
        );
        if mobile::focus::clicked(ui, &next) {
            *page += 1;
        }
        ui.add_space(10.0);
        ui.label(
            RichText::new(format!("{} {}", count, noun))
                .weak()
                .size(13.0),
        );
    });
}

/// The little square app mark with "D7".
pub fn brand_mark(ui: &mut Ui, size: f32) -> egui::Response {
    let dark = ui.visuals().dark_mode && !crate::theme::is_normal(ui);
    // Sharp at every size, in few steps so that a resized window does not load many.
    let steps = (size * ui.ctx().pixels_per_point() / 128.0).ceil() as u32;
    let pixels = 128 * steps.clamp(1, 4);
    let key = egui::Id::new(("d7-icon-texture", dark, pixels));
    let texture = ui
        .ctx()
        .data(|d| d.get_temp::<egui::TextureHandle>(key))
        .unwrap_or_else(|| {
            let img = image::load_from_memory(if dark {
                include_bytes!("../../assets/icon-dark.png").as_slice()
            } else {
                include_bytes!("../../assets/icon.png").as_slice()
            })
            .expect("bundled D7 icon")
            .thumbnail(pixels, pixels)
            .to_rgba8();
            let image = egui::ColorImage::from_rgba_unmultiplied(
                [img.width() as usize, img.height() as usize],
                img.as_raw(),
            );
            let texture = ui
                .ctx()
                .load_texture("D7", image, egui::TextureOptions::LINEAR);
            ui.ctx().data_mut(|d| d.insert_temp(key, texture.clone()));
            texture
        });
    ui.image((texture.id(), Vec2::splat(size)))
}

/// Start and end of the ring at a point of its round, as shares of a full turn.
/// It fills from the top and then empties from the top.
fn ring_span(round: f32) -> (f32, f32) {
    ((round * 2.0 - 1.0).max(0.0), (round * 2.0).min(1.0))
}

/// The app mark whose ring fills and empties while the app waits.
pub fn loading_mark(ui: &mut Ui, size: f32) {
    const ROUND_SECONDS: f64 = 2.4;
    let rect = brand_mark(ui, size).rect;
    if desktop::reduced_motion(ui.ctx()) {
        return;
    }
    // The colours and measures of d7.svg and d7-dark.svg.
    let (disc, ring) = if ui.visuals().dark_mode && !crate::theme::is_normal(ui) {
        (
            egui::Color32::from_rgb(16, 25, 39),
            egui::Color32::from_rgb(145, 185, 232),
        )
    } else {
        (
            egui::Color32::from_rgb(18, 40, 63),
            egui::Color32::from_rgb(145, 201, 255),
        )
    };
    let (center, radius, width) = (rect.center(), size * 53.0 / 128.0, size * 4.0 / 128.0);
    let painter = ui.painter();
    // Covers the ring of the picture, including its soft edge.
    painter.circle_stroke(center, radius, egui::Stroke::new(width + 1.5, disc));
    painter.circle_stroke(
        center,
        radius,
        egui::Stroke::new(width, ring.gamma_multiply(0.2)),
    );
    let round = (ui.input(|i| i.time) % ROUND_SECONDS / ROUND_SECONDS) as f32;
    let (from, to) = ring_span(round);
    let steps = ((to - from) * 96.0).ceil() as usize;
    if steps > 0 {
        let points = (0..=steps)
            .map(|step| {
                let turn = from + (to - from) * step as f32 / steps as f32;
                center + Vec2::angled((turn - 0.25) * std::f32::consts::TAU) * radius
            })
            .collect();
        painter.add(egui::Shape::line(points, egui::Stroke::new(width, ring)));
    }
    ui.ctx().request_repaint();
}

/// Segmented switch (tabs drawn as pills). Returns the newly picked index.
pub fn segmented(ui: &mut Ui, id: &str, labels: &[&str], current: usize) -> Option<usize> {
    let h = if cfg!(target_os = "android") {
        44.0
    } else {
        30.0
    };
    let pad = 3.0;
    let cell_w = 104.0;
    let total = cell_w * labels.len() as f32 + pad * 2.0;
    let (rect, _) = ui.allocate_exact_size(Vec2::new(total, h), Sense::hover());
    ui.painter()
        .rect_filled(rect, Rounding::same(h * 0.5), ui.visuals().faint_bg_color);
    let mut picked = None;
    let mut x = rect.left() + pad;
    for (i, label) in labels.iter().enumerate() {
        let cell = egui::Rect::from_min_size(
            egui::pos2(x, rect.top() + pad),
            Vec2::new(cell_w, h - pad * 2.0),
        );
        let resp = ui.interact(cell, ui.id().with((id, i)), Sense::click());
        if i == current {
            ui.painter().rect_filled(
                cell,
                Rounding::same(cell.height() * 0.5),
                theme::accent_fill(ui),
            );
        }
        let color = if i == current {
            Color32::WHITE
        } else {
            ui.visuals().text_color()
        };
        ui.painter().text(
            cell.center(),
            Align2::CENTER_CENTER,
            label,
            FontId::proportional(13.0),
            color,
        );
        if resp.hovered() {
            ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
        }
        if mobile::focus::clicked_with_rounding(ui, &resp, Rounding::same(cell.height() * 0.5)) {
            picked = Some(i);
        }
        x += cell_w;
    }
    picked
}

/// A muted, single-line label that truncates instead of wrapping.
pub fn one_line(ui: &mut Ui, text: &str, size: f32, strong: bool) {
    let mut rt = RichText::new(text).size(size);
    if strong {
        rt = rt.strong();
    }
    ui.add(egui::Label::new(rt).truncate(true));
}

/// Format seconds as h:mm:ss / m:ss.
pub fn fmt_time(secs: f64) -> String {
    let s = secs.max(0.0) as u64;
    let h = s / 3600;
    let m = (s % 3600) / 60;
    let sec = s % 60;
    if h > 0 {
        format!("{}:{:02}:{:02}", h, m, sec)
    } else {
        format!("{:02}:{:02}", m, sec)
    }
}

#[cfg(test)]
mod image_tests {
    #[test]
    fn logos_keep_their_aspect_ratio_and_stay_inside_the_slot() {
        let slot = egui::Rect::from_min_size(egui::pos2(17.0, 23.0), egui::vec2(34.0, 34.0));
        for size in [
            egui::vec2(320.0, 80.0),
            egui::vec2(80.0, 160.0),
            egui::vec2(40.0, 40.0),
        ] {
            let fitted = super::contain_rect(slot, size);
            assert!(slot.contains_rect(fitted));
            assert_eq!(fitted.center(), slot.center());
            assert!((fitted.width() / fitted.height() - size.x / size.y).abs() < 0.001);
        }
        assert_eq!(
            super::contain_rect(slot, egui::Vec2::ZERO).size(),
            egui::Vec2::ZERO
        );
    }

    #[test]
    fn shared_controls_register_with_remote_focus_and_favorite_targets() {
        use crate::platform::RemoteKey;
        use crate::ui::mobile::focus;
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let mut app = crate::app::App::new(runtime);
        app.tv = false;
        app.active_profile = Some(crate::types::Profile::new(
            "Test",
            crate::types::ProfileKind::M3u,
        ));
        let ctx = egui::Context::default();
        crate::fonts::install(&ctx);
        let screen = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(800.0, 400.0));
        let mut page = 1usize;
        let mut seg = 0usize;
        let run =
            |app: &mut crate::app::App, page: &mut usize, seg: &mut usize, keys: &[RemoteKey]| {
                let mut picked = None;
                focus::begin(keys, 9901, false, false, true);
                let _ = ctx.run(
                    egui::RawInput {
                        screen_rect: Some(screen),
                        ..Default::default()
                    },
                    |ctx| {
                        egui::CentralPanel::default().show(ctx, |ui| {
                            super::pager(ui, page, 3, 100, "Einträge");
                            if let Some(next) = super::segmented(ui, "test-seg", &["A", "B"], *seg)
                            {
                                *seg = next;
                                picked = Some(next);
                            }
                            let _ = super::browse_channel_row(
                                app,
                                ui,
                                ("Sender 1", "News"),
                                ("logo:1", ""),
                                Some("live:1"),
                            );
                            super::fav_button(app, ui, "vod:7");
                        });
                    },
                );
                focus::end();
                picked
            };
        run(&mut app, &mut page, &mut seg, &[]);
        // Activate focus on pager "◀ Zurück" (Left has no neighbour from index 0, so focus stays on it).
        run(&mut app, &mut page, &mut seg, &[RemoteKey::Left]);
        // Press OK -> page 0.
        run(&mut app, &mut page, &mut seg, &[RemoteKey::Ok]);
        assert_eq!(page, 0);
        // Move down to segmented control B and press OK -> seg 1.
        // Page is now 0, so "◀ Zurück" is disabled and "Weiter ▶" is focused first.
        run(&mut app, &mut page, &mut seg, &[RemoteKey::Down]);
        run(&mut app, &mut page, &mut seg, &[RemoteKey::Right]);
        run(&mut app, &mut page, &mut seg, &[RemoteKey::Ok]);
        assert_eq!(seg, 1);
        // Move down onto the channel row and confirm desktop-favorite-target is stored.
        run(&mut app, &mut page, &mut seg, &[RemoteKey::Down]);
        let fav = ctx
            .data(|d| d.get_temp::<(egui::Id, String)>(egui::Id::new("desktop-favorite-target")));
        assert_eq!(fav.map(|(_, k)| k), Some("live:1".to_owned()));
        // Move down onto standalone fav_button and toggle favorite via OK even with app.tv == false.
        let mut toggled = false;
        for _ in 0..4 {
            run(&mut app, &mut page, &mut seg, &[RemoteKey::Down]);
            run(&mut app, &mut page, &mut seg, &[RemoteKey::Ok]);
            if app.is_favorite("vod:7") {
                toggled = true;
                break;
            }
        }
        assert!(
            toggled,
            "fav_button did not toggle with shared_remote_navigation"
        );
    }
}
