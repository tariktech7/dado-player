use super::mobile::{components, focus, tokens};
use crate::{
    app::{App, View},
    sport::{self, Event, Guide, PlannedKind, Sport, Team},
    store,
    types::{AppLanguage, InterfaceLayout, ProfileKind},
};
const PLAN_ONLY: i64 = 3 * 86400;
use chrono::{Local, TimeZone};
use egui::{vec2, Id, RichText, Ui};

#[derive(Default)]
pub(crate) struct Page {
    pub guide: Guide,
    tab: Option<Sport>,
    query: String,
    teams: Vec<Team>,
    opened: Option<Event>,
    all: bool,
    restore: Option<Id>,
    anchor: Option<(Id, f32)>,
    first: bool,
    failed: bool,
}
impl App {
    pub(crate) fn close_sport_match(&mut self) -> bool {
        if self.view != View::Sport {
            return false;
        }
        if let Some(game) = self.sport.opened.take() {
            self.sport.restore = Some(Id::new(("game", game.id)));
            return true;
        }
        false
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
fn day(l: AppLanguage, time: i64) -> String {
    let Some(date) = Local.timestamp_opt(time, 0).single() else {
        return String::new();
    };
    match (date.date_naive() - Local::now().date_naive()).num_days() {
        0 => l.text("Heute", "Today").into(),
        1 => l.text("Morgen", "Tomorrow").into(),
        _ => date.format("%d.%m.").to_string(),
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
    let r = ui.interact(rect, id, egui::Sense::click());
    if target.as_ref() == Some(&id) {
        focus::request_id(id);
        *target = None;
    }
    if ui.is_rect_visible(rect) {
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
            ..Default::default()
        };
        p.guide.session = Some(generation);
        if policy.enabled() {
            p.guide.locks = policy.blocked.clone();
        }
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
            t("{day}, Uhrzeit offen", "{day}, time not set").replace("{day}", &day(l, e.start))
        } else if e.planned.is_some() && e.start <= now {
            t("Läuft laut Spielplan", "On now according to the match plan").into()
        } else if e.start <= now {
            t(
                "Läuft laut TV-Plan · bis {time}",
                "On now according to the TV guide · until {time}",
            )
            .replace("{time}", &clock(e.end))
        } else {
            format!("{}, {}", day(l, e.start), clock(e.start))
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
                let text = [team.name.as_str(), &detail, label]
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
                // Classic and Cinema have a back button in their header.
                if own_back {
                    let r = ui.add_sized(
                        [98., 44.],
                        egui::Button::new(t("‹ Zurück", "‹ Back")).rounding(10.),
                    );
                    if p.first && e.broadcasts.is_empty() && e.later.is_empty() {
                        focus::request_id(r.id);
                        p.first = false;
                    }
                    back = focus::clicked(ui, &r);
                }
                ui.heading(&e.title);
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
                        "Zu diesem Spiel wurde in deiner Senderliste kein Sender gefunden.",
                        "No channel for this match was found in your list.",
                    ));
                }
                for (later, list) in [(false, &e.broadcasts), (true, &e.later)] {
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
                        let times = format!("{} – {}", clock(b.start), clock(b.end));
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
                            p.all = false;
                        }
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
                if !query.is_empty() {
                    let found: Vec<_> = g
                        .teams
                        .iter()
                        .filter(|a| sport::matches(&a.name, query))
                        .take(12)
                        .collect();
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
                let mut sections = [vec![], vec![], vec![], vec![]];
                for e in &g.games {
                    let text = || format!("{} {}", e.title, e.competition);
                    let visible = if !query.is_empty() {
                        sport::matches(&text(), query)
                    } else if p.tab.is_none() {
                        p.teams.iter().any(|a| {
                            if a.sport.is_none() {
                                sport::matches(&text(), &a.name)
                            } else {
                                e.teams.iter().any(|b| sport::same_side(&a.id, &b.id))
                            }
                        })
                    } else {
                        e.sport == p.tab && (e.planned.is_none() || e.start < now + PLAN_ONLY)
                    };
                    if visible && e.end > now {
                        sections[sport::section(e, now)].push(e);
                    }
                }
                sections[0].sort_by_key(|e| (e.repeat, std::cmp::Reverse(e.broadcasts.len())));
                let empty = sections.iter().all(Vec::is_empty);
                for (heading, list) in [
                    t("Jetzt", "Now"),
                    t("Beginnt bald", "Starting soon"),
                    t("Demnächst", "Coming up"),
                    t(
                        "Laut Spielplan, ohne Sender in deiner Liste",
                        "In the match plan, without a channel in your list",
                    ),
                ]
                .into_iter()
                .zip(sections)
                {
                    if list.is_empty() {
                        continue;
                    }
                    ui.heading(heading);
                    let cols = ((ui.available_width() / 300.).floor() as usize).clamp(1, 4);
                    let width = (ui.available_width() + 8.) / cols as f32 - 8.;
                    for chunk in list[..if p.all {
                        list.len()
                    } else {
                        list.len().min(30)
                    }]
                        .chunks(cols)
                    {
                        ui.horizontal_top(|ui| {
                            for &e in chunk {
                                let mut time = when(e);
                                if e.repeat {
                                    time.push_str(" · ");
                                    time.push_str(t("Wiederholung", "Repeat"));
                                }
                                let mut comp = if e.competition.is_empty() {
                                    name(l, e.sport).into()
                                } else {
                                    e.competition.clone()
                                };
                                if let Some(team) =
                                    e.teams.first().filter(|a| !a.variant.is_empty())
                                {
                                    comp.push_str(" · ");
                                    comp.push_str(&variant(l, &team.variant));
                                }
                                let count = if e.broadcasts.is_empty() {
                                    t("Kein Sender gefunden", "No channel found").into()
                                } else if e.broadcasts.len() == 1 {
                                    channel(&e.broadcasts[0].channel).into()
                                } else {
                                    t("{count} Sender", "{count} channels")
                                        .replace("{count}", &e.broadcasts.len().to_string())
                                };
                                let mut lines = vec![(time.as_str(), false)];
                                if e.teams.is_empty() {
                                    lines.push((&e.title, true));
                                    lines.push(("", false));
                                } else {
                                    for a in &e.teams {
                                        lines.push((&a.name, true));
                                    }
                                }
                                lines.extend([(comp.as_str(), false), (count.as_str(), false)]);
                                if card(
                                    ui,
                                    Id::new(("game", &e.id)),
                                    width,
                                    &lines,
                                    &mut target,
                                    &mut anchor,
                                ) {
                                    open = Some(e.clone());
                                }
                            }
                        });
                    }
                    if !p.all && list.len() > 30 {
                        let r = ui.add_sized(
                            [220., 46.],
                            egui::Button::new(
                                t("Alle {count} anzeigen", "Show all {count}")
                                    .replace("{count}", &list.len().to_string()),
                            ),
                        );
                        if focus::clicked(ui, &r) {
                            p.all = true;
                        }
                    }
                }
                if m3u {
                    ui.label(t(
                        "Bei Playlists werden nur Spiele mit Datum im \
Sendernamen angezeigt. XMLTV wird hier nicht \
ausgewertet.",
                        "For playlists, only matches with dates in channel names \
are shown. XMLTV is not used here.",
                    ));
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
                        "Spielplan: OpenLigaDB, openfootball, sporting-events.org",
                        "Match plan: OpenLigaDB, openfootball, sporting-events.org",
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
        }
    }
    if retry {
        p.guide.pause();
    }
    if more {
        p.guide.more();
    }
    if let Some(e) = open {
        p.opened = Some(e);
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
        app.sport.opened = Some(app.sport.guide.schedule.games[0].clone());
        app.sport.first = true;
    }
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
