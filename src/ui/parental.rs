use crate::{app::App, parental::scoped_key, types::PlayItem};
use egui::{Context, Ui};

fn button(ui: &mut Ui, label: &str) -> bool {
    let height = if cfg!(target_os = "android") {
        44.0
    } else {
        38.0
    };
    let r = ui.add_sized(
        [ui.available_width().min(360.0), height],
        egui::Button::new(label),
    );
    super::settings::focus_option(ui, &r);
    clicked(ui, &r)
}
fn clicked(ui: &Ui, r: &egui::Response) -> bool {
    crate::ui::mobile::focus::clicked(ui, r)
}
impl App {
    pub(crate) fn parental_profile(&self) -> std::borrow::Cow<'_, str> {
        self.active_profile
            .as_ref()
            .map(|p| p.data_id())
            .unwrap_or_default()
    }

    fn legacy_playlist_locks(&self, key: &str) -> Vec<String> {
        if !self
            .active_profile
            .as_ref()
            .is_some_and(|p| p.kind == crate::types::ProfileKind::M3u)
        {
            return Vec::new();
        }
        let key = crate::parental::content_key(key);
        if let Some(id) = key.strip_prefix("vod:") {
            return vec![format!("live:{id}")];
        }
        key.strip_prefix("series:")
            .and_then(|id| id.parse().ok())
            .and_then(|id| self.library.m3u_episodes.get(&id))
            .into_iter()
            .flatten()
            .map(|ep| format!("live:{}", ep.id))
            .collect()
    }

    pub(crate) fn parental_locked(&self, key: &str) -> bool {
        let profile = self.parental_profile();
        self.parental.policy.locked(&profile, key)
            || self
                .legacy_playlist_locks(key)
                .iter()
                .any(|key| self.parental.policy.locked(&profile, key))
    }

    pub fn parental_gate(&mut self, item: &PlayItem, preview: bool) -> bool {
        let key = scoped_key(&self.parental_profile(), &item.progress_key);
        if self.parental.grant.take().as_ref() == Some(&key) {
            return true;
        }
        if !self.parental_locked(&item.progress_key) {
            return true;
        }
        if self.current_play.is_some() || self.view == crate::app::View::Player {
            self.stop_play();
        }
        self.close_preview();
        self.parental.close();
        self.parental.open = true;
        self.parental.pending = Some((item.clone(), preview));
        false
    }
}
pub(super) fn open_management(app: &mut App) {
    if app.current_play.is_some() {
        app.stop_play();
    }
    app.close_preview();
    app.parental.close();
    app.parental.open = true;
}

pub fn entry(app: &mut App, ui: &mut Ui) {
    let language = app.settings.language;
    let localized = |de, en| language.text(de, en);
    ui.label(if app.parental.policy.enabled() {
        localized(
            "Aktiv · gesperrte Inhalte benötigen die Eltern-PIN",
            "Active · locked content requires the parental PIN",
        )
    } else {
        localized(
            "Vierstellige PIN für Sender, Filme und Serien einrichten",
            "Set a four-digit PIN for channels, movies and series",
        )
    });
    if button(
        ui,
        if app.parental.policy.enabled() {
            localized("Elternsperre verwalten", "Manage parental controls")
        } else {
            localized("Eltern-PIN einrichten", "Set up parental PIN")
        },
    ) {
        open_management(app);
    }
    ui.add_space(12.0);
}
pub fn show(app: &mut App, ctx: &Context) {
    crate::ui::mobile::focus::begin_modal(0);
    let safe = super::desktop::safe_rect(ctx, true);
    let pin_view = !app.parental.policy.enabled()
        || app.parental.changing
        || !app.parental.authenticated
        || app.parental.pending.is_some();
    let compact = safe.height() < 450.0;
    let padding = if compact { 14.0 } else { 24.0 };
    let width = (if pin_view { 396.0_f32 } else { 620.0_f32 }).min(safe.width() - 2.0 * padding);
    let offset = safe.center() - ctx.screen_rect().center();
    let layer = egui::Area::new(egui::Id::new("parental-dialog"))
        .order(egui::Order::Foreground)
        .anchor(egui::Align2::CENTER_CENTER, offset)
        .constrain_to(safe)
        .movable(false);
    ctx.move_to_top(layer.layer());
    layer.show(ctx, |ui| {
        // Paint the scrim on the dialog layer so the view underneath stays visible.
        ctx.layer_painter(ui.layer_id()).rect_filled(
            ctx.screen_rect(),
            0.0,
            egui::Color32::from_black_alpha(138),
        );
        let frame = egui::Frame::window(ui.style())
            .fill(ui.visuals().window_fill)
            .stroke(egui::Stroke::new(
                1.0_f32,
                crate::theme::accent(ui).gamma_multiply(0.65),
            ))
            .rounding(egui::Rounding::same(18.0))
            .inner_margin(egui::Margin::same(padding));
        frame.show(ui, |ui| {
            ui.set_width(width);
            egui::ScrollArea::vertical()
                .max_height((safe.height() - padding * 2.0 - 16.0).max(80.0))
                .auto_shrink([false, true])
                .show(ui, |ui| {
                    if pin_view {
                        ui.vertical_centered(|ui| pin_panel(app, ui, compact));
                    } else {
                        management_panel(app, ui);
                    }
                });
        });
    });
}

fn pin_panel(app: &mut App, ui: &mut Ui, compact: bool) {
    let language = app.settings.language;
    let localized = |de, en| language.text(de, en);
    ui.heading(localized("Elternsperre", "Parental controls"));
    ui.add_space(if compact { 1.0 } else { 5.0 });
    let setup = !app.parental.policy.enabled() || app.parental.changing;
    ui.label(if setup {
        if app.parental.first_pin.is_empty() {
            localized(
                "Neue vierstellige PIN eingeben",
                "Enter a new four-digit PIN",
            )
        } else {
            localized("Neue PIN bestätigen", "Confirm new PIN")
        }
    } else {
        localized("Eltern-PIN eingeben", "Enter parental PIN")
    });
    if let Some((item, _)) = &app.parental.pending {
        ui.add(egui::Label::new(&item.title).truncate(true));
    }
    ui.label(
        egui::RichText::new(format!(
            "{}{}",
            "●  ".repeat(app.parental.pin.len()),
            "○  ".repeat(4 - app.parental.pin.len())
        ))
        .size(24.0)
        .color(crate::theme::accent_text(ui)),
    );
    if !app.parental.error.is_empty() {
        ui.colored_label(
            egui::Color32::from_rgb(240, 120, 138),
            match app.parental.error.as_str() {
                "Falsche PIN." => localized("Falsche PIN.", "Incorrect PIN."),
                "Zu viele Versuche. Bitte 30 Sekunden warten." => localized(
                    "Zu viele Versuche. Bitte 30 Sekunden warten.",
                    "Too many attempts. Wait 30 seconds.",
                ),
                _ => &app.parental.error,
            },
        );
    }
    let keypad_width = ui.available_width().min(324.0);
    let spacing = if compact { 4.0 } else { 8.0 };
    let key_size = [
        (keypad_width - 2.0 * spacing) / 3.0,
        if cfg!(target_os = "android") {
            if compact {
                44.0
            } else {
                46.0
            }
        } else if compact {
            38.0
        } else {
            46.0
        },
    ];
    ui.allocate_ui_with_layout(
        egui::vec2(keypad_width, 0.0),
        egui::Layout::top_down(egui::Align::Min),
        |ui| {
            egui::Grid::new("parent-pin-pad")
                .num_columns(3)
                .spacing(egui::vec2(spacing, spacing))
                .show(ui, |ui| {
                    for (i, n) in [
                        "1",
                        "2",
                        "3",
                        "4",
                        "5",
                        "6",
                        "7",
                        "8",
                        "9",
                        "",
                        "0",
                        localized("Löschen", "Delete"),
                    ]
                    .iter()
                    .enumerate()
                    {
                        if n.is_empty() {
                            ui.allocate_space(egui::vec2(key_size[0], key_size[1]));
                        } else {
                            let r = ui.add_sized(key_size, egui::Button::new(*n));
                            if clicked(ui, &r) {
                                if *n == localized("Löschen", "Delete") {
                                    app.parental.pin.pop();
                                } else if app.parental.pin.len() < 4 {
                                    app.parental.pin.push_str(n);
                                }
                            }
                        }
                        if i % 3 == 2 {
                            ui.end_row();
                        }
                    }
                });
        },
    );
    ui.add_space(spacing);
    let caption = if setup {
        if app.parental.first_pin.is_empty() {
            language.text("Weiter", "Continue")
        } else {
            language.text("PIN speichern", "Save PIN")
        }
    } else {
        language.text("Entsperren", "Unlock")
    };
    let action_gap = ui.spacing().item_spacing.x;
    let action_size = [(keypad_width - action_gap) * 0.5, key_size[1]];
    let actions = ui
        .allocate_ui_with_layout(
            egui::vec2(keypad_width, 0.0),
            egui::Layout::left_to_right(egui::Align::Center),
            |ui| {
                let confirm = ui.add_sized(
                    action_size,
                    egui::Button::new(
                        egui::RichText::new(caption)
                            .color(crate::theme::primary(ui).1)
                            .strong(),
                    )
                    .fill(crate::theme::primary(ui).0),
                );
                let cancel = ui.add_sized(
                    action_size,
                    egui::Button::new(localized("Abbrechen", "Cancel")),
                );
                (clicked(ui, &confirm), clicked(ui, &cancel))
            },
        )
        .inner;
    if actions.1 {
        app.parental.close();
    } else if actions.0 {
        if setup {
            if !crate::parental::valid_pin(&app.parental.pin) {
                app.parental.error = localized(
                    "Bitte genau vier Ziffern eingeben.",
                    "Enter exactly four digits.",
                )
                .into();
            } else if app.parental.first_pin.is_empty() {
                app.parental.first_pin = std::mem::take(&mut app.parental.pin);
                app.parental.error.clear();
            } else if app.parental.first_pin != app.parental.pin {
                app.parental.pin.clear();
                app.parental.first_pin.clear();
                app.parental.error = localized(
                    "PINs stimmen nicht überein. Bitte erneut einrichten.",
                    "The PINs do not match. Set them up again.",
                )
                .into();
            } else {
                let mut policy = app.parental.policy.clone();
                let result = policy
                    .set_pin(&app.parental.pin)
                    .and_then(|_| crate::store::save_parental(&policy));
                match result {
                    Ok(()) => {
                        app.parental.policy = policy;
                        app.parental.pin.clear();
                        app.parental.first_pin.clear();
                        app.parental.changing = false;
                        app.parental.authenticated = true;
                        app.parental.error.clear();
                    }
                    Err(_) => {
                        app.parental.error = localized(
                            "PIN konnte nicht gespeichert werden.",
                            "Could not save your PIN.",
                        )
                        .into()
                    }
                }
            }
        } else if app.parental.check() {
            if let Some((item, preview)) = app.parental.pending.take() {
                let key = scoped_key(&app.parental_profile(), &item.progress_key);
                let restart = app.parental.restart;
                let untracked = app.parental.untracked;
                app.parental.close();
                app.parental.grant = Some(key);
                if let Some(mut view) = app.multiview.take() {
                    let handled = view.complete_parental(app, &item);
                    app.multiview = Some(view);
                    if handled {
                        return;
                    }
                }
                if preview {
                    app.start_preview(item);
                } else if untracked {
                    app.play_untracked(item);
                } else if restart {
                    app.play_from_beginning(item);
                } else {
                    app.play(item);
                }
            } else {
                app.parental.authenticated = true;
            }
        }
    }
}

fn management_panel(app: &mut App, ui: &mut Ui) {
    let language = app.settings.language;
    let localized = |de, en| language.text(de, en);
    ui.heading(localized("Elternsperre", "Parental controls"));
    crate::ui::mobile::focus::set_row(0);
    if button(ui, localized("Schließen", "Close")) {
        app.parental.close();
        return;
    }
    if !app.parental.error.is_empty() {
        ui.colored_label(
            egui::Color32::from_rgb(240, 120, 138),
            match app.parental.error.as_str() {
                "Falsche PIN." => localized("Falsche PIN.", "Incorrect PIN."),
                "Zu viele Versuche. Bitte 30 Sekunden warten." => localized(
                    "Zu viele Versuche. Bitte 30 Sekunden warten.",
                    "Too many attempts. Wait 30 seconds.",
                ),
                _ => &app.parental.error,
            },
        );
    }
    ui.label(localized("Gesperrte Serien schützen alle Staffeln und Folgen. Auswahl gilt für das jeweilige Anbieterprofil auf diesem Gerät.", "Locking a series protects all its seasons and episodes. The selection applies to this provider profile on this device."));
    crate::ui::mobile::focus::set_row(1);
    if button(ui, localized("PIN ändern", "Change PIN")) {
        app.parental.changing = true;
        return;
    }
    crate::ui::mobile::focus::set_row(2);
    if button(
        ui,
        localized("Elternsperre ausschalten", "Turn off parental controls"),
    ) {
        let policy = Default::default();
        if crate::store::save_parental(&policy).is_ok() {
            app.parental.policy = policy;
            app.parental.close();
        } else {
            app.parental.error = localized(
                "Änderung konnte nicht gespeichert werden.",
                "Could not save the change.",
            )
            .into();
        }
        return;
    }
    crate::ui::mobile::focus::set_row(3);
    ui.horizontal_wrapped(|ui| {
        for (i, label) in [
            localized("Sender", "Channels"),
            localized("Filme", "Movies"),
            localized("Serien", "Series"),
        ]
        .iter()
        .enumerate()
        {
            let tab = egui::SelectableLabel::new(app.parental.kind == i, *label);
            let r = if cfg!(target_os = "android") {
                ui.add_sized([0.0, 44.0], tab)
            } else {
                ui.add(tab)
            };
            if clicked(ui, &r) {
                app.parental.kind = i;
            }
        }
    });
    crate::ui::mobile::focus::set_row(4);
    let search = ui.add(super::text_field(
        &mut app.parental.query,
        localized("Inhalte suchen …", "Search content …"),
        None,
        |edit| {
            if cfg!(target_os = "android") {
                edit.min_size(egui::vec2(0.0, 44.0))
            } else {
                edit
            }
        },
    ));
    super::settings::edit_option(ui, &search);
    let q = app.parental.query.to_lowercase();
    let signature = format!(
        "{}:{}:{}:{}:{}:{:p}",
        app.parental.kind,
        q,
        app.library.channels.len(),
        app.library.movies.len(),
        app.library.series.len(),
        app.library.channels.as_ptr()
    );
    if app.parental.catalog_cache.as_ref().map(|c| c.0.as_str()) != Some(signature.as_str()) {
        let rows: Vec<(String, String)> = match app.parental.kind {
            0 => app
                .library
                .channels
                .iter()
                .filter(|c| c.name.to_lowercase().contains(&q))
                .map(|c| (format!("live:{}", c.id), c.name.clone()))
                .collect(),
            1 => app
                .library
                .movies
                .iter()
                .filter(|c| c.name.to_lowercase().contains(&q))
                .map(|c| (format!("vod:{}", c.id), c.name.clone()))
                .collect(),
            _ => app
                .library
                .series
                .iter()
                .filter(|c| c.name.to_lowercase().contains(&q))
                .map(|c| (format!("series:{}", c.id), c.name.clone()))
                .collect(),
        };
        app.parental.page = 0;
        app.parental.catalog_cache = Some((signature, rows));
    }
    let cached = &app.parental.catalog_cache.as_ref().unwrap().1;
    let count = cached.len();
    let start = app.parental.page * 40;
    let rows = cached
        .iter()
        .skip(start)
        .take(40)
        .cloned()
        .collect::<Vec<_>>();
    if rows.is_empty() {
        ui.label(localized(
            "Keine passenden Inhalte. Zuerst ein Anbieterprofil anmelden.",
            "No matching content. Sign in to a provider profile first.",
        ));
    }
    let profile = app.parental_profile().into_owned();
    egui::ScrollArea::vertical()
        .id_source(("parental-list", app.parental.page, app.parental.kind))
        .max_height(420.0)
        .show(ui, |ui| {
            for (row_index, (key, name)) in rows.iter().enumerate() {
                crate::ui::mobile::focus::set_row(5 + row_index);
                let scoped = scoped_key(&profile, key);
                let aliases = app.legacy_playlist_locks(key);
                let locked = app.parental.policy.blocked.contains(&scoped)
                    || aliases.iter().any(|key| {
                        app.parental
                            .policy
                            .blocked
                            .contains(&scoped_key(&profile, key))
                    });
                if button(
                    ui,
                    &format!(
                        "{} {}",
                        if locked {
                            localized("Gesperrt ·", "Locked ·")
                        } else {
                            localized("Freigegeben ·", "Unlocked ·")
                        },
                        name
                    ),
                ) {
                    let mut next = app.parental.policy.clone();
                    if locked {
                        next.blocked.remove(&scoped);
                        for alias in aliases {
                            next.blocked.remove(&scoped_key(&profile, &alias));
                        }
                    } else {
                        next.blocked.insert(scoped);
                    }
                    if crate::store::save_parental(&next).is_ok() {
                        app.parental.policy = next;
                    } else {
                        app.parental.error = localized(
                            "Sperre konnte nicht gespeichert werden.",
                            "Could not save the lock.",
                        )
                        .into();
                    }
                }
            }
        });
    let pager_row = 5 + rows.len();
    crate::ui::mobile::focus::set_row(pager_row);
    if app.parental.page > 0 && button(ui, localized("Vorherige Inhalte", "Previous items")) {
        app.parental.page -= 1;
    }
    crate::ui::mobile::focus::set_row(pager_row + 1);
    if start + rows.len() < count && button(ui, localized("Weitere Inhalte", "More items")) {
        app.parental.page += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::RemoteKey;
    use crate::ui::mobile::focus;

    #[test]
    fn management_tabs_and_search_register_with_remote_focus() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let mut app = App::new(runtime);
        app.parental.policy.set_pin("1234").unwrap();
        app.parental.authenticated = true;
        app.parental.open = true;
        let ctx = Context::default();
        crate::fonts::install(&ctx);
        let input = || egui::RawInput {
            screen_rect: Some(egui::Rect::from_min_size(
                egui::Pos2::ZERO,
                egui::vec2(1280.0, 720.0),
            )),
            ..Default::default()
        };
        let _ = ctx.run(input(), |_| {});
        let mut run = |keys: &[RemoteKey]| {
            focus::begin(keys, 42, false, true, true);
            let _ = ctx.run(input(), |ctx| show(&mut app, ctx));
            focus::end();
        };
        // Settle initial Area + ScrollArea + custom font layout before asserting focus graph.
        run(&[]);
        run(&[]);
        focus::assert_reachable();
        // Activate on Close (0), then walk Down to reach the horizontal tabs row
        // (Sender, Filme, Serien) and the search TextEdit right below it.
        // Because the buttons above are wider than the tabs, Down may land on
        // the rightmost tab (Serien), so probe both Left and Right.
        run(&[RemoteKey::Down]);
        focus::assert_reachable();
        let mut saw_tabs = false;
        let mut saw_editing = false;
        for _ in 0..6 {
            let start = focus::focused_id();
            let mut tab_ids = std::collections::HashSet::new();
            tab_ids.extend(start);
            for _ in 0..2 {
                run(&[RemoteKey::Left]);
                if let Some(id) = focus::focused_id() {
                    tab_ids.insert(id);
                }
            }
            for _ in 0..2 {
                run(&[RemoteKey::Right]);
                if let Some(id) = focus::focused_id() {
                    tab_ids.insert(id);
                }
            }
            if tab_ids.len() >= 2 {
                assert_eq!(tab_ids.len(), 3, "expected Sender, Filme, Serien tabs");
                saw_tabs = true;
                // Move down onto the search TextEdit and press OK to focus it.
                run(&[RemoteKey::Down]);
                run(&[RemoteKey::Ok]);
                run(&[]);
                saw_editing = crate::ui::settings::editing(&ctx);
                break;
            }
            run(&[RemoteKey::Down]);
        }
        assert!(
            saw_tabs,
            "tabs row in parental management was not reachable by remote"
        );
        assert!(
            saw_editing,
            "search TextEdit in parental management did not gain focus on remote OK"
        );
    }
}
