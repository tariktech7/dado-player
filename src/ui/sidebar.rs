use crate::app::{App, View};
use crate::theme;
use crate::types::ProfileKind;
use crate::ui;
use egui::{Align2, Color32, FontId, Layout, RichText, Rounding, Sense, Stroke, Ui, Vec2};

/// One navigation entry. Selection is a tinted surface plus a full outline —
/// the language IPTVnator uses for its workspace rail (no solid accent fill,
/// no side strips), so nav, channel rows and EPG cards read as one system.
fn nav(ui: &mut Ui, app: &mut App, label: &str, v: View) {
    let selected = app.view == v;
    let (rect, resp) =
        ui.allocate_exact_size(Vec2::new(ui.available_width(), 42.0), Sense::click());

    let bg = if selected {
        theme::selection_surface(ui)
    } else if resp.hovered() {
        theme::card_hover(ui)
    } else {
        Color32::TRANSPARENT
    };
    ui.painter().rect_filled(rect, Rounding::same(9.0), bg);
    if selected {
        ui.painter().rect_stroke(
            rect,
            Rounding::same(9.0),
            Stroke::new(1.0_f32, theme::accent(ui)),
        );
    }

    let color = if selected {
        theme::accent_text(ui)
    } else {
        ui.visuals().text_color()
    };
    let y = rect.center().y;
    use crate::ui::mobile::components::{icon as draw_icon, Icon};
    let symbol = match v {
        View::Home => Icon::Home,
        View::Live => Icon::Tv,
        View::Movies => Icon::Film,
        View::Series => Icon::Series,
        View::Search => Icon::Search,
        View::Favorites => Icon::Star,
        View::Continue => Icon::Play,
        _ => Icon::Settings,
    };
    draw_icon(
        ui,
        egui::Rect::from_center_size(egui::pos2(rect.left() + 21.0, y), Vec2::splat(22.0)),
        symbol,
        color,
    );
    if !app.nav_collapsed {
        ui.painter().text(
            egui::pos2(rect.left() + 40.0, y),
            Align2::LEFT_CENTER,
            label,
            FontId::proportional(14.5),
            color,
        );
    }

    if resp.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }
    let resp = resp.on_hover_text(label);
    if resp.clicked() {
        app.view = v;
    }
    ui.add_space(2.0);
}

/// Small provider pill: coloured dot + kind, so the active source is readable
/// at a glance (Xtream = azure, M3U = amber), matching the provider accents.
fn provider_chip(ui: &mut Ui, kind: ProfileKind) {
    let (name, col) = match kind {
        ProfileKind::Xtream => ("Xtream", theme::PROVIDER_XTREAM),
        ProfileKind::M3u => ("M3U", theme::PROVIDER_M3U),
    };
    let (rect, _) = ui.allocate_exact_size(Vec2::new(74.0, 20.0), Sense::hover());
    ui.painter()
        .rect_filled(rect, Rounding::same(6.0), col.gamma_multiply(0.16));
    let dot = egui::pos2(rect.left() + 9.0, rect.center().y);
    ui.painter().circle_filled(dot, 3.0, col);
    ui.painter().text(
        egui::pos2(rect.left() + 18.0, rect.center().y),
        Align2::LEFT_CENTER,
        name,
        FontId::proportional(11.0),
        col,
    );
}

pub fn show(app: &mut App, ui: &mut Ui) {
    let language = app.settings.language;
    if app.nav_collapsed {
        if ui.rect_contains_pointer(ui.max_rect()) {
            app.nav_collapsed = false;
            ui.ctx().request_repaint();
        }
        ui::brand_mark(ui, 32.0);
        #[cfg(target_os = "windows")]
        super::support::button(ui, true, app.settings.language);
        ui.add_space(18.0);
        for (label, view) in [
            (language.text("Startseite", "Home"), View::Home),
            (language.text("Live TV", "Live TV"), View::Live),
            (language.text("Filme", "Movies"), View::Movies),
            (language.text("Serien", "Series"), View::Series),
            (language.text("Suche", "Search"), View::Search),
            (language.text("Favoriten", "Favorites"), View::Favorites),
            (
                language.text("Fortsetzen", "Continue watching"),
                View::Continue,
            ),
            (language.text("Einstellungen", "Settings"), View::Settings),
        ] {
            nav(ui, app, label, view);
        }
        return;
    }
    theme::ambient(ui, ui.max_rect());
    ui.add_space(10.0);
    ui.horizontal(|ui| {
        ui::brand_mark(ui, 34.0);
        ui.add_space(9.0);
        ui.vertical(|ui| {
            ui.add(egui::Label::new(
                RichText::new("Dado-Player").size(17.0).strong(),
            ));
            ui.add(egui::Label::new(
                RichText::new(include_str!("../../windows/VERSION").trim())
                    .size(10.5)
                    .weak(),
            ));
            #[cfg(target_os = "windows")]
            super::support::button(ui, false, app.settings.language);
        });
    });

    if let Some(p) = &app.active_profile {
        let kind = p.kind;
        ui.add_space(8.0);
        provider_chip(ui, kind);
    }

    ui.add_space(10.0);
    ui.separator();
    ui.add_space(8.0);

    let mut logout = false;
    let mut open_palette = false;

    ui.with_layout(Layout::bottom_up(egui::Align::Min), |ui| {
        ui.add_space(12.0);
        let btn_resp = ui.add_sized(
            [ui.available_width(), 32.0],
            egui::Button::new(RichText::new(language.text("⏻  Abmelden", "⏻  Log out")).size(12.5)),
        );
        if btn_resp.clicked() {
            logout = true;
        }

        ui.add_space(8.0);
        if let Some(p) = &app.active_profile {
            ui.horizontal(|ui| {
                ui.label(RichText::new("👤").size(12.0).color(theme::muted(ui)));
                ui.add(
                    egui::Label::new(
                        RichText::new(&p.name)
                            .size(11.5)
                            .strong()
                            .color(theme::muted(ui)),
                    )
                    .truncate(true),
                );
            });
        }

        ui.add_space(6.0);
        let pal_w = ui.available_width();
        let (pal_rect, pal_resp) = ui.allocate_exact_size(Vec2::new(pal_w, 24.0), Sense::click());
        let pal_bg = if pal_resp.hovered() {
            theme::card_hover(ui)
        } else {
            Color32::TRANSPARENT
        };
        ui.painter()
            .rect_filled(pal_rect, Rounding::same(6.0), pal_bg);
        ui.painter().text(
            egui::pos2(pal_rect.left() + 6.0, pal_rect.center().y),
            Align2::LEFT_CENTER,
            "⌘K / Ctrl+K",
            FontId::proportional(10.5),
            theme::accent_text(ui),
        );
        ui.painter().text(
            egui::pos2(pal_rect.right() - 6.0, pal_rect.center().y),
            Align2::RIGHT_CENTER,
            language.text("Palette", "Quick search"),
            FontId::proportional(10.5),
            theme::muted(ui),
        );
        if pal_resp.hovered() {
            ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
        }
        if pal_resp.clicked() {
            open_palette = true;
        }

        ui.add_space(8.0);
        ui.separator();
        ui.add_space(6.0);

        // Navigation links in remaining space
        egui::ScrollArea::vertical()
            .auto_shrink([false, false])
            .show(ui, |ui| {
                nav(ui, app, language.text("Startseite", "Home"), View::Home);
                nav(ui, app, language.text("Live TV", "Live TV"), View::Live);
                nav(ui, app, language.text("Filme", "Movies"), View::Movies);
                nav(ui, app, language.text("Serien", "Series"), View::Series);
                nav(ui, app, language.text("Suche", "Search"), View::Search);
                nav(
                    ui,
                    app,
                    language.text("Favoriten", "Favorites"),
                    View::Favorites,
                );
                nav(
                    ui,
                    app,
                    language.text("Fortsetzen", "Continue watching"),
                    View::Continue,
                );
                nav(
                    ui,
                    app,
                    language.text("Einstellungen", "Settings"),
                    View::Settings,
                );
            });
    });

    if logout {
        app.logout();
    }
    if open_palette {
        app.palette_open = true;
    }
}
