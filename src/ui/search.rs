use crate::app::App;
use crate::theme;
use crate::types::{Channel, PlayItem, PlayKind, Series, VodMovie};
use crate::ui;
use egui::{vec2, Align, Layout, RichText, Sense, Ui, Vec2};

pub fn show(app: &mut App, ui: &mut Ui) {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    ui.add_space(4.0);
    if !super::desktop::active(ui.ctx()) {
        ui.horizontal(|ui| {
            ui.add(super::text_field(
                &mut app.search_q,
                "Kanal, Film oder Serie suchen…",
                None,
                |edit| edit.desired_width(380.0),
            ));
            if !app.search_q.is_empty() {
                let clear = ui.add(egui::Button::new("×").min_size(Vec2::splat(
                    if cfg!(target_os = "android") {
                        44.0
                    } else {
                        0.0
                    },
                )));
                let hit = if app.shared_remote_navigation() {
                    super::mobile::focus::clicked(ui, &clear)
                } else {
                    clear.clicked()
                };
                if hit {
                    app.search_q.clear();
                }
            }
        });
    }
    ui.add_space(6.0);

    let q = app.search_q.trim().to_lowercase();
    if q.chars().count() < 2 {
        ui::mobile::components::empty_state(
            ui,
            ui::mobile::components::Icon::Search,
            t("Wonach suchst du?", "What are you looking for?"),
            t(
                "Mindestens zwei Zeichen eingeben.",
                "Enter at least two characters.",
            ),
            None,
        );
        return;
    }

    let mut play = None;
    let mut open_series = None;
    let scale = super::desktop::browse_scale(ui);
    super::desktop::browse_column(ui, |ui| {
        egui::ScrollArea::vertical()
            .auto_shrink([false, false])
            .show(ui, |ui| {
                type Sig = (u64, usize, usize, usize, String);
                type Cached = std::sync::Arc<(Vec<usize>, Vec<usize>, Vec<usize>)>;
                let cache_id = ui.id().with("search-results");
                let sig: Sig = (
                    app.catalog_generation(),
                    app.library.channels.len(),
                    app.library.movies.len(),
                    app.library.series.len(),
                    q,
                );
                let cached = ui
                    .data(|d| d.get_temp::<(Sig, Cached)>(cache_id))
                    .filter(|(old, _)| *old == sig)
                    .map(|(_, rows)| rows)
                    .unwrap_or_else(|| {
                        let needle = sig.4.as_str();
                        let chans = app
                            .library
                            .channels
                            .iter()
                            .enumerate()
                            .filter(|(_, item)| ui::contains_case_insensitive(&item.name, needle))
                            .take(60)
                            .map(|(i, _)| i)
                            .collect();
                        let movies = app
                            .library
                            .movies
                            .iter()
                            .enumerate()
                            .filter(|(_, item)| ui::contains_case_insensitive(&item.name, needle))
                            .take(60)
                            .map(|(i, _)| i)
                            .collect();
                        let series = app
                            .library
                            .series
                            .iter()
                            .enumerate()
                            .filter(|(_, item)| ui::contains_case_insensitive(&item.name, needle))
                            .take(60)
                            .map(|(i, _)| i)
                            .collect();
                        let rows = std::sync::Arc::new((chans, movies, series));
                        ui.data_mut(|d| d.insert_temp(cache_id, (sig, rows.clone())));
                        rows
                    });
                let chans: Vec<Channel> = cached
                    .0
                    .iter()
                    .filter_map(|&i| app.library.channels.get(i).cloned())
                    .collect();
                let movies: Vec<VodMovie> = cached
                    .1
                    .iter()
                    .filter_map(|&i| app.library.movies.get(i).cloned())
                    .collect();
                let series: Vec<Series> = cached
                    .2
                    .iter()
                    .filter_map(|&i| app.library.series.get(i).cloned())
                    .collect();

                if chans.is_empty() && movies.is_empty() && series.is_empty() {
                    ui::mobile::components::empty_state(
                        ui,
                        ui::mobile::components::Icon::Search,
                        t("Keine passenden Titel", "No matching titles"),
                        t(
                            "Versuche einen anderen Suchbegriff.",
                            "Try a different search term.",
                        ),
                        None,
                    );
                    return;
                }

                ui.vertical_centered(|ui| {
                    ui.heading(t("Suchergebnisse", "Search results"));
                });
                ui.add_space(16.0 * scale);
                ui.spacing_mut().item_spacing.y = 7.0 * scale;

                if !chans.is_empty() {
                    section(ui, t("Kanäle", "Channels"), chans.len(), scale);
                    for channel in chans {
                        let key = format!("live:{}", channel.id);
                        if result_row(
                            app,
                            ui,
                            &key,
                            &channel.name,
                            (&format!("logo:{}", channel.id), &channel.logo),
                            "▶",
                            scale,
                        ) {
                            play = Some(PlayItem {
                                progress_key: key,
                                title: channel.name,
                                url: channel.stream_url,
                                kind: PlayKind::Live,
                            });
                        }
                    }
                }
                if !movies.is_empty() {
                    section(ui, t("Filme", "Movies"), movies.len(), scale);
                    for movie in movies {
                        let key = format!("vod:{}", movie.id);
                        if result_row(
                            app,
                            ui,
                            &key,
                            &movie.name,
                            (&format!("cover:{}", movie.id), &movie.cover),
                            "▶",
                            scale,
                        ) {
                            play = Some(PlayItem {
                                progress_key: key,
                                title: movie.name,
                                url: movie.stream_url,
                                kind: PlayKind::Vod,
                            });
                        }
                    }
                }
                if !series.is_empty() {
                    section(ui, t("Serien", "Series"), series.len(), scale);
                    for show in series {
                        let key = format!("series:{}", show.id);
                        if result_row(
                            app,
                            ui,
                            &key,
                            &show.name,
                            (&format!("cover:{}", show.id), &show.cover),
                            "›",
                            scale,
                        ) {
                            open_series = Some(show.id);
                        }
                    }
                }
            });
    });

    if let Some(item) = play {
        app.play_selected(item);
    }
    if let Some(id) = open_series {
        app.open_series(id);
    }
}

fn section(ui: &mut Ui, title: &str, count: usize, scale: f32) {
    ui.add_space(8.0 * scale);
    ui.label(
        RichText::new(format!("{title} ({count})"))
            .size(15.0 * scale)
            .strong()
            .color(theme::accent(ui)),
    );
}

#[allow(clippy::too_many_arguments)]
fn result_row(
    app: &mut App,
    ui: &mut Ui,
    key: &str,
    title: &str,
    artwork: (&str, &str),
    action: &str,
    scale: f32,
) -> bool {
    let row_h = (60.0 * scale).max(if cfg!(target_os = "android") {
        44.0
    } else {
        0.0
    });
    let (rect, response) =
        ui.allocate_exact_size(vec2(ui.available_width(), row_h), Sense::click());
    super::desktop::remember_favorite_target(&response, key);
    response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, title));
    let rounding = ui.visuals().widgets.inactive.rounding;
    let visuals = ui.style().interact(&response);
    ui.painter()
        .rect(rect, rounding, visuals.weak_bg_fill, visuals.bg_stroke);
    if response.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }

    let inset = 12.0 * scale;
    let icon_size = 34.0 * scale;
    let action_rect = egui::Rect::from_center_size(
        rect.right_center() - vec2(inset + icon_size * 0.5, 0.0),
        Vec2::splat(icon_size),
    );
    ui.painter()
        .rect_filled(action_rect, rounding, theme::selection_surface(ui));
    ui.painter().text(
        action_rect.center(),
        egui::Align2::CENTER_CENTER,
        action,
        egui::FontId::proportional(17.0 * scale),
        theme::accent(ui),
    );

    let content = egui::Rect::from_min_max(
        rect.min + vec2(inset, 0.0),
        egui::pos2(
            (action_rect.left() - inset).max(rect.left() + inset),
            rect.bottom(),
        ),
    );
    let mut row = ui.child_ui(content, Layout::left_to_right(Align::Center));
    row.set_clip_rect(content.intersect(ui.clip_rect()));
    ui::image_or_placeholder(
        app,
        &mut row,
        artwork.0,
        artwork.1,
        Vec2::splat(38.0 * scale),
    );
    row.add_space(inset);
    ui::one_line(&mut row, title, 17.0 * scale, true);

    if app.shared_remote_navigation() {
        super::mobile::focus::clicked_with_rounding(ui, &response, rounding)
    } else {
        response.clicked()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::RemoteKey;

    #[test]
    fn result_row_remembers_favorite_target_when_focused() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let mut app = App::new(runtime);
        app.tv = true;
        let ctx = egui::Context::default();
        crate::fonts::install(&ctx);
        let screen = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(800.0, 200.0));
        let mut run = |keys: &[RemoteKey]| {
            super::super::mobile::focus::begin(keys, 6001, false, false, true);
            let _ = ctx.run(
                egui::RawInput {
                    screen_rect: Some(screen),
                    ..Default::default()
                },
                |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        let _ = result_row(&mut app, ui, "vod:42", "Film", ("k", ""), "▶", 1.0);
                    });
                },
            );
            super::super::mobile::focus::end();
        };
        run(&[]);
        run(&[RemoteKey::Down]);
        let target = ctx
            .data(|d| d.get_temp::<(egui::Id, String)>(egui::Id::new("desktop-favorite-target")));
        assert_eq!(target.map(|(_, k)| k), Some("vod:42".to_owned()));
    }
}
