use crate::app::App;
use crate::theme;
use crate::types::{Channel, PlayItem, PlayKind, Series, VodMovie};
use crate::ui;
use egui::{RichText, Ui};

pub fn show(app: &mut App, ui: &mut Ui) {
    super::desktop::browse_column(ui, |ui| show_page(app, ui));
}

fn show_page(app: &mut App, ui: &mut Ui) {
    ui.add_space(4.0);
    ui.vertical_centered(|ui| {
        ui.heading(app.settings.language.text("Favoriten", "Favorites"));
    });
    ui.add_space(14.0);

    category_tabs(app, ui);
    let query = app.search_q.trim().to_lowercase();
    let cache_id = ui.id().with("favorites-filtered");
    type Sig = (u64, u64, usize, usize, usize, String);
    type Indices = std::sync::Arc<(Vec<usize>, Vec<usize>, Vec<usize>)>;
    let sig: Sig = (
        app.catalog_generation(),
        app.favorites_version,
        app.library.channels.len(),
        app.library.movies.len(),
        app.library.series.len(),
        query,
    );
    let indices = ui
        .data(|d| d.get_temp::<(Sig, Indices)>(cache_id))
        .filter(|(old, _)| *old == sig)
        .map(|(_, rows)| rows)
        .unwrap_or_else(|| {
            let q = sig.5.as_str();
            let chans = app
                .library
                .channels
                .iter()
                .enumerate()
                .filter(|(_, c)| {
                    app.is_favorite_id("live", c.id) && ui::contains_case_insensitive(&c.name, q)
                })
                .map(|(i, _)| i)
                .collect();
            let movies = app
                .library
                .movies
                .iter()
                .enumerate()
                .filter(|(_, m)| {
                    app.is_favorite_id("vod", m.id) && ui::contains_case_insensitive(&m.name, q)
                })
                .map(|(i, _)| i)
                .collect();
            let series = app
                .library
                .series
                .iter()
                .enumerate()
                .filter(|(_, s)| {
                    app.is_favorite_id("series", s.id) && ui::contains_case_insensitive(&s.name, q)
                })
                .map(|(i, _)| i)
                .collect();
            let rows = std::sync::Arc::new((chans, movies, series));
            ui.data_mut(|d| d.insert_temp(cache_id, (sig, rows.clone())));
            rows
        });
    let (chan_ids, movie_ids, series_ids) = indices.as_ref();

    let active_empty = match app.favorite_section {
        0 => chan_ids.is_empty(),
        1 => series_ids.is_empty(),
        _ => movie_ids.is_empty(),
    };
    if active_empty {
        if ui::mobile::components::empty_state(
            ui,
            ui::mobile::components::Icon::Star,
            "Noch keine Favoriten",
            "Markiere Sender, Filme und Serien mit dem Stern.",
            Some("Zu Live-TV"),
        ) {
            app.view = crate::app::View::Live;
        }
        return;
    }

    egui::ScrollArea::vertical()
        .auto_shrink([false, false])
        .show(ui, |ui| {
            if app.favorite_section == 0 && !chan_ids.is_empty() {
                let chans: Vec<Channel> = chan_ids
                    .iter()
                    .filter_map(|&i| app.library.channels.get(i).cloned())
                    .collect();
                section_title(ui, "Live-TV Kanäle", chans.len());
                render_channels(app, ui, &chans);
                ui.add_space(10.0);
            }
            if app.favorite_section == 2 && !movie_ids.is_empty() {
                let movies: Vec<VodMovie> = movie_ids
                    .iter()
                    .filter_map(|&i| app.library.movies.get(i).cloned())
                    .collect();
                section_title(ui, "Filme", movies.len());
                render_movies(app, ui, &movies);
                ui.add_space(10.0);
            }
            if app.favorite_section == 1 && !series_ids.is_empty() {
                let series: Vec<Series> = series_ids
                    .iter()
                    .filter_map(|&i| app.library.series.get(i).cloned())
                    .collect();
                section_title(ui, "Serien", series.len());
                render_series(app, ui, &series);
            }
        });
}

fn section_title(ui: &mut Ui, title: &str, count: usize) {
    let scale = super::desktop::browse_scale(ui);
    ui.horizontal(|ui| {
        ui.label(RichText::new(title).size(17.0 * scale).strong());
        ui.label(
            RichText::new(format!("({})", count))
                .size(14.0 * scale)
                .color(theme::muted(ui)),
        );
    });
    ui.add_space(4.0);
}

fn render_channels(app: &mut App, ui: &mut Ui, chans: &[Channel]) {
    let mut play: Option<PlayItem> = None;
    for channel in chans {
        let key = format!("live:{}", channel.id);
        let title = if channel.num > 0 {
            format!("{} · {}", channel.num, channel.name)
        } else {
            channel.name.clone()
        };
        let category = app
            .library
            .live_categories
            .iter()
            .find(|cat| cat.id == channel.category_id)
            .map_or("", |category| category.name.as_str())
            .to_owned();
        if ui::browse_channel_row(
            app,
            ui,
            (&title, &category),
            (&format!("logo:{}", channel.id), &channel.logo),
            Some(&key),
        ) {
            play = Some(PlayItem {
                title: channel.name.clone(),
                url: channel.stream_url.clone(),
                kind: PlayKind::Live,
                progress_key: key,
            });
        }
    }
    if let Some(item) = play {
        app.play_selected(item);
    }
}

fn render_movies(app: &mut App, ui: &mut Ui, movies: &[VodMovie]) {
    let mut play: Option<PlayItem> = None;
    let scale = super::desktop::browse_scale(ui);
    let (width, poster) = ui::browse_poster_size(ui);
    egui::ScrollArea::horizontal()
        .id_source("fav-movies")
        .auto_shrink([false, true])
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 12.0;
                for m in movies {
                    ui.vertical(|ui| {
                        ui.set_width(width);
                        let resp = ui::poster_badge(
                            app,
                            ui,
                            &format!("cover:{}", m.id),
                            &m.cover,
                            poster,
                            false,
                            crate::ui::vod::rating_badge_for_home(&m.rating).as_deref(),
                        );
                        super::desktop::remember_favorite_target(&resp, &format!("vod:{}", m.id));
                        if crate::ui::mobile::focus::clicked(ui, &resp) {
                            play = Some(PlayItem {
                                title: m.name.clone(),
                                url: m.stream_url.clone(),
                                kind: PlayKind::Vod,
                                progress_key: format!("vod:{}", m.id),
                            });
                        }
                        ui.add_space(3.0);
                        ui::one_line(ui, &m.name, 15.0 * scale, true);
                        ui.horizontal(|ui| {
                            ui::fav_button(app, ui, &format!("vod:{}", m.id));
                        });
                    });
                }
            });
        });
    if let Some(item) = play {
        app.play_selected(item);
    }
}

fn render_series(app: &mut App, ui: &mut Ui, series: &[Series]) {
    let mut open: Option<u32> = None;
    let scale = super::desktop::browse_scale(ui);
    let (width, poster) = ui::browse_poster_size(ui);
    egui::ScrollArea::horizontal()
        .id_source("fav-series")
        .auto_shrink([false, true])
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 12.0;
                for s in series {
                    ui.vertical(|ui| {
                        ui.set_width(width);
                        let selected = app.selected_series == Some(s.id);
                        let resp = ui::poster_badge(
                            app,
                            ui,
                            &format!("cover:{}", s.id),
                            &s.cover,
                            poster,
                            selected,
                            None,
                        );
                        super::desktop::remember_favorite_target(
                            &resp,
                            &format!("series:{}", s.id),
                        );
                        if crate::ui::mobile::focus::clicked(ui, &resp) {
                            open = Some(s.id);
                        }
                        ui.add_space(3.0);
                        ui::one_line(ui, &s.name, 15.0 * scale, selected);
                        ui.horizontal(|ui| {
                            ui::fav_button(app, ui, &format!("series:{}", s.id));
                        });
                    });
                }
            });
        });
    if let Some(id) = open {
        app.open_series(id);
    }
}

pub fn category_tabs(app: &mut App, ui: &mut Ui) {
    ui.horizontal_wrapped(|ui| {
        for (i, label) in ["Live-TV", "Serien", "Filme"].iter().enumerate() {
            let r = super::browse_tab(ui, app.favorite_section == i, label);
            crate::ui::mobile::focus::prefer_entry(r.id);
            let clicked = if app.shared_remote_navigation() {
                crate::ui::mobile::focus::clicked(ui, &r)
            } else {
                r.clicked()
            };
            if clicked {
                app.favorite_section = i;
            }
        }
    });
    ui.add_space(10.0);
}
