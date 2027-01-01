//! Movie-only elements around the shared play, favourite and back controls.
use super::{components, focus, hit, tokens, App};
use crate::types::{AppLanguage, CastMember};
use egui::{pos2, vec2, Align, Color32, Layout, Rect, RichText, Sense, Ui};

struct Labels {
    trailer: &'static str,
    cast: &'static str,
    failed: &'static str,
}

fn labels(language: AppLanguage) -> Labels {
    let (trailer, cast, failed) = match language {
        AppLanguage::De => ("Trailer ansehen", "Besetzung", "Der Trailer öffnet sich nicht? Prüfe, ob ein Browser oder die YouTube-App verfügbar ist."),
        AppLanguage::En => ("Watch trailer", "Cast", "Trailer not opening? Check that a browser or the YouTube app is available."),
        AppLanguage::Tr => ("Fragmanı izle", "Oyuncular", "Fragman açılmıyor mu? Bir tarayıcının veya YouTube uygulamasının yüklü olup olmadığını kontrol et."),
        AppLanguage::Fr => ("Voir la bande-annonce", "Distribution", "La bande-annonce ne s’ouvre pas ? Vérifie que tu disposes d’un navigateur ou de l’application YouTube."),
        AppLanguage::It => ("Guarda il trailer", "Cast", "Il trailer non si apre? Verifica di avere un browser o l’app YouTube."),
    };
    Labels {
        trailer,
        cast,
        failed,
    }
}

pub(super) fn trailer(app: &mut App, ui: &mut Ui, url: &str, size: f32) {
    let labels = labels(app.settings.language);
    let response = ui.add(
        egui::Button::new(
            RichText::new(labels.trailer)
                .size(size)
                .color(Color32::WHITE),
        )
        .wrap(false),
    );
    let notice = response.id.with(url);
    let now = ui.input(|input| input.time);
    if hit(ui, &response, app.shared_remote_navigation()) {
        if !crate::platform::open_trailer(ui.ctx(), url) {
            app.description_open = Some((labels.trailer.into(), labels.failed.into()));
        } else if !cfg!(windows) {
            // GameActivity and egui only acknowledge dispatch. If the external
            // app never appears, leave non-blocking help on the movie page.
            ui.ctx().data_mut(|d| d.insert_temp(notice, now));
            ui.ctx()
                .request_repaint_after(std::time::Duration::from_millis(650));
        }
    }
    if !cfg!(windows)
        && ui
            .ctx()
            .data(|d| d.get_temp::<f64>(notice))
            .is_some_and(|start| (0.6..7.0).contains(&(now - start)))
    {
        ui.ctx()
            .request_repaint_after(std::time::Duration::from_secs(1));
        egui::show_tooltip_for(ui.ctx(), notice, &response.rect, |ui| {
            ui.set_max_width(320.0);
            ui.label(labels.failed);
        });
    }
}

pub(super) fn poster(app: &mut App, ui: &Ui, key: &str, url: &str, area: Rect) {
    let key = format!("detail:{key}");
    app.request_image(key.clone(), url.to_owned());
    if let Some(texture) = app.image(&key) {
        let height = (area.height() * 0.8).min(area.width() * 0.41).min(510.0);
        let frame = Rect::from_center_size(
            pos2(area.right() - height / 3.0, area.center().y),
            vec2(height / 1.5, height),
        );
        ui.painter().image(
            texture.id(),
            crate::ui::contain_rect(frame, texture.size_vec2()),
            Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
            Color32::WHITE,
        );
    }
}

pub(super) fn copy(
    app: &mut App,
    ui: &mut Ui,
    area: Rect,
    [name, facts, plot]: [&str; 3],
    action_h: f32,
) {
    if !area.is_positive() {
        return;
    }
    let white = Color32::WHITE;
    let width = area.width().min(1040.0);
    let size = (area.height() * 0.055).clamp(13.0, 27.0);
    let gap = size * 0.45;
    let title_size = (area.height() * 0.14).clamp(18.0, 64.0);
    let title = components::wrap(
        ui,
        name,
        tokens::bold(title_size),
        white,
        width,
        if area.height() > 190.0 { 2 } else { 1 },
    );
    let facts = (!facts.is_empty())
        .then(|| components::wrap(ui, facts, tokens::medium(size), white, width, 2));
    let facts_h = facts.as_ref().map_or(0.0, |f| f.size().y + gap);
    let title_h = title.size().y + gap;
    let body_space = area.height() - title_h - facts_h;
    let line = ui.fonts(|f| f.row_height(&tokens::reg(size)));
    let summary = |height: f32| {
        let rows = ((height / line).floor().max(0.0) as usize).min(5);
        (rows > 0 && !plot.is_empty())
            .then(|| components::wrap(ui, plot, tokens::reg(size), white, width, rows))
    };
    let mut body = summary(body_space);
    let more = title.elided
        || title_h + facts_h > area.height()
        || facts.as_ref().is_some_and(|f| f.elided)
        || (!plot.is_empty() && body.as_ref().is_none_or(|b| b.elided));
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
    if let Some(facts) = &facts {
        if pos.y + facts.size().y <= area.bottom() - link_h {
            painter.galley(pos, facts.clone(), white);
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
            if let Some(facts) = &facts {
                if hidden_facts || facts.elided {
                    details.push(facts.job.text.as_str());
                }
            }
            if !plot.is_empty() {
                details.push(plot);
            }
            app.description_open = Some((name.into(), details.join("\n\n")));
        }
    }
}

pub(super) fn cast_height(content: Rect, present: bool) -> f32 {
    if present {
        (content.height() * 0.31).min(310.0)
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
        labels(app.settings.language).cast,
        tokens::bold(heading),
        Color32::WHITE,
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
            let width = (row.height() * 0.74).max(font * 8.0);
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
    let text_h = font * if role { 3.0 } else { 1.65 };
    let side = (rect.height() - text_h - 6.0).clamp(1.0, rect.width() - 4.0);
    let center = pos2(rect.center().x, rect.top() + side * 0.5 + 3.0);
    let photo = Rect::from_center_size(center, vec2(side, side));
    let texture = person.photo.as_ref().and_then(|url| {
        let key = format!("card:cast:{id}:{index}");
        app.request_image(key.clone(), url.clone());
        app.image(&key)
    });
    if let Some(texture) = texture {
        crate::ui::kino::paint_cover(ui, texture, photo, side * 0.5, Color32::WHITE);
    } else {
        ui.painter()
            .circle_filled(center, side * 0.5, Color32::from_rgb(46, 62, 81));
        ui.painter().text(
            center,
            egui::Align2::CENTER_CENTER,
            initials(&person.name),
            tokens::medium(side * 0.34),
            Color32::WHITE,
        );
    }
    for (i, text) in [&person.name, &person.role]
        .iter()
        .take(if role { 2 } else { 1 })
        .enumerate()
    {
        let color = if i == 0 {
            Color32::WHITE
        } else {
            Color32::from_gray(200)
        };
        let g = components::wrap(ui, text, tokens::medium(font), color, rect.width() - 4.0, 1);
        let pos = pos2(
            center.x - g.size().x * 0.5,
            photo.bottom() + 3.0 + i as f32 * font * 1.32,
        );
        ui.painter().galley(pos, g, color);
    }
}
