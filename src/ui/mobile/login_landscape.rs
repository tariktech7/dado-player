use super::{components, login, tokens};
use crate::{app::App, types::ProfileKind};
use egui::{pos2, vec2, Align, Button, Context, Frame, Id, Layout, Rect, RichText, Ui};

pub(super) fn show(app: &mut App, ctx: &Context) {
    crate::platform::set_text_focus(false);
    let blocked = app.pending_delete.is_some();
    let safe = crate::ui::desktop::safe_rect(ctx, true);
    let body = if app.tv {
        // Televisions and projectors may cut off the outer 5 %.
        safe.shrink2(safe.size() * 0.05)
    } else {
        safe.shrink2(vec2(12.0, 6.0))
    };
    let width = body.width().min(1100.0);
    let left = body.center().x - width * 0.5;
    let split = left + width * 0.64;
    let height_key = Id::new(("landscape-login-height", app.login_kind == ProfileKind::M3u));
    let height = ctx
        .data(|data| data.get_temp::<f32>(height_key))
        .unwrap_or(270.0);
    let top = if app.profiles.is_empty() {
        body.top() + ((body.height() - height) * 0.5).max(0.0).floor()
    } else {
        body.top()
    };
    let form_rect = Rect::from_min_max(pos2(left, body.top()), pos2(split - 8.0, body.bottom()));
    let device_rect = Rect::from_min_max(
        pos2(split + 8.0, body.top()),
        pos2(left + width, body.bottom()),
    );
    egui::CentralPanel::default()
        .frame(Frame::none())
        .show(ctx, |ui| {
            components::page_bg(ui);
            ui.painter().vline(
                split,
                top..=(top + height).min(body.bottom()),
                egui::Stroke::new(1.0_f32, tokens::hairline(ui)),
            );
            let form_height = pane(ui, form_rect, top, "provider-login", |ui| {
                ui.set_enabled(!blocked && !app.busy);
                provider(app, ui, form_rect);
            });
            let device_height = pane(ui, device_rect, top, "login-device", |ui| {
                ui.set_enabled(!blocked);
                device(app, ui);
            });
            let measured = form_height.max(device_height);
            if (height - measured).abs() > 0.5 {
                ctx.data_mut(|data| data.insert_temp(height_key, measured));
                ctx.request_repaint();
            }
        });
}

fn pane(ui: &mut Ui, rect: Rect, top: f32, name: &str, render: impl FnOnce(&mut Ui)) -> f32 {
    let mut pane = ui.child_ui_with_id_source(rect, Layout::top_down(Align::Min), name);
    pane.set_clip_rect(rect);
    pane.spacing_mut().item_spacing = vec2(8.0, 5.0);
    pane.style_mut()
        .text_styles
        .insert(egui::TextStyle::Small, tokens::reg(15.0));
    egui::ScrollArea::vertical()
        .id_source(name)
        .auto_shrink([false, false])
        .animated(false)
        .show(&mut pane, |ui| {
            ui.add_space(top - rect.top());
            ui.scope(render).response.rect.height()
        })
        .inner
}

fn provider(app: &mut App, ui: &mut Ui, viewport: Rect) {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let brand = |ui: &mut Ui| {
        crate::ui::brand_mark(ui, 28.0);
        ui.label(RichText::new("Dado Player").font(tokens::bold(21.0)));
    };
    let kind =
        |ui: &mut Ui, selected| components::segmented(ui, &["Xtream Codes", "M3U"], selected);
    let selected = usize::from(app.login_kind == ProfileKind::M3u);
    let mode = if ui.available_width() >= 352.0 {
        ui.horizontal(|ui| {
            brand(ui);
            ui.add_space(6.0);
            kind(ui, selected)
        })
        .inner
    } else {
        ui.horizontal(brand);
        kind(ui, selected)
    };
    if let Some(mode) = mode {
        app.login_kind = if mode == 0 {
            ProfileKind::Xtream
        } else {
            ProfileKind::M3u
        };
    }

    use components::Kb;
    let mut focused = None;
    let mut unused_password = false;
    match app.login_kind {
        ProfileKind::Xtream => {
            ui.columns(2, |columns| {
                login::field(
                    &mut columns[0],
                    t("Serveradresse", "Server address"),
                    &mut app.f_host,
                    "https://server:8080",
                    Kb::Url,
                    &mut focused,
                    &mut unused_password,
                );
                login::field(
                    &mut columns[1],
                    t("Profilname (optional)", "Profile name (optional)"),
                    &mut app.f_name,
                    t("Wohnzimmer", "Living room"),
                    Kb::Name,
                    &mut focused,
                    &mut unused_password,
                );
            });
            ui.columns(2, |columns| {
                login::field(
                    &mut columns[0],
                    t("Benutzername", "Username"),
                    &mut app.f_user,
                    "",
                    Kb::Text,
                    &mut focused,
                    &mut unused_password,
                );
                login::field(
                    &mut columns[1],
                    t("Passwort", "Password"),
                    &mut app.f_pass,
                    "",
                    Kb::Password,
                    &mut focused,
                    &mut app.show_password,
                );
            });
        }
        ProfileKind::M3u => {
            login::field(
                ui,
                t("M3U-Link", "M3U URL"),
                &mut app.f_m3u_url,
                "https://…/liste.m3u",
                Kb::Url,
                &mut focused,
                &mut unused_password,
            );
            ui.columns(2, |columns| {
                login::field(
                    &mut columns[0],
                    t("Oder lokale Datei", "Or local file"),
                    &mut app.f_m3u_file,
                    "playlist.m3u",
                    Kb::Url,
                    &mut focused,
                    &mut unused_password,
                );
                login::field(
                    &mut columns[1],
                    t("Profilname (optional)", "Profile name (optional)"),
                    &mut app.f_name,
                    t("Wohnzimmer", "Living room"),
                    Kb::Name,
                    &mut focused,
                    &mut unused_password,
                );
            });
        }
    }
    if let Some(rect) = focused {
        let target = rect.expand2(vec2(0.0, 6.0));
        if viewport.height() >= target.height()
            && !viewport.contains_rect(target)
            && !ui.input(|i| i.pointer.any_down())
        {
            ui.scroll_to_rect(target, None);
        }
    }

    let label = if app.busy {
        t("Verbinde …", "Connecting …")
    } else {
        t("Anmelden", "Sign in")
    };
    let (button, _) =
        ui.allocate_exact_size(vec2(ui.available_width(), 46.0), egui::Sense::hover());
    let submit = components::button_at(ui, button, label, true, !app.busy);
    if super::focus::clicked(ui, &submit) && ui.is_enabled() && !app.busy {
        if let Some(id) = ui.memory(|memory| memory.focused()) {
            ui.memory_mut(|memory| memory.surrender_focus(id));
        }
        app.submit_form();
    }
    if let Some(error) = &app.error {
        ui.colored_label(crate::theme::DANGER, error);
    }
    components::storage_banner(ui, crate::store::storage_failed());
}

fn device(app: &mut App, ui: &mut Ui) {
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    if !app.profiles.is_empty() {
        ui.label(t("Gespeicherte Profile", "Saved profiles"));
        for index in 0..app.profiles.len() {
            let id = app.profiles[index].id.clone();
            ui.push_id(&id, |ui| {
                ui.horizontal(|ui| {
                    let width = ui.available_width();
                    let remove_width = width * 0.4;
                    let (rect, _) = ui.allocate_exact_size(
                        vec2(
                            (width - remove_width - ui.spacing().item_spacing.x).max(1.0),
                            44.0,
                        ),
                        egui::Sense::hover(),
                    );
                    let sign_in =
                        components::button_at(ui, rect, &app.profiles[index].name, true, !app.busy);
                    if sign_in.enabled() && !app.busy {
                        app.focus_saved_login(&sign_in, &id);
                    }
                    let remove =
                        ui.add_sized([remove_width, 44.0], Button::new(t("Entfernen", "Remove")));
                    if super::focus::clicked(ui, &remove) {
                        app.pending_delete = Some(id.clone());
                    } else if !app.busy && super::focus::clicked(ui, &sign_in) {
                        app.start_login(app.profiles[index].clone());
                    }
                });
            });
            if app.pending_delete.is_some() && ui.is_enabled() {
                return;
            }
        }
        ui.separator();
    }

    ui.label(RichText::new(t("Gerät und Profile", "Device and profiles")).font(tokens::bold(19.0)));
    app.cloud_profiles_entry(ui);

    let popup_width = ui.available_width().min(224.0);
    let try_button = ui.add_enabled(!app.busy, Button::new(t("Ausprobieren", "Try the app")));
    let popup = ui.make_persistent_id("try-player-options");
    if super::focus::clicked(ui, &try_button) {
        ui.memory_mut(|memory| memory.toggle_popup(popup));
    }
    if !ui.is_enabled() || app.busy {
        if ui.memory(|memory| memory.is_popup_open(popup)) {
            ui.memory_mut(|memory| memory.close_popup());
        }
        return;
    }
    let above = try_button.rect.top() - ui.clip_rect().top();
    let below = ui.clip_rect().bottom() - try_button.rect.bottom();
    let (placement, room) = if above > below {
        (egui::AboveOrBelow::Above, above)
    } else {
        (egui::AboveOrBelow::Below, below)
    };
    egui::popup::popup_above_or_below_widget(ui, popup, &try_button, placement, |ui| {
        super::focus::begin_modal(0);
        ui.set_width(popup_width);
        let button_size = [popup_width, ui.spacing().interact_size.y];
        egui::ScrollArea::vertical()
            .max_height((room - 16.0).max(1.0))
            .show(ui, |ui| {
                let play = ui.add_sized(
                    button_size,
                    Button::new(t("Testvideo abspielen", "Play test video")),
                );
                if super::focus::clicked(ui, &play) {
                    app.play_test_stream();
                    ui.memory_mut(|memory| memory.close_popup());
                }
                let demo = ui.add_sized(button_size, Button::new(t("Demo ansehen", "Browse demo")));
                if super::focus::clicked(ui, &demo) {
                    app.load_demo();
                    ui.memory_mut(|memory| memory.close_popup());
                }
            });
    });
}

#[cfg(test)]
#[test]
fn every_login_control_is_reachable_with_the_remote_on_a_projector() {
    use super::focus;
    use crate::platform::RemoteKey;
    for (kind, screen) in [(ProfileKind::Xtream, 9301), (ProfileKind::M3u, 9302)] {
        let mut app = App::test_app();
        app.tv = true;
        app.login_kind = kind;
        let ctx = Context::default();
        crate::fonts::install(&ctx);
        let mut draw = |keys: &[RemoteKey]| {
            focus::begin(keys, screen, false, false, true);
            let _ = ctx.run(
                egui::RawInput {
                    screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(960.0, 540.0))),
                    ..Default::default()
                },
                |ctx| super::show_handheld_login(&mut app, ctx),
            );
            focus::end();
        };
        draw(&[]);
        draw(&[]);
        draw(&[RemoteKey::Down]);
        focus::assert_reachable();
        let first = focus::focused_id();
        assert!(
            focus::focus_rect().unwrap().top() < 300.0,
            "Down skipped the fields"
        );
        draw(&[RemoteKey::Down]);
        assert_ne!(focus::focused_id(), first);
    }
}
