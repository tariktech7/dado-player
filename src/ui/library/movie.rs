//! Elements of a title page around the shared play, favourite and back controls.
use super::{components, focus, hit, tokens, App};
use crate::types::CastMember;
use egui::{pos2, vec2, Align, Color32, Layout, Rect, RichText, Sense, Ui};

const STAR: Color32 = Color32::from_rgb(255, 200, 46);

pub(super) fn trailer(app: &mut App, ui: &mut Ui, size: f32) -> bool {
    let label = app
        .settings
        .language
        .text("Trailer ansehen", "Watch trailer");
    let response = ui.add(
        egui::Button::new(
            RichText::new(label)
                .size(size)
                .color(crate::theme::scene_ink(ui, 1.0)),
        )
        .wrap(false),
    );
    hit(ui, &response, app.shared_remote_navigation())
}

/// A film without a scene of its own shows its whole poster, never an enlarged part of it.
pub(super) fn poster(app: &mut App, ui: &Ui, key: &str, url: &str, area: Rect) {
    let key = format!("detail:{key}");
    app.request_image(key.clone(), url.to_owned());
    if let Some(texture) = app.image(&key) {
        let height = (area.height() * 0.92).min(area.width() * 0.45).min(760.0);
        let width = height / 1.5;
        let center = area.right() - width * 0.5 - (area.width() * 0.3 - width).max(0.0) * 0.5;
        let frame = Rect::from_center_size(pos2(center, area.center().y), vec2(width, height));
        let rect = crate::ui::contain_rect(frame, texture.size_vec2());
        crate::ui::kino::paint_cover(ui, texture, rect, 12.0, Color32::WHITE);
    }
}

pub(super) struct Facts {
    pub rating: Option<f32>,
    pub year: String,
    pub runtime: String,
    pub genre: String,
}

impl Facts {
    fn text(&self, app: &App) -> String {
        let rating = self.rating.map(|value| {
            let value = app.settings.language.decimal(&format!("{value:.1}"));
            format!("★ {value}/10")
        });
        [
            rating.unwrap_or_default(),
            self.year.clone(),
            self.runtime.clone(),
            self.genre.clone(),
        ]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("  ·  ")
    }

    /// Stars, year badge, running time and genre in one line. Returns false when the genre is cut.
    fn paint(
        &self,
        ui: &Ui,
        painter: Option<&egui::Painter>,
        at: egui::Pos2,
        size: f32,
        width: f32,
    ) -> bool {
        let (mut x, middle, gap) = (at.x, at.y + size * 0.75, size * 0.85);
        let put = |text: &str, font: egui::FontId, color, x: f32, room: f32| {
            let galley = components::wrap(ui, text, font, color, room.max(1.0), 1);
            let (width, whole) = (galley.size().x, !galley.elided);
            if let Some(painter) = painter {
                painter.galley(pos2(x, middle - galley.size().y * 0.5), galley, color);
            }
            (width, whole)
        };
        if let Some(rating) = self.rating {
            let halves = rating.round() as i32;
            for i in 0..5 {
                let center = pos2(x + size * 0.55, middle);
                if let Some(painter) = painter {
                    star(
                        painter,
                        center,
                        size * 0.55,
                        crate::theme::scene_ink(ui, 0.27),
                    );
                    let part = (halves - i * 2).clamp(0, 2) as f32 * 0.5;
                    let clip = Rect::from_min_size(
                        pos2(x, middle - size),
                        vec2(size * 1.1 * part, size * 2.0),
                    );
                    star(
                        &painter.with_clip_rect(clip.intersect(painter.clip_rect())),
                        center,
                        size * 0.55,
                        STAR,
                    );
                }
                x += size * 1.2;
            }
            x += size * 0.25;
            let value = format!("{rating:.1}");
            let room = at.x + width - x;
            x += put(
                &value,
                tokens::bold(size),
                crate::theme::scene_ink(ui, 1.0),
                x,
                room,
            )
            .0 + gap;
        }
        if !self.year.is_empty() {
            let pad = size * 0.4;
            let dark = crate::theme::scene(ui);
            let galley =
                components::wrap(ui, &self.year, tokens::bold(size * 0.86), dark, width, 1);
            let badge = Rect::from_min_size(
                pos2(x, middle - size * 0.68),
                vec2(galley.size().x + pad * 2.0, size * 1.36),
            );
            if let Some(painter) = painter {
                painter.rect_filled(badge, size * 0.22, crate::theme::scene_ink(ui, 1.0));
                painter.galley(badge.center() - galley.size() * 0.5, galley, dark);
            }
            x = badge.right() + gap;
        }
        if !self.runtime.is_empty() {
            let radius = size * 0.46;
            if let Some(painter) = painter {
                let center = pos2(x + radius, middle);
                let stroke =
                    egui::Stroke::new((size * 0.09).max(1.2), crate::theme::scene_ink(ui, 1.0));
                painter.circle_stroke(center, radius, stroke);
                painter.line_segment([center, center - vec2(0.0, radius * 0.6)], stroke);
                painter.line_segment([center, center + vec2(radius * 0.45, 0.0)], stroke);
            }
            x += radius * 2.0 + size * 0.35;
            x += put(
                &self.runtime,
                tokens::medium(size),
                crate::theme::scene_ink(ui, 1.0),
                x,
                at.x + width - x,
            )
            .0 + gap;
        }
        self.genre.is_empty()
            || put(
                &self.genre,
                tokens::medium(size),
                crate::theme::scene_ink(ui, 0.84),
                x,
                at.x + width - x,
            )
            .1
    }
}

fn star(painter: &egui::Painter, center: egui::Pos2, radius: f32, color: Color32) {
    let mut mesh = egui::Mesh::default();
    mesh.colored_vertex(center, color);
    for i in 0..10 {
        let angle = std::f32::consts::TAU * i as f32 / 10.0 - std::f32::consts::FRAC_PI_2;
        let reach = radius * if i % 2 == 0 { 1.0 } else { 0.45 };
        mesh.colored_vertex(center + egui::Vec2::angled(angle) * reach, color);
        mesh.add_triangle(0, i + 1, (i + 1) % 10 + 1);
    }
    painter.add(egui::Shape::mesh(mesh));
}

pub(super) fn copy(
    app: &mut App,
    ui: &mut Ui,
    area: Rect,
    [name, plot]: [&str; 2],
    facts: &Facts,
    action_h: f32,
    // Sizes of title and text on a series page, which has "Mehr lesen" beside its buttons.
    series: Option<[f32; 2]>,
) {
    if !area.is_positive() {
        return;
    }
    let white = crate::theme::scene_ink(ui, 1.0);
    let width = area.width().min(1040.0);
    let [title_size, size] = series.unwrap_or([
        (area.height() * 0.14).clamp(18.0, 64.0),
        (area.height() * 0.055).clamp(13.0, 27.0),
    ]);
    let gap = size * 0.45;
    let title = components::wrap(ui, name, tokens::bold(title_size), white, width, 1);
    let facts_text = facts.text(app);
    let facts_h = if facts_text.is_empty() {
        0.0
    } else {
        size * 1.5 + gap
    };
    let facts_whole = facts.paint(ui, None, area.min, size, width);
    let title_h = title.size().y + gap;
    let body_space = area.height() - title_h - facts_h;
    let line = ui.fonts(|f| f.row_height(&tokens::reg(size)));
    let summary = |height: f32| {
        let rows =
            ((height / line).floor().max(0.0) as usize).min(if series.is_some() { 3 } else { 4 });
        (rows > 0 && !plot.is_empty())
            .then(|| components::wrap(ui, plot, tokens::reg(size), white, width, rows))
    };
    let mut body = summary(body_space);
    let more = series.is_none()
        && (title.elided
            || title_h + facts_h > area.height()
            || !facts_whole
            || (!plot.is_empty() && body.as_ref().is_none_or(|b| b.elided)));
    let link_h = if more {
        action_h
            .min(46.0)
            .min((area.height() - title.size().y).max(16.0))
    } else {
        0.0
    };
    if more {
        body = summary(body_space - link_h - gap);
    }
    let height = title_h + facts_h + body.as_ref().map_or(0.0, |g| g.size().y + gap) + link_h;
    let mut pos = pos2(area.left(), (area.bottom() - height).max(area.top()));
    let painter = ui.painter().with_clip_rect(area.intersect(ui.clip_rect()));
    painter.galley(pos, title.clone(), white);
    pos.y += title_h;
    let mut hidden_facts = false;
    if facts_h > 0.0 {
        if pos.y + size * 1.5 <= area.bottom() - link_h {
            facts.paint(ui, Some(&painter), pos, size, width);
            pos.y += facts_h;
        } else {
            hidden_facts = true;
        }
    }
    if let Some(body) = body {
        painter.galley(pos, body, white);
    }
    if !more {
        // Reserve the child ID so metadata cannot shift the actions below.
        ui.skip_ahead_auto_ids(1);
    } else {
        focus::set_row(1);
        let rect = Rect::from_min_max(pos2(area.left(), area.bottom() - link_h), area.max);
        let mut link =
            ui.child_ui_with_id_source(rect, Layout::left_to_right(Align::Center), "read-more");
        let label = app.settings.language.text("Mehr lesen", "Read more");
        let response = link.add(
            egui::Button::new(RichText::new(label).size(size).underline().color(white))
                .min_size(vec2(0.0, link_h))
                .wrap(false)
                .frame(false),
        );
        if hit(&link, &response, app.shared_remote_navigation()) {
            let mut details = Vec::new();
            if title.elided {
                details.push(name);
            }
            if hidden_facts || !facts_whole {
                details.push(facts_text.as_str());
            }
            if !plot.is_empty() {
                details.push(plot);
            }
            app.description_open = Some((name.into(), details.join("\n\n")));
        }
    }
}

/// The cast of a series in one flat line, so its seasons and episodes keep their room.
pub(super) fn cast_strip(app: &mut App, ui: &mut Ui, id: u32, area: Rect, cast: &[CastMember]) {
    let height = area.height();
    let font = (height * 0.25).clamp(11.0, 22.0);
    let mut rail =
        ui.child_ui_with_id_source(area, Layout::left_to_right(Align::Min), ("cast-strip", id));
    rail.set_clip_rect(area.expand2(vec2(5.0, 5.0)).intersect(ui.clip_rect()));
    egui::ScrollArea::horizontal()
        .id_source(("series-actors", id))
        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
        .auto_shrink([false, false])
        .animated(false)
        .show(&mut rail, |ui| {
            ui.spacing_mut().item_spacing.x = font * 0.7;
            for (index, person) in cast.iter().enumerate() {
                let line = |text: &str, size: f32, color| {
                    components::wrap(ui, text, tokens::medium(size), color, height * 3.0, 1)
                };
                let name = line(&person.name, font, crate::theme::scene_ink(ui, 1.0));
                let role = (!person.role.is_empty())
                    .then(|| line(&person.role, font * 0.84, crate::theme::scene_ink(ui, 0.76)));
                let text = role.as_ref().map_or(0.0, |role| role.size().x);
                let width = height * 1.12 + name.size().x.max(text) + height * 0.26;
                let (rect, response) =
                    ui.allocate_exact_size(vec2(width, height), Sense::focusable_noninteractive());
                if ui.is_rect_visible(rect) {
                    let fill = crate::theme::raised(ui).gamma_multiply(0.78);
                    ui.painter().rect_filled(rect, height * 0.5, fill);
                    let photo = Rect::from_min_size(rect.min, vec2(height, height))
                        .shrink((height * 0.07).max(3.0));
                    let texture = person.photo.as_ref().and_then(|url| {
                        let key = format!("card:cast:series:{id}:{index}");
                        app.request_image(key.clone(), url.clone());
                        app.image(&key)
                    });
                    if let Some(texture) = texture {
                        let round = photo.height() * 0.5;
                        crate::ui::kino::paint_cover(ui, texture, photo, round, Color32::WHITE);
                    } else {
                        let fill = crate::theme::scene_ink(ui, 0.16);
                        ui.painter()
                            .circle_filled(photo.center(), photo.height() * 0.5, fill);
                        ui.painter().text(
                            photo.center(),
                            egui::Align2::CENTER_CENTER,
                            initials(&person.name),
                            tokens::medium(height * 0.3),
                            crate::theme::scene_ink(ui, 0.82),
                        );
                    }
                    let total = name.size().y + role.as_ref().map_or(0.0, |role| role.size().y);
                    let at = pos2(rect.left() + height * 1.12, rect.center().y - total * 0.5);
                    let below = at + vec2(0.0, name.size().y);
                    ui.painter()
                        .galley(at, name, crate::theme::scene_ink(ui, 1.0));
                    if let Some(role) = role {
                        ui.painter()
                            .galley(below, role, crate::theme::scene_ink(ui, 1.0));
                    }
                }
                if app.shared_remote_navigation() {
                    focus::clicked_with_rounding(ui, &response, height * 0.5);
                }
            }
        });
}

pub(super) fn cast_height(content: Rect, present: bool) -> f32 {
    if present {
        (content.height() * 0.35).min(380.0)
    } else {
        0.0
    }
}

fn initials(name: &str) -> String {
    let mut names = name.split_whitespace();
    names
        .next()
        .into_iter()
        .chain(names.next_back())
        .filter_map(|s| s.chars().next())
        .flat_map(char::to_uppercase)
        .collect()
}

pub(super) fn cast_row(app: &mut App, ui: &mut Ui, id: u32, area: Rect, cast: &[CastMember]) {
    let font = (area.height() * 0.103).clamp(11.0, 21.0);
    let heading = font * 1.25;
    let top = area.top() + heading * 1.55;
    let row = Rect::from_min_max(pos2(area.left(), top), area.max);
    if !row.is_positive() {
        return;
    }
    ui.painter().text(
        area.min,
        egui::Align2::LEFT_TOP,
        app.settings.language.text("Besetzung", "Cast"),
        tokens::bold(heading),
        crate::theme::scene_ink(ui, 1.0),
    );
    let mut rail = ui.child_ui_with_id_source(row, Layout::left_to_right(Align::Min), ("cast", id));
    rail.set_clip_rect(row.intersect(ui.clip_rect()));
    focus::set_row(3);
    egui::ScrollArea::horizontal()
        .id_source(("actors", id))
        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
        .auto_shrink([false, false])
        .animated(false)
        .show(&mut rail, |ui| {
            let width = (row.height() * 0.62).max(font * 7.5);
            ui.spacing_mut().item_spacing.x = font * 0.8;
            for (i, person) in cast.iter().enumerate() {
                let (rect, response) = ui.allocate_exact_size(
                    vec2(width, row.height()),
                    Sense::focusable_noninteractive(),
                );
                if ui.is_rect_visible(rect) {
                    portrait(app, ui, rect, person, id, i, font);
                }
                // A reading stop, not a button. Arrow keys reveal off-screen names.
                if app.shared_remote_navigation() {
                    focus::clicked_with_rounding(ui, &response, 8.0);
                }
            }
        });
}

fn portrait(
    app: &mut App,
    ui: &Ui,
    rect: Rect,
    person: &CastMember,
    id: u32,
    index: usize,
    font: f32,
) {
    let role = !person.role.is_empty() && rect.height() > font * 5.0;
    let credit = person
        .credit
        .as_deref()
        .filter(|s| !s.is_empty())
        .filter(|_| rect.height() > font * 5.0);
    let credit_h = if credit.is_some() { font * 1.05 } else { 0.0 };
    let text_h = font * if role { 3.0 } else { 1.65 } + credit_h;
    let height = (rect.height() - text_h - 6.0).clamp(1.0, (rect.width() - 4.0) * 1.25);
    let photo = Rect::from_min_size(
        pos2(rect.left() + 3.0, rect.top() + 3.0),
        vec2(height * 0.8, height),
    );
    let center = photo.center();
    let texture = person.photo.as_ref().and_then(|url| {
        let key = format!("card:cast:{id}:{index}");
        app.request_image(key.clone(), url.clone());
        app.image(&key)
    });
    if let Some(texture) = texture {
        crate::ui::kino::paint_cover(ui, texture, photo, 10.0, Color32::WHITE);
    } else {
        ui.painter()
            .rect_filled(photo, 10.0, crate::theme::raised(ui));
        ui.painter().text(
            center,
            egui::Align2::CENTER_CENTER,
            initials(&person.name),
            tokens::medium(height * 0.27),
            crate::theme::scene_ink(ui, 1.0),
        );
    }
    let mut y = photo.bottom() + 3.0;
    for (i, text) in [&person.name, &person.role]
        .iter()
        .take(if role { 2 } else { 1 })
        .enumerate()
    {
        let color = if i == 0 {
            crate::theme::scene_ink(ui, 1.0)
        } else {
            crate::theme::scene_ink(ui, 0.78)
        };
        let g = components::wrap(ui, text, tokens::medium(font), color, rect.width() - 4.0, 1);
        ui.painter().galley(pos2(photo.left(), y), g, color);
        y += font * 1.32;
    }
    if let Some(credit) = credit {
        let label = app
            .settings
            .language
            .text("Foto: {credit}", "Photo: {credit}")
            .replace("{credit}", credit);
        let color = crate::theme::scene_ink(ui, 0.65);
        let g = components::wrap(
            ui,
            &label,
            tokens::medium((font * 0.72).max(9.0)),
            color,
            rect.width() - 4.0,
            1,
        );
        ui.painter().galley(pos2(photo.left(), y), g, color);
    }
}
