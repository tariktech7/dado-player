//! Shared virtual poster catalogue and fixed-height series details.
mod movie;

use crate::{
    app::App,
    types::{Episode, PlayItem, PlayKind},
    ui::mobile::{components, focus, tokens},
};
use egui::{pos2, vec2, Align, Color32, Layout, Rect, RichText, Sense, Ui};
use std::{
    collections::{HashMap, HashSet},
    hash::{Hash, Hasher},
    sync::Arc,
};
#[derive(Clone)]
struct Entry {
    id: u32,
    name: String,
    cover: String,
    plot: String,
    url: String,
}
fn hit(ui: &Ui, r: &egui::Response, tv: bool) -> bool {
    if tv {
        focus::clicked(ui, r)
    } else {
        r.clicked()
    }
}
fn button(ui: &mut Ui, label: impl Into<egui::WidgetText>, tv: bool) -> bool {
    let r = ui.button(label);
    hit(ui, &r, tv)
}
pub(super) fn show_detail_page(app: &mut App, ui: &mut Ui, series: bool, id: u32) {
    let index = if series {
        app.library.series.iter().position(|entry| entry.id == id)
    } else {
        app.library.movies.iter().position(|entry| entry.id == id)
    };
    if let Some(entry) = index.and_then(|index| entry_at(app, series, index)) {
        show_title_page(app, ui, entry, series);
    } else if button(
        ui,
        app.settings.language.text("‹ Zurück", "‹ Back"),
        app.shared_remote_navigation(),
    ) {
        app.close_catalog_detail();
    }
}

fn show_title_page(app: &mut App, ui: &mut Ui, entry: Entry, series: bool) {
    let bounds = ui.available_rect_before_wrap();
    if !bounds.is_positive() {
        return;
    }
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let key = format!("{}:{}", if series { "series" } else { "vod" }, entry.id);
    let cinema = super::kino::enabled(app);
    let info = app.detail_info(series, entry.id);
    let image_key = format!("backdrop:{key}");
    let picture = info.as_ref().map(super::kino::backdrop).unwrap_or_default();
    // Without a scene the whole poster stands beside the text, never an enlarged part of it.
    let waiting = info.as_ref().is_none_or(|info| info.pending());
    let mut poster_aside = !waiting && picture.is_empty() || app.images.failed.contains(&image_key);
    let base = crate::theme::scene(ui);
    ui.painter().rect_filled(bounds, 0.0, base);
    crate::theme::ambient(ui, bounds);
    if picture == entry.cover {
        poster_aside |= !picture.is_empty();
    } else if !picture.is_empty() {
        app.request_image(image_key.clone(), picture);
        let texture = app.image(&image_key);
        poster_aside |= texture.is_some_and(|image| image.size()[0] <= image.size()[1]);
        if let Some(texture) = texture.filter(|_| !poster_aside) {
            let art = bounds;
            let size = texture.size_vec2();
            let ratio = (art.width() / art.height()) / (size.x / size.y);
            let visible = vec2(ratio.min(1.0), ratio.recip().min(1.0));
            let uv = Rect::from_center_size(
                pos2(0.5, 0.38_f32.clamp(visible.y * 0.5, 1.0 - visible.y * 0.5)),
                visible,
            );
            ui.painter().image(texture.id(), art, uv, Color32::WHITE);
        }
    }
    let touch = super::desktop::handheld();
    super::kino::title_shades(ui, bounds);
    let scale = super::desktop::scale(ui.ctx());
    let inset = super::desktop::handheld_size(24.0 * scale, 14.0);
    let safe = bounds.intersect(super::desktop::safe_rect(ui.ctx(), false));
    let mut content = safe.shrink(inset);
    if cinema {
        // Same left edge as the rows this page was opened from.
        let side = super::desktop::handheld_size(64.0 * scale, 18.0) - inset;
        content = content.shrink2(vec2(side.max(0.0), 0.0));
    }
    let content = content;
    let mut top = ui.child_ui_with_id_source(content, Layout::top_down(Align::Min), "title-back");
    if series {
        focus::set_zone(1);
    } else {
        focus::set_row(0);
    }
    let back = super::desktop::back_button(&mut top, t("‹ Zurück", "‹ Back"));
    let back_clicked = if app.shared_remote_navigation() {
        focus::clicked_with_custom_ring(&top, &back)
    } else {
        back.clicked()
    };
    if back_clicked {
        app.close_catalog_detail();
        ui.ctx().request_repaint();
        return;
    }
    let gap = (content.height() * 0.025).clamp(9.0, 18.0);
    let action_height = (content.height() * 0.09).clamp(
        if cfg!(target_os = "android") {
            44.0
        } else {
            34.0
        },
        62.0,
    );
    let season_label_height = if touch { 17.0 } else { 22.0 };
    let rail_padding = 4.0;
    let font_size = (bounds.height() * 0.069).clamp(if touch { 18.0 } else { 24.0 }, 54.0);
    let play_size = vec2(
        (action_height * 3.2).min(content.width() * 0.36),
        action_height,
    );
    let season_height = season_label_height + gap * 0.5 + action_height + 2.0 * rail_padding;
    let fact_size = (bounds.height() * 0.027).clamp(13.0, 25.0);
    // Title, facts and two lines of text stay readable, the episodes take what is left.
    let title_size = (bounds.height() * 0.056).clamp(18.0, 60.0);
    let text_size = (bounds.height() * 0.025).clamp(13.0, 27.0);
    let copy_height = title_size * 1.3 + text_size * 5.2;
    let episode_budget = content.bottom()
        - back.rect.bottom()
        - copy_height
        - play_size.y
        - season_height
        - 4.0 * gap
        - 2.0 * rail_padding;
    let cast = info.as_ref().map_or(&[][..], |info| info.cast.as_ref());
    let mut strip_height = if series && !cast.is_empty() {
        (content.height() * 0.085).clamp(40.0, 92.0)
    } else {
        0.0
    };
    // On a low screen the episodes are worth more than the cast.
    if episode_budget - strip_height - gap < content.height() * 0.22 {
        strip_height = 0.0;
    }
    let strip_room = if strip_height > 0.0 {
        strip_height + gap
    } else {
        0.0
    };
    let episode_height = (content.height() * if strip_room > 0.0 { 0.29 } else { 0.38 })
        .min(320.0)
        .min((episode_budget - strip_room).max(32.0));
    let cast_height = movie::cast_height(content, !cast.is_empty());
    let controls_bottom = if series {
        content.bottom()
            - season_height
            - 2.0 * gap
            - strip_room
            - episode_height
            - 2.0 * rail_padding
    } else {
        content.bottom() - cast_height.max(content.height() * 0.08)
    };
    let controls = Rect::from_min_max(
        pos2(
            content.left(),
            (controls_bottom - play_size.y).max(content.top()),
        ),
        pos2(content.right(), controls_bottom),
    );
    let copy_bounds = Rect::from_min_max(
        pos2(content.left(), back.rect.bottom() + gap),
        pos2(
            content.left() + content.width() * if touch { 0.72 } else { 0.62 },
            (controls.top() - gap).max(back.rect.bottom() + gap),
        ),
    );
    if poster_aside && !entry.cover.is_empty() {
        let area = Rect::from_min_max(content.min, pos2(content.right(), controls.bottom()));
        if series {
            super::kino::poster_aside(app, ui, &key, &entry.cover, area);
        } else {
            movie::poster(app, ui, &key, &entry.cover, area);
        }
    }
    let name = super::kino::clean_title(&entry.name);
    let plot = info
        .as_ref()
        .map(|info| &info.plot)
        .filter(|plot| !plot.is_empty())
        .unwrap_or(&entry.plot)
        .clone();
    if series && cinema {
        let facts = info
            .as_ref()
            .map(|info| super::kino::title_facts(app, series, entry.id, &entry.name, info))
            .unwrap_or_default();
        let mut area = copy_bounds;
        area.set_width(content.width() * if touch { 0.62 } else { 0.52 });
        area.max.y -= gap * 0.5;
        super::kino::title_copy(
            ui,
            area,
            None,
            [&name, &facts, &plot],
            [
                font_size * 1.1,
                fact_size,
                (bounds.height() * 0.029).clamp(13.0, 27.0),
            ],
            3,
        );
    } else {
        let (rating, year, genre) =
            super::kino::title_facts_parts(app, entry.id, &entry.name, info.as_ref(), series);
        let minutes = info.as_ref().map_or(0, |info| info.minutes);
        let runtime = if minutes > 0 {
            t("{count} Min.", "{count} min").replace("{count}", &minutes.to_string())
        } else {
            String::new()
        };
        let facts = movie::Facts {
            rating,
            year,
            runtime,
            genre,
        };
        let sizes = series.then_some([title_size, text_size]);
        movie::copy(
            app,
            ui,
            copy_bounds,
            [&name, &plot],
            &facts,
            action_height,
            sizes,
        );
    }
    let mut bottom = ui.child_ui_with_id_source(
        controls,
        Layout::left_to_right(Align::Center),
        "title-actions",
    );
    if series {
        focus::set_zone(1);
    } else {
        focus::set_row(2);
    }
    let target = if series {
        app.request_series(entry.id);
        app.series_resume_target(entry.id)
    } else {
        None
    };
    let action_font = (action_height * 0.38).clamp(14.0, 24.0);
    let caption = if !series && app.resume_position(&key).is_some() {
        format!("▶ {}", t("Fortsetzen", "Resume"))
    } else {
        t("▶ Abspielen", "▶ Play").to_owned()
    };
    let tv = app.shared_remote_navigation();
    let retry = series && app.series_failed(entry.id);
    let mut random = false;
    let play = egui::ScrollArea::horizontal()
        .id_source(("title-actions-rail", entry.id, series))
        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
        .show(&mut bottom, |ui| {
            ui.with_layout(Layout::left_to_right(Align::Center), |ui| {
                ui.spacing_mut().interact_size.y = play_size.y;
                ui.spacing_mut().button_padding.y = 0.0;
                ui.spacing_mut().item_spacing.x = (14.0 * scale).max(8.0);
                super::kino::button_style(ui);
                let play_text = RichText::new(if retry {
                    t("Folgen erneut laden", "Reload episodes")
                } else {
                    &caption
                })
                .size(action_font)
                .strong()
                .color(base);
                let primary = egui::Button::new(play_text)
                    .wrap(false)
                    .min_size(play_size)
                    .fill(crate::theme::scene_ink(ui, 1.0))
                    .stroke(egui::Stroke::NONE);
                let play = if retry {
                    let response = ui.add(primary);
                    if hit(ui, &response, tv) {
                        app.retry_series(entry.id);
                    }
                    false
                } else if !series || target.is_some() {
                    play_button(app, ui, primary, tv)
                } else {
                    ui.add_enabled(false, primary);
                    false
                };
                if let Some(url) = info.as_ref().and_then(|i| i.trailer.as_deref()) {
                    if movie::trailer(app, ui, action_font) {
                        app.play_untracked(PlayItem {
                            title: entry.name.clone(),
                            url: url.into(),
                            kind: PlayKind::Vod,
                            progress_key: key.clone(),
                        });
                    }
                } else {
                    ui.skip_ahead_auto_ids(1);
                }
                if series && target.is_some() {
                    let shuffle = ui.add(
                        egui::Button::new(
                            RichText::new(t("Zufällige Folge", "Random episode")).size(action_font),
                        )
                        .wrap(false)
                        .min_size(vec2(0.0, play_size.y)),
                    );
                    random = hit(ui, &shuffle, tv);
                }
                let marked = app.is_favorite(&key);
                let heart = ui
                    .add(egui::Button::new("").min_size(vec2(play_size.y, play_size.y)))
                    .on_hover_text(t("Favorit", "Favorite"));
                let color = if marked {
                    Color32::from_rgb(255, 135, 157)
                } else {
                    crate::theme::scene_ink(ui, 1.0)
                };
                let glyph = ui.painter().layout_no_wrap(
                    if marked { "♥" } else { "♡" }.into(),
                    tokens::reg((play_size.y * 0.57).max(18.0)),
                    color,
                );
                ui.painter().galley(
                    heart.rect.center() - glyph.mesh_bounds.center().to_vec2(),
                    glyph,
                    color,
                );
                heart.widget_info(|| {
                    egui::WidgetInfo::labeled(egui::WidgetType::Button, t("Favorit", "Favorite"))
                });
                super::desktop::remember_favorite_target(&heart, &key);
                if hit(ui, &heart, tv) {
                    app.toggle_favorite(&key);
                }
                if series && !plot.is_empty() {
                    let description = ui.add(
                        egui::Button::new(
                            RichText::new(t("Mehr lesen", "Read more")).size(action_font),
                        )
                        .wrap(false)
                        .min_size(vec2(0.0, play_size.y)),
                    );
                    if hit(ui, &description, tv) {
                        app.description_open = Some((name.clone(), plot.clone()));
                    }
                }
                play
            })
            .inner
        })
        .inner;
    if series {
        if strip_height > 0.0 {
            let area = Rect::from_min_size(
                pos2(content.left(), controls_bottom + gap),
                vec2(bounds.right() - content.left(), strip_height),
            );
            movie::cast_strip(app, ui, entry.id, area, cast);
        }
        let rails = Rect::from_min_max(
            pos2(
                content.left() - rail_padding,
                controls_bottom + gap + strip_room,
            ),
            pos2(bounds.right(), content.bottom()),
        );
        let mut rows = ui.child_ui_with_id_source(
            rails,
            Layout::top_down(Align::Min),
            ("series-rows", entry.id),
        );
        rows.set_clip_rect(rails.intersect(ui.clip_rect()));
        episode_rows(
            app,
            &mut rows,
            entry.id,
            target.as_ref().map(|(e, _)| e),
            EpisodeRailLayout {
                season_height: action_height,
                episode_height,
                gap,
                heading_height: season_label_height,
                rail_padding,
                trailing_inset: bounds.right() - content.right(),
            },
            &entry.cover,
        );
        if play {
            app.play_series_resume(entry.id);
        } else if random {
            if let Some(episodes) = app
                .series_episodes_for(entry.id)
                .filter(|episodes| !episodes.is_empty())
            {
                let mut entropy = [0; 8];
                if getrandom::getrandom(&mut entropy).is_ok() {
                    let episode =
                        &episodes[(u64::from_ne_bytes(entropy) % episodes.len() as u64) as usize];
                    let item = episode_item(entry.id, episode);
                    app.play_untracked(item);
                }
            }
        }
    } else {
        if !cast.is_empty() {
            let area =
                Rect::from_min_max(pos2(content.left(), controls.bottom() + gap), content.max);
            movie::cast_row(app, ui, entry.id, area, cast);
        }
        if play {
            app.play_selected(PlayItem {
                title: entry.name,
                url: entry.url,
                kind: PlayKind::Vod,
                progress_key: key,
            });
        }
    }
}
fn play_button(app: &mut App, ui: &mut Ui, button: egui::Button<'_>, tv: bool) -> bool {
    let response = ui.add(button);
    if app.catalog_focus_play {
        response.request_focus();
        if tv {
            focus::request_id(response.id);
        }
        app.catalog_focus_play = false;
        ui.scroll_to_rect(response.rect, None);
        ui.ctx().request_repaint();
    }
    hit(ui, &response, tv)
}
fn entry_at(app: &App, series: bool, index: usize) -> Option<Entry> {
    if series {
        let v = app.library.series.get(index)?;
        Some(Entry {
            id: v.id,
            name: v.name.clone(),
            cover: v.cover.clone(),
            plot: v.plot.clone(),
            url: String::new(),
        })
    } else {
        let v = app.library.movies.get(index)?;
        Some(Entry {
            id: v.id,
            name: v.name.clone(),
            cover: v.cover.clone(),
            plot: v.plot.clone(),
            url: v.stream_url.clone(),
        })
    }
}
pub fn show(app: &mut App, ui: &mut Ui, series: bool) {
    if !super::classic::enabled(app) {
        let category = if series {
            &mut app.series_cat
        } else {
            &mut app.vod_cat
        };
        if category == "continue" {
            *category = "all".into();
        }
    }
    ui.push_id(("library", series, app.catalog_generation()), |ui| {
        // A failed movie or series list used to show only an empty grid here;
        // the explanation and the refresh button were on the home page only.
        let selected = if series {
            app.selected_series
        } else {
            app.selected_movie
        };
        if selected.is_none() {
            super::catalog_banner(app, ui);
        }
        let a = ui.available_rect_before_wrap();
        let desktop = super::desktop::active(ui.ctx());
        let classic = super::classic::enabled(app);
        let scale = super::desktop::scale(ui.ctx());
        let landscape = super::mobile::handheld_landscape(ui.ctx());
        let narrow = a.width() < 620.0 && !landscape;
        if let Some(id) = if series {
            app.selected_series
        } else {
            app.selected_movie
        } {
            show_detail_page(app, ui, series, id);
            return;
        }
        let gap = if classic {
            (super::desktop::appearance().classic_gap * scale).max(6.0)
        } else if desktop {
            24.0 * scale
        } else {
            10.0
        };
        let cw = if classic {
            (a.width() * super::desktop::appearance().classic_category_share)
                .max(102.0)
                .min(a.width() * 0.31)
        } else if desktop {
            super::desktop::category_width(a.width(), scale)
        } else if landscape {
            (a.width() * 0.25).min(212.0)
        } else if narrow {
            (a.width() * 0.31).clamp(96.0, 150.0)
        } else {
            (a.width() * 0.25).clamp(174.0, 244.0)
        };
        let cr = Rect::from_min_size(a.min, vec2(cw, a.height()));
        let lr = Rect::from_min_max(pos2(cr.right() + gap, a.top()), a.max);
        if desktop {
            let offset = super::desktop::offset(ui.ctx());
            focus::set_zone(1);
            super::desktop::column(ui, cr, "catalog-categories", offset, |ui| {
                if classic {
                    let language = app.settings.language;
                    let id = egui::Id::new(("classic-catalog-sort", series));
                    let alphabetic = ui
                        .ctx()
                        .data(|data| data.get_temp::<bool>(id).unwrap_or(false));
                    let caption = if alphabetic {
                        language.text("Sortierung: A–Z", "Sort: A–Z")
                    } else {
                        language.text("Sortierung: Anbieter", "Sort: Provider")
                    };
                    if button(ui, caption, app.shared_remote_navigation()) {
                        ui.ctx().data_mut(|data| data.insert_temp(id, !alphabetic));
                    }
                }
                categories(app, ui, series)
            });
            focus::set_zone(2);
            super::desktop::column(ui, lr, "catalog-posters", offset, |ui| {
                posters(app, ui, series, false)
            });
            return;
        }
        let mut c = ui.child_ui(cr, Layout::top_down(Align::Min));
        c.set_clip_rect(cr.intersect(ui.clip_rect()));
        focus::set_zone(1);
        categories(app, &mut c, series);
        let mut l = ui.child_ui(lr, Layout::top_down(Align::Min));
        l.set_clip_rect(lr.intersect(ui.clip_rect()));
        focus::set_zone(2);
        posters(app, &mut l, series, false);
    });
}
/// A phone catalogue is a full-page grid followed by a separate detail page.
/// It shares data/filtering with desktop, never the desktop column geometry.
pub fn show_touch(app: &mut App, ui: &mut Ui, series: bool, layout: &super::mobile::Layout) {
    // Frames do not clip their children by default. Keep virtual poster rows
    // inside the page so an overscan row can never paint over the bottom bar.
    ui.set_clip_rect(ui.clip_rect().intersect(ui.available_rect_before_wrap()));
    ui.push_id(("touch-library", series, app.catalog_generation()), |ui| {
        egui::Frame::none()
            .inner_margin(egui::Margin::symmetric(layout.pad, 12.0))
            .show(ui, |ui| {
                let selected = if series {
                    app.selected_series
                } else {
                    app.selected_movie
                };
                if let Some(id) = selected {
                    show_detail_page(app, ui, series, id);
                } else {
                    let mut cats = vec![
                        ("favorites".to_owned(), "Favoriten".to_owned()),
                        (
                            "all".into(),
                            if series { "Alle Serien" } else { "Alle Filme" }.into(),
                        ),
                        ("recent".into(), "Neu hinzugefügt".into()),
                    ];
                    cats.extend(
                        if series {
                            &app.library.series_categories
                        } else {
                            &app.library.vod_categories
                        }
                        .iter()
                        .map(|c| (c.id.clone(), c.name.clone())),
                    );
                    let cat = if series {
                        &mut app.series_cat
                    } else {
                        &mut app.vod_cat
                    };
                    let caption = cats
                        .iter()
                        .find(|(id, _)| id == cat)
                        .map(|(_, name)| name.as_str())
                        .unwrap_or("Kategorie");
                    egui::ComboBox::from_id_source("category-dropdown")
                        .selected_text(caption)
                        .width(ui.available_width().min(360.0))
                        .show_ui(ui, |ui| {
                            for (id, name) in cats {
                                ui.selectable_value(cat, id, name);
                            }
                        });
                    if touch_search_open(ui.ctx(), series) {
                        let mut reveal = false;
                        components::field(
                            ui,
                            "",
                            &mut app.catalog_queries[usize::from(series)],
                            "Titel suchen",
                            components::Kb::Text,
                            &mut reveal,
                        );
                    }
                    ui.add_space(10.0);
                    posters(app, ui, series, true);
                }
            });
    });
}
fn touch_search_open(ctx: &egui::Context, series: bool) -> bool {
    ctx.data(|d| {
        d.get_temp(egui::Id::new(("catalog-search", series)))
            .unwrap_or(false)
    })
}
pub fn toggle_touch_search(app: &mut App, ctx: &egui::Context, series: bool) {
    let open = !touch_search_open(ctx, series);
    ctx.data_mut(|d| d.insert_temp(egui::Id::new(("catalog-search", series)), open));
    if !open {
        app.catalog_queries[usize::from(series)].clear();
    }
}
fn categories(app: &mut App, ui: &mut Ui, series: bool) {
    let tv = app.shared_remote_navigation();
    let desktop = super::desktop::active(ui.ctx());
    let scale = super::desktop::scale(ui.ctx());
    let classic_counts = super::classic::enabled(app).then(|| {
        let generation = app.catalog_generation();
        if series {
            super::classic::category_counts(
                ui,
                generation,
                app.library
                    .series
                    .iter()
                    .map(|item| item.category_id.as_str()),
            )
        } else {
            super::classic::category_counts(
                ui,
                generation,
                app.library
                    .movies
                    .iter()
                    .map(|item| item.category_id.as_str()),
            )
        }
    });
    if desktop {
        super::desktop::catalog_heading(ui, app.settings.language.text("Kategorien", "Categories"));
    } else {
        ui.label(
            RichText::new(app.settings.language.text("Kategorien", "Categories"))
                .strong()
                .size(15.0),
        );
    }
    ui.add_space(6.0);
    let cats = if series {
        &app.library.series_categories
    } else {
        &app.library.vod_categories
    };
    let language = app.settings.language;
    let mut special = vec![
        ("favorites", language.text("Favoriten", "Favorites")),
        ("all", language.text("Alle", "All titles")),
        ("recent", language.text("Neu hinzugefügt", "Recently added")),
    ];
    if super::classic::enabled(app) && app.settings.watch_history {
        special.push(("continue", language.text("Fortsetzen", "Continue watching")));
    }
    let count = cats.len() + special.len();
    let selected = if series {
        app.series_cat.clone()
    } else {
        app.vod_cat.clone()
    };
    let mut next = None;
    egui::ScrollArea::vertical()
        .id_source("categories")
        .animated(false)
        .auto_shrink([false, false])
        .show_viewport(ui, |ui, viewport| {
            let row_height = if desktop {
                super::desktop::handheld_size(58.0 * scale, 46.0)
            } else if tv {
                39.0
            } else {
                46.0
            };
            let stride = row_height + ui.spacing().item_spacing.y;
            ui.set_height((stride * count as f32 - ui.spacing().item_spacing.y).max(0.0));
            // Keep neighbours mounted on BOTH sides for remote navigation.
            // Offscreen provider categories must not create text/paint/focus
            // work on every animation frame of the independent poster pane.
            let start = (viewport.min.y / stride).floor().max(0.0) as usize;
            let start = start.saturating_sub(2).min(count);
            let end = ((viewport.max.y / stride).ceil() as usize + 2).min(count);
            let rect = Rect::from_min_max(
                pos2(
                    ui.max_rect().left(),
                    ui.max_rect().top() + start as f32 * stride,
                ),
                pos2(
                    ui.max_rect().right(),
                    ui.max_rect().top() + end as f32 * stride,
                ),
            );
            ui.allocate_ui_at_rect(rect, |ui| {
                for index in start..end {
                    let (id, name) = special.get(index).copied().unwrap_or_else(|| {
                        let category = &cats[index - special.len()];
                        (category.id.as_str(), category.name.as_str())
                    });
                    let (rect, _) = ui.allocate_exact_size(
                        vec2(ui.available_width(), row_height),
                        Sense::hover(),
                    );
                    let r = ui.interact(rect, ui.id().with((&id, "category")), Sense::click());
                    if index == 0 {
                        focus::prefer_entry(r.id);
                    }
                    if classic_counts.is_some() {
                        super::classic::list_surface(
                            ui,
                            rect,
                            selected == id,
                            r.has_focus() || r.hovered(),
                        );
                    } else if selected == id {
                        ui.painter().rect_filled(
                            rect.shrink(1.0),
                            9.0,
                            crate::theme::selection_surface(ui),
                        );
                    }
                    let total_count = if series {
                        app.library.series.len()
                    } else {
                        app.library.movies.len()
                    };
                    let count = classic_counts.as_ref().and_then(|counts| match id {
                        "all" => Some(total_count),
                        "favorites" => Some(
                            app.favorites
                                .iter()
                                .filter(|key| {
                                    key.starts_with(if series { "series:" } else { "vod:" })
                                })
                                .count(),
                        ),
                        "recent" | "continue" => None,
                        _ => Some(counts.get(id).copied().unwrap_or(0)),
                    });
                    let text_space = if count.is_some() {
                        (52.0 * scale).max(34.0)
                    } else {
                        0.0
                    };
                    let mut job = egui::text::LayoutJob::simple(
                        name.to_owned(),
                        tokens::reg(if desktop {
                            let font = if classic_counts.is_some() {
                                super::desktop::appearance().classic_category_font
                            } else {
                                21.0
                            };
                            super::desktop::handheld_type((font * scale).max(11.0), 17.0)
                        } else if tv {
                            12.0
                        } else {
                            13.0
                        }),
                        ui.visuals().text_color(),
                        (rect.width() - 16.0 - text_space).max(1.0),
                    );
                    job.wrap.max_rows = 2;
                    let galley = ui.fonts(|f| f.layout_job(job));
                    ui.painter().galley(
                        pos2(rect.left() + 8.0, rect.center().y - galley.size().y / 2.0),
                        galley,
                        ui.visuals().text_color(),
                    );
                    if let Some(count) = count {
                        ui.painter().text(
                            rect.right_center() - vec2(7.0, 0.0),
                            egui::Align2::RIGHT_CENTER,
                            count.to_string(),
                            tokens::reg((18.0 * scale).max(12.0)),
                            crate::theme::muted(ui),
                        );
                    }
                    if focus::clicked_in_list(ui, &r, tv) {
                        next = Some(id.to_owned());
                    }
                    r.on_hover_text(name);
                }
            });
        });
    if let Some(id) = next {
        if selected != id {
            if series {
                app.series_cat = id;
                app.selected_series = None;
            } else {
                app.vod_cat = id;
                app.selected_movie = None;
            }
            app.nav_collapsed = true;
        }
    }
}
type FilterSignature = (u64, usize, String, String, u64, u64, bool);
type FilterCache = (FilterSignature, Arc<Vec<usize>>);
fn indices(app: &App, ui: &Ui, series: bool) -> Arc<Vec<usize>> {
    let cat = if series {
        app.series_cat.as_str()
    } else {
        app.vod_cat.as_str()
    };
    let query = app.catalog_queries[usize::from(series)].to_lowercase();
    let favorites_version = if cat == "favorites" {
        app.favorites_version
    } else {
        0
    };
    let continued_sig = if cat == "continue" {
        app.visible_history().iter().fold(0u64, |sum, h| {
            let mut hasher = std::collections::hash_map::DefaultHasher::new();
            h.key.hash(&mut hasher);
            sum ^ hasher.finish()
        }) ^ ((app.visible_history().len() as u64).rotate_left(17))
    } else {
        0
    };
    let alphabetic = ui.ctx().data(|data| {
        data.get_temp::<bool>(egui::Id::new(("classic-catalog-sort", series)))
            .unwrap_or(false)
    });
    let len = if series {
        app.library.series.len()
    } else {
        app.library.movies.len()
    };
    let key = ui.id().with(("filtered", series));
    if let Some((old, rows)) = ui.data(|d| d.get_temp::<FilterCache>(key)) {
        if old.0 == app.catalog_generation()
            && old.1 == len
            && old.2 == cat
            && old.3 == query
            && old.4 == favorites_version
            && old.5 == continued_sig
            && old.6 == alphabetic
        {
            return rows;
        }
    }
    let continued: std::collections::HashSet<u32> = if cat == "continue" {
        crate::types::resume_history(app.visible_history())
            .filter_map(|record| {
                let prefix = if series { "ep:" } else { "vod:" };
                record
                    .key
                    .strip_prefix(prefix)?
                    .split(':')
                    .next()?
                    .parse()
                    .ok()
            })
            .collect()
    } else {
        Default::default()
    };
    let kind_prefix = if series { "series" } else { "vod" };
    let keep = |id: u32, category: &str, name: &str| {
        (!query.is_empty()
            || (match cat {
                "all" | "recent" => true,
                "continue" => continued.contains(&id),
                "favorites" => app.is_favorite_id(kind_prefix, id),
                v => v == category,
            }))
            && super::contains_case_insensitive(name, &query)
    };
    let mut rows: Vec<_> = if series {
        app.library
            .series
            .iter()
            .enumerate()
            .filter(|(_, v)| keep(v.id, &v.category_id, &v.name))
            .map(|(i, _)| i)
            .collect()
    } else {
        app.library
            .movies
            .iter()
            .enumerate()
            .filter(|(_, v)| keep(v.id, &v.category_id, &v.name))
            .map(|(i, _)| i)
            .collect()
    };
    if alphabetic {
        rows.sort_by_cached_key(|index| {
            if series {
                app.library.series[*index].name.to_lowercase()
            } else {
                app.library.movies[*index].name.to_lowercase()
            }
        });
    } else if cat == "recent" {
        rows.sort_by_key(|i| {
            std::cmp::Reverse(if series {
                app.library.series[*i].added
            } else {
                app.library.movies[*i].added
            })
        });
    }
    let rows = Arc::new(rows);
    let sig = (
        app.catalog_generation(),
        len,
        cat.to_owned(),
        query,
        favorites_version,
        continued_sig,
        alphabetic,
    );
    ui.data_mut(|d| d.insert_temp(key, (sig, rows.clone())));
    rows
}
struct PosterGrid {
    cols: usize,
    card: egui::Vec2,
    stride: f32,
}

impl PosterGrid {
    const GAP: f32 = 8.0;

    fn measure(
        area: egui::Vec2,
        gap_y: f32,
        landscape: bool,
        min_width: f32,
        max_art: f32,
    ) -> Self {
        let wide = landscape && area.x >= 480.0 && area.y >= 300.0;
        let cols = if wide {
            4
        } else {
            (((area.x + Self::GAP) / (min_width + Self::GAP)).floor() as usize).clamp(1, 3)
        };
        let width = ((area.x - Self::GAP * (cols - 1) as f32) / cols as f32).max(24.0);
        let height = if wide {
            (area.y - 2.0 * gap_y) / 2.25
        } else {
            (width * 1.4).min(max_art) + 38.0
        };
        Self {
            cols,
            card: vec2(width, height),
            stride: height + gap_y,
        }
    }

    fn reveal(&self, index: usize, height: f32, offset: f32) -> f32 {
        let top = (index / self.cols) as f32 * self.stride;
        offset.max(top + self.card.y - height).min(top)
    }
}

fn posters(app: &mut App, ui: &mut Ui, series: bool, touch: bool) {
    let desktop = super::desktop::active(ui.ctx());
    let scale = super::desktop::scale(ui.ctx());
    let tv = app.shared_remote_navigation();
    if !touch {
        if super::desktop::active(ui.ctx()) {
            let header = super::desktop::catalog_heading(
                ui,
                if series {
                    app.settings.language.text("Serien", "Series")
                } else {
                    app.settings.language.text("Filme", "Movies")
                },
            );
            if cfg!(windows) || app.tv {
                let legend = Rect::from_min_max(
                    pos2(header.left() + 115.0 * scale, header.top()),
                    header.max,
                );
                if legend.width() >= 230.0 {
                    super::desktop::browse_shortcuts(ui, legend, app.view, app.settings.language);
                }
            }
        } else {
            ui.label(
                RichText::new(if series {
                    app.settings.language.text("Serien", "Series")
                } else {
                    app.settings.language.text("Filme", "Movies")
                })
                .strong()
                .size(18.0),
            );
        }
        if !desktop {
            let mut reveal = false;
            components::field(
                ui,
                "",
                &mut app.catalog_queries[usize::from(series)],
                "Titel suchen",
                components::Kb::Text,
                &mut reveal,
            );
        }
        ui.add_space(6.0);
    }
    let rows = indices(app, ui, series);
    if rows.is_empty() {
        let language = app.settings.language;
        let (empty, category, area, categories) = if series {
            (
                app.library.series.is_empty(),
                &app.series_cat,
                crate::types::CatalogArea::Series,
                crate::types::CatalogArea::SeriesCategories,
            )
        } else {
            (
                app.library.movies.is_empty(),
                &app.vod_cat,
                crate::types::CatalogArea::Movies,
                crate::types::CatalogArea::MovieCategories,
            )
        };
        let missing = empty
            && category == "all"
            && app.catalog_queries[usize::from(series)].trim().is_empty();
        let title = if !missing {
            language.text("Keine passenden Titel", "No matching titles")
        } else if series {
            language.text(
                "Dein Anbieter hat keine Serien geliefert",
                "Your provider did not send any series",
            )
        } else {
            language.text(
                "Dein Anbieter hat keine Filme geliefert",
                "Your provider did not send any movies",
            )
        };
        let reason = if missing {
            app.library
                .catalog_issues
                .iter()
                .find(|issue| issue.area == area)
                .or_else(|| {
                    app.library
                        .catalog_issues
                        .iter()
                        .find(|issue| issue.area == categories)
                })
                .map(|issue| crate::client::display_error(language, &issue.message))
                .or_else(|| {
                    app.catalog_refresh_result
                        .filter(|(success, _)| !success)
                        .and(app.catalog_refresh_notice.clone())
                })
                .unwrap_or_default()
        } else {
            String::new()
        };
        if components::empty_state(
            ui,
            if series {
                components::Icon::Series
            } else {
                components::Icon::Film
            },
            title,
            &reason,
            (missing && !app.catalog_refreshing).then(|| language.text("Erneut laden", "Reload")),
        ) {
            app.refresh_catalog();
        }
        return;
    }
    let cat = if series {
        app.series_cat.clone()
    } else {
        app.vod_cat.clone()
    };
    let classic = super::classic::enabled(app);
    let handheld = super::desktop::handheld();
    let a = super::desktop::appearance();
    let min_width = if classic {
        (a.classic_poster_width * scale).max(136.0)
    } else if desktop {
        (super::desktop::appearance().catalog_poster_width * scale).max(128.0)
    } else {
        128.0
    };
    let max_art = if classic {
        (a.classic_poster_row_height * scale - 38.0).max(144.0)
    } else if desktop && !handheld {
        (a.classic_poster_row_height * scale - 38.0).max(154.0)
    } else if tv {
        154.0
    } else {
        190.0
    };
    let area = ui.available_size();
    let screen = ui.ctx().screen_rect();
    let grid = PosterGrid::measure(
        area,
        ui.spacing().item_spacing.y,
        (desktop || tv) && screen.width() > screen.height(),
        min_width,
        max_art,
    );
    let cols = grid.cols;
    let width = grid.card.x;
    let row_h = grid.card.y;
    let art_h = row_h - 38.0;
    let selected = if series {
        app.selected_series
    } else {
        app.selected_movie
    };
    let poster_scope = ui.id().with("poster-control");
    let returning_to_poster = app
        .catalog_return_poster
        .filter(|&(is_series, _)| is_series == series)
        .map(|(_, id)| id);
    let returning_movie = if series {
        None
    } else {
        app.desktop_return_item
            .as_deref()
            .and_then(|key| key.strip_prefix("vod:"))
            .and_then(|id| id.parse().ok())
    };
    let mut choose = None;
    let source = ("posters", &cat, &app.catalog_queries[usize::from(series)]);
    let mut scroll = egui::ScrollArea::vertical()
        .id_source(source)
        .animated(false)
        .auto_shrink([false, false]);
    let restore = returning_movie.or(returning_to_poster);
    if let Some(index) = restore.and_then(|id| {
        rows.iter().position(|&i| {
            if series {
                app.library.series[i].id == id
            } else {
                app.library.movies[i].id == id
            }
        })
    }) {
        let id = ui.make_persistent_id(egui::Id::new(source));
        let offset = egui::scroll_area::State::load(ui.ctx(), id)
            .unwrap_or_default()
            .offset
            .y;
        scroll = scroll.vertical_scroll_offset(grid.reveal(index, area.y, offset));
    }
    scroll.show_rows(ui, row_h, rows.len().div_ceil(cols), |ui, range| {
        ui.spacing_mut().item_spacing.x = PosterGrid::GAP;
        for row in range {
            ui.horizontal_top(|ui| {
                for column in 0..cols {
                    let Some(index) = rows.get(row * cols + column) else {
                        break;
                    };
                    let Some(entry) = entry_at(app, series, *index) else {
                        continue;
                    };
                    ui.push_id(("poster", entry.id), |ui| {
                        let (rect, _) = ui.allocate_exact_size(vec2(width, row_h), Sense::hover());
                        let response =
                            ui.interact(rect, poster_scope.with(entry.id), Sense::click());
                        if restore == Some(entry.id) {
                            response.request_focus();
                            if tv {
                                focus::request_id(response.id);
                            }
                            app.desktop_return_item = None;
                            app.catalog_return_poster = None;
                        }
                        let kind = if series { "series" } else { "vod" };
                        let key = format!("{kind}:{}", entry.id);
                        super::desktop::remember_favorite_target(&response, &key);
                        if ui.is_rect_visible(rect) {
                            let marked = selected == Some(entry.id)
                                || response.has_focus()
                                || response.hovered();
                            if !marked {
                                // The picture is the card. A box around it only looks empty.
                            } else if classic {
                                super::classic::list_surface(
                                    ui,
                                    rect,
                                    selected == Some(entry.id),
                                    response.has_focus() || response.hovered(),
                                );
                            } else {
                                ui.painter().rect_filled(
                                    rect.shrink(1.0),
                                    10.0,
                                    if selected == Some(entry.id) {
                                        crate::theme::selection_surface(ui)
                                    } else {
                                        ui.visuals().faint_bg_color
                                    },
                                );
                                if response.has_focus() {
                                    ui.painter().rect_stroke(
                                        rect.shrink(1.0),
                                        10.0,
                                        egui::Stroke::new(2.0_f32, crate::theme::accent(ui)),
                                    );
                                }
                            }
                            let art = Rect::from_min_size(
                                rect.min + vec2(4.0, 4.0),
                                vec2((width - 8.0).max(1.0), art_h - 4.0),
                            );
                            let name = if super::kino::enabled(app) {
                                super::kino::clean_title(&entry.name)
                            } else {
                                entry.name.clone()
                            };
                            components::thumb(
                                app,
                                ui,
                                &format!("poster:{}:{}", series, entry.id),
                                &entry.cover,
                                art,
                                &name,
                            );
                            if desktop {
                                let radius = (12.0 * scale).max(6.0);
                                let center = art.right_top() + vec2(-radius - 3.0, radius + 3.0);
                                ui.painter().circle_filled(
                                    center,
                                    radius + 3.0,
                                    ui.visuals().panel_fill,
                                );
                                super::favorite_star(ui, center, radius, app.is_favorite(&key));
                            }
                            let size = if handheld {
                                15.0
                            } else if classic || desktop {
                                (22.0 * scale).max(14.0)
                            } else if tv {
                                11.0
                            } else {
                                13.0
                            };
                            let caption = Rect::from_min_max(
                                pos2(art.left(), art.bottom()),
                                pos2(art.right(), rect.bottom() - 2.0),
                            );
                            components::draw_line(
                                ui,
                                pos2(caption.left() + 2.0, caption.center().y),
                                &name,
                                tokens::medium(size),
                                ui.visuals().text_color(),
                                caption.width() - 4.0,
                            );
                        }
                        if hit(ui, &response, tv) {
                            choose = Some(entry.id);
                        }
                    });
                }
            });
        }
    });
    if let Some(id) = choose {
        app.catalog_focus_play = !touch;
        app.catalog_return_poster = Some((series, id));
        if series {
            app.open_series(id);
        } else {
            app.selected_movie = Some(id);
            app.ask_resume(&format!("vod:{id}"));
        }
    }
}
fn episode_item(sid: u32, e: &Episode) -> PlayItem {
    PlayItem {
        title: format!("Staffel {} · Folge {}", e.season, e.episode),
        url: e.stream_url.clone(),
        kind: PlayKind::Episode,
        progress_key: format!("ep:{sid}:{}", e.id),
    }
}

struct EpisodeRailLayout {
    season_height: f32,
    episode_height: f32,
    gap: f32,
    heading_height: f32,
    rail_padding: f32,
    trailing_inset: f32,
}

fn episode_rows(
    app: &mut App,
    ui: &mut Ui,
    sid: u32,
    target: Option<&Episode>,
    layout: EpisodeRailLayout,
    cover: &str,
) {
    let EpisodeRailLayout {
        season_height: height,
        episode_height,
        gap,
        heading_height,
        rail_padding,
        trailing_inset,
    } = layout;
    let tv = app.shared_remote_navigation();
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let Some(source) = app.series_episodes_for(sid) else {
        if !app.series_failed(sid) {
            ui.label(t("Folgen werden geladen …", "Loading episodes…"));
        }
        return;
    };
    if source.is_empty() {
        ui.label(t("Keine Folgen verfügbar.", "No episodes available."));
        return;
    }
    type CachedEpisodes = (Vec<Episode>, Vec<u32>, HashSet<u32>);
    type Cached = ((usize, usize), Arc<CachedEpisodes>);
    let art_source = |url: &str| url.find(['?', '#']).unwrap_or(url.len());
    let signature = (source.as_ptr() as usize, source.len());
    let cache = ui.id().with("episodes");
    let sorted = ui
        .data(|data| data.get_temp::<Cached>(cache))
        .filter(|value| value.0 == signature)
        .map(|value| value.1)
        .unwrap_or_else(|| {
            let mut episodes = source.clone();
            episodes.sort_by_key(|e| (e.season, e.episode, e.id));
            let mut seasons: Vec<_> = episodes.iter().map(|e| e.season).collect();
            seasons.dedup();
            let mut counts = HashMap::new();
            for episode in &episodes {
                let url = episode.preview.trim();
                *counts.entry(&url[..art_source(url)]).or_insert(0) += 1;
            }
            let cover = cover.trim();
            let unique_art = episodes
                .iter()
                .filter_map(|episode| {
                    let url = episode.preview.trim();
                    let source = &url[..art_source(url)];
                    (!source.is_empty()
                        && source != &cover[..art_source(cover)]
                        && counts[source] == 1)
                        .then_some(episode.id)
                })
                .collect();
            let sorted = Arc::new((episodes, seasons, unique_art));
            ui.data_mut(|data| data.insert_temp(cache, (signature, Arc::clone(&sorted))));
            sorted
        });
    let (episodes, seasons, unique_art) = sorted.as_ref();
    let locked = app.parental_locked(&format!("series:{sid}"));
    let return_id = app.desktop_return_item.as_deref().and_then(|key| {
        let (series, episode) = key.strip_prefix("ep:")?.split_once(':')?;
        (series.parse::<u32>().ok()? == sid)
            .then(|| episode.parse::<u32>().ok())
            .flatten()
    });
    let returning = return_id.and_then(|id| episodes.iter().find(|episode| episode.id == id));
    let position_key = ui.id().with("episode-position");
    let previous = ui.data(|data| data.get_temp::<(u64, u32)>(position_key));
    let new_entry = previous.map(|(revision, _)| revision) != Some(app.series_open_revision);
    if let Some(e) = returning {
        app.series_season = e.season;
    } else if new_entry || seasons.binary_search(&app.series_season).is_err() {
        app.series_season = target.map_or(seasons[0], |e| e.season);
    }
    let tab = seasons.binary_search(&app.series_season).unwrap_or(0);
    let bounds = ui.available_rect_before_wrap();
    let card_width = ((bounds.width() - rail_padding - 3.0 * gap) / 4.0).max(73.0);
    let step = card_width + gap;
    let heading = Rect::from_min_size(bounds.min, vec2(bounds.width(), heading_height));
    ui.painter().text(
        heading.left_center() + vec2(rail_padding, 0.0),
        egui::Align2::LEFT_CENTER,
        t("Staffeln", "Seasons"),
        tokens::bold(16.0),
        crate::theme::scene_ink(ui, 1.0),
    );
    let tab_rect = Rect::from_min_size(
        pos2(bounds.left(), heading.bottom() + gap * 0.5),
        vec2(bounds.width(), height + 2.0 * rail_padding),
    );
    let mut tabs =
        ui.child_ui_with_id_source(tab_rect, Layout::top_down(Align::Min), "season-tabs");
    tabs.set_clip_rect(tab_rect.intersect(ui.clip_rect()));
    let tabs_offset = (new_entry || returning.is_some()).then_some(tab as f32 * step);
    if let Some(selected) = episode_rail(
        &mut tabs,
        "seasons",
        seasons.len(),
        height,
        card_width,
        gap,
        tabs_offset,
        rail_padding,
        trailing_inset,
        |ui, index, rect| {
            season_button(
                ui,
                rect,
                &format!("{} {}", t("Staffel", "Season"), seasons[index]),
                index == tab,
                tv,
            )
        },
    ) {
        if app.series_season != seasons[selected] {
            app.series_season = seasons[selected];
        }
    }
    let season = app.series_season;
    let rows = &episodes[episodes.partition_point(|e| e.season < season)
        ..episodes.partition_point(|e| e.season <= season)];
    let online = app.episode_pictures(sid, season);
    let target_id = target.filter(|e| e.season == season).map(|e| e.id);
    let focus_index = returning.and_then(|e| rows.iter().position(|row| row.id == e.id));
    let episode_width = ((bounds.width() - rail_padding - 3.0 * gap) / 3.15).max(95.0);
    let episode_step = episode_width + gap;
    let offset = if let Some(index) = focus_index {
        Some(index as f32 * episode_step)
    } else if new_entry || previous.map(|(_, old)| old) != Some(season) {
        Some(
            target_id
                .and_then(|id| rows.iter().position(|e| e.id == id))
                .unwrap_or(0) as f32
                * episode_step,
        )
    } else {
        None
    };
    let episode_rect = Rect::from_min_size(
        pos2(bounds.left(), tab_rect.bottom() + gap),
        vec2(bounds.width(), episode_height + 2.0 * rail_padding),
    );
    let mut cards =
        ui.child_ui_with_id_source(episode_rect, Layout::top_down(Align::Min), "episode-cards");
    cards.set_clip_rect(episode_rect.intersect(ui.clip_rect()));
    let selected = episode_rail(
        &mut cards,
        ("episodes", season),
        rows.len(),
        episode_height,
        episode_width,
        gap,
        offset,
        rail_padding,
        trailing_inset,
        |ui, index, rect| {
            let e = &rows[index];
            let key = format!("ep:{sid}:{}", e.id);
            let r = ui.interact(rect, ui.id().with(e.id), Sense::click());
            if ui.is_rect_visible(rect) {
                let cinema = crate::theme::is_cinema(ui.visuals());
                let marked = target_id == Some(e.id) || r.hovered();
                let label_ink = if marked {
                    Color32::WHITE
                } else {
                    crate::theme::scene_ink(ui, 1.0)
                };
                let fill = if marked {
                    if cinema {
                        crate::theme::selection_surface(ui)
                    } else {
                        crate::theme::accent_fill(ui)
                    }
                } else {
                    crate::theme::raised(ui)
                };
                ui.painter().rect_filled(rect, 8.0, fill);
                let label_height = (rect.height() * 0.17).clamp(20.0, 34.0);
                let art = Rect::from_min_max(
                    rect.min + vec2(3.0, 3.0),
                    rect.max - vec2(3.0, label_height),
                );
                let art_key = (!locked)
                    .then(|| {
                        let own = if unique_art.contains(&e.id) {
                            crate::ui::kino::episode_art(e.preview.trim())
                        } else {
                            String::new()
                        };
                        episode_picture(app, sid, e, own, online.as_deref())
                    })
                    .flatten();
                if let Some(image) = art_key.and_then(|key| app.image(&key)) {
                    let dimensions = image.size_vec2();
                    let ratio = (art.width() / art.height()) / (dimensions.x / dimensions.y);
                    let visible = vec2(ratio.min(1.0), ratio.recip().min(1.0));
                    ui.painter().image(
                        image.id(),
                        art,
                        Rect::from_center_size(pos2(0.5, 0.5), visible),
                        Color32::WHITE,
                    );
                } else {
                    episode_number(ui, art, e.episode);
                }
                if let Some(duration) = app.durations.get(&key).filter(|duration| **duration > 0) {
                    let progress =
                        (app.get_progress(&key) as f32 / *duration as f32).clamp(0.0, 1.0);
                    if progress > 0.0 {
                        let bar = Rect::from_min_size(
                            art.left_bottom() + vec2(5.0, -7.0),
                            vec2((art.width() - 10.0) * progress, 4.0),
                        );
                        ui.painter().rect_filled(bar, 2.0, crate::theme::accent(ui));
                    }
                }
                ui.painter().text(
                    rect.left_bottom() + vec2(7.0, -label_height * 0.5),
                    egui::Align2::LEFT_CENTER,
                    format!("{} {}", t("Folge", "Episode"), e.episode),
                    tokens::medium((label_height * 0.67).max(13.0)),
                    label_ink,
                );
            }
            if focus_index == Some(index) {
                r.request_focus();
                if tv {
                    focus::request_id(r.id);
                }
                app.desktop_return_item = None;
            }
            super::desktop::remember_favorite_target(&r, &format!("ep:{sid}:{}", e.id));
            if tv {
                focus::clicked_with_rounding(ui, &r, 8.0)
            } else {
                r.clicked()
            }
        },
    );
    ui.data_mut(|data| data.insert_temp(position_key, (app.series_open_revision, season)));
    if let Some(index) = selected {
        app.play_selected(episode_item(sid, &rows[index]));
    }
}

/// The best picture of an episode that can be shown, requested when needed. TMDB and the provider
/// know their own numbering, IMDb has the better pictures.
fn episode_picture(
    app: &mut App,
    sid: u32,
    episode: &Episode,
    own: String,
    online: Option<&crate::client::EpisodePictures>,
) -> Option<String> {
    let sharp = crate::client::sharp_art(&own);
    let scene = online
        .and_then(|pictures| pictures.get(&episode.episode))
        .cloned()
        .unwrap_or_default();
    // The small picture of the provider waits until IMDb has answered.
    let own = if sharp || online.is_some() {
        own
    } else {
        String::new()
    };
    let (own, scene) = (("own", own), ("imdb", scene));
    for (source, url) in if sharp { [own, scene] } else { [scene, own] } {
        let key = format!("episode-art:{source}:{sid}:{}", episode.id);
        let portrait = app
            .image(&key)
            .is_some_and(|image| image.aspect_ratio() < 1.25);
        if url.is_empty() || portrait || app.images.failed.contains(&key) {
            continue;
        }
        app.request_image(key.clone(), url);
        return Some(key);
    }
    None
}

/// Stands in for an episode nobody has a picture of.
fn episode_number(ui: &Ui, art: Rect, episode: u32) {
    ui.painter().rect_filled(art, 6.0, crate::theme::scene(ui));
    ui.painter().text(
        art.center(),
        egui::Align2::CENTER_CENTER,
        episode,
        tokens::bold(art.height() * 0.45),
        crate::theme::scene_ink(ui, 0.59),
    );
}

fn season_button(ui: &mut Ui, rect: Rect, label: &str, selected: bool, tv: bool) -> bool {
    // The rail assigns the hit rectangle. The global minimum button height
    // and text padding must not enlarge it past the rail's vertical clip.
    let response = ui.interact(rect, ui.id().with("season-button"), Sense::click());
    response.widget_info(|| egui::WidgetInfo::selected(egui::WidgetType::Button, selected, label));

    let visuals = ui.style().interact(&response);
    let rounding = ui.visuals().widgets.inactive.rounding;
    let cinema = crate::theme::is_cinema(ui.visuals());
    let ink = if selected && cinema {
        crate::theme::CINEMA_BG
    } else if selected {
        Color32::WHITE
    } else {
        visuals.text_color()
    };
    if ui.is_rect_visible(rect) {
        let fill = if selected && cinema {
            Color32::WHITE
        } else if selected {
            ui.visuals().selection.bg_fill
        } else {
            visuals.weak_bg_fill
        };
        let edge = if selected {
            tokens::accent(ui)
        } else {
            visuals.bg_stroke.color
        };
        ui.painter()
            .rect(rect, rounding, fill, egui::Stroke::new(1.0_f32, edge));
        let label = components::wrap(
            ui,
            label,
            tokens::reg((rect.height() * 0.38).clamp(14.0, 24.0)),
            ink,
            (rect.width() - 12.0).max(1.0),
            1,
        );
        ui.painter()
            .galley(rect.center() - label.size() * 0.5, label, ink);
        if response.has_focus() && !(tv && focus::active()) {
            focus::paint_ring(ui, rect, rounding, tokens::SEL_RING);
        }
    }

    if tv {
        focus::clicked_with_rounding(ui, &response, rounding)
    } else {
        response.clicked()
    }
}

#[allow(clippy::too_many_arguments)]
fn episode_rail(
    ui: &mut Ui,
    id: impl Hash,
    count: usize,
    height: f32,
    width: f32,
    gap: f32,
    offset: Option<f32>,
    padding: f32,
    trailing_inset: f32,
    mut render: impl FnMut(&mut Ui, usize, Rect) -> bool,
) -> Option<usize> {
    let step = width + gap;
    let extent = (count as f32 * step - gap).max(0.0) + padding + trailing_inset;
    let mut scroll = egui::ScrollArea::horizontal()
        .id_source(id)
        .max_height(height + 2.0 * padding)
        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
        .auto_shrink([false, true]);
    if let Some(offset) = offset {
        let max = (extent - ui.available_width()).max(0.0);
        scroll = scroll.horizontal_scroll_offset(offset.min(max));
    }
    let mut selected = None;
    scroll.show_viewport(ui, |ui, viewport| {
        let origin = ui.cursor().min + vec2(padding, padding);
        ui.set_min_size(vec2(extent, height + 2.0 * padding));
        let visible = (viewport.min.x / step) as usize;
        let end = ((viewport.max.x / step).ceil() as usize + 3).min(count);
        for index in visible.saturating_sub(3)..end {
            let rect =
                Rect::from_min_size(origin + vec2(index as f32 * step, 0.0), vec2(width, height));
            let active = ui.push_id(index, |ui| render(ui, index, rect)).inner;
            if active {
                selected = Some(index);
            }
        }
    });
    selected
}

pub(crate) fn movie_description_keys(ctx: &egui::Context, keys: &[crate::platform::RemoteKey]) {
    use crate::platform::RemoteKey;
    let direction =
        i32::from(keys.contains(&RemoteKey::Up)) - i32::from(keys.contains(&RemoteKey::Down));
    ctx.data_mut(|d| d.insert_temp(egui::Id::new("movie-description-scroll"), direction));
}

pub fn description_dialog(app: &mut App, ctx: &egui::Context) {
    let Some((title, text)) = app.description_open.as_ref() else {
        return;
    };
    let remote = app.shared_remote_navigation();
    if remote {
        focus::begin_modal(0);
    }
    let (closed, outside) = super::centered_dialog(
        ctx,
        egui::Id::new("description-dialog"),
        720.0,
        |ui, width, height| {
            let size = (width / 43.0).clamp(14.0, 19.0);
            let heading = components::wrap(
                ui,
                title,
                tokens::bold(size * 1.3),
                ui.visuals().text_color(),
                width,
                2,
            );
            let heading = ui.label(heading);
            ui.separator();
            // Reserve room for the card padding, separators and fixed close button.
            let body_height = (height - heading.rect.height() - 172.0)
                .min(height * 0.52)
                .max(28.0);
            egui::ScrollArea::vertical()
                .max_height(body_height)
                .auto_shrink([false, true])
                .show(ui, |ui| {
                    if let Some(step) = ctx.data_mut(|d| {
                        d.remove_temp::<i32>(egui::Id::new("movie-description-scroll"))
                    }) {
                        ui.scroll_with_delta(vec2(0.0, step as f32 * body_height * 0.75));
                    }
                    ui.add(egui::Label::new(RichText::new(text).size(size)).wrap(true));
                });
            ui.separator();
            let close = ui.add_sized(
                [
                    width,
                    if cfg!(target_os = "android") {
                        44.0
                    } else {
                        40.0
                    },
                ],
                egui::Button::new(
                    RichText::new(app.settings.language.text("Schließen", "Close")).size(size),
                ),
            );
            hit(ui, &close, remote)
        },
    );
    if closed || outside || ctx.input(|i| i.key_pressed(egui::Key::Escape)) {
        app.description_open = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{platform::RemoteKey, types::InterfaceLayout};

    #[test]
    fn movie_stage_uses_only_landscapes_and_keeps_the_poster_uncropped() {
        let mut app = App::test_app();
        app.library = crate::demo::library();
        let id = app.library.movies[0].id;
        app.library.movies[0].cover = "https://art.invalid/cover".into();
        let ctx = egui::Context::default();
        crate::fonts::install(&ctx);
        let texture = |name: &str, size| {
            ctx.load_texture(
                name,
                egui::ColorImage::new(size, Color32::WHITE),
                Default::default(),
            )
        };
        let poster = texture("poster", [50, 100]);
        let landscape = texture("scene", [160, 90]);
        app.images
            .textures
            .insert(format!("detail:vod:{id}"), poster.clone());
        app.title_infos.insert(
            (false, id),
            crate::types::TitleInfo {
                backdrop: "https://art.invalid/scene".into(),
                ..Default::default()
            },
        );
        let screen = Rect::from_min_size(egui::Pos2::ZERO, vec2(1280.0, 720.0));
        for layout in [
            InterfaceLayout::Modern,
            InterfaceLayout::Classic,
            InterfaceLayout::Cinema,
        ] {
            app.settings.interface_layout = layout;
            for wide in [false, true] {
                let art = if wide { &landscape } else { &poster };
                app.images
                    .textures
                    .insert(format!("backdrop:vod:{id}"), art.clone());
                let output = ctx.run(
                    egui::RawInput {
                        screen_rect: Some(screen),
                        ..Default::default()
                    },
                    |ctx| {
                        egui::CentralPanel::default()
                            .show(ctx, |ui| show_detail_page(&mut app, ui, false, id));
                    },
                );
                // The rectangle on screen and the part of the picture inside it.
                let (rect, uv) = output
                    .shapes
                    .iter()
                    .find_map(|s| match &s.shape {
                        egui::Shape::Mesh(mesh) if mesh.texture_id == art.id() => Some((
                            mesh.calc_bounds(),
                            Rect::from_points(
                                &mesh.vertices.iter().map(|v| v.uv).collect::<Vec<_>>(),
                            ),
                        )),
                        egui::Shape::Rect(shape) if shape.fill_texture_id == art.id() => {
                            Some((shape.rect, shape.uv))
                        }
                        _ => None,
                    })
                    .expect("movie artwork");
                if wide {
                    assert!(rect.width() > 1200.0);
                } else {
                    assert!(rect.width() < 320.0);
                    assert!((rect.aspect_ratio() - 0.5).abs() < 0.01);
                    assert!(uv.min.distance(pos2(0.0, 0.0)) < 0.01);
                    assert!(uv.max.distance(pos2(1.0, 1.0)) < 0.01);
                }
            }
        }
    }

    #[test]
    fn movie_remote_reaches_read_more_actions_and_the_last_cast_member() {
        use crate::types::{CastMember, TitleInfo};
        let mut app = App::test_app();
        app.library = crate::demo::library();
        app.tv = true;
        let id = app.library.movies[0].id;
        app.library.movies[0].cover.clear();
        app.library.movies[0].plot.clear();
        app.selected_movie = Some(id);
        app.view = crate::app::View::Movies;
        app.title_infos.insert(
            (false, id),
            TitleInfo {
                plot: "Mehr als ein kurzer Satz. ".repeat(100),
                trailer: Some("https://example.invalid/demo.mp4".into()),
                cast: (0..20)
                    .map(|i| CastMember {
                        name: format!("Person {i}"),
                        role: "Test".into(),
                        photo: None,
                        credit: None,
                    })
                    .collect(),
                ..Default::default()
            },
        );
        for layout in [
            InterfaceLayout::Modern,
            InterfaceLayout::Classic,
            InterfaceLayout::Cinema,
        ] {
            app.settings.interface_layout = layout;
            let ctx = egui::Context::default();
            crate::fonts::install(&ctx);
            crate::theme::apply(&ctx, true);
            let screen = Rect::from_min_size(egui::Pos2::ZERO, vec2(1280.0, 720.0));
            app.catalog_focus_play = true;
            let frame = |app: &mut App, keys: &[RemoteKey]| {
                let _ = ctx.run(
                    egui::RawInput {
                        screen_rect: Some(screen),
                        ..Default::default()
                    },
                    |ctx| {
                        focus::begin(keys, 456, false, false, true);
                        egui::CentralPanel::default()
                            .show(ctx, |ui| show_detail_page(app, ui, false, id));
                        focus::end();
                    },
                );
                focus::index().unwrap()
            };
            assert_eq!(frame(&mut app, &[]), 2);
            focus::assert_reachable();
            assert_eq!(frame(&mut app, &[RemoteKey::Right]), 3);
            assert_eq!(frame(&mut app, &[RemoteKey::Right]), 4);
            let heart = focus::focused_id();
            let trailer = app
                .title_infos
                .get_mut(&(false, id))
                .unwrap()
                .trailer
                .take();
            assert_eq!(frame(&mut app, &[]), 3);
            assert_eq!(heart, focus::focused_id());
            app.title_infos.get_mut(&(false, id)).unwrap().trailer = trailer;
            assert_eq!(frame(&mut app, &[]), 4);
            let plot = std::mem::take(&mut app.title_infos.get_mut(&(false, id)).unwrap().plot);
            assert_eq!(frame(&mut app, &[]), 3);
            assert_eq!(focus::focused_id(), heart);
            app.title_infos.get_mut(&(false, id)).unwrap().plot = plot;
            assert_eq!(frame(&mut app, &[]), 4);
            assert!(frame(&mut app, &[RemoteKey::Down]) >= 5);
            for _ in 0..20 {
                frame(&mut app, &[RemoteKey::Right]);
            }
            assert_eq!(frame(&mut app, &[]), 24);
            assert!(screen.contains_rect(focus::focus_rect().unwrap()));
            assert_eq!(frame(&mut app, &[RemoteKey::Up]), 4);
            assert_eq!(frame(&mut app, &[RemoteKey::Up]), 1);
            assert_eq!(frame(&mut app, &[RemoteKey::Up]), 0);
            assert_eq!(frame(&mut app, &[RemoteKey::Down]), 1);
            frame(&mut app, &[RemoteKey::Ok]);
            assert!(app.description_open.take().is_some());
        }
    }

    #[test]
    fn series_remote_passes_actions_cast_seasons_and_episodes() {
        use crate::types::{CastMember, TitleInfo};
        for layout in [InterfaceLayout::Modern, InterfaceLayout::Cinema] {
            let mut app = App::test_app();
            app.library = crate::demo::library();
            app.tv = true;
            app.settings.interface_layout = layout;
            let id = app.library.series[0].id;
            app.library.series[0].cover.clear();
            app.view = crate::app::View::Series;
            app.selected_series = Some(id);
            app.title_infos.insert(
                (true, id),
                TitleInfo {
                    plot: "Mehr als ein kurzer Satz. ".repeat(40),
                    trailer: Some("https://example.invalid/demo.mp4".into()),
                    cast: (0..20)
                        .map(|i| CastMember {
                            name: format!("Person {i}"),
                            role: "Test".into(),
                            photo: None,
                            credit: None,
                        })
                        .collect(),
                    ..Default::default()
                },
            );
            let episode = |season: u32, episode: u32| Episode {
                preview: String::new(),
                id: season * 100 + episode,
                series_id: id,
                season,
                episode,
                title: String::new(),
                container_extension: "mp4".into(),
                stream_url: String::new(),
            };
            let all = (1..3).flat_map(|season| (1..6).map(move |e| (season, e)));
            let all = all.map(|(season, e)| episode(season, e)).collect();
            app.series_episodes.insert(id, all);
            let ctx = egui::Context::default();
            crate::fonts::install(&ctx);
            crate::theme::apply(&ctx, true);
            let screen = Rect::from_min_size(egui::Pos2::ZERO, vec2(1280.0, 720.0));
            app.catalog_focus_play = true;
            let mut frame = |keys: &[RemoteKey]| {
                let _ = ctx.run(
                    egui::RawInput {
                        screen_rect: Some(screen),
                        ..Default::default()
                    },
                    |ctx| {
                        focus::begin(keys, 457, false, false, true);
                        egui::CentralPanel::default()
                            .show(ctx, |ui| show_detail_page(&mut app, ui, true, id));
                        focus::end();
                    },
                );
                focus::focus_rect().unwrap()
            };
            let play = frame(&[]);
            focus::assert_reachable();
            let mut last = play;
            // Cast, seasons, episodes: each step lands lower and stays on the screen.
            for _ in 0..3 {
                frame(&[RemoteKey::Down]);
                let next = frame(&[]);
                assert!(
                    next.top() >= last.bottom() - 1.0,
                    "{layout:?} {last:?} {next:?}"
                );
                assert!(screen.contains_rect(next));
                last = next;
            }
            for _ in 0..3 {
                frame(&[RemoteKey::Up]);
            }
            assert!((frame(&[]).center().y - play.center().y).abs() < 2.0);
        }
    }

    #[test]
    fn episodes_take_the_sharpest_picture_and_skip_broken_ones() {
        let mut app = App::test_app();
        let episode = Episode {
            preview: String::new(),
            id: 5,
            series_id: 1,
            season: 1,
            episode: 2,
            title: String::new(),
            container_extension: "mp4".into(),
            stream_url: String::new(),
        };
        let online: crate::client::EpisodePictures =
            [(2, "https://art.invalid/imdb".to_owned())].into();
        let (own, tmdb) = (
            "http://art.invalid/stamp",
            "https://image.tmdb.org/t/p/w780/a.jpg",
        );
        let imdb_key = "episode-art:imdb:1:5".to_owned();
        let own_key = Some("episode-art:own:1:5".to_owned());
        let mut pick =
            |own: &str, online| episode_picture(&mut app, 1, &episode, own.into(), online);
        assert_eq!(pick(own, None), None);
        assert_eq!(pick(tmdb, None), own_key);
        assert_eq!(pick(tmdb, Some(&online)), own_key);
        assert_eq!(pick(own, Some(&online)).as_ref(), Some(&imdb_key));
        app.images.failed.insert(imdb_key);
        let mut pick =
            |own: &str, online| episode_picture(&mut app, 1, &episode, own.into(), online);
        assert_eq!(pick(own, Some(&online)), own_key);
        assert_eq!(pick("", Some(&online)), None);
    }

    #[test]
    fn poster_down_reveals_the_whole_next_card_in_each_layout() {
        use crate::app::View;
        let mut app = App::test_app();
        app.load_demo();
        app.active_profile.as_mut().unwrap().kind = crate::types::ProfileKind::M3u;
        app.tv = true;
        app.kino_grid = true;
        app.vod_cat = "all".into();
        app.series_cat = "all".into();
        let movie = app.library.movies[0].clone();
        let series = app.library.series[0].clone();
        app.library.movies = (1..=40)
            .map(|id| {
                let mut item = movie.clone();
                item.id = id;
                item.cover.clear();
                item
            })
            .collect();
        app.library.series = (1..=40)
            .map(|id| {
                let mut item = series.clone();
                item.id = id;
                item.cover.clear();
                item
            })
            .collect();
        let mut serial = 0;
        for layout in [
            InterfaceLayout::Classic,
            InterfaceLayout::Modern,
            InterfaceLayout::Cinema,
        ] {
            app.settings.interface_layout = layout;
            for (size, is_series) in [
                (vec2(1280.0, 720.0), false),
                (vec2(1280.0, 720.0), true),
                (vec2(1920.0, 1080.0), false),
                (vec2(1920.0, 1080.0), true),
            ] {
                for collapsed in [false, true] {
                    app.view = if is_series {
                        View::Series
                    } else {
                        View::Movies
                    };
                    app.nav_collapsed = collapsed;
                    serial += 1;
                    let ctx = egui::Context::default();
                    crate::fonts::install(&ctx);
                    crate::theme::apply(&ctx, true);
                    let screen = Rect::from_min_size(egui::Pos2::ZERO, size);
                    let frame = |app: &mut App, keys: &[RemoteKey]| {
                        let time = ctx.input(|i| i.time) + 0.4;
                        let _ = ctx.run(
                            egui::RawInput {
                                time: Some(time),
                                screen_rect: Some(screen),
                                ..Default::default()
                            },
                            |ctx| {
                                focus::begin(
                                    keys,
                                    serial + u64::from(app.catalog_detail().is_some()) * 100,
                                    false,
                                    false,
                                    true,
                                );
                                crate::ui::desktop::show(app, ctx);
                                focus::end();
                            },
                        );
                    };
                    frame(&mut app, &[]);
                    app.catalog_return_poster = Some((is_series, 2));
                    frame(&mut app, &[]);
                    let start = focus::focus_rect().unwrap();
                    for _ in 0..5 {
                        frame(&mut app, &[RemoteKey::Down]);
                        frame(&mut app, &[]);
                        let rect = focus::focus_rect().unwrap();
                        assert!(screen.contains_rect(rect), "{layout:?} {rect:?}");
                        assert!(
                            (rect.left() - start.left()).abs() < 1.0,
                            "{layout:?} {size:?} {collapsed} {start:?} {rect:?}"
                        );
                    }
                    let last = focus::focus_rect().unwrap();
                    frame(&mut app, &[RemoteKey::Ok]);
                    assert_eq!(
                        app.catalog_detail(),
                        Some((is_series, 22)),
                        "{layout:?} {size:?} {collapsed}"
                    );
                    frame(&mut app, &[]);
                    assert!(app.close_catalog_detail());
                    frame(&mut app, &[]);
                    frame(&mut app, &[]);
                    let restored = focus::focus_rect().unwrap();
                    assert!(
                        (restored.top() - last.top()).abs() < 1.0,
                        "{layout:?} {last:?} {restored:?}"
                    );
                    for _ in 0..5 {
                        frame(&mut app, &[RemoteKey::Up]);
                        frame(&mut app, &[]);
                    }
                    let top = focus::focus_rect().unwrap();
                    assert!(
                        (top.top() - start.top()).abs() < 1.0,
                        "{layout:?} {start:?} {top:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn poster_grid_fits_two_and_a_quarter_rows_and_restores_the_same_column() {
        for screen in [vec2(1280.0, 720.0), vec2(1920.0, 1080.0)] {
            for sidebar in [0.0, screen.x * 0.18] {
                let area = screen - vec2(sidebar + screen.x * 0.28, screen.y * 0.20);
                let grid = PosterGrid::measure(area, 7.0, true, 150.0, 210.0);
                assert_eq!(grid.cols, 4);
                assert!((4.0 * grid.card.x + 3.0 * PosterGrid::GAP - area.x).abs() < 0.01);
                assert!((2.0 * grid.stride + 0.25 * grid.card.y - area.y).abs() < 0.01);
                for count in [0usize, 1, 8, 9] {
                    let visible = (0..count)
                        .filter(|i| grid.reveal(*i, area.y, 0.0) == 0.0)
                        .count();
                    assert_eq!(visible, count.min(8));
                }
                let offset = grid.reveal(10, area.y, 0.0);
                assert_eq!(grid.reveal(6, area.y, offset), offset);
                assert!((2.0 * grid.stride + grid.card.y - offset - area.y).abs() < 0.01);
            }
        }
        assert_eq!(
            PosterGrid::measure(vec2(320.0, 700.0), 6.0, false, 128.0, 190.0).cols,
            2
        );
        assert_eq!(
            PosterGrid::measure(vec2(240.0, 400.0), 6.0, true, 128.0, 190.0).cols,
            1
        );
    }

    #[test]
    fn description_text_cannot_push_the_close_button_offscreen() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let mut app = App::new(runtime);
        app.settings.language = crate::types::AppLanguage::De;
        app.description_open = Some((
            "Ein langer Titel mit Informationen zur Staffel und zur Serie ".repeat(4),
            "Eine lange Beschreibung für die aktuelle Serie.\n\n".repeat(90),
        ));
        for size in [vec2(448.0, 288.0), vec2(768.0, 384.0), vec2(1408.0, 800.0)] {
            let ctx = egui::Context::default();
            crate::fonts::install(&ctx);
            let screen = Rect::from_min_size(egui::Pos2::ZERO, size);
            let mut closed = None;
            for frame in 0..5 {
                let output = ctx.run(
                    egui::RawInput {
                        screen_rect: Some(screen),
                        time: Some(f64::from(frame) * 0.1),
                        ..Default::default()
                    },
                    |ctx| description_dialog(&mut app, ctx),
                );
                closed = output.shapes.into_iter().find_map(|clipped| {
                    if let egui::Shape::Text(text) = clipped.shape {
                        if text.galley.text() == "Schließen" {
                            return Some((text.visual_bounding_rect(), clipped.clip_rect));
                        }
                    }
                    None
                });
            }
            let (bounds, clip) = closed.expect("description close button painted");
            assert!(
                screen.shrink(12.0).contains_rect(bounds),
                "{size:?}: {bounds:?}"
            );
            assert!(clip.contains_rect(bounds), "{size:?}: {bounds:?}, {clip:?}");
            assert!((bounds.center().x - screen.center().x).abs() <= 2.0);
        }
    }

    #[test]
    fn focused_season_button_fits_its_rail_even_with_taller_global_controls() {
        let ctx = egui::Context::default();
        let frame = ctx.run(egui::RawInput::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                ui.spacing_mut().interact_size.y = 62.0;
                ui.spacing_mut().button_padding.y = 12.0;
                let rect = Rect::from_min_size(ui.cursor().min + vec2(4.0, 4.0), vec2(90.0, 34.0));
                ui.set_clip_rect(rect.expand(4.0));
                ui.memory_mut(|memory| memory.request_focus(ui.id().with("season-button")));
                season_button(ui, rect, "Staffel 14", true, false);
            });
        });

        let buttons: Vec<_> = frame
            .shapes
            .iter()
            .filter_map(|clipped| {
                let egui::Shape::Rect(shape) = &clipped.shape else {
                    return None;
                };
                (clipped.clip_rect.height() == 42.0).then_some((clipped.clip_rect, shape))
            })
            .collect();
        assert_eq!(buttons.len(), 2, "one button surface and one focus outline");
        let (clip, surface) = buttons[0];
        let (_, ring) = buttons[1];
        assert_eq!(surface.rect.height(), 34.0);
        assert!(clip.contains_rect(surface.rect.expand(0.5)));
        assert!(surface.rounding.nw > 0.0 && surface.rounding.sw > 0.0);
        assert_eq!(ring.stroke.width, tokens::SEL_RING);
        assert_eq!(ring.rect.expand(ring.stroke.width * 0.5), surface.rect);
        assert_eq!(
            ring.rounding.sw + ring.stroke.width * 0.5,
            surface.rounding.sw
        );
    }
}
