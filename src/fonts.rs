//! Bundled, identical UI typography on iOS, Android and Windows.
//! Source Sans 3 static weights, SIL OFL; see assets/fonts/LICENSE.md.
use egui::{Context, FontData, FontDefinitions, FontFamily};

fn license_section(
    ui: &mut egui::Ui,
    id_source: impl std::hash::Hash,
    title: &str,
    add_body: impl FnOnce(&mut egui::Ui),
) {
    let id = ui.make_persistent_id(id_source);
    let mut state =
        egui::collapsing_header::CollapsingState::load_with_default_open(ui.ctx(), id, false);
    let open = state.is_open();
    let label = format!("{} {title}", if open { "▾" } else { "▸" });
    let min_h = if cfg!(target_os = "android") {
        44.0
    } else {
        0.0
    };
    let header = ui.add(
        egui::Button::new(egui::RichText::new(label).strong())
            .frame(false)
            .min_size(egui::vec2(0.0, min_h)),
    );
    let toggled = if cfg!(target_os = "android") || crate::ui::mobile::focus::active() {
        crate::ui::mobile::focus::clicked(ui, &header)
    } else {
        header.clicked()
    };
    if toggled {
        state.toggle(ui);
    }
    state.show_body_indented(&header, ui, add_body);
}

fn license_link(ui: &mut egui::Ui, label: &str, url: &str) {
    let min_h = if cfg!(target_os = "android") {
        44.0
    } else {
        0.0
    };
    let link = ui.add_sized([0.0, min_h], egui::Link::new(label));
    let clicked = if cfg!(target_os = "android") || crate::ui::mobile::focus::active() {
        crate::ui::mobile::focus::clicked(ui, &link)
    } else {
        link.clicked()
    };
    if clicked {
        crate::platform::open_url(ui.ctx(), url);
    }
}

pub fn license(ui: &mut egui::Ui, language: crate::types::AppLanguage) {
    license_section(
        ui,
        "font-license-source-sans-3",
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
    license_section(
        ui,
        "player-licenses",
        language.text("Lizenzen · mpv, FFmpeg, VLC", "Licenses · mpv, FFmpeg, VLC"),
        |ui| {
            #[cfg(windows)]
            ui.label(language.text(
                "Dado Player nutzt libmpv (LGPL 2.1+) mit FFmpeg (LGPL 3+) und VLC (LGPL 2.1+, einzelne Module GPL 2+) als getrennte Bibliotheken. Die Lizenztexte und Quellenangaben liegen im Programmordner in MPV-Notices.txt und VLC-Notices.txt.",
                "Dado Player uses libmpv (LGPL 2.1+) with FFmpeg (LGPL 3+) and VLC (LGPL 2.1+, some modules GPL 2+) as separate libraries. License texts and sources are in MPV-Notices.txt and VLC-Notices.txt in the program folder.",
            ));
            #[cfg(target_os = "android")]
            {
                if crate::platform::android::jni_bridge::is_play_store_build() {
                    ui.label(language.text(
                        "Google Play enthält mpv und FFmpeg unter LGPL-3.0-or-later sowie LibVLC unter LGPL.",
                        "Google Play includes mpv and FFmpeg under LGPL-3.0-or-later and LibVLC under LGPL.",
                    ));
                    license_section(ui, "license-lgpl-3", "LGPL 3.0", |ui| {
                        ui.label(include_str!("../packaging/licenses/mpv/LGPL-3.0.txt"));
                    });
                } else {
                    ui.label(language.text(
                        "Dieses Android-Paket enthält mpv und FFmpeg mit GPL-Bestandteilen (GPL-3.0-or-later) und das LibVLC-Paket von VideoLAN mit LGPL- und GPL-Bestandteilen.",
                        "This Android package includes mpv and FFmpeg with GPL components (GPL-3.0-or-later) and VideoLAN's LibVLC package with LGPL and GPL components.",
                    ));
                    license_section(ui, "license-gpl-3", "GPL 3.0", |ui| {
                        ui.label(include_str!("../packaging/licenses/mpv/GPL-3.0.txt"));
                    });
                    ui.label(include_str!(
                        "../android/app/src/main/assets/VLC-Notices.txt"
                    ));
                }
                license_section(ui, "license-lgpl-21-vlc", "LGPL 2.1 · LibVLC", |ui| {
                    ui.label(include_str!(
                        "../android/app/src/main/assets/VLC-COPYING.txt"
                    ));
                });
                license_link(
                    ui,
                    language.text("Quellen und Build-Anleitungen", "Sources and build recipes"),
                    "https://github.com/tariktech7/dado-player",
                );
            }
            license_link(ui, "mpv", "https://github.com/mpv-player/mpv");
            license_link(ui, "FFmpeg", "https://ffmpeg.org/legal.html");
            license_link(ui, "VLC", "https://www.videolan.org/legal.html");
        },
    );
}

pub fn ready(ctx: &Context) -> bool {
    !ctx.data_mut(|d| {
        d.remove_temp::<bool>(egui::Id::new("dado-fonts-pending"))
            .unwrap_or(false)
    })
}

/// Maximum accepted size for a system font file (guards against huge CJK collections).
#[cfg(any(target_os = "android", test))]
const MAX_SYSTEM_FONT_BYTES: usize = 16 * 1024 * 1024;

#[cfg(any(target_os = "android", test))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum WeightSlot {
    Regular,
    Medium,
    Bold,
}

#[cfg(any(target_os = "android", test))]
impl WeightSlot {
    fn accepts_weight_class(self, weight: u16) -> bool {
        match self {
            WeightSlot::Regular => (350..=500).contains(&weight),
            WeightSlot::Medium => (480..=650).contains(&weight),
            WeightSlot::Bold => weight >= 650,
        }
    }
}

/// Validates that `bytes` is a standalone, non-variable SFNT (TTF/OTF) font
/// with intact required tables and the expected weight class.
///
/// `epaint 0.27.2` calls `ab_glyph` with `.unwrap_or_else(|e| panic!(...))` and
/// does not apply variable-font `wght` variation axes (`fvar`), so variable or
/// corrupt system fonts MUST be rejected before reaching `FontDefinitions`.
#[cfg(any(target_os = "android", test))]
fn validate_static_sfnt(bytes: &[u8], expected: WeightSlot) -> Result<(), &'static str> {
    if bytes.len() < 12 {
        return Err("file too short");
    }
    if bytes.len() > MAX_SYSTEM_FONT_BYTES {
        return Err("file too large");
    }
    let sfnt = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    if sfnt == u32::from_be_bytes(*b"ttcf") {
        return Err("font collection not supported");
    }
    let is_ttf = sfnt == 0x0001_0000 || sfnt == u32::from_be_bytes(*b"true");
    let is_cff = sfnt == u32::from_be_bytes(*b"OTTO");
    if !is_ttf && !is_cff {
        return Err("unknown sfnt signature");
    }
    let num_tables = u16::from_be_bytes([bytes[4], bytes[5]]) as usize;
    let dir_end = 12usize
        .checked_add(num_tables.checked_mul(16).ok_or("table count overflow")?)
        .ok_or("table directory overflow")?;
    if num_tables == 0 || dir_end > bytes.len() {
        return Err("truncated table directory");
    }

    let mut has_head = false;
    let mut has_hhea = false;
    let mut has_maxp = false;
    let mut has_hmtx = false;
    let mut has_cmap = false;
    let mut has_glyf = false;
    let mut has_loca = false;
    let mut has_cff = false;
    let mut os2_weight = None;

    for i in 0..num_tables {
        let base = 12 + i * 16;
        let tag = &bytes[base..base + 4];
        let offset = u32::from_be_bytes([
            bytes[base + 8],
            bytes[base + 9],
            bytes[base + 10],
            bytes[base + 11],
        ]) as usize;
        let length = u32::from_be_bytes([
            bytes[base + 12],
            bytes[base + 13],
            bytes[base + 14],
            bytes[base + 15],
        ]) as usize;
        let end = offset.checked_add(length).ok_or("table offset overflow")?;
        if end > bytes.len() {
            return Err("table extends past EOF");
        }
        match tag {
            b"fvar" => return Err("variable font has no wght axis support in ab_glyph"),
            b"head" => {
                if length < 54 {
                    return Err("head table too short");
                }
                let magic = u32::from_be_bytes([
                    bytes[offset + 12],
                    bytes[offset + 13],
                    bytes[offset + 14],
                    bytes[offset + 15],
                ]);
                if magic != 0x5F0F_3CF5 {
                    return Err("invalid head magic");
                }
                has_head = true;
            }
            b"hhea" => has_hhea = length >= 36,
            b"maxp" => has_maxp = length >= 6,
            b"hmtx" => has_hmtx = length >= 4,
            b"cmap" => has_cmap = length >= 4,
            b"glyf" => has_glyf = length > 0,
            b"loca" => has_loca = length >= 4,
            b"CFF " => has_cff = length > 0,
            b"OS/2" if length >= 6 => {
                os2_weight = Some(u16::from_be_bytes([bytes[offset + 4], bytes[offset + 5]]));
            }
            _ => {}
        }
    }

    if !(has_head && has_hhea && has_maxp && has_hmtx && has_cmap) {
        return Err("missing required sfnt table");
    }
    if !(has_cff || (has_glyf && has_loca)) {
        return Err("missing glyph outline tables");
    }
    if let Some(weight) = os2_weight {
        if !expected.accepts_weight_class(weight) {
            return Err("unexpected OS/2 weight class");
        }
    } else if expected != WeightSlot::Regular {
        return Err("missing OS/2 weight class for non-regular slot");
    }
    Ok(())
}

/// Verifies that `epaint` (`ab_glyph`) can parse and shape basic UI text from
/// `bytes` without panicking, catching corrupt outline tables that pass header checks.
#[cfg(any(target_os = "android", test))]
fn probe_font_bytes(bytes: &[u8], expected: WeightSlot) -> Result<(), &'static str> {
    validate_static_sfnt(bytes, expected)?;
    let probe_bytes = bytes.to_vec();
    let ok = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let mut defs = FontDefinitions::default();
        defs.font_data
            .insert("probe".into(), FontData::from_owned(probe_bytes));
        defs.families
            .insert(FontFamily::Name("probe".into()), vec!["probe".into()]);
        let fonts = egui::epaint::text::Fonts::new(1.0, 2048, defs);
        let id = egui::FontId::new(16.0, FontFamily::Name("probe".into()));
        let has_latin = fonts.has_glyphs(
            &id,
            "AaBbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUuVvWwXxYyZz0123456789ÄÖÜäöüß",
        );
        if !has_latin {
            return false;
        }
        let galley =
            fonts.layout_no_wrap("Dado Player 01:23 ÄÖÜß".into(), id, egui::Color32::WHITE);
        galley.size().x > 0.0 && galley.size().y > 0.0
    }))
    .unwrap_or(false);
    if ok {
        Ok(())
    } else {
        Err("epaint failed to parse or layout font")
    }
}

#[cfg(any(target_os = "android", test))]
fn load_first_valid_font(candidates: &[&str], expected: WeightSlot) -> Option<Vec<u8>> {
    for path in candidates {
        let Ok(meta) = std::fs::metadata(path) else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_SYSTEM_FONT_BYTES as u64 {
            continue;
        }
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        if probe_font_bytes(&bytes, expected).is_ok() {
            return Some(bytes);
        }
    }
    None
}

#[cfg(any(target_os = "android", test))]
fn load_system_font_set(
    regular_paths: &[&str],
    medium_paths: &[&str],
    bold_paths: &[&str],
) -> Option<[Vec<u8>; 3]> {
    let regular = load_first_valid_font(regular_paths, WeightSlot::Regular)?;
    let bold = load_first_valid_font(bold_paths, WeightSlot::Bold)?;
    let medium =
        load_first_valid_font(medium_paths, WeightSlot::Medium).unwrap_or_else(|| bold.clone());
    Some([regular, medium, bold])
}

#[cfg(target_os = "android")]
const ANDROID_REGULAR_CANDIDATES: &[&str] = &[
    "/system/fonts/RobotoStatic-Regular.ttf",
    "/system/fonts/Roboto-Regular.ttf",
    "/system/fonts/NotoSans-Regular.ttf",
];
#[cfg(target_os = "android")]
const ANDROID_MEDIUM_CANDIDATES: &[&str] = &[
    "/system/fonts/RobotoStatic-Medium.ttf",
    "/system/fonts/Roboto-Medium.ttf",
    "/system/fonts/Roboto-SemiBold.ttf",
    "/system/fonts/NotoSans-Medium.ttf",
];
#[cfg(target_os = "android")]
const ANDROID_BOLD_CANDIDATES: &[&str] = &[
    "/system/fonts/RobotoStatic-Bold.ttf",
    "/system/fonts/Roboto-Bold.ttf",
    "/system/fonts/NotoSans-Bold.ttf",
];

fn build_font_definitions(system_fonts: Option<[Vec<u8>; 3]>) -> FontDefinitions {
    let mut defs = FontDefinitions::default();
    let default_prop = defs.families[&FontFamily::Proportional].clone();
    let bundled = [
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
    ];
    let system_names = ["sys-regular", "sys-medium", "sys-bold"];
    let has_system = system_fonts.is_some();
    if let Some([regular, medium, bold]) = system_fonts {
        for (name, bytes) in system_names.into_iter().zip([regular, medium, bold]) {
            defs.font_data
                .insert(name.into(), FontData::from_owned(bytes));
        }
    }
    for (idx, (name, bytes)) in bundled.into_iter().enumerate() {
        defs.font_data
            .insert(name.into(), FontData::from_static(bytes));
        let mut family = Vec::with_capacity(default_prop.len() + 2);
        if has_system {
            family.push(system_names[idx].to_owned());
        }
        family.push(name.to_owned());
        family.extend(default_prop.iter().cloned());
        defs.families.insert(FontFamily::Name(name.into()), family);
    }
    let prop = defs.families.get_mut(&FontFamily::Proportional).unwrap();
    prop.insert(0, "ui-regular".into());
    if has_system {
        prop.insert(0, "sys-regular".into());
    }
    defs
}

pub fn install(ctx: &Context) {
    let installed = egui::Id::new("dado-fonts-installed");
    if ctx.data(|d| d.get_temp::<bool>(installed)).unwrap_or(false) {
        return;
    }
    #[cfg(target_os = "android")]
    let system_fonts = load_system_font_set(
        ANDROID_REGULAR_CANDIDATES,
        ANDROID_MEDIUM_CANDIDATES,
        ANDROID_BOLD_CANDIDATES,
    );
    #[cfg(not(target_os = "android"))]
    let system_fonts = None;
    #[cfg(target_os = "android")]
    eprintln!(
        "dado: fonts={} ppp={:.3}",
        if system_fonts.is_some() {
            "android-static-system+source-sans-3-fallback"
        } else {
            "bundled-source-sans-3"
        },
        ctx.pixels_per_point()
    );
    let defs = build_font_definitions(system_fonts);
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

    #[test]
    fn corrupt_and_variable_fonts_are_rejected_without_panicking() {
        assert!(super::validate_static_sfnt(&[], super::WeightSlot::Regular).is_err());
        assert!(
            super::validate_static_sfnt(b"not a font file at all", super::WeightSlot::Regular)
                .is_err()
        );
        // Bogus sfnt header claiming 500 tables past EOF.
        let mut trunc = vec![0x00, 0x01, 0x00, 0x00, 0x01, 0xF4, 0, 0, 0, 0, 0, 0];
        trunc.extend_from_slice(&[0u8; 32]);
        assert!(super::validate_static_sfnt(&trunc, super::WeightSlot::Regular).is_err());
        assert!(super::probe_font_bytes(&trunc, super::WeightSlot::Regular).is_err());

        // Bundled static Source Sans 3 weights must all pass with matching weight classes.
        let regular = include_bytes!("../assets/fonts/SourceSans3-Regular.ttf");
        let semibold = include_bytes!("../assets/fonts/SourceSans3-Semibold.ttf");
        let bold = include_bytes!("../assets/fonts/SourceSans3-Bold.ttf");
        assert!(super::probe_font_bytes(regular, super::WeightSlot::Regular).is_ok());
        assert!(super::probe_font_bytes(semibold, super::WeightSlot::Medium).is_ok());
        assert!(super::probe_font_bytes(bold, super::WeightSlot::Bold).is_ok());
        assert!(super::validate_static_sfnt(regular, super::WeightSlot::Bold).is_err());

        // Real variable font check on Windows hosts (SegUIVar.ttf contains an `fvar` table).
        #[cfg(windows)]
        if let Ok(var_bytes) = std::fs::read(r"C:\Windows\Fonts\SegUIVar.ttf") {
            let err = super::validate_static_sfnt(&var_bytes, super::WeightSlot::Regular)
                .expect_err("variable font must be rejected");
            assert!(err.contains("variable"), "unexpected error: {err}");
        }
        assert!(
            super::load_first_valid_font(&["/does/not/exist.ttf"], super::WeightSlot::Regular)
                .is_none()
        );
        assert!(super::load_system_font_set(
            &["/does/not/exist.ttf"],
            &["/does/not/exist.ttf"],
            &["/does/not/exist.ttf"],
        )
        .is_none());
        // With a validated system set, each weight puts system first and keeps Source Sans 3 as fallback.
        let defs = super::build_font_definitions(Some([
            regular.to_vec(),
            semibold.to_vec(),
            bold.to_vec(),
        ]));
        assert_eq!(
            &defs.families[&egui::FontFamily::Proportional][..2],
            &["sys-regular".to_owned(), "ui-regular".to_owned()]
        );
        assert_eq!(
            &defs.families[&egui::FontFamily::Name("ui-medium".into())][..2],
            &["sys-medium".to_owned(), "ui-medium".to_owned()]
        );
        assert_eq!(
            &defs.families[&egui::FontFamily::Name("ui-bold".into())][..2],
            &["sys-bold".to_owned(), "ui-bold".to_owned()]
        );
        let fallback_defs = super::build_font_definitions(None);
        assert_eq!(
            fallback_defs.families[&egui::FontFamily::Proportional][0],
            "ui-regular"
        );
    }

    /// Generates real `epaint`/`ab_glyph` software-rasterized comparison PNGs under
    /// `docs/history/bilder-schrift/`. Run explicitly with:
    /// `cargo test --locked --lib fonts::tests::render_font_comparison_images -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn render_font_comparison_images() {
        use egui::{pos2, vec2, Color32, FontData, FontDefinitions, FontFamily, FontId, Rect};
        use std::path::PathBuf;

        fn build_defs(
            regular: Vec<u8>,
            medium: Vec<u8>,
            bold: Vec<u8>,
            body_uses_medium: bool,
        ) -> FontDefinitions {
            let mut defs = FontDefinitions::default();
            for (name, bytes) in [
                ("ui-regular", regular),
                ("ui-medium", medium),
                ("ui-bold", bold),
            ] {
                defs.font_data
                    .insert(name.into(), FontData::from_owned(bytes));
                let mut family = vec![name.to_owned()];
                family.extend(defs.families[&FontFamily::Proportional].iter().cloned());
                defs.families.insert(FontFamily::Name(name.into()), family);
            }
            let body_face = if body_uses_medium {
                "ui-medium"
            } else {
                "ui-regular"
            };
            defs.families
                .get_mut(&FontFamily::Proportional)
                .unwrap()
                .insert(0, body_face.into());
            defs
        }

        fn apply_delta(
            atlas: &mut Vec<u8>,
            atlas_w: &mut usize,
            atlas_h: &mut usize,
            delta: &egui::epaint::ImageDelta,
        ) {
            let [dw, dh] = delta.image.size();
            let pixels: Vec<u8> = match &delta.image {
                egui::ImageData::Font(img) => {
                    img.srgba_pixels(None).flat_map(|c| c.to_array()).collect()
                }
                egui::ImageData::Color(img) => {
                    img.pixels.iter().flat_map(|c| c.to_array()).collect()
                }
            };
            match delta.pos {
                None => {
                    *atlas_w = dw;
                    *atlas_h = dh;
                    *atlas = pixels;
                }
                Some([px, py]) => {
                    for y in 0..dh {
                        for x in 0..dw {
                            let si = (y * dw + x) * 4;
                            let di = ((py + y) * *atlas_w + (px + x)) * 4;
                            if di + 4 <= atlas.len() {
                                atlas[di..di + 4].copy_from_slice(&pixels[si..si + 4]);
                            }
                        }
                    }
                }
            }
        }

        fn sample_bilinear(atlas: &[u8], w: usize, h: usize, u: f32, v: f32) -> [f32; 4] {
            if w == 0 || h == 0 || atlas.is_empty() {
                return [1.0, 1.0, 1.0, 1.0];
            }
            let fx = (u * w as f32 - 0.5).clamp(0.0, (w - 1) as f32);
            let fy = (v * h as f32 - 0.5).clamp(0.0, (h - 1) as f32);
            let x0 = fx.floor() as usize;
            let y0 = fy.floor() as usize;
            let x1 = (x0 + 1).min(w - 1);
            let y1 = (y0 + 1).min(h - 1);
            let tx = fx - x0 as f32;
            let ty = fy - y0 as f32;
            let px = |x: usize, y: usize| -> [f32; 4] {
                let i = (y * w + x) * 4;
                [
                    atlas[i] as f32 / 255.0,
                    atlas[i + 1] as f32 / 255.0,
                    atlas[i + 2] as f32 / 255.0,
                    atlas[i + 3] as f32 / 255.0,
                ]
            };
            let a = px(x0, y0);
            let b = px(x1, y0);
            let c = px(x0, y1);
            let d = px(x1, y1);
            let mut out = [0.0; 4];
            for ch in 0..4 {
                let top = a[ch] + (b[ch] - a[ch]) * tx;
                let bot = c[ch] + (d[ch] - c[ch]) * tx;
                out[ch] = top + (bot - top) * ty;
            }
            out
        }

        fn rasterize(
            w: u32,
            h: u32,
            ppp: f32,
            prims: &[egui::ClippedPrimitive],
            atlas: &[u8],
            atlas_w: usize,
            atlas_h: usize,
        ) -> image::RgbaImage {
            let mut fb = vec![0.0f32; (w * h * 4) as usize];
            let bg = crate::theme::BG_DARK;
            for p in fb.as_chunks_mut::<4>().0 {
                p[0] = bg.r() as f32 / 255.0;
                p[1] = bg.g() as f32 / 255.0;
                p[2] = bg.b() as f32 / 255.0;
                p[3] = 1.0;
            }
            let edge = |ax: f32, ay: f32, bx: f32, by: f32, px: f32, py: f32| {
                (px - ax) * (by - ay) - (py - ay) * (bx - ax)
            };
            for cp in prims {
                let egui::epaint::Primitive::Mesh(mesh) = &cp.primitive else {
                    continue;
                };
                if mesh.texture_id != egui::TextureId::Managed(0) {
                    continue;
                }
                let clip_min_x = (cp.clip_rect.left() * ppp).floor().max(0.0) as i32;
                let clip_min_y = (cp.clip_rect.top() * ppp).floor().max(0.0) as i32;
                let clip_max_x = (cp.clip_rect.right() * ppp).ceil().min(w as f32) as i32;
                let clip_max_y = (cp.clip_rect.bottom() * ppp).ceil().min(h as f32) as i32;
                for tri in mesh.indices.as_chunks::<3>().0 {
                    let v0 = &mesh.vertices[tri[0] as usize];
                    let v1 = &mesh.vertices[tri[1] as usize];
                    let v2 = &mesh.vertices[tri[2] as usize];
                    let (x0, y0) = (v0.pos.x * ppp, v0.pos.y * ppp);
                    let (x1, y1) = (v1.pos.x * ppp, v1.pos.y * ppp);
                    let (x2, y2) = (v2.pos.x * ppp, v2.pos.y * ppp);
                    let area = edge(x0, y0, x1, y1, x2, y2);
                    if area.abs() < 1e-6 {
                        continue;
                    }
                    let min_x = x0.min(x1).min(x2).floor() as i32;
                    let max_x = x0.max(x1).max(x2).ceil() as i32;
                    let min_y = y0.min(y1).min(y2).floor() as i32;
                    let max_y = y0.max(y1).max(y2).ceil() as i32;
                    let sx = min_x.max(clip_min_x);
                    let ex = max_x.min(clip_max_x - 1);
                    let sy = min_y.max(clip_min_y);
                    let ey = max_y.min(clip_max_y - 1);
                    for py in sy..=ey {
                        let pcy = py as f32 + 0.5;
                        for px in sx..=ex {
                            let pcx = px as f32 + 0.5;
                            let w0 = edge(x1, y1, x2, y2, pcx, pcy) / area;
                            let w1 = edge(x2, y2, x0, y0, pcx, pcy) / area;
                            let w2 = edge(x0, y0, x1, y1, pcx, pcy) / area;
                            if w0 >= 0.0 && w1 >= 0.0 && w2 >= 0.0 {
                                let u = w0 * v0.uv.x + w1 * v1.uv.x + w2 * v2.uv.x;
                                let v = w0 * v0.uv.y + w1 * v1.uv.y + w2 * v2.uv.y;
                                let t = sample_bilinear(atlas, atlas_w, atlas_h, u, v);
                                let vc = [
                                    (w0 * v0.color.r() as f32
                                        + w1 * v1.color.r() as f32
                                        + w2 * v2.color.r() as f32)
                                        / 255.0,
                                    (w0 * v0.color.g() as f32
                                        + w1 * v1.color.g() as f32
                                        + w2 * v2.color.g() as f32)
                                        / 255.0,
                                    (w0 * v0.color.b() as f32
                                        + w1 * v1.color.b() as f32
                                        + w2 * v2.color.b() as f32)
                                        / 255.0,
                                    (w0 * v0.color.a() as f32
                                        + w1 * v1.color.a() as f32
                                        + w2 * v2.color.a() as f32)
                                        / 255.0,
                                ];
                                let src = [vc[0] * t[0], vc[1] * t[1], vc[2] * t[2], vc[3] * t[3]];
                                let di = ((py as u32 * w + px as u32) * 4) as usize;
                                let inv = 1.0 - src[3];
                                fb[di] = src[0] + fb[di] * inv;
                                fb[di + 1] = src[1] + fb[di + 1] * inv;
                                fb[di + 2] = src[2] + fb[di + 2] * inv;
                                fb[di + 3] = (src[3] + fb[di + 3] * inv).min(1.0);
                            }
                        }
                    }
                }
            }
            let raw: Vec<u8> = fb
                .iter()
                .map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)
                .collect();
            image::RgbaImage::from_raw(w, h, raw).expect("valid rgba image")
        }

        fn measure_softness(img: &image::RgbaImage, region: (u32, u32, u32, u32)) -> (f32, f32) {
            let bg = crate::theme::BG_DARK;
            let bg_l = 0.2126 * bg.r() as f32 + 0.7152 * bg.g() as f32 + 0.0722 * bg.b() as f32;
            let fg_l = 0.2126 * 239.0 + 0.7152 * 245.0 + 0.0722 * 255.0;
            let span = (fg_l - bg_l).max(1.0);
            let mut active = 0usize;
            let mut mid_gray = 0usize;
            let mut cov_sum = 0.0f32;
            let (rx, ry, rw, rh) = region;
            for y in ry..(ry + rh).min(img.height()) {
                for x in rx..(rx + rw).min(img.width()) {
                    let p = img.get_pixel(x, y);
                    let l = 0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32;
                    let cov = ((l - bg_l) / span).clamp(0.0, 1.0);
                    if cov > 0.05 {
                        active += 1;
                        cov_sum += cov;
                        if (0.15..0.85).contains(&cov) {
                            mid_gray += 1;
                        }
                    }
                }
            }
            if active == 0 {
                (0.0, 0.0)
            } else {
                (cov_sum / active as f32, mid_gray as f32 / active as f32)
            }
        }

        fn render_case(
            label: &str,
            defs: FontDefinitions,
            rw: u32,
            rh: u32,
            ppp: f32,
            upscale_to_1080p: bool,
        ) -> image::RgbaImage {
            let ctx = egui::Context::default();
            ctx.set_fonts(defs);
            let mut atlas = Vec::new();
            let (mut aw, mut ah) = (0usize, 0usize);
            let screen = Rect::from_min_size(egui::Pos2::ZERO, vec2(rw as f32, rh as f32) / ppp);
            let mut last_prims = Vec::new();
            let mut last_scale = 1.0f32;
            for _ in 0..2 {
                let mut input = egui::RawInput::default();
                input
                    .viewports
                    .get_mut(&egui::ViewportId::ROOT)
                    .unwrap()
                    .native_pixels_per_point = Some(ppp);
                input.screen_rect = Some(screen);
                let out = ctx.run(input, |ctx| {
                    let s = crate::ui::desktop::scale(ctx);
                    last_scale = s;
                    crate::theme::apply(ctx, true);
                    egui::CentralPanel::default()
                        .frame(egui::Frame::none().fill(crate::theme::BG_DARK))
                        .show(ctx, |ui| {
                            let pad = 32.0 * s;
                            let painter = ui.painter();
                            let card = Rect::from_min_max(
                                pos2(pad, pad),
                                pos2(screen.right() - pad, screen.bottom() - pad),
                            );
                            painter.rect_stroke(card, 12.0 * s, egui::Stroke::new(1.0_f32, Color32::from_rgb(0x26, 0x38, 0x50)));
                            let x = card.left() + 28.0 * s;
                            let mut y = card.top() + 24.0 * s;
                            let mut line = |txt: String, font: FontId, color: Color32, step: f32| {
                                painter.text(pos2(x, y), egui::Align2::LEFT_TOP, txt, font, color);
                                y += step;
                            };
                            let text = crate::theme::TEXT_DARK;
                            let muted = crate::theme::MUTED_DARK;
                            line(
                                format!("{label}  ·  {rw}x{rh}  ·  ppp={ppp:.3}  ·  desktop::scale={s:.3}"),
                                FontId::new(32.0 * s, FontFamily::Name("ui-bold".into())),
                                text,
                                46.0 * s,
                            );
                            line(
                                "Live-TV · Spielfilme · Serien · Einstellungen · Favoriten".into(),
                                FontId::new(22.0 * s, FontFamily::Name("ui-medium".into())),
                                crate::theme::ACCENT,
                                36.0 * s,
                            );
                            line(
                                format!("Fließtext 22*s ({:.1} px): Das Erste HD – Tagesschau um 20:00 Uhr, Nachrichten aus aller Welt.", 22.0 * s * ppp),
                                FontId::proportional(22.0 * s),
                                text,
                                34.0 * s,
                            );
                            line(
                                format!("EPG 20*s ({:.1} px): Spielfilm · Abenteuer, Drama · 20:15 – 22:05 · Dolby Digital 5.1", 20.0 * s * ppp),
                                FontId::proportional(20.0 * s),
                                muted,
                                32.0 * s,
                            );
                            line(
                                format!("Fest 16 pt ({:.1} px): Benutzername, Passwort, Playlist-Adresse und EPG-Link prüfen.", 16.0 * ppp),
                                FontId::proportional(16.0),
                                text,
                                28.0 * s.max(0.85),
                            );
                            line(
                                format!("Fest 14 pt ({:.1} px): Verfügbare Tonspuren: Deutsch (AC-3), English (AAC), Français, Italiano.", 14.0 * ppp),
                                FontId::proportional(14.0),
                                text,
                                24.0 * s.max(0.85),
                            );
                            line(
                                format!("Fest 12 pt ({:.1} px): ÄÖÜäöüß İğşıçöü éèàêœûìòù · 01:23:45 / 02:10:00", 12.0 * ppp),
                                FontId::proportional(12.0),
                                muted,
                                21.0 * s.max(0.85),
                            );
                            line(
                                format!("Fest 11 pt ({:.1} px): Hinweis: Kleine Statuszeile ohne Hinting bei niedriger Dichte.", 11.0 * ppp),
                                FontId::proportional(11.0),
                                muted,
                                22.0 * s.max(0.85),
                            );
                            // Also paint channel rows styled like Live-TV for realistic visual comparison.
                            y += 14.0 * s;
                            let row_h = (64.0 * s).max(34.0);
                            for (idx, (ch, prog)) in [
                                ("01  ZDF HD", "heute-show · Satire · 22:30 – 23:05"),
                                ("02  ARTE HD", "Dokumentation · Geschichte Europas · 20:15 – 21:45"),
                                ("03  TRT 1 HD", "Akşam Haberleri · İğşıçöü · 19:00 – 20:00"),
                            ]
                            .into_iter()
                            .enumerate()
                            {
                                let rr = Rect::from_min_size(pos2(x, y), vec2(card.width() - 56.0 * s, row_h));
                                let bg = if idx == 0 {
                                    crate::theme::ACCENT_DIM
                                } else {
                                    crate::theme::CARD_DARK
                                };
                                painter.rect_filled(rr, 8.0 * s, bg);
                                painter.text(
                                    pos2(rr.left() + 18.0 * s, rr.center().y - 12.0 * s),
                                    egui::Align2::LEFT_CENTER,
                                    ch,
                                    FontId::new(22.0 * s, FontFamily::Name("ui-medium".into())),
                                    text,
                                );
                                painter.text(
                                    pos2(rr.left() + 18.0 * s, rr.center().y + 12.0 * s),
                                    egui::Align2::LEFT_CENTER,
                                    prog,
                                    FontId::proportional(18.0 * s),
                                    muted,
                                );
                                y += row_h + 10.0 * s;
                            }
                            let btn = Rect::from_min_size(pos2(x, y + 12.0 * s), vec2(220.0 * s, 52.0 * s));
                            painter.rect_filled(btn, 10.0 * s, crate::theme::ACCENT_FILL);
                            painter.text(
                                btn.center(),
                                egui::Align2::CENTER_CENTER,
                                "Jetzt abspielen",
                                FontId::new(22.0 * s, FontFamily::Name("ui-bold".into())),
                                Color32::WHITE,
                            );
                        });
                });
                for (id, delta) in &out.textures_delta.set {
                    if *id == egui::TextureId::Managed(0) {
                        apply_delta(&mut atlas, &mut aw, &mut ah, delta);
                    }
                }
                last_prims = ctx.tessellate(out.shapes, out.pixels_per_point);
            }
            let raw_img = rasterize(rw, rh, ppp, &last_prims, &atlas, aw, ah);
            let final_img = if upscale_to_1080p && (rw != 1920 || rh != 1080) {
                image::imageops::resize(&raw_img, 1920, 1080, image::imageops::FilterType::Triangle)
            } else {
                raw_img
            };
            let (mean_cov, mid_ratio) = measure_softness(&final_img, (40, 40, 1600, 430));
            println!(
                "FONT_METRIC label={label} render={rw}x{rh} ppp={ppp:.5} scale={last_scale:.3} atlas={aw}x{ah} body_px={:.2} raw_14pt_px={:.2} mean_cov={mean_cov:.3} mid_gray_ratio={mid_ratio:.3}",
                22.0 * last_scale * ppp,
                14.0 * ppp
            );
            final_img
        }

        let out_dir = std::env::var_os("DADO_FONT_OUT_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("docs/history/bilder-schrift")
            });
        std::fs::create_dir_all(&out_dir).expect("create docs/history/bilder-schrift");

        let ss_reg = include_bytes!("../assets/fonts/SourceSans3-Regular.ttf").to_vec();
        let ss_med = include_bytes!("../assets/fonts/SourceSans3-Semibold.ttf").to_vec();
        let ss_bld = include_bytes!("../assets/fonts/SourceSans3-Bold.ttf").to_vec();

        let segoe = (
            std::fs::read(r"C:\Windows\Fonts\segoeui.ttf"),
            std::fs::read(r"C:\Windows\Fonts\seguisb.ttf"),
            std::fs::read(r"C:\Windows\Fonts\segoeuib.ttf"),
        );
        let has_segoe = segoe.0.is_ok() && segoe.1.is_ok() && segoe.2.is_ok();

        let cases = [
            ("1080p-ppp1.00", 1920, 1080, 1.0f32, false),
            ("1080p-ppp1.33", 1920, 1080, 213.0 / 160.0, false),
            ("1080p-ppp1.50", 1920, 1080, 1.5, false),
            ("1080p-ppp2.00", 1920, 1080, 2.0, false),
            ("720p-auf-1080p", 1280, 720, 1.0, true),
            ("540p-auf-1080p", 960, 540, 1.0, true),
        ];

        let mut crops: Vec<(&str, image::RgbaImage)> = Vec::new();
        for (suffix, rw, rh, ppp, up) in cases {
            let img = render_case(
                "Source Sans 3",
                build_defs(ss_reg.clone(), ss_med.clone(), ss_bld.clone(), false),
                rw,
                rh,
                ppp,
                up,
            );
            img.save(out_dir.join(format!("source-sans-3-{suffix}.png")))
                .expect("save source sans png");
            if matches!(
                suffix,
                "1080p-ppp1.00" | "1080p-ppp1.33" | "720p-auf-1080p" | "540p-auf-1080p"
            ) {
                let c = image::imageops::crop_imm(&img, 55, 110, 420, 180).to_image();
                crops.push((suffix, c));
            }
            if has_segoe {
                let img_sys = render_case(
                    "Segoe UI (Windows-Ersatz)",
                    build_defs(
                        segoe.0.as_ref().unwrap().clone(),
                        segoe.1.as_ref().unwrap().clone(),
                        segoe.2.as_ref().unwrap().clone(),
                        false,
                    ),
                    rw,
                    rh,
                    ppp,
                    up,
                );
                img_sys
                    .save(out_dir.join(format!("system-ersatz-segoe-ui-{suffix}.png")))
                    .expect("save segoe png");
                if suffix == "1080p-ppp1.00" {
                    let c = image::imageops::crop_imm(&img_sys, 55, 110, 420, 180).to_image();
                    crops.push(("segoe-1080p-1.00", c));
                }
            }
        }
        let ss_medium_body = render_case(
            "Source Sans 3 (Body=Semibold)",
            build_defs(ss_reg, ss_med, ss_bld, true),
            1920,
            1080,
            1.0,
            false,
        );
        ss_medium_body
            .save(out_dir.join("source-sans-3-body-medium-1080p-ppp1.00.png"))
            .expect("save body medium png");
        crops.push((
            "ss3-body-medium",
            image::imageops::crop_imm(&ss_medium_body, 55, 110, 420, 180).to_image(),
        ));

        // 4x nearest-neighbor zoom sheet of crops (2 columns x 3 rows).
        let zoom = 2u32;
        let cw = 420 * zoom;
        let ch = 180 * zoom;
        let mut sheet = image::RgbaImage::from_pixel(
            cw * 2 + 24,
            ch * 3 + 32,
            image::Rgba([0x08, 0x0C, 0x14, 255]),
        );
        for (i, (_name, crop)) in crops.iter().take(6).enumerate() {
            let scaled =
                image::imageops::resize(crop, cw, ch, image::imageops::FilterType::Nearest);
            let gx = (i as u32 % 2) * (cw + 8) + 8;
            let gy = (i as u32 / 2) * (ch + 8) + 8;
            image::imageops::overlay(&mut sheet, &scaled, gx.into(), gy.into());
        }
        sheet
            .save(out_dir.join("vergleich-2x-lupe.png"))
            .expect("save comparison sheet");
    }

    #[test]
    fn license_sections_and_links_register_with_remote_focus() {
        use crate::platform::RemoteKey;
        use crate::ui::mobile::focus;
        let ctx = egui::Context::default();
        let run = |keys: &[RemoteKey]| {
            focus::begin(keys, 8801, false, false, true);
            let out = ctx.run(
                egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(
                        egui::Pos2::ZERO,
                        egui::vec2(800.0, 600.0),
                    )),
                    ..Default::default()
                },
                |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        super::player_licenses(ui, crate::types::AppLanguage::De);
                    });
                },
            );
            focus::end();
            out
        };
        let _ = run(&[]);
        // Press OK on the collapsed player licenses header to expand it.
        let _ = run(&[RemoteKey::Ok]);
        let _ = run(&[]);
        let mut opened = None;
        for _ in 0..5 {
            let _ = run(&[RemoteKey::Down]);
            let out = run(&[RemoteKey::Ok]);
            if let Some(link) = out.platform_output.open_url {
                opened = Some(link.url);
                break;
            }
        }
        assert_eq!(opened.as_deref(), Some("https://github.com/mpv-player/mpv"));
    }
}
