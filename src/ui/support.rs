//! Voluntary support for the free Windows edition. Only Windows shows this.

use crate::types::AppLanguage;
use egui::{RichText, Ui};

pub const URL: &str = "https://paypal.me/TarikCiftci";

fn open(ui: &Ui) {
    ui.ctx().open_url(egui::OpenUrl::new_tab(URL));
}

/// Hover text for every support button. It names no person, account or
/// payment address: only that the support is voluntary.
pub fn tooltip(language: AppLanguage) -> &'static str {
    language.text(
        "Freiwillige Unterstützung – spendier mir einen Kaffee",
        "Voluntary support – buy me a coffee",
    )
}

/// Small navigation button. `compact` shows the cup alone.
pub fn button(ui: &mut Ui, compact: bool, language: AppLanguage) {
    sized_button(ui, compact, 13.0, language);
}

pub fn sized_button(ui: &mut Ui, compact: bool, size: f32, language: AppLanguage) {
    let text = if compact {
        "☕"
    } else {
        language.text("☕ Spendier mir einen Kaffee", "☕ Buy me a coffee")
    };
    let response = ui
        .add(egui::Button::new(RichText::new(text).size(size)).small())
        .on_hover_text(tooltip(language));
    if response.clicked() {
        open(ui);
    }
}

/// Settings section that replaces the license section on Windows.
pub fn settings(ui: &mut Ui, language: AppLanguage) {
    let response = ui
        .vertical_centered(|ui| {
            ui.add_sized(
                [ui.available_width().min(320.0), 42.0],
                egui::Button::new(
                    RichText::new(
                        language.text("☕ Spendier mir einen Kaffee", "☕ Buy me a coffee"),
                    )
                    .color(crate::theme::primary(ui).1),
                )
                .fill(crate::theme::primary(ui).0),
            )
        })
        .inner
        .on_hover_text(tooltip(language));
    if super::settings::activate(ui, &response) {
        open(ui);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tooltip_names_no_person_or_account() {
        for (language, _) in AppLanguage::OPTIONS {
            let text = tooltip(language).to_lowercase();
            for private in ["tarik", "ciftci", "paypal", "@"] {
                assert!(!text.contains(private), "{private} in {text}");
            }
            assert!(!text.is_empty());
        }
    }
}
