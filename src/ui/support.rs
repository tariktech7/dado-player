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
        .on_hover_text("Freiwillig über PayPal unterstützen");
    if response.clicked() {
        open(ui);
    }
}

/// Settings section that replaces the license section on Windows.
pub fn settings(ui: &mut Ui) {
    let response = ui
        .vertical_centered(|ui| {
            ui.add_sized(
                [ui.available_width().min(320.0), 42.0],
                egui::Button::new(RichText::new("☕ Buy me a coffee").color(egui::Color32::WHITE))
                    .fill(crate::theme::accent_fill(ui)),
            )
        })
        .inner;
    if super::settings::activate(ui, &response) {
        open(ui);
    }
}
