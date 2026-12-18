//! Voluntary support for the free Windows edition. Only Windows shows this.

use egui::{RichText, Ui};

pub const URL: &str = "https://paypal.me/TarikCiftci";

fn open(ui: &Ui) {
    ui.ctx().open_url(egui::OpenUrl::new_tab(URL));
}

/// Small navigation button. `compact` shows the cup alone.
pub fn button(ui: &mut Ui, compact: bool) {
    sized_button(ui, compact, 13.0);
}

pub fn sized_button(ui: &mut Ui, compact: bool, size: f32) {
    let text = if compact {
        "☕"
    } else {
        "☕ Buy me a coffee"
    };
    let response = ui
        .add(egui::Button::new(RichText::new(text).size(size)).small())
        .on_hover_text("Freiwillig über PayPal unterstützen · paypal.me/TarikCiftci");
    if response.clicked() {
        open(ui);
    }
}

/// Settings section that replaces the license section on Windows.
pub fn settings(ui: &mut Ui, language: crate::types::AppLanguage) {
    ui.label(language.text(
        "Dado Player ist für Windows kostenlos. Es gibt keine Testzeit und keine Freischaltung.",
        "Dado Player is free on Windows. There is no trial and no activation.",
    ));
    ui.add_space(6.0);
    ui.label(
        RichText::new(language.text(
            "Wenn dir die App gefällt, kannst du mir freiwillig einen Kaffee spendieren. Du bekommst dafür nichts zusätzlich, alle Funktionen bleiben gleich.",
            "If you like the app, you can buy me a coffee. It is voluntary and unlocks nothing, every feature stays the same.",
        ))
        .color(crate::theme::muted(ui)),
    );
    ui.add_space(10.0);
    let response = ui.add_sized(
        [ui.available_width().min(320.0), 42.0],
        egui::Button::new(RichText::new("☕ Buy me a coffee").color(egui::Color32::WHITE))
            .fill(crate::theme::accent_fill(ui)),
    );
    if super::settings::activate(ui, &response) {
        open(ui);
    }
    ui.add_space(4.0);
    ui.label(
        RichText::new("paypal.me/TarikCiftci · @TarikCiftci")
            .small()
            .color(crate::theme::muted(ui)),
    );
}
