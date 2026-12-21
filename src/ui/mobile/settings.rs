//! Playback options specific to the native mobile hosts.

use super::{components, focus, tokens::*};
#[cfg(not(target_os = "ios"))]
use crate::types::HwDec;
use crate::{app::App, types::LiveFormat};
use egui::Ui;

pub fn advanced(app: &mut App, ui: &mut Ui, changed: &mut bool) {
    let language = app.settings.language;
    let mut live_format_changed = false;
    let mut reveal = false;
    #[cfg(target_os = "ios")]
    {
        ui.label(language.text("Player-Oberfläche", "Player interface"));
        ui.horizontal_wrapped(|ui| {
            for (label, native) in [("Dado Player", false), ("Apple Player", true)] {
                let r = components::chip(ui, label, app.settings.ios_native_player == native);
                if focus::clicked(ui, &r) {
                    app.settings.ios_native_player = native;
                    crate::platform::ios::bridge::native_player(native);
                    *changed = true;
                }
            }
        });
        ui.label(language.text("Decoder", "Decoder"));
        ui.horizontal_wrapped(|ui| {
            use crate::types::IosPlaybackEngine as Engine;
            for (label, engine) in [
                (language.text("Automatisch", "Automatic"), Engine::Auto),
                ("Apple AVPlayer", Engine::Apple),
                ("VLC", Engine::Vlc),
            ] {
                let r = components::chip(ui, label, app.settings.ios_playback_engine == engine);
                if focus::clicked(ui, &r) {
                    app.settings.ios_playback_engine = engine;
                    *changed = true;
                }
            }
        });
        ui.small(language.text("Apple-Oberfläche erfordert AVPlayer; dessen unterstützte Formate gelten dann weiterhin.", "The Apple interface requires AVPlayer and supports its formats."));
        ui.label(
            egui::RichText::new(language.text(
                "Gilt ab der nächsten Wiedergabe.",
                "Applies the next time you play something.",
            ))
            .font(reg(FS_CAP))
            .color(muted(ui)),
        );
    }

    if components::stepper_row(
        ui,
        language.text("Puffer", "Buffer"),
        &mut app.settings.cache_secs,
        15,
        15,
        300,
        "s",
    ) {
        *changed = true;
    }
    if components::stepper_row(
        ui,
        language.text("Zeitlimit Netzwerk", "Network timeout"),
        &mut app.settings.network_timeout_s,
        5,
        5,
        120,
        "s",
    ) {
        *changed = true;
    }

    #[cfg(not(target_os = "ios"))]
    {
        // ---- picture ----
        components::section(ui, language.text("Bild", "Picture"));
        let hw: [(HwDec, &str); 3] = [
            (HwDec::AutoSafe, language.text("Automatisch", "Automatic")),
            (HwDec::Auto, language.text("Immer", "Always")),
            (HwDec::Off, language.text("Aus", "Off")),
        ];
        ui.horizontal_wrapped(|ui| {
            for (mode, label) in hw {
                let r = components::chip(ui, label, app.settings.hwdec == mode);
                if focus::clicked(ui, &r) {
                    app.settings.hwdec = mode;
                    *changed = true;
                }
            }
        });
        ui.add_space(8.0);
    }
    // ---- live stream container ----
    components::section(ui, language.text("Live-Format", "Live format"));
    ui.label(
        egui::RichText::new(
            language.text("Wenn Sender nicht starten, hier zwischen MPEG-TS und HLS umschalten. Anbieter schalten nur eines von beiden frei; die Änderung gilt sofort, ohne neu anzumelden.", "If channels fail to start, switch between MPEG-TS and HLS. Your provider may only support one format. The change applies immediately."),
        )
        .font(reg(FS_CAP))
        .color(muted(ui)),
    );
    ui.add_space(6.0);
    ui.horizontal_wrapped(|ui| {
        for fmt in LiveFormat::all() {
            let r = components::chip(ui, fmt.label(language), app.settings.live_format == fmt);
            if focus::clicked(ui, &r) && app.settings.live_format != fmt {
                app.settings.live_format = fmt;
                live_format_changed = true;
                *changed = true;
            }
        }
    });
    ui.add_space(8.0);
    #[cfg(not(target_os = "ios"))]
    if let Some(v) = components::switch_row(
        ui,
        language.text("Entrauschen (deband)", "Debanding"),
        app.settings.deband,
    ) {
        app.settings.deband = v;
        *changed = true;
    }

    {
        components::section(ui, language.text("Netzwerk", "Network"));
        let response = components::field(
            ui,
            language.text("Player-User-Agent", "Player user agent"),
            &mut app.settings.user_agent,
            language.text("Leer = Standard", "Leave blank for default"),
            components::Kb::Text,
            &mut reveal,
        );
        crate::ui::settings::edit_option(ui, &response);
        *changed |= response.changed();
        #[cfg(target_os = "ios")]
        ui.small(language.text(
            "Ein eigener Player-User-Agent wird ab iOS 16 unterstützt.",
            "A custom player user agent requires iOS 16 or later.",
        ));
    }
    if live_format_changed {
        app.apply_live_format();
    }
}
