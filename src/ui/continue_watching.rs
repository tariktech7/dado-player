use crate::app::{App, ContinueTab};
use crate::types::{PlayItem, PlayKind};
use crate::ui;
use egui::{RichText, Ui};

pub fn show(app: &mut App, ui: &mut Ui) {
    super::desktop::browse_column(ui, |ui| show_page(app, ui));
}

fn show_page(app: &mut App, ui: &mut Ui) {
    ui.add_space(4.0);
    ui.vertical_centered(|ui| {
        ui.heading(
            app.settings
                .language
                .text("Fortsetzen", "Continue watching"),
        );
    });
    ui.add_space(14.0);
    category_tabs(app, ui);
    ui.add_space(8.0);

    match app.continue_tab {
        ContinueTab::Live => live_tab(app, ui),
        ContinueTab::Movies => movies_tab(app, ui),
        ContinueTab::Series => series_tab(app, ui),
    }
}

pub fn resume_dialog(app: &mut App, ctx: &egui::Context) {
    let Some((_, item, pos)) = app.pending_resume.clone() else {
        ctx.data_mut(|data| data.remove::<bool>(egui::Id::new("resume-dialog-focused")));
        return;
    };
    ui::mobile::focus::begin_modal(0);
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let timestamp = format!("{:02}:{:02}:{:02}", pos / 3600, pos / 60 % 60, pos % 60);
    let number = app.episode_number(&item.progress_key);
    let next = app
        .next_episode(&item.progress_key)
        .and_then(|next| Some((app.episode_number(&next.progress_key)?, next)));
    let resume_text = match number {
        None => t("Fortsetzen", "Resume").to_owned(),
        Some((_, episode)) => {
            let duration = app.durations.get(&item.progress_key).copied();
            let left = duration.unwrap_or_default().saturating_sub(pos);
            if left > 0 {
                t(
                    "Folge {episode} noch {minutes} Minuten anschauen",
                    "Continue episode {episode}, {minutes} minutes left",
                )
                .replace("{minutes}", &left.div_ceil(60).to_string())
            } else {
                t(
                    "Folge {episode} weiter anschauen",
                    "Continue episode {episode}",
                )
                .to_owned()
            }
            .replace("{episode}", &episode.to_string())
        }
    };
    let next_text = next.as_ref().map(|((season, episode), _)| {
        if number.is_some_and(|(current, _)| current == *season) {
            t("Folge {episode} anschauen", "Watch episode {episode}").to_owned()
        } else {
            t(
                "Staffel {season} · Folge {episode} anschauen",
                "Watch season {season} · episode {episode}",
            )
            .replace("{season}", &season.to_string())
        }
        .replace("{episode}", &episode.to_string())
    });
    let ((resume, following, restart, cancel), outside) = ui::centered_dialog(
        ctx,
        egui::Id::new("continue-resume-dialog"),
        620.0,
        |ui, width, height| {
            let text_size = (width / 32.0).clamp(14.0, 20.0);
            let button_height = if cfg!(target_os = "android") {
                if height < 300.0 {
                    44.0
                } else {
                    46.0
                }
            } else if height < 300.0 {
                38.0
            } else {
                46.0
            };
            if height < 300.0 {
                ui.spacing_mut().item_spacing.y = 6.0;
            }
            ui.vertical_centered(|ui| {
                ui.label(
                    RichText::new(t("Wiedergabe fortsetzen?", "Resume playback?"))
                        .size(text_size * 1.35)
                        .strong(),
                );
                let title = ui::mobile::components::wrap(
                    ui,
                    &item.title,
                    egui::FontId::proportional(text_size),
                    ui.visuals().text_color(),
                    width,
                    2,
                );
                ui.label(title);
                ui.label(
                    RichText::new(format!(
                        "{} {timestamp}",
                        t("Zuletzt gesehen bei", "Last watched at")
                    ))
                    .size(text_size),
                );
            });
            ui.add_space(8.0);
            let beside = width >= 480.0;
            let columns = match (beside, &next_text) {
                (false, _) => 1.0,
                (true, Some(_)) => 2.0,
                (true, None) => 3.0,
            };
            let gap = ui.spacing().item_spacing.x;
            let size = [(width - gap * (columns - 1.0)) / columns, button_height];
            // A text that is too long would widen its button and break the grid.
            let longest = ui
                .painter()
                .layout_no_wrap(
                    resume_text.clone(),
                    egui::FontId::proportional(text_size),
                    egui::Color32::WHITE,
                )
                .size()
                .x;
            let room = size[0] - 2.0 * ui.spacing().button_padding.x - 4.0;
            let choice_size = text_size * (room / longest.max(1.0)).min(1.0);
            // The second row of the four choices.
            let others = |ui: &mut Ui| {
                let restart = ui.add_sized(
                    size,
                    egui::Button::new(
                        RichText::new(t("Von vorne anfangen", "Start from beginning"))
                            .size(choice_size),
                    ),
                );
                let dismiss = ui.add_sized(
                    size,
                    egui::Button::new(RichText::new(t("Abbrechen", "Cancel")).size(choice_size)),
                );
                (
                    ui::mobile::focus::clicked(ui, &restart),
                    ui::mobile::focus::clicked(ui, &dismiss),
                )
            };
            let first = |ui: &mut Ui| {
                let resume = ui.add_sized(
                    size,
                    egui::Button::new(
                        RichText::new(&resume_text)
                            .size(choice_size)
                            .color(crate::theme::primary(ui).1),
                    )
                    .fill(crate::theme::primary(ui).0),
                );
                let following = next_text.as_ref().map(|text| {
                    ui.add_sized(
                        size,
                        egui::Button::new(RichText::new(text).size(choice_size)),
                    )
                });
                let focus_id = egui::Id::new("resume-dialog-focused");
                if !ctx.data(|data| data.get_temp::<bool>(focus_id).unwrap_or(false)) {
                    ctx.data_mut(|data| data.insert_temp(focus_id, true));
                    ui::mobile::focus::request_id(resume.id);
                    resume.request_focus();
                }
                (
                    ui::mobile::focus::clicked(ui, &resume),
                    following.is_some_and(|button| ui::mobile::focus::clicked(ui, &button)),
                )
            };
            let ((resume, following), (restart, dismiss)) = if !beside {
                ui.vertical_centered(|ui| (first(ui), others(ui))).inner
            } else if next_text.is_some() {
                (ui.horizontal(first).inner, ui.horizontal(others).inner)
            } else {
                ui.horizontal(|ui| (first(ui), others(ui))).inner
            };
            (resume, following, restart, dismiss)
        },
    );
    let escape = ctx.input(|i| i.key_pressed(egui::Key::Escape));
    if resume {
        app.pending_resume = None;
        app.play(item);
    } else if let Some((_, next)) = next.filter(|_| following) {
        app.pending_resume = None;
        app.play(next);
    } else if restart {
        app.pending_resume = None;
        app.play_from_beginning(item);
    } else if cancel || outside || escape {
        app.pending_resume = None;
    }
}

fn play_or_ask(app: &mut App, item: PlayItem) {
    app.play_history_key(&item.progress_key);
}

fn empty(ui: &mut Ui, text: &str) {
    ui::mobile::components::empty_state(ui, ui::mobile::components::Icon::Play, text, "", None);
}

/// Recently watched channels, in the same row style as the Live list.
fn live_tab(app: &mut App, ui: &mut Ui) {
    let keys: Vec<(String, String)> = app
        .visible_history()
        .iter()
        .filter(|h| h.key.starts_with("live:"))
        .map(|h| (h.key.clone(), h.title.clone()))
        .collect();
    if keys.is_empty() {
        empty(ui, "Noch kein Sender gesehen.");
        return;
    }

    let mut play: Option<PlayItem> = None;
    let subtitle = app
        .settings
        .language
        .text("Live-TV · zuletzt gesehen", "Live TV · recently watched");
    egui::ScrollArea::vertical()
        .auto_shrink([false, false])
        .show(ui, |ui| {
            for (key, title) in keys {
                let id = key
                    .strip_prefix("live:")
                    .and_then(|id| id.parse::<u32>().ok());
                let channel = id
                    .and_then(|id| app.library.channels.iter().find(|c| c.id == id))
                    .cloned();
                let logo = channel.as_ref().map_or("", |c| c.logo.as_str());
                let hit = ui::browse_channel_row(
                    app,
                    ui,
                    (&title, subtitle),
                    (&format!("logo:{}", id.unwrap_or(0)), logo),
                    None,
                );
                if let Some(channel) = channel.filter(|_| hit) {
                    play = Some(PlayItem {
                        title: channel.name,
                        url: channel.stream_url,
                        kind: PlayKind::Live,
                        progress_key: key,
                    });
                }
            }
        });

    if let Some(item) = play {
        app.play(item);
    }
}

/// Movies as a poster grid – identical look to the "Filme" view.
fn movies_tab(app: &mut App, ui: &mut Ui) {
    let keys: Vec<(String, String)> = app
        .visible_history()
        .iter()
        .filter(|h| h.key.starts_with("vod:"))
        .map(|h| (h.key.clone(), h.title.clone()))
        .collect();
    if keys.is_empty() {
        empty(ui, "Noch keinen Film gesehen.");
        return;
    }

    let mut play: Option<PlayItem> = None;
    let scale = super::desktop::browse_scale(ui);
    egui::ScrollArea::vertical()
        .auto_shrink([false, false])
        .show(ui, |ui| {
            let (width, poster) = ui::browse_poster_size(ui);
            let gap = 12.0 * scale;
            let per_row = ((ui.available_width() + gap) / (width + gap))
                .floor()
                .max(1.0) as usize;
            ui.spacing_mut().item_spacing.x = gap;
            for chunk in keys.chunks(per_row) {
                ui.horizontal_top(|ui| {
                    for (key, title) in chunk {
                        let id: Option<u32> = key.strip_prefix("vod:").and_then(|s| s.parse().ok());
                        let movie = id
                            .and_then(|id| app.library.movies.iter().find(|m| m.id == id).cloned());
                        let cover = movie.as_ref().map(|m| m.cover.clone()).unwrap_or_default();
                        let at = app.progress.get(key).copied().unwrap_or(0);

                        ui.vertical(|ui| {
                            ui.set_width(width);
                            let resp = ui::poster_badge(
                                app,
                                ui,
                                &format!("cover:{}", id.unwrap_or(0)),
                                &cover,
                                poster,
                                false,
                                None,
                            );
                            super::desktop::remember_favorite_target(&resp, key);
                            if crate::ui::mobile::focus::clicked(ui, &resp) {
                                if let Some(m) = &movie {
                                    play = Some(PlayItem {
                                        title: m.name.clone(),
                                        url: m.stream_url.clone(),
                                        kind: PlayKind::Vod,
                                        progress_key: key.clone(),
                                    });
                                }
                            }
                            ui.add_space(4.0);
                            ui::one_line(ui, title, 15.0 * scale, false);
                            if at > 0 {
                                ui.add(egui::Label::new(
                                    RichText::new(format!(
                                        "Weiter bei {}",
                                        ui::fmt_time(at as f64)
                                    ))
                                    .size(13.0 * scale)
                                    .color(crate::theme::accent_text(ui)),
                                ));
                            }
                        });
                    }
                });
                ui.add_space(10.0);
            }
        });

    if let Some(item) = play {
        play_or_ask(app, item);
    }
}

/// Series as a poster grid; a click continues the last watched episode.
fn series_tab(app: &mut App, ui: &mut Ui) {
    let query = app.search_q.trim().to_lowercase();
    let entries: Vec<(String, String, String)> =
        crate::types::resume_history(app.visible_history())
            .filter(|h| h.key.starts_with("ep:"))
            .filter(|h| query.is_empty() || h.title.to_lowercase().contains(&query))
            .map(|h| (h.key.clone(), h.title.clone(), h.sub.clone()))
            .collect();
    if entries.is_empty() {
        empty(ui, "Noch keine Serie gesehen.");
        return;
    }

    let mut play: Option<PlayItem> = None;
    let mut history_key: Option<String> = None;
    let scale = super::desktop::browse_scale(ui);

    egui::ScrollArea::vertical()
        .auto_shrink([false, false])
        .show(ui, |ui| {
            let (width, poster) = ui::browse_poster_size(ui);
            let gap = 12.0 * scale;
            let per_row = ((ui.available_width() + gap) / (width + gap))
                .floor()
                .max(1.0) as usize;
            ui.spacing_mut().item_spacing.x = gap;
            for chunk in entries.chunks(per_row) {
                ui.horizontal_top(|ui| {
                    for (key, title, sub) in chunk {
                        let parts: Vec<&str> =
                            key.strip_prefix("ep:").unwrap_or("").split(':').collect();
                        let sid = parts.first().and_then(|s| s.parse::<u32>().ok());
                        let eid = parts.get(1).and_then(|s| s.parse::<u32>().ok());
                        let series = sid.and_then(|sid| {
                            app.library.series.iter().find(|s| s.id == sid).cloned()
                        });
                        let cover = series.as_ref().map(|s| s.cover.clone()).unwrap_or_default();
                        let episode = sid.zip(eid).and_then(|(sid, eid)| {
                            app.series_episodes_for(sid)
                                .and_then(|v| v.iter().find(|e| e.id == eid).cloned())
                        });

                        ui.vertical(|ui| {
                            ui.set_width(width);
                            let resp = ui::poster_badge(
                                app,
                                ui,
                                &format!("cover:s{}", sid.unwrap_or(0)),
                                &cover,
                                poster,
                                false,
                                None,
                            );
                            if let Some(sid) = sid {
                                super::desktop::remember_favorite_target(
                                    &resp,
                                    &format!("series:{sid}"),
                                );
                            }
                            if crate::ui::mobile::focus::clicked(ui, &resp) {
                                match &episode {
                                    Some(e) => {
                                        play = Some(PlayItem {
                                            title: title.clone(),
                                            url: e.stream_url.clone(),
                                            kind: PlayKind::Episode,
                                            progress_key: key.clone(),
                                        });
                                    }
                                    None => history_key = Some(key.clone()),
                                }
                            }
                            ui.add_space(4.0);
                            ui::one_line(ui, title, 15.0 * scale, false);
                            ui.add(egui::Label::new(
                                RichText::new(sub)
                                    .size(13.0 * scale)
                                    .color(crate::theme::accent_text(ui)),
                            ));
                        });
                    }
                });
                ui.add_space(10.0);
            }
        });

    if let Some(item) = play {
        play_or_ask(app, item);
    } else if let Some(key) = history_key {
        app.play_history_key(&key);
    }
}

pub fn category_tabs(app: &mut App, ui: &mut Ui) {
    ui.horizontal_wrapped(|ui| {
        for (tab, label) in [
            (ContinueTab::Live, "Live-TV"),
            (ContinueTab::Series, "Serien"),
            (ContinueTab::Movies, "Filme"),
        ] {
            let r = super::browse_tab(ui, app.continue_tab == tab, label);
            crate::ui::mobile::focus::prefer_entry(r.id);
            let hit = if app.shared_remote_navigation() {
                crate::ui::mobile::focus::clicked(ui, &r)
            } else {
                r.clicked()
            };
            if hit {
                app.continue_tab = tab;
            }
        }
    });
}
