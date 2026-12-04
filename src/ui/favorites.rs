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
    let favs = app.favorites.clone();
    let query = app.search_q.trim().to_lowercase();
    let matches = |name: &str| query.is_empty() || name.to_lowercase().contains(&query);

    // Collect favorites by type
    let chans: Vec<Channel> = app
        .library
        .channels
        .iter()
        .filter(|c| favs.contains(&format!("live:{}", c.id)) && matches(&c.name))
        .cloned()
        .collect();
    let movies: Vec<VodMovie> = app
        .library
        .movies
        .iter()
        .filter(|m| favs.contains(&format!("vod:{}", m.id)) && matches(&m.name))
        .cloned()
        .collect();
    let series: Vec<Series> = app
        .library
        .series
        .iter()
        .filter(|s| favs.contains(&format!("series:{}", s.id)) && matches(&s.name))
        .cloned()
        .collect();

    let active_empty = match app.favorite_section {
        0 => chans.is_empty(),
        1 => series.is_empty(),
        _ => movies.is_empty(),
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
            if app.favorite_section == 0 && !chans.is_empty() {
                section_title(ui, "Live-TV Kanäle", chans.len());
                render_channels(app, ui, &chans);
                ui.add_space(10.0);
            }
            if app.favorite_section == 2 && !movies.is_empty() {
                section_title(ui, "Filme", movies.len());
                render_movies(app, ui, &movies);
                ui.add_space(10.0);
            }
            if app.favorite_section == 1 && !series.is_empty() {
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
