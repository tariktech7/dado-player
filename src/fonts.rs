//! Bundled, identical UI typography on iOS, Android and Windows.
//! Source Sans 3 static weights, SIL OFL; see assets/fonts/LICENSE.md.
use egui::{Context, FontData, FontDefinitions, FontFamily};

pub fn license(ui: &mut egui::Ui, language: crate::types::AppLanguage) {
    ui.collapsing(
        language.text(
            "Schriftlizenz · Source Sans 3",
            "Font license · Source Sans 3",
        ),
        |ui| {
            ui.label(include_str!("../assets/fonts/LICENSE.md"));
        },
    );
}

/// Notices for the players shipped with the native application.
#[cfg(any(windows, target_os = "android"))]
pub fn player_licenses(ui: &mut egui::Ui, language: crate::types::AppLanguage) {
    ui.collapsing(language.text("Lizenzen · mpv, FFmpeg, VLC", "Licenses · mpv, FFmpeg, VLC"), |ui| {
        #[cfg(windows)]
        ui.label(
            language.text("Dado Player nutzt libmpv (LGPL 2.1+) mit FFmpeg (LGPL 3+) und VLC (LGPL 2.1+, einzelne Module GPL 2+) als getrennte Bibliotheken. Die Lizenztexte und Quellenangaben liegen im Programmordner in MPV-Notices.txt und VLC-Notices.txt.", "Dado Player uses libmpv (LGPL 2.1+) with FFmpeg (LGPL 3+) and VLC (LGPL 2.1+, some modules GPL 2+) as separate libraries. License texts and sources are in MPV-Notices.txt and VLC-Notices.txt in the program folder."),
        );
        #[cfg(target_os = "android")]
        {
            if crate::platform::android::jni_bridge::is_play_store_build() {
                ui.label(language.text(
                    "Google Play enthält mpv und FFmpeg unter LGPL-3.0-or-later sowie LibVLC unter LGPL.",
                    "Google Play includes mpv and FFmpeg under LGPL-3.0-or-later and LibVLC under LGPL.",
                ));
                ui.collapsing("LGPL 3.0", |ui| {
                    ui.label(include_str!("../packaging/licenses/mpv/LGPL-3.0.txt"));
                });
            } else {
                ui.label(language.text(
                    "Dieses Android-Paket enthält mpv und FFmpeg mit GPL-Bestandteilen (GPL-3.0-or-later) und das LibVLC-Paket von VideoLAN mit LGPL- und GPL-Bestandteilen.",
                    "This Android package includes mpv and FFmpeg with GPL components (GPL-3.0-or-later) and VideoLAN's LibVLC package with LGPL and GPL components.",
                ));
                ui.collapsing("GPL 3.0", |ui| {
                    ui.label(include_str!("../packaging/licenses/mpv/GPL-3.0.txt"));
                });
                ui.label(include_str!("../android/app/src/main/assets/VLC-Notices.txt"));
            }
            ui.collapsing("LGPL 2.1 · LibVLC", |ui| {
                ui.label(include_str!("../android/app/src/main/assets/VLC-COPYING.txt"));
            });
            ui.hyperlink_to(
                language.text("Quellen und Build-Anleitungen", "Sources and build recipes"),
                "https://github.com/tariktech7/dado-player",
            );
        }
        ui.hyperlink_to("mpv", "https://github.com/mpv-player/mpv");
        ui.hyperlink_to("FFmpeg", "https://ffmpeg.org/legal.html");
        ui.hyperlink_to("VLC", "https://www.videolan.org/legal.html");
    });
}

pub fn ready(ctx: &Context) -> bool {
    !ctx.data_mut(|d| {
        d.remove_temp::<bool>(egui::Id::new("dado-fonts-pending"))
            .unwrap_or(false)
    })
}

pub fn install(ctx: &Context) {
    let installed = egui::Id::new("dado-fonts-installed");
    if ctx.data(|d| d.get_temp::<bool>(installed)).unwrap_or(false) {
        return;
    }
    let mut defs = FontDefinitions::default();
    for (name, bytes) in [
        (
            "ui-regular",
            include_bytes!("../assets/fonts/SourceSans3-Regular.ttf").as_slice(),
        ),
        (
            "ui-medium",
            include_bytes!("../assets/fonts/SourceSans3-Semibold.ttf").as_slice(),
        ),
        (
            "ui-bold",
            include_bytes!("../assets/fonts/SourceSans3-Bold.ttf").as_slice(),
        ),
    ] {
        defs.font_data
            .insert(name.into(), FontData::from_static(bytes));
        let mut family = vec![name.to_owned()];
        family.extend(defs.families[&FontFamily::Proportional].iter().cloned());
        defs.families.insert(FontFamily::Name(name.into()), family);
    }
    defs.families
        .get_mut(&FontFamily::Proportional)
        .unwrap()
        .insert(0, "ui-regular".into());
    ctx.set_fonts(defs);
    ctx.data_mut(|d| {
        d.insert_temp(installed, true);
        d.insert_temp(egui::Id::new("dado-fonts-pending"), true);
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn projector_font_metrics() {
        for density in [0.75, 1.0, 1.5] {
            let ctx = egui::Context::default();
            super::install(&ctx);
            let mut input = egui::RawInput::default();
            input
                .viewports
                .get_mut(&egui::ViewportId::ROOT)
                .unwrap()
                .native_pixels_per_point = Some(density);
            input.screen_rect = Some(egui::Rect::from_min_size(
                egui::Pos2::ZERO,
                egui::vec2(1920., 1080.) / density,
            ));
            let output = ctx.run(input, |ctx| {
                ctx.fonts(|f| {
                    for family in ["ui-regular", "ui-medium", "ui-bold"] {
                        let font = egui::FontId::new(18., egui::FontFamily::Name(family.into()));
                        let text = "ÄÖÜ ß İğş ı ç é è à ê œ û ì ò ù";
                        let galley = f.layout_no_wrap(text.into(), font, egui::Color32::WHITE);
                        let physical = galley.size() * density;
                        assert!(physical.is_finite() && physical.y > 0.);
                        println!("density={density} {family} {physical:?}");
                    }
                });
            });
            assert!((output.pixels_per_point - density).abs() < 0.01);
        }
    }

    #[test]
    fn ui_fonts_have_turkish_french_and_italian_glyphs() {
        let ctx = egui::Context::default();
        super::install(&ctx);
        let _ = ctx.run(Default::default(), |ctx| {
            ctx.fonts(|fonts| {
                for family in ["ui-regular", "ui-medium", "ui-bold"] {
                    let font = egui::FontId::new(16.0, egui::FontFamily::Name(family.into()));
                    assert!(fonts.has_glyphs(&font, "ğşıİçöüéèàêœûìòù"), "{family}");
                }
            });
        });
    }
}
