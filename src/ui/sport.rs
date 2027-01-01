use super::mobile::{components, focus, tokens};
use crate::{
    app::{App, View},
    sport::{self, Event, Guide, PlannedKind, Section, Sport, Team},
    store,
    types::{AppLanguage, InterfaceLayout, ProfileKind},
};
use chrono::{Local, TimeZone};
use egui::{vec2, Id, RichText, Ui};

#[derive(Default)]
pub(crate) struct Page {
    pub guide: Guide,
    tab: Option<Sport>,
    query: String,
    teams: Vec<Team>,
    /// None shows every league.
    leagues: Option<Vec<String>>,
    /// The choice being edited while the filter is open.
    draft: Option<Vec<String>>,
    opened: Option<Event>,
    /// The card it was opened from.
    opened_from: Option<Id>,
    all: Option<Section>,
    listing: Listing,
    restore: Option<Id>,
    anchor: Option<(Id, f32)>,
    first: bool,
    failed: bool,
}
impl Page {
    /// Take over teams and leagues from a paired device. False when they could not be saved.
    pub(crate) fn receive(&mut self, pid: &str, entries: Vec<crate::device_sync::Entry>) -> bool {
        let (mut teams, mut leagues) = (store::sport_teams(pid), store::sport_leagues(pid));
        for entry in entries {
            if entry.key == "leagues" {
                leagues = serde_json::from_value(entry.value).ok();
            } else if let Some(id) = entry.key.strip_prefix("team:") {
                teams.retain(|team| team.id != id);
                if let Some(name) = entry.value["name"].as_str() {
                    teams.push(Team {
                        id: id.into(),
                        name: name.into(),
                        sport: serde_json::from_value(entry.value["sport"].clone()).ok(),
                        variant: entry.value["variant"].as_str().unwrap_or_default().into(),
                    });
                }
            }
        }
        let saved = store::save_sport_teams(pid, &teams).is_ok()
            && store::save_sport_leagues(pid, &leagues).is_ok();
        if saved {
            (self.teams, self.leagues, self.listing.key) = (teams, leagues, None);
        }
        saved
    }
}
impl App {
    pub(crate) fn league_filter_open(&self) -> bool {
        self.view == View::Sport && self.sport.draft.is_some()
    }
    pub(crate) fn close_league_filter(&mut self) -> bool {
        self.sport.draft.take().is_some() && self.view == View::Sport
    }
    pub(crate) fn close_sport_match(&mut self) -> bool {
        if self.view != View::Sport {
            return false;
        }
        self.sport.restore = self.sport.opened_from.take();
        self.sport.opened.take().is_some()
    }
}
fn name(l: AppLanguage, s: Option<Sport>) -> &'static str {
    match s {
        Some(Sport::Football) => l.text("Fußball", "Football"),
        Some(Sport::Basketball) => l.text("Basketball", "Basketball"),
        Some(Sport::Mma) => "MMA / UFC",
        None => l.text("Meine Teams", "My teams"),
    }
}
fn variant(l: AppLanguage, s: &str) -> String {
    s.split('-')
        .map(|v| match v {
            "women" => l.text("Frauen", "Women").into(),
            "youth" => l.text("Jugend", "Youth").into(),
            _ => v.to_uppercase(),
        })
        .collect::<Vec<_>>()
        .join(" · ")
}
#[derive(Default)]
struct Listing {
    key: Option<Id>,
    positions: std::collections::HashMap<Id, (Section, usize)>,
    found: Vec<usize>,
    groups: Vec<(Section, Vec<usize>, usize)>,
    /// The next kick-off, when a match moves on.
    next: i64,
}
#[allow(clippy::too_many_arguments)]
fn listing(
    g: &sport::Schedule,
    l: AppLanguage,
    tab: Option<Sport>,
    query: &str,
    teams: &[Team],
    leagues: Option<&[String]>,
    expanded: Option<Section>,
    now: i64,
) -> Listing {
    let found = if query.is_empty() {
        Vec::new()
    } else {
        g.teams
            .iter()
            .enumerate()
            .filter(|(_, t)| {
                sport::matches(&t.name, query) || sport::matches(sport::side_name(t, l), query)
            })
            .take(12)
            .map(|(i, _)| i)
            .collect()
    };
    let today = Local
        .timestamp_opt(now, 0)
        .single()
        .unwrap_or_default()
        .date_naive();
    let mut positions = std::collections::HashMap::new();
    let groups = sport::sections(&g.games, now, |e| {
        let text = || {
            let mut s = format!("{} {}", e.title, e.competition);
            for team in &e.teams {
                s.push(' ');
                s.push_str(&team.name);
                s.push(' ');
                s.push_str(sport::side_name(team, l));
            }
            s
        };
        if !query.is_empty() {
            sport::matches(&text(), query)
        } else if tab.is_none() {
            teams.iter().any(|a| {
                if a.sport.is_none() {
                    sport::matches(&text(), &a.name)
                } else {
                    e.teams.iter().any(|b| sport::same_side(&a.id, &b.id))
                }
            })
        } else {
            e.sport == tab
                && match leagues.filter(|_| tab == Some(Sport::Football)) {
                    Some(chosen) => e.in_chosen(now) && chosen.iter().any(|id| id == e.league_id),
                    None => e.in_tab(now),
                }
        }
    })
    .into_iter()
    .map(|(section, mut ids)| {
        let total = ids.len();
        if expanded != Some(section) {
            sport::foremost(&g.games, &mut ids, section.limit(today));
        }
        for (position, &i) in ids.iter().enumerate() {
            positions.insert(game_id(section, today, &g.games[i].id), (section, position));
        }
        (section, ids, total)
    })
    .collect();
    let coming = g.games.iter().map(Event::time).filter(|&at| at > now);
    Listing {
        key: None,
        next: coming.min().unwrap_or(i64::MAX),
        positions,
        found,
        groups,
    }
}
fn channel_label(g: &sport::Schedule, e: &Event, l: AppLanguage) -> String {
    let name = |id: &u32| g.names.get(id).map_or("", String::as_str);
    if let Some(first) = e.broadcasts.first() {
        let mut label = name(&first.channel).to_owned();
        if e.broadcasts.len() > 1 {
            label.push_str(" · ");
            label.push_str(
                &l.text("{count} Sender", "{count} channels")
                    .replace("{count}", &e.broadcasts.len().to_string()),
            );
        }
        label
    } else if let Some(first) = e.likely.first() {
        l.text("Vielleicht: {name}", "Maybe: {name}")
            .replace("{name}", name(first))
    } else {
        l.text("Kein Sender gefunden", "No channel found").into()
    }
}

/// Today repeats what is on now or starts soon, so its cards carry names of their own.
fn game_id(section: Section, today: chrono::NaiveDate, game: &str) -> Id {
    if section == Section::Day(today) {
        Id::new(("game-today", game))
    } else {
        Id::new(("game", game))
    }
}
fn countdown(l: AppLanguage, left: i64) -> String {
    let (hours, minutes, seconds) = (left / 3600, left / 60 % 60, left % 60);
    if hours > 0 {
        l.text(
            "Noch {hours} Std. {minutes} Min.",
            "{hours} h {minutes} min left",
        )
    } else {
        l.text(
            "Noch {minutes} Min. {seconds} Sek.",
            "{minutes} min {seconds} s left",
        )
    }
    .replace("{hours}", &hours.to_string())
    .replace("{minutes}", &minutes.to_string())
    .replace("{seconds}", &seconds.to_string())
}

fn heading(l: AppLanguage, section: Section, today: chrono::NaiveDate) -> String {
    match section {
        Section::Now => l.text("Jetzt", "Now"),
        Section::Soon => l.text("Demnächst", "Starting soon"),
        Section::Later => l.text("Später", "Later"),
        Section::Open => l.text("Termin noch offen", "Date not set yet"),
        Section::Repeats => l.text("Wiederholungen", "Repeats"),
        Section::Day(date) => {
            let title = super::classic::calendar_date(l, date, true);
            let near = match (date - today).num_days() {
                0 => l.text("Heute", "Today"),
                1 => l.text("Morgen", "Tomorrow"),
                2 => l.text("Übermorgen", "Day after tomorrow"),
                _ => return title,
            };
            return format!("{near} · {title}");
        }
    }
    .into()
}
fn day(l: AppLanguage, time: i64) -> String {
    let Some(date) = Local.timestamp_opt(time, 0).single() else {
        return String::new();
    };
    match (date.date_naive() - Local::now().date_naive()).num_days() {
        0 => l.text("Heute", "Today").into(),
        1 => format!(
            "{}, {}",
            l.text("Morgen", "Tomorrow"),
            super::classic::calendar_date(l, date.date_naive(), false)
        ),
        _ => super::classic::calendar_date(l, date.date_naive(), true),
    }
}
fn card(
    ui: &mut Ui,
    id: Id,
    w: f32,
    lines: &[(&str, bool)],
    target: &mut Option<Id>,
    anchor: &mut Option<(Id, f32)>,
) -> bool {
    let scale = (ui.ctx().screen_rect().width() / 1280.).clamp(0.85, 1.35);
    let h = (lines.len() as f32 * 22. + 22.) * scale;
    let (rect, _) = ui.allocate_exact_size(vec2(w, h.max(48.)), egui::Sense::hover());
    card_at(ui, id, rect, lines, target, anchor)
}
fn card_at(
    ui: &mut Ui,
    id: Id,
    rect: egui::Rect,
    lines: &[(&str, bool)],
    target: &mut Option<Id>,
    anchor: &mut Option<(Id, f32)>,
) -> bool {
    let r = ui.interact(rect, id, egui::Sense::click());
    if target.as_ref() == Some(&id) {
        focus::request_id(id);
        *target = None;
    }
    if ui.is_rect_visible(rect) {
        let w = rect.width();
        let scale = (ui.ctx().screen_rect().width() / 1280.).clamp(0.85, 1.35);
        let bg = if r.hovered() || focus::focused_id() == Some(id) {
            crate::theme::selection_surface(ui)
        } else {
            ui.visuals().widgets.inactive.weak_bg_fill
        };
        ui.painter().rect_filled(rect, 10., bg);
        for (i, (line, strong)) in lines.iter().enumerate() {
            let font = if *strong {
                tokens::bold(18. * scale)
            } else {
                tokens::medium(14. * scale)
            };
            let color = if *strong {
                ui.visuals().strong_text_color()
            } else if i == 0 {
                crate::theme::accent(ui)
            } else {
                ui.visuals().text_color()
            };
            components::draw_line(
                ui,
                rect.min + vec2(12., (22. + 22. * i as f32) * scale),
                line,
                font,
                color,
                w - 24.,
            );
        }
    }
    let click = focus::clicked_with_rounding(ui, &r, 10.);
    if focus::focused_id() == Some(id) || click {
        *anchor = Some((id, rect.top()));
    }
    click
}
fn all_leagues() -> Vec<String> {
    sport::LEAGUE_LIST.iter().map(|l| l.0.into()).collect()
}
fn league_row(ui: &mut Ui, id: &str, name: &str, detail: &str, on: bool) -> bool {
    let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 44.), egui::Sense::hover());
    let r = ui.interact(rect, Id::new(("league", id)), egui::Sense::click());
    r.widget_info(|| egui::WidgetInfo::selected(egui::WidgetType::Checkbox, on, name));
    if ui.is_rect_visible(rect) {
        let fill = if r.hovered() || focus::focused_id() == Some(r.id) {
            crate::theme::selection_surface(ui)
        } else {
            ui.visuals().widgets.inactive.weak_bg_fill
        };
        ui.painter().rect_filled(rect, 10., fill);
        let tick = egui::Rect::from_center_size(
            egui::pos2(rect.left() + 24., rect.center().y),
            vec2(20., 20.),
        );
        if on {
            ui.painter().rect_filled(tick, 5., crate::theme::accent(ui));
            let line = [vec2(-5., 0.), vec2(-1.5, 4.), vec2(5.5, -4.5)].map(|v| tick.center() + v);
            ui.painter().add(egui::Shape::line(
                line.into(),
                egui::Stroke::new(2.5_f32, ui.visuals().window_fill),
            ));
        } else {
            let stroke = egui::Stroke::new(1.5_f32, ui.visuals().weak_text_color());
            ui.painter().rect_stroke(tick, 5., stroke);
        }
        let side = if detail.is_empty() {
            0.
        } else {
            (rect.width() * 0.36).min(170.)
        };
        let left = egui::pos2(rect.left() + 46., rect.center().y);
        let color = ui.visuals().strong_text_color();
        let width = rect.width() - 58. - side;
        components::draw_line(ui, left, name, tokens::bold(16.), color, width);
        if side > 0. {
            let at = egui::pos2(rect.right() - side, rect.center().y);
            let color = ui.visuals().text_color();
            components::draw_line(ui, at, detail, tokens::medium(14.), color, side - 10.);
        }
    }
    focus::clicked_with_rounding(ui, &r, 10.)
}
/// The choice of leagues. Right always leads to saving, without scrolling to the end.
pub(crate) fn league_dialog(app: &mut App, ctx: &egui::Context) {
    if !app.league_filter_open() {
        return;
    }
    let Some(mut draft) = app.sport.draft.take() else {
        return;
    };
    focus::begin_modal(0);
    let l = app.settings.language;
    let t = |de, en| l.text(de, en);
    let total = sport::LEAGUE_LIST.len();
    let (mut save, mut cancel) = (false, false);
    let (_, outside) =
        super::centered_dialog(ctx, Id::new("league-dialog"), 780., |ui, width, height| {
            ui.heading(t("Ligen auswählen", "Choose leagues"));
            let narrow = width < 560.;
            let list_width = if narrow { width } else { width - 232. };
            let list_height = (height - if narrow { 210. } else { 130. }).clamp(96., 560.);
            let list = |ui: &mut Ui, draft: &mut Vec<String>| {
                if !narrow {
                    focus::set_zone(1);
                }
                egui::ScrollArea::vertical()
                    .id_source("league-list")
                    .animated(false)
                    .max_height(list_height)
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        ui.spacing_mut().item_spacing.y = 6.;
                        ui.set_width(list_width - 14.);
                        let text = if draft.is_empty() {
                            t("Alle auswählen", "Select all")
                        } else {
                            t("Alle abwählen", "Deselect all")
                        };
                        let all = ui.add_sized(
                            [ui.available_width(), 44.],
                            egui::Button::new(RichText::new(text).strong()).rounding(10.),
                        );
                        if focus::clicked(ui, &all) {
                            *draft = if draft.is_empty() {
                                all_leagues()
                            } else {
                                Vec::new()
                            };
                        }
                        for &(id, name, nation) in sport::LEAGUE_LIST {
                            let (name, detail) = match id {
                                "national" => (
                                    t(
                                        "Länderspiele, WM und EM",
                                        "National teams, World Cup and Euro",
                                    ),
                                    "",
                                ),
                                "other" => (
                                    t("Weitere Wettbewerbe", "Other competitions"),
                                    t("auch Frauen und Jugend", "women and youth too"),
                                ),
                                _ => (name, sport::nation_name(nation, l).unwrap_or_default()),
                            };
                            let on = draft.iter().any(|v| v == id);
                            if league_row(ui, id, name, detail, on) {
                                if on {
                                    draft.retain(|v| v != id);
                                } else {
                                    draft.push(id.into());
                                }
                            }
                        }
                    });
            };
            let mut actions = |ui: &mut Ui, count: usize, width: f32| {
                if !narrow {
                    focus::set_zone(2);
                }
                let button = RichText::new(t("Speichern", "Save")).strong();
                let r = ui.add_sized(
                    [width, 46.],
                    egui::Button::new(button).selected(true).rounding(10.),
                );
                focus::set_zone_entry(r.id);
                save = focus::clicked(ui, &r);
                let r = ui.add_sized(
                    [width, 46.],
                    egui::Button::new(t("Abbrechen", "Cancel")).rounding(10.),
                );
                cancel = focus::clicked(ui, &r);
                ui.label(
                    t(
                        "{count} von {total} ausgewählt",
                        "{count} of {total} selected",
                    )
                    .replace("{count}", &count.to_string())
                    .replace("{total}", &total.to_string()),
                );
            };
            if narrow {
                list(ui, &mut draft);
                actions(ui, draft.len(), width);
            } else {
                ui.horizontal_top(|ui| {
                    ui.vertical(|ui| {
                        ui.set_width(list_width);
                        list(ui, &mut draft);
                    });
                    ui.vertical(|ui| {
                        ui.set_width(216.);
                        actions(ui, draft.len(), 216.);
                        if app.shared_remote_navigation() {
                            ui.label(t(
                                "Mit der rechten Pfeiltaste kommst du jederzeit zu „Speichern“.",
                                "The right arrow key always takes you to “Save”.",
                            ));
                        }
                    });
                });
            }
        });
    if save {
        let chosen: Vec<_> = all_leagues()
            .into_iter()
            .filter(|id| draft.contains(id))
            .collect();
        let chosen = (chosen.len() < total).then_some(chosen);
        let Some(profile) = app.active_profile.as_ref() else {
            return;
        };
        app.sport.failed = store::save_sport_leagues(&profile.data_id(), &chosen).is_err();
        if !app.sport.failed {
            app.sport.leagues = chosen;
            app.device_sync.favorites_changed(Some(ctx));
            app.sport.tab = Some(Sport::Football);
            app.sport.query.clear();
            app.sport.all = None;
            app.sport.listing.key = None;
        }
    } else if !cancel && !outside && !ctx.input(|i| i.key_pressed(egui::Key::Escape)) {
        app.sport.draft = Some(draft);
    }
    ctx.request_repaint();
}
pub(crate) fn show(app: &mut App, ui: &mut Ui) {
    let Some(profile) = app.active_profile.as_ref() else {
        return;
    };
    let pid = profile.data_id().into_owned();
    let m3u = profile.kind == ProfileKind::M3u;
    let mut p = std::mem::take(&mut app.sport);
    let generation = app.catalog_generation();
    let policy = &app.parental.policy;
    if p.guide.session != Some(generation)
        || (policy.enabled() && p.guide.locks != policy.blocked)
        || (!policy.enabled() && !p.guide.locks.is_empty())
    {
        p = Page {
            tab: Some(Sport::Football),
            teams: store::sport_teams(&pid),
            leagues: store::sport_leagues(&pid),
            ..Default::default()
        };
        p.guide.session = Some(generation);
        if policy.enabled() {
            p.guide.locks = policy.blocked.clone();
        }
    }
    if p.guide
        .language
        .is_some_and(|language| language != app.settings.language)
    {
        p.guide.pause();
    }
    let changed = p.opened.is_none() && p.guide.poll();
    if !app.parental.open && p.opened.is_none() && p.guide.due() {
        p.guide.start(app, ui.ctx(), profile.clone());
    }
    ui.ctx()
        .request_repaint_after(std::time::Duration::from_secs(30));
    let l = app.settings.language;
    let t = |de, en| l.text(de, en);
    let now = chrono::Utc::now().timestamp();
    let clock = |ts| app.settings.clock_format.format(ts);
    let when = |e: &Event| {
        if e.planned == Some(PlannedKind::Day) {
            let date = Local
                .timestamp_opt(e.start, 0)
                .single()
                .map(|d| super::classic::calendar_date(l, d.date_naive(), false))
                .unwrap_or_default();
            t(
                "Um den {day}, genauer Termin offen",
                "Around {day}, exact date not set",
            )
            .replace("{day}", &date)
        } else if e.time() <= now {
            t("Läuft · Beginn {time}", "On now · started {time}")
                .replace("{time}", &clock(e.time()))
        } else if day(l, e.time()) == t("Heute", "Today") {
            t("Beginn {time}", "Starts {time}").replace("{time}", &clock(e.time()))
        } else {
            format!("{}, {}", day(l, e.time()), clock(e.time()))
        }
    };
    let mut play = None;
    let mut toggle = None;
    let mut open = None;
    let mut back = false;
    let mut more = false;
    let mut retry = false;
    let mut anchor = None;
    let g = &p.guide.schedule;
    let channel = |id: &u32| g.names.get(id).map_or("", String::as_str);
    let followed = |id: &str| p.teams.iter().any(|a| sport::same_side(&a.id, id));
    let id = ui.id().with((
        "sport",
        generation,
        p.opened.as_ref().map(|e| &e.id),
        p.tab,
        &p.query,
    ));
    let own_back = app.settings.interface_layout == InterfaceLayout::Modern;
    let mut target = p.restore.take();
    let mut team_cards = |ui: &mut Ui, list: Vec<&Team>, focus_first: bool| {
        ui.horizontal_wrapped(|ui| {
            for (i, team) in list.into_iter().enumerate() {
                let marked = followed(&team.id);
                let label = if marked {
                    t("✓ Gemerkt", "✓ Following")
                } else {
                    t("+ Folgen", "+ Follow")
                };
                let detail = if team.sport.is_none() {
                    t("Suchbegriff", "Search term").to_owned()
                } else {
                    variant(l, &team.variant)
                };
                let text = [sport::side_name(team, l), &detail, label]
                    .into_iter()
                    .filter(|part| !part.is_empty())
                    .collect::<Vec<_>>()
                    .join("  ·  ");
                let button = egui::Button::new(text)
                    .selected(marked)
                    .rounding(10.)
                    .min_size(vec2(120., 48.));
                let response = ui.add(button);
                if focus_first && i == 0 {
                    focus::request_id(response.id);
                }
                if focus::clicked(ui, &response) {
                    toggle = Some(team.clone());
                }
            }
        });
    };
    focus::set_zone(1);
    egui::ScrollArea::vertical()
        .id_source(id)
        .animated(false)
        .auto_shrink([false, false])
        .show(ui, |ui| {
            ui.spacing_mut().item_spacing = vec2(8., 8.);
            if let Some(e) = &p.opened {
                let likely=&e.likely;
                // Classic and Cinema have a back button in their header.
                if own_back {
                    let r = ui.add_sized(
                        [98., 44.],
                        egui::Button::new(t("‹ Zurück", "‹ Back")).rounding(10.),
                    );
                    if p.first && e.broadcasts.is_empty() && likely.is_empty() && e.later.is_empty()
                    {
                        focus::request_id(r.id);
                        p.first = false;
                    }
                    back = focus::clicked(ui, &r);
                }
                if let [a, b] = e.teams.as_slice() {
                    ui.heading(format!("{} – {}", sport::side_name(a, l), sport::side_name(b, l)));
                } else {
                    ui.heading(&e.title);
                }
                let v = e
                    .teams
                    .first()
                    .map_or_else(String::new, |a| variant(l, &a.variant));
                ui.label(
                    [when(e), name(l, e.sport).into(), e.competition.clone(), v]
                        .into_iter()
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(" · "),
                );
                if e.repeat {
                    ui.label(t(
                        "Wiederholung laut Programmführer",
                        "Repeat according to the TV guide",
                    ));
                }
                if e.sport == Some(Sport::Mma) {
                    ui.label(t(
                        "Die Zeit gilt für die Sendung. Wann ein einzelner Kampf \
beginnt, steht nicht im Programmführer.",
                        "The time is for the broadcast. The guide does not say \
when a single fight starts.",
                    ));
                }
                if e.broadcasts.is_empty() {
                    ui.heading(t("Sender in deiner Liste", "Channels in your list"));
                    ui.label(t(
                        "Im Programmführer deines Anbieters steht dieses Spiel bei keinem Sender.",
                        "Your provider's TV guide does not list this match on any channel.",
                    ));
                }
                for (later, list) in [(false, &e.broadcasts), (true, &e.later)] {
                    if later && !likely.is_empty() {
                        ui.heading(t(
                            "Zeigen diesen Wettbewerb oft",
                            "Often show this competition",
                        ));
                        ui.label(t(
                            "Nach Übertragungsrechten. Im Programmführer deines Anbieters steht das Spiel bei diesen Sendern nicht.",
                            "Based on broadcasting rights. Your provider's TV guide does not list the match on these channels.",
                        ));
                        for &ch_id in likely {
                            let key = Id::new(("sport-likely", ch_id));
                            if p.first {
                                target = Some(key);
                                p.first = false;
                            }
                            let title = format!("▶ {}", channel(&ch_id));
                            let lines = vec![(title.as_str(), true)];
                            if card(
                                ui,
                                key,
                                ui.available_width(),
                                &lines,
                                &mut target,
                                &mut anchor,
                            ) {
                                play = Some((ch_id, key));
                            }
                        }
                    }
                    if list.is_empty() {
                        continue;
                    }
                    if later {
                        ui.heading(t("Weitere Sendezeiten", "More times"));
                        ui.label(t(
                            "Oft Wiederholungen. Der Programmführer kennzeichnet sie \
nicht immer.",
                            "Often repeats. The TV guide does not always mark them.",
                        ));
                    } else {
                        ui.heading(t("Sender in deiner Liste", "Channels in your list"));
                    }
                    for b in list.iter().take(if later { 30 } else { usize::MAX }) {
                        let key = Id::new(("sport-channel", b.channel, b.start));
                        if p.first {
                            target = Some(key);
                            p.first = false;
                        }
                        let title = format!("▶ {}", channel(&b.channel));
                        // An entry that lasts half the night says nothing about the end.
                        let times = if b.end - b.start > 5 * 3600 {
                            clock(b.start)
                        } else {
                            format!("{} – {}", clock(b.start), clock(b.end))
                        };
                        let sub = if later {
                            format!(
                                "{}, {} {}",
                                day(l, b.start),
                                times,
                                if b.repeat {
                                    t("Wiederholung", "Repeat")
                                } else {
                                    ""
                                }
                            )
                        } else {
                            format!("{} · {}", times, b.title)
                        };
                        let mut lines = vec![(title.as_str(), true), (sub.as_str(), false)];
                        if !later && b.start > now {
                            lines.push((t("Sender jetzt öffnen", "Open channel now"), false));
                        }
                        if card(
                            ui,
                            key,
                            ui.available_width(),
                            &lines,
                            &mut target,
                            &mut anchor,
                        ) {
                            play = Some((b.channel, key));
                        }
                    }
                }
                if !e.teams.is_empty() {
                    ui.heading(t("Teams", "Teams"));
                    let focus_first = p.first;
                    if focus_first {
                        target = None;
                        p.first = false;
                    }
                    team_cards(ui, e.teams.iter().collect(), focus_first);
                }
            } else {
                ui.heading(t("Sport", "Sports"));
                ui.horizontal_wrapped(|ui| {
                    for tab in [
                        Some(Sport::Football),
                        Some(Sport::Basketball),
                        Some(Sport::Mma),
                        None,
                    ] {
                        let r = ui.add(
                            egui::Button::new(RichText::new(name(l, tab)).strong())
                                .selected(p.tab == tab && p.query.is_empty())
                                .rounding(10.)
                                .min_size(vec2(68., 46.)),
                        );
                        if focus::clicked(ui, &r) {
                            p.tab = tab;
                            p.query.clear();
                            p.all = None;
                        }
                    }
                    let label = match &p.leagues {
                        Some(chosen) => format!("{} · {}", t("Filter", "Filter"), chosen.len()),
                        None => t("Filter", "Filter").into(),
                    };
                    let r = ui.add(
                        egui::Button::new(RichText::new(label).strong())
                            .rounding(10.)
                            .min_size(vec2(68., 46.)),
                    );
                    if focus::clicked(ui, &r) {
                        p.draft = Some(p.leagues.clone().unwrap_or_else(all_leagues));
                    }
                    let w = ui.available_width().clamp(165., 340.);
                    ui.allocate_ui_with_layout(
                        vec2(w, 48.),
                        egui::Layout::top_down(egui::Align::Min),
                        |ui| {
                            let r = components::field(
                                ui,
                                "",
                                &mut p.query,
                                t("Team suchen", "Search for a team"),
                                components::Kb::Text,
                                &mut false,
                            );
                            if focus::clicked(ui, &r) {
                                r.request_focus();
                            }
                            if r.has_focus()
                                && ui.input(|i| {
                                    i.key_pressed(egui::Key::Enter)
                                        || i.key_pressed(egui::Key::Escape)
                                })
                            {
                                r.surrender_focus();
                            }
                        },
                    );
                });
                let query = p.query.trim();
                let key = Id::new((p.tab, query, l.code(), now / 30));
                if changed || p.listing.key != Some(key) || now >= p.listing.next {
                    p.listing = listing(g, l, p.tab, query, &p.teams, p.leagues.as_deref(), p.all, now);
                    p.listing.key = Some(key);
                }
                if !query.is_empty() {
                    let found: Vec<_> = p.listing.found.iter().map(|&i| &g.teams[i]).collect();
                    if found.is_empty() {
                        team_cards(
                            ui,
                            vec![&Team {
                                id: format!("term:{}", query.to_lowercase()),
                                name: query.into(),
                                sport: None,
                                variant: String::new(),
                            }],
                            false,
                        );
                    } else {
                        team_cards(ui, found, false);
                    }
                } else if p.tab.is_none() {
                    team_cards(ui, p.teams.iter().collect(), false);
                }
                let empty = p.listing.groups.is_empty();
                let today = Local::now().date_naive();
                let cols = ((ui.available_width() / 300.).floor() as usize).clamp(1, 4);
                let width = (ui.available_width() + 8.) / cols as f32 - 8.;
                let scale = (ui.ctx().screen_rect().width() / 1280.).clamp(0.85, 1.35);
                let height = 132. * scale;
                let stride = height + ui.spacing().item_spacing.y;
                let viewport = ui.clip_rect().expand2(vec2(0., height * 1.5));
                let desired = target.or_else(focus::focused_id)
                    .and_then(|id| p.listing.positions.get(&id));
                for (section, list, total) in &p.listing.groups {
                    ui.heading(heading(l, *section, today));
                    let rows = list.len().div_ceil(cols);
                    let grid_height = rows as f32 * stride - ui.spacing().item_spacing.y;
                    let (_, grid) = ui.allocate_space(vec2(ui.available_width(), grid_height));
                    // Include the neighbours for D-pad navigation, plus a focused row
                    // that moved while the guide was loading.
                    let first = ((viewport.top() - grid.top()) / stride).floor() as usize;
                    let last = ((viewport.bottom() - grid.top()) / stride).ceil() as usize;
                    let visible = first.min(rows)..last.min(rows);
                    let extra = desired.filter(|(s, i)| s == section && !visible.contains(&(i / cols)))
                        .map(|(_, i)| i / cols);
                    let before = extra.filter(|&n| n < first);
                    let after = extra.filter(|&n| n >= last);
                    for n in before.into_iter().chain(visible).chain(after) {
                        let top = grid.min + vec2(0., n as f32 * stride);
                        let chunk = &list[n * cols..((n + 1) * cols).min(list.len())];
                        for (column, &i) in chunk.iter().enumerate() {
                            let e = &g.games[i];
                            let key = game_id(*section, today, &e.id);
                            let pos = top + vec2(column as f32 * (width + 8.), 0.);
                            let rect = egui::Rect::from_min_size(pos, vec2(width, height));
                            let clicked = if ui.is_rect_visible(rect) {
                                let mut time = when(e);
                                if e.repeat {
                                    time.push_str(" · ");
                                    time.push_str(t("Wiederholung", "Repeat"));
                                }
                                let mut comp = if e.competition.is_empty() {
                                    name(l, e.sport).to_owned()
                                } else {
                                    e.competition.clone()
                                };
                                if let Some(team) = e.teams.first().filter(|t| !t.variant.is_empty()) {
                                    comp.push_str(" · ");
                                    comp.push_str(&variant(l, &team.variant));
                                }
                                let count = channel_label(g, e, l);
                                let (home, away) = match e.teams.as_slice() {
                                    [a, b] => (sport::side_name(a, l), sport::side_name(b, l)),
                                    _ => (e.title.as_str(), ""),
                                };
                                let lines = [
                                    (time.as_str(), false), (home, true), (away, true),
                                    (&comp, false), (&count, false),
                                ];
                                let clicked =
                                    card_at(ui, key, rect, &lines, &mut target, &mut anchor);
                                if *section == Section::Soon {
                                    ui.painter().text(
                                        rect.right_top() + vec2(-12., 22. * scale),
                                        egui::Align2::RIGHT_CENTER,
                                        countdown(l, (e.time() - now).max(0)),
                                        tokens::bold(13. * scale),
                                        crate::theme::accent(ui),
                                    );
                                    ui.ctx()
                                        .request_repaint_after(std::time::Duration::from_secs(1));
                                }
                                clicked
                            } else {
                                card_at(ui, key, rect, &[], &mut target, &mut anchor)
                            };
                            if clicked {
                                open = Some((e.clone(), key));
                            }
                        }
                    }
                    if list.len() < *total {
                        ui.add_space(8.0);
                        let r = ui.add_sized(
                            [220., 46.],
                            egui::Button::new(t("Alle {count} anzeigen", "Show all {count}")
                                .replace("{count}", &total.to_string())),
                        );
                        if focus::clicked(ui, &r) {
                            p.all = Some(*section);
                            p.listing.key = None;
                            if let Some(&i) = list.first() {
                                p.restore = Some(game_id(*section, today, &g.games[i].id));
                            }
                        }
                    }
                }
                if m3u && app.library.m3u_guide.is_none() {
                    ui.label(t("Zu dieser Playlist fehlt ein Programmführer. Trage im Profil eine XMLTV-Adresse ein.", "This playlist has no TV guide. Add an XMLTV address to the profile."));
                }
                if empty {
                    ui.label(if g.loading {
                        t(
                            "Programmführer wird durchsucht …",
                            "Searching the TV guide…",
                        )
                    } else if g.error && g.filled == 0 {
                        t(
                            "Dein Anbieter ist gerade nicht erreichbar.",
                            "Your provider cannot be reached right now.",
                        )
                    } else if g.total == 0 && g.named == 0 {
                        t(
                            "In deiner Senderliste wurden keine Sportsender gefunden.",
                            "No sports channels were found in your list.",
                        )
                    } else if g.filled == 0 && g.named == 0 {
                        t(
                            "Dein Anbieter liefert für diese Sender keinen \
Programmführer.",
                            "Your provider has no TV guide for these channels.",
                        )
                    } else if p.tab.is_none() && query.is_empty() && p.teams.is_empty() {
                        t(
                            "Suche ein Team und folge ihm. Seine nächsten bekannten \
Spiele stehen dann hier.",
                            "Search for a team and follow it. Its next known matches \
will appear here.",
                        )
                    } else if p.tab == Some(Sport::Football) && query.is_empty() && p.leagues.is_some() {
                        t(
                            "Für deine ausgewählten Ligen sind keine Spiele bekannt. Die Auswahl änderst du mit „Filter“.",
                            "No matches are known for the leagues you chose. Change them with “Filter”.",
                        )
                    } else {
                        t(
                            "Keine Spiele im bekannten Zeitraum.",
                            "No matches in the known period.",
                        )
                    });
                }
                if g.at > 0 && g.until > 0 {
                    ui.label(
                        t(
                            "Quelle: Programmführer deines Anbieters, Stand {time}. \
Bekannt bis {day}.",
                            "Source: your provider's TV guide, as of {time}. Known \
until {day}.",
                        )
                        .replace("{time}", &clock(g.at))
                        .replace("{day}", &format!("{}, {}", day(l, g.until), clock(g.until))),
                    );
                }
                if g.has_plan {
                    ui.label(t(
                        "Spielplan: OpenLigaDB, Wikipedia (CC BY-SA 4.0), openfootball, sporting-events.org",
                        "Match plan: OpenLigaDB, Wikipedia (CC BY-SA 4.0), openfootball, sporting-events.org",
                    ));
                }
                if g.loading && !empty {
                    ui.label(t(
                        "Weitere Sender werden durchsucht …",
                        "Searching more channels…",
                    ));
                }
                if g.error {
                    let r = ui.add_sized(
                        [220., 48.],
                        egui::Button::new(t("Erneut versuchen", "Try again")),
                    );
                    retry = focus::clicked(ui, &r);
                } else if !g.loading && g.searched < g.total {
                    let r = ui.add_sized(
                        [ui.available_width(), 48.],
                        egui::Button::new(
                            t(
                                "Weitere Sportsender durchsuchen ({count} von {total})",
                                "Search more sports channels ({count} of {total})",
                            )
                            .replace("{count}", &g.searched.to_string())
                            .replace("{total}", &g.total.to_string()),
                        ),
                    );
                    more = focus::clicked(ui, &r);
                }
                if changed {
                    if let (Some((a, y)), Some((b, z))) = (p.anchor, anchor) {
                        if a == b {
                            ui.scroll_with_delta(vec2(0., y - z));
                        }
                    }
                }
                p.anchor = anchor;
            }
            if p.failed {
                ui.label(t(
                    "Speichern fehlgeschlagen. Versuche es erneut.",
                    "Saving failed. Try again.",
                ));
            }
        });
    if let Some(team) = toggle {
        let mut teams = p.teams.clone();
        if followed(&team.id) {
            teams.retain(|a| !sport::same_side(&a.id, &team.id));
        } else {
            teams.push(team);
        }
        p.failed = store::save_sport_teams(&pid, &teams).is_err();
        if !p.failed {
            p.teams = teams;
            p.listing.key = None;
            app.device_sync.favorites_changed(Some(ui.ctx()));
        }
    }
    if retry {
        p.guide.pause();
    }
    if more {
        p.guide.more();
    }
    if let Some((e, key)) = open {
        p.opened = Some(e);
        p.opened_from = Some(key);
        p.first = true;
        ui.ctx().request_repaint();
    }
    if let Some((id, key)) = play {
        p.restore = Some(key);
        if let Some(ch) = app.library.channels.iter().find(|c| c.id == id) {
            if !app.parental_locked(&format!("live:{id}")) {
                app.play(super::live::play_item(ch));
            }
        }
    }
    app.sport = p;
    if back {
        app.close_sport_match();
    }
}

#[cfg(test)]
pub(crate) fn sample(app: &mut App, detail: bool) {
    app.view = View::Sport;
    app.sport.tab = Some(Sport::Football);
    let generation = app.catalog_generation();
    app.sport.guide.sample(generation);
    if detail {
        let game = app.sport.guide.schedule.games[0].clone();
        app.sport.opened_from = Some(Id::new(("game", &game.id)));
        app.sport.opened = Some(game);
        app.sport.first = true;
    }
}
#[test]
fn sports_dates_open_games_and_team_search() {
    use chrono::NaiveDate;
    let date = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
    let de = AppLanguage::De;
    assert_eq!(
        heading(de, Section::Day(date), date),
        "Heute · Freitag, 1. Januar"
    );
    assert_eq!(
        heading(de, Section::Day(date + chrono::Days::new(2)), date),
        "Übermorgen · Sonntag, 3. Januar"
    );
    assert_eq!(
        heading(de, Section::Day(date + chrono::Days::new(4)), date),
        "Dienstag, 5. Januar"
    );
    let team = Team {
        id: "football::germany".into(),
        name: "Germany".into(),
        sport: Some(Sport::Football),
        variant: String::new(),
    };
    let g = sport::Schedule {
        games: vec![Event {
            teams: vec![team.clone()],
            start: 1000,
            end: 2000,
            planned: Some(PlannedKind::Day),
            sport: Some(Sport::Football),
            ..Default::default()
        }],
        teams: vec![team.clone()],
        ..Default::default()
    };
    assert!(
        listing(&g, de, Some(Sport::Football), "", &[], None, None, 900)
            .groups
            .is_empty()
    );
    let search = listing(
        &g,
        de,
        Some(Sport::Football),
        "deutschland",
        &[],
        None,
        None,
        900,
    );
    assert_eq!(search.found, [0]);
    assert_eq!(search.groups[0].0, Section::Open);
    assert_eq!(
        listing(&g, de, None, "", &[team], None, None, 900).groups[0].0,
        Section::Open
    );
}
#[cfg(test)]
pub(crate) fn sample_filter(app: &mut App) {
    app.sport.draft = Some(all_leagues().into_iter().skip(2).collect());
}
#[test]
fn teams_and_leagues_arrive_from_a_paired_device() {
    let pid = "paired-sport-test";
    let entry = |key: &str, value| crate::device_sync::Entry {
        key: key.into(),
        kind: "sport".into(),
        at: 1,
        value,
    };
    let side = serde_json::json!({"name":"Galatasaray","sport":"football"});
    let mut page = Page::default();
    assert!(page.receive(
        pid,
        vec![
            entry("team:galatasaray", side.clone()),
            entry("team:term:derby", serde_json::json!({"name":"Derby"})),
            entry("leagues", serde_json::json!(["superlig"])),
        ],
    ));
    let teams = store::sport_teams(pid);
    assert_eq!(teams[0].shared(), side);
    assert_eq!((teams[1].id.as_str(), teams[1].sport), ("term:derby", None));
    assert_eq!(store::sport_leagues(pid).unwrap(), ["superlig"]);
    let gone = ["team:galatasaray", "team:term:derby", "leagues"];
    assert!(page.receive(pid, gone.map(|key| entry(key, false.into())).into()));
    assert!(store::sport_teams(pid).is_empty() && page.teams.is_empty());
    assert_eq!(store::sport_leagues(pid), None);
}
#[test]
fn league_filter_is_operated_by_remote_and_saved() {
    use crate::platform::RemoteKey::{self, *};
    let mut app = App::test_app();
    app.load_demo();
    sample(&mut app, false);
    let pid = app.active_profile.as_ref().unwrap().data_id().into_owned();
    app.sport.leagues = None;
    let ctx = egui::Context::default();
    crate::fonts::install(&ctx);
    for size in [vec2(768., 384.), vec2(390., 760.)] {
        let draw = |app: &mut App, keys: &[RemoteKey]| {
            let _ = ctx.run(
                egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(egui::Pos2::ZERO, size)),
                    ..Default::default()
                },
                |ctx| {
                    focus::begin(keys, 77, false, app.league_filter_open(), true);
                    egui::CentralPanel::default().show(ctx, |ui| show(app, ui));
                    league_dialog(app, ctx);
                    focus::end();
                },
            );
        };
        let games = app.sport.guide.schedule.games.len();
        draw(&mut app, &[]);
        // Today repeats what runs now or starts soon.
        assert!(app.sport.listing.positions.len() >= games);
        app.sport.draft = Some(all_leagues());
        draw(&mut app, &[]);
        draw(&mut app, &[]);
        draw(&mut app, &[Ok]);
        assert!(app.sport.draft.as_ref().unwrap().is_empty());
        for _ in 0..5 {
            draw(&mut app, &[Down]);
        }
        draw(&mut app, &[Ok]);
        assert_eq!(app.sport.draft.as_ref().unwrap(), &["seriea"]);
        // Every row comes into view.
        for _ in 0..26 {
            draw(&mut app, &[Down]);
            draw(&mut app, &[]);
            let rect = focus::focus_rect().unwrap();
            assert!(rect.top() >= 0. && rect.bottom() <= size.y, "{rect:?}");
        }
        assert_eq!(focus::focused_id(), Some(Id::new(("league", "other"))));
        draw(&mut app, &[if size.x > 600. { Right } else { Down }]);
        draw(&mut app, &[Ok]);
        assert!(!app.league_filter_open() && !app.sport.failed, "{size:?}");
        assert_eq!(store::sport_leagues(&pid).unwrap(), ["seriea"]);
        draw(&mut app, &[]);
        assert!(app.sport.listing.positions.is_empty());
        // Back leaves the choice as it was.
        app.sport.draft = Some(Vec::new());
        assert!(app.mobile_back() && !app.league_filter_open());
        assert_eq!(app.sport.leagues.as_deref().unwrap(), ["seriea"]);
        store::save_sport_leagues(&pid, &None).unwrap();
        assert_eq!(store::sport_leagues(&pid), None);
        app.sport.leagues = None;
        app.sport.listing.key = None;
    }
}
#[test]
fn sports_large_day_scroll_and_remote_return() {
    use crate::platform::RemoteKey;
    let mut app = App::test_app();
    app.load_demo();
    sample(&mut app, false);
    let ctx = egui::Context::default();
    crate::fonts::install(&ctx);
    let start = chrono::Utc::now().timestamp() + 3600;
    app.sport.guide.schedule.games = (0..250)
        .map(|i| Event {
            id: format!("test:{i}"),
            title: format!("Spiel {i}"),
            start,
            end: start + 7200,
            sport: Some(Sport::Football),
            ..Default::default()
        })
        .collect();
    let draw = |app: &mut App, keys: &[RemoteKey]| {
        let _ = ctx.run(
            egui::RawInput {
                screen_rect: Some(egui::Rect::from_min_size(
                    egui::Pos2::ZERO,
                    vec2(768., 384.),
                )),
                ..Default::default()
            },
            |ctx| {
                focus::begin(keys, 55, false, false, true);
                egui::CentralPanel::default().show(ctx, |ui| show(app, ui));
                focus::end();
            },
        );
    };
    draw(&mut app, &[]);
    assert_eq!(app.sport.listing.groups[0].1.len(), 30);
    app.sport.restore = Some(Id::new(("game", "test:28")));
    draw(&mut app, &[]);
    draw(&mut app, &[]);
    draw(&mut app, &[RemoteKey::Down]);
    draw(&mut app, &[RemoteKey::Ok]);
    assert_eq!(app.sport.all, Some(Section::Soon));
    draw(&mut app, &[]);
    draw(&mut app, &[]);
    assert_eq!(app.sport.listing.groups[0].1.len(), 250);
    let mut times = Vec::new();
    for step in 0..124 {
        let before = std::time::Instant::now();
        draw(&mut app, &[RemoteKey::Down]);
        times.push(before.elapsed());
        let expected = format!("test:{}", 2 * step + 2);
        assert_eq!(
            focus::focused_id(),
            Some(Id::new(("game", &expected))),
            "step {step} index {:?} rect {:?}",
            focus::index(),
            focus::focus_rect()
        );
    }
    times.sort_unstable();
    eprintln!(
        "250 cards, 124 D-pad frames, median {:?}, p95 {:?}",
        times[62], times[117]
    );
    draw(&mut app, &[]);
    let key = Id::new(("game", "test:248"));
    assert_eq!(focus::focused_id(), Some(key));
    let rect = focus::focus_rect().unwrap();
    assert!(rect.top() >= 0. && rect.bottom() <= 384., "{rect:?}");
    draw(&mut app, &[RemoteKey::Ok]);
    assert_eq!(app.sport.opened.as_ref().unwrap().id, "test:248");
    assert!(app.close_sport_match());
    draw(&mut app, &[]);
    assert_eq!(focus::focused_id(), Some(key));
}
#[test]
fn sport_remote_and_return() {
    let mut app = App::test_app();
    app.load_demo();
    sample(&mut app, true);
    let ctx = egui::Context::default();
    crate::fonts::install(&ctx);
    let frame = |app: &mut App| {
        let _ = ctx.run(
            egui::RawInput {
                screen_rect: Some(egui::Rect::from_min_size(
                    egui::Pos2::ZERO,
                    vec2(768., 384.),
                )),
                ..Default::default()
            },
            |ctx| {
                focus::begin(&[], 42, false, false, true);
                egui::CentralPanel::default().show(ctx, |ui| show(app, ui));
                focus::end();
            },
        );
        focus::assert_reachable();
    };
    frame(&mut app);
    assert_eq!(focus::index(), Some(1));
    let game = app.sport.opened.as_ref().unwrap().id.clone();
    assert!(app.close_sport_match());
    frame(&mut app);
    assert_eq!(focus::focused_id(), Some(Id::new(("game", game))));
}
#[test]
fn planned_match_without_channel_focuses_visible_button() {
    let mut app = App::test_app();
    app.load_demo();
    app.view = View::Sport;
    app.sport.tab = Some(Sport::Football);
    let generation = app.catalog_generation();
    app.sport.guide.sample(generation);
    app.sport.opened = Some(Event {
        id: "plan:football:1:Brighton".into(),
        sport: Some(Sport::Football),
        teams: vec![
            Team {
                id: "football::brighton".into(),
                name: "Brighton".into(),
                sport: Some(Sport::Football),
                variant: String::new(),
            },
            Team {
                id: "football::arsenal".into(),
                name: "Arsenal".into(),
                sport: Some(Sport::Football),
                variant: String::new(),
            },
        ],
        title: "Brighton – Arsenal".into(),
        competition: "Premier League".into(),
        start: chrono::Utc::now().timestamp() + 3600,
        end: chrono::Utc::now().timestamp() + 10800,
        planned: Some(PlannedKind::Day),
        ..Default::default()
    });
    app.sport.first = true;
    let ctx = egui::Context::default();
    crate::fonts::install(&ctx);
    let _ = ctx.run(
        egui::RawInput {
            screen_rect: Some(egui::Rect::from_min_size(
                egui::Pos2::ZERO,
                vec2(768., 384.),
            )),
            ..Default::default()
        },
        |ctx| {
            focus::begin(&[], 42, false, false, true);
            egui::CentralPanel::default().show(ctx, |ui| show(&mut app, ui));
            focus::end();
        },
    );
    focus::assert_reachable();
    assert!(focus::focused_id().is_some());
}
