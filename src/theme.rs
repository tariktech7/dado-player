//! Visual identity for Dado-Player.
//!
//! Shared blue identity with normal, midnight and white appearances.
//!
//! Palette reference: the "graphite" dark theme of IPTVnator (see
//! `references/iptvnator/apps/web/src/_theme-palettes.scss`): distinct surface
//! layers (shell → rail → content → widget), a soft azure selection accent and a
//! flat, near-white light theme. We keep our own brand and layout but adopt the
//! same layer/selection language.

use egui::{Color32, Context, FontFamily, FontId, Rounding, Stroke, TextStyle, Visuals};

/// Primary accent used as *ink* (rings, strokes, progress, selected text) on a
/// dark surface. On light surfaces use [`accent`] instead.
pub const ACCENT: Color32 = Color32::from_rgb(0x91, 0xB9, 0xE8);
/// Accent used as a *fill* behind white text (buttons, segments, brand mark).
/// A step darker than [`ACCENT`] so white labels keep ≥4.3:1 contrast.
pub const ACCENT_FILL: Color32 = Color32::from_rgb(0x29, 0x58, 0x85);
/// Soft accent surface (selected row / playing row) in the dark theme.
pub const ACCENT_DIM: Color32 = Color32::from_rgb(0x29, 0x3D, 0x55);
pub const DANGER: Color32 = Color32::from_rgb(0xFF, 0x8D, 0x9B);
pub const OK: Color32 = Color32::from_rgb(0x4A, 0xDE, 0x80);
/// On-air / live indicator.
pub const LIVE: Color32 = Color32::from_rgb(0xFF, 0x8F, 0x8F);
/// Rating stars / chips.
pub const RATING: Color32 = Color32::from_rgb(0xFF, 0xCF, 0x5C);

/// Provider accents (brighter variants for dark surfaces).
pub const PROVIDER_XTREAM: Color32 = Color32::from_rgb(0x91, 0xB9, 0xE8);
pub const PROVIDER_M3U: Color32 = Color32::from_rgb(0xFB, 0xBF, 0x24);

// ---- dark palette (graphite steps) ----
pub const BG_DARK: Color32 = Color32::from_rgb(0x10, 0x19, 0x27);
pub const PANEL_DARK: Color32 = Color32::from_rgb(0x18, 0x25, 0x38);
pub const CARD_DARK: Color32 = Color32::from_rgb(0x20, 0x2F, 0x44);
pub const WIDGET_DARK: Color32 = Color32::from_rgb(0x27, 0x38, 0x50);
pub const CARD_HOVER_DARK: Color32 = Color32::from_rgb(0x25, 0x2B, 0x3A);
pub const BORDER_DARK: Color32 = Color32::from_rgb(0x26, 0x2E, 0x3A);
pub const TEXT_DARK: Color32 = Color32::from_rgb(0xEF, 0xF5, 0xFF);
pub const MUTED_DARK: Color32 = Color32::from_rgb(0xA1, 0xAA, 0xBD);

// ---- light palette (flat, near-white cards) ----
pub const BG_LIGHT: Color32 = Color32::from_rgb(0xF7, 0xF6, 0xFA);
pub const PANEL_LIGHT: Color32 = Color32::from_rgb(0xFF, 0xFF, 0xFF);
pub const CARD_LIGHT: Color32 = Color32::from_rgb(0xF2, 0xF4, 0xF7);
pub const BORDER_LIGHT: Color32 = Color32::from_rgb(0xDF, 0xE3, 0xEA);
pub const TEXT_LIGHT: Color32 = Color32::from_rgb(0x18, 0x1D, 0x26);
pub const MUTED_LIGHT: Color32 = Color32::from_rgb(0x5F, 0x6B, 0x7D);
/// The saved `Warm` key remains compatible; normal mode is now steel blue.
pub fn normal_color(name: &str) -> Color32 {
    static COLORS: std::sync::OnceLock<std::collections::HashMap<String, Color32>> =
        std::sync::OnceLock::new();
    COLORS.get_or_init(|| {
        let values: std::collections::HashMap<String, String> =
            serde_json::from_str(include_str!("../shared/normal-palette.json"))
                .expect("bundled normal palette");
        values
            .into_iter()
            .map(|(name, value)| {
                let rgb =
                    u32::from_str_radix(value.trim_start_matches('#'), 16).expect("palette RGB");
                (
                    name,
                    Color32::from_rgb((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8),
                )
            })
            .collect()
    })[name]
}
pub fn apply_warm(ctx: &Context) {
    ctx.style_mut(|s| {
        s.visuals = dark_visuals();
        let v = &mut s.visuals;
        v.panel_fill = normal_color("background");
        v.window_fill = normal_color("panel");
        v.extreme_bg_color = normal_color("input");
        v.faint_bg_color = normal_color("card");
        v.code_bg_color = v.faint_bg_color;
        v.hyperlink_color = normal_color("accent");
        v.selection.bg_fill = normal_color("accentFill");
        v.window_stroke.color = normal_color("line");
        for w in [
            &mut v.widgets.noninteractive,
            &mut v.widgets.inactive,
            &mut v.widgets.hovered,
            &mut v.widgets.active,
            &mut v.widgets.open,
        ] {
            w.fg_stroke.color = normal_color("text");
            w.bg_stroke.color = normal_color("line");
        }
        v.widgets.noninteractive.bg_fill = v.window_fill;
        v.widgets.noninteractive.weak_bg_fill = v.window_fill;
        v.widgets.inactive.bg_fill = normal_color("card");
        v.widgets.inactive.weak_bg_fill = v.widgets.inactive.bg_fill;
        v.widgets.hovered.bg_fill = normal_color("hover");
        v.widgets.hovered.weak_bg_fill = v.widgets.hovered.bg_fill;
        v.widgets.hovered.bg_stroke.color = normal_color("accent");
        v.widgets.active.bg_fill = normal_color("selection");
        v.widgets.active.weak_bg_fill = v.widgets.active.bg_fill;
        v.widgets.open.bg_fill = v.window_fill;
        v.widgets.open.weak_bg_fill = v.window_fill;
    });
}

// ---- "Kino": neutral near-black, whatever colour scheme is selected ----
pub const CINEMA_BG: Color32 = Color32::from_rgb(0x0B, 0x0C, 0x0F);
pub const CINEMA_CARD: Color32 = Color32::from_rgb(0x1D, 0x20, 0x27);
const CINEMA_ACCENT: Color32 = Color32::from_rgb(0x5A, 0xAE, 0xFF);
const CINEMA_FILL: Color32 = Color32::from_rgb(0x2A, 0x6D, 0xB0);
pub const CINEMA_MUTED: Color32 = Color32::from_rgb(0xA9, 0xAE, 0xB9);
const CINEMA_SELECT: Color32 = Color32::from_rgb(0x2C, 0x31, 0x3C);

pub fn apply_cinema(ctx: &Context) {
    let (panel, text) = (
        Color32::from_rgb(0x15, 0x17, 0x1C),
        Color32::from_rgb(0xF4, 0xF5, 0xF7),
    );
    ctx.style_mut(|style| {
        style.visuals = dark_visuals();
        let v = &mut style.visuals;
        v.panel_fill = CINEMA_BG;
        v.window_fill = panel;
        v.extreme_bg_color = Color32::from_rgb(0x12, 0x13, 0x17);
        v.faint_bg_color = CINEMA_CARD;
        v.code_bg_color = CINEMA_CARD;
        v.hyperlink_color = CINEMA_ACCENT;
        v.selection.bg_fill = CINEMA_FILL;
        v.window_stroke.color = Color32::from_white_alpha(20);
        for w in [
            &mut v.widgets.noninteractive,
            &mut v.widgets.inactive,
            &mut v.widgets.hovered,
            &mut v.widgets.active,
            &mut v.widgets.open,
        ] {
            w.fg_stroke.color = text;
            w.bg_stroke.color = Color32::from_white_alpha(20);
        }
        for (w, fill) in [
            (&mut v.widgets.noninteractive, panel),
            (&mut v.widgets.inactive, CINEMA_CARD),
            (&mut v.widgets.hovered, CINEMA_SELECT),
            (&mut v.widgets.active, CINEMA_SELECT),
            (&mut v.widgets.open, panel),
        ] {
            w.bg_fill = fill;
            w.weak_bg_fill = fill;
        }
        v.widgets.hovered.bg_stroke.color = Color32::from_white_alpha(90);
    });
}
/// "Schwarz" has no colour at all: white ink, and a grey behind white text.
const BLACK_ACCENT: Color32 = Color32::from_rgb(0xF4, 0xF5, 0xF7);
const BLACK_FILL: Color32 = Color32::from_rgb(0x5D, 0x62, 0x6E);
/// The greys of "Kino" on real black, for the other layouts.
pub fn apply_black(ctx: &Context) {
    apply_cinema(ctx);
    ctx.style_mut(|style| {
        let visuals = &mut style.visuals;
        visuals.panel_fill = Color32::BLACK;
        visuals.hyperlink_color = BLACK_ACCENT;
        visuals.selection.bg_fill = BLACK_FILL;
    });
}
/// The neutral greys, as "Kino" or as the colour "Schwarz".
pub fn is_cinema(visuals: &Visuals) -> bool {
    visuals.panel_fill == CINEMA_BG || visuals.panel_fill == Color32::BLACK
}

/// The ground a film or series page stands on, behind its picture.
pub fn scene(ui: &egui::Ui) -> Color32 {
    if is_cinema(ui.visuals()) {
        ui.visuals().panel_fill
    } else if warm(ui) {
        Color32::from_rgb(17, 38, 59)
    } else if !ui.visuals().dark_mode {
        Color32::from_rgb(240, 244, 249)
    } else {
        Color32::from_rgb(9, 17, 29)
    }
}
/// Writing on a [`scene`]; a smaller `strength` makes it quieter.
pub fn scene_ink(ui: &egui::Ui, strength: f32) -> Color32 {
    let ink = if ui.visuals().dark_mode {
        Color32::WHITE
    } else {
        TEXT_LIGHT
    };
    ink.gamma_multiply(strength)
}
/// Surfaces on a [`scene`]: cast cards, episodes, empty pictures.
pub fn raised(ui: &egui::Ui) -> Color32 {
    if is_cinema(ui.visuals()) {
        CINEMA_CARD
    } else if warm(ui) {
        normal_color("card")
    } else if !ui.visuals().dark_mode {
        Color32::from_rgb(214, 226, 239)
    } else {
        Color32::from_rgb(36, 54, 75)
    }
}

pub fn is_black(ui: &egui::Ui) -> bool {
    ui.visuals().panel_fill == Color32::BLACK
}

pub fn is_normal(ui: &egui::Ui) -> bool {
    ui.visuals().panel_fill == normal_color("background")
}
fn warm(ui: &egui::Ui) -> bool {
    is_normal(ui)
}

pub fn apply(ctx: &Context, dark: bool) {
    // Real system UI font (Segoe UI / Roboto) instead of egui's Ubuntu-Light.
    crate::fonts::install(ctx);
    let mut style = (*ctx.style()).clone();
    style.visuals = if dark {
        dark_visuals()
    } else {
        light_visuals()
    };

    style.spacing.item_spacing = egui::vec2(8.0, 8.0);
    style.spacing.button_padding = egui::vec2(11.0, 6.0);
    style.spacing.interact_size.y = 28.0;
    style.spacing.indent = 16.0;
    style.spacing.menu_margin = egui::Margin::same(6.0);
    style.spacing.scroll = egui::style::ScrollStyle {
        floating: true,
        bar_width: 0.0,
        bar_inner_margin: 0.0,
        bar_outer_margin: 0.0,
        floating_width: 0.0,
        floating_allocated_width: 0.0,
        dormant_background_opacity: 0.0,
        active_background_opacity: 0.0,
        interact_background_opacity: 0.0,
        dormant_handle_opacity: 0.0,
        active_handle_opacity: 0.0,
        interact_handle_opacity: 0.0,
        ..Default::default()
    };

    style.text_styles = text_styles();
    // Labels inside a tile must leave taps to the tile. Text editors and
    // explicit copy buttons still handle text selection or copying.
    style.interaction.selectable_labels = false;
    ctx.set_style(style);
}

pub fn muted(ui: &egui::Ui) -> Color32 {
    if warm(ui) {
        return normal_color("muted");
    }
    if is_cinema(ui.visuals()) {
        return CINEMA_MUTED;
    }
    if ui.visuals().dark_mode {
        MUTED_DARK
    } else {
        MUTED_LIGHT
    }
}

/// Accent as ink: bright azure on dark, the deeper fill blue on light.
pub fn accent(ui: &egui::Ui) -> Color32 {
    if warm(ui) {
        return normal_color("accent");
    }
    if is_cinema(ui.visuals()) {
        return if is_black(ui) {
            BLACK_ACCENT
        } else {
            CINEMA_ACCENT
        };
    }
    if ui.visuals().dark_mode {
        ACCENT
    } else {
        normal_color("accentFill")
    }
}

/// Accent as a fill behind white text. Same value in both themes.
/// Fill and text of the main button. "Schwarz" marks it in white like the TV apps.
pub fn primary(ui: &egui::Ui) -> (Color32, Color32) {
    if is_black(ui) {
        (BLACK_ACCENT, Color32::BLACK)
    } else {
        (accent_fill(ui), Color32::WHITE)
    }
}

pub fn accent_fill(ui: &egui::Ui) -> Color32 {
    if is_cinema(ui.visuals()) {
        return if is_black(ui) {
            BLACK_FILL
        } else {
            CINEMA_FILL
        };
    }
    if warm(ui) || !ui.visuals().dark_mode {
        normal_color("accentFill")
    } else {
        ACCENT_FILL
    }
}

/// Accent as text. Lighter than [`ACCENT`] on dark for 4.5:1 on the rail.
pub fn accent_text(ui: &egui::Ui) -> Color32 {
    if warm(ui) {
        return normal_color("accent");
    }
    if is_cinema(ui.visuals()) {
        return if is_black(ui) {
            BLACK_ACCENT
        } else {
            CINEMA_ACCENT
        };
    }
    if ui.visuals().dark_mode {
        Color32::from_rgb(0xC9, 0xDF, 0xFA)
    } else {
        normal_color("accentFill")
    }
}

/// Tinted selection surface (the rail's selected row, playing row).
pub fn selection_surface(ui: &egui::Ui) -> Color32 {
    if warm(ui) {
        return normal_color("selection");
    }
    if is_cinema(ui.visuals()) {
        return CINEMA_SELECT;
    }
    if ui.visuals().dark_mode {
        ACCENT_DIM
    } else {
        Color32::from_rgb(0xDB, 0xEA, 0xF6)
    }
}

/// Raised / hovered row surface.
pub fn card_hover(ui: &egui::Ui) -> Color32 {
    if warm(ui) {
        return ui.visuals().widgets.hovered.bg_fill;
    }
    if is_cinema(ui.visuals()) {
        return CINEMA_SELECT;
    }
    if ui.visuals().dark_mode {
        CARD_HOVER_DARK
    } else {
        Color32::from_rgb(0xE7, 0xEC, 0xF4)
    }
}

/// Hairline colour that works on both themes.
pub fn hairline(ui: &egui::Ui) -> Color32 {
    if ui.visuals().dark_mode {
        Color32::from_white_alpha(20)
    } else {
        BORDER_LIGHT
    }
}

fn text_styles() -> std::collections::BTreeMap<TextStyle, FontId> {
    use TextStyle::*;
    [
        (Heading, FontId::new(22.0, FontFamily::Proportional)),
        (Body, FontId::new(14.5, FontFamily::Proportional)),
        (Button, FontId::new(14.0, FontFamily::Proportional)),
        (Small, FontId::new(11.5, FontFamily::Proportional)),
        (Monospace, FontId::new(13.0, FontFamily::Monospace)),
    ]
    .into()
}

fn dark_visuals() -> Visuals {
    let mut v = Visuals::dark();
    v.dark_mode = true;
    v.panel_fill = BG_DARK;
    v.window_fill = PANEL_DARK;
    v.extreme_bg_color = Color32::from_rgb(0x20, 0x2F, 0x44);
    v.faint_bg_color = CARD_DARK;
    v.code_bg_color = CARD_DARK;
    v.window_rounding = Rounding::same(12.0);
    v.menu_rounding = Rounding::same(10.0);
    v.window_stroke = Stroke::new(1.0_f32, BORDER_DARK);
    v.selection.bg_fill = ACCENT_FILL;
    v.selection.stroke = Stroke::new(1.0_f32, Color32::WHITE);
    v.hyperlink_color = ACCENT;
    v.striped = false;
    v.slider_trailing_fill = true;

    let w = &mut v.widgets;
    w.noninteractive.bg_fill = PANEL_DARK;
    w.noninteractive.weak_bg_fill = PANEL_DARK;
    w.noninteractive.bg_stroke = Stroke::new(1.0_f32, BORDER_DARK);
    w.noninteractive.fg_stroke = Stroke::new(1.0_f32, TEXT_DARK);
    w.noninteractive.rounding = Rounding::same(10.0);

    w.inactive.bg_fill = WIDGET_DARK;
    w.inactive.weak_bg_fill = WIDGET_DARK;
    w.inactive.bg_stroke = Stroke::new(1.0_f32, BORDER_DARK);
    w.inactive.fg_stroke = Stroke::new(1.0_f32, TEXT_DARK);
    w.inactive.rounding = Rounding::same(9.0);

    w.hovered.bg_fill = CARD_HOVER_DARK;
    w.hovered.weak_bg_fill = CARD_HOVER_DARK;
    w.hovered.bg_stroke = Stroke::new(1.0_f32, ACCENT);
    w.hovered.fg_stroke = Stroke::new(1.0_f32, Color32::WHITE);
    w.hovered.rounding = Rounding::same(9.0);

    w.active.bg_fill = ACCENT_FILL;
    w.active.weak_bg_fill = ACCENT_FILL;
    w.active.bg_stroke = Stroke::new(1.0_f32, ACCENT_FILL);
    w.active.fg_stroke = Stroke::new(1.0_f32, Color32::WHITE);
    w.active.rounding = Rounding::same(9.0);

    w.open.bg_fill = WIDGET_DARK;
    w.open.weak_bg_fill = WIDGET_DARK;
    w.open.bg_stroke = Stroke::new(1.0_f32, BORDER_DARK);
    w.open.fg_stroke = Stroke::new(1.0_f32, TEXT_DARK);
    w.open.rounding = Rounding::same(9.0);
    v
}

fn light_visuals() -> Visuals {
    let mut v = Visuals::light();
    v.dark_mode = false;
    v.panel_fill = BG_LIGHT;
    v.window_fill = PANEL_LIGHT;
    v.extreme_bg_color = PANEL_LIGHT;
    v.faint_bg_color = CARD_LIGHT;
    v.code_bg_color = CARD_LIGHT;
    v.window_rounding = Rounding::same(12.0);
    v.menu_rounding = Rounding::same(10.0);
    v.window_stroke = Stroke::new(1.0_f32, BORDER_LIGHT);
    v.selection.bg_fill = ACCENT_FILL;
    v.selection.stroke = Stroke::new(1.0_f32, Color32::WHITE);
    v.hyperlink_color = ACCENT_FILL;
    v.striped = false;
    v.slider_trailing_fill = true;

    let w = &mut v.widgets;
    w.noninteractive.bg_fill = PANEL_LIGHT;
    w.noninteractive.weak_bg_fill = PANEL_LIGHT;
    w.noninteractive.bg_stroke = Stroke::new(1.0_f32, BORDER_LIGHT);
    w.noninteractive.fg_stroke = Stroke::new(1.0_f32, TEXT_LIGHT);
    w.noninteractive.rounding = Rounding::same(10.0);

    w.inactive.bg_fill = Color32::from_rgb(0xF2, 0xF4, 0xF7);
    w.inactive.weak_bg_fill = Color32::from_rgb(0xF2, 0xF4, 0xF7);
    w.inactive.bg_stroke = Stroke::new(1.0_f32, BORDER_LIGHT);
    w.inactive.fg_stroke = Stroke::new(1.0_f32, TEXT_LIGHT);
    w.inactive.rounding = Rounding::same(9.0);

    w.hovered.bg_fill = Color32::from_rgb(0xE7, 0xEC, 0xF4);
    w.hovered.weak_bg_fill = Color32::from_rgb(0xE7, 0xEC, 0xF4);
    w.hovered.bg_stroke = Stroke::new(1.0_f32, ACCENT_FILL);
    w.hovered.fg_stroke = Stroke::new(1.0_f32, TEXT_LIGHT);
    w.hovered.rounding = Rounding::same(9.0);

    w.active.bg_fill = ACCENT_FILL;
    w.active.weak_bg_fill = ACCENT_FILL;
    w.active.bg_stroke = Stroke::new(1.0_f32, ACCENT_FILL);
    // egui uses `widgets.active.fg_stroke` for `RichText::strong()` too, so in
    // the light theme this must be a dark colour or headings turn white-on-white.
    w.active.fg_stroke = Stroke::new(1.0_f32, TEXT_LIGHT);
    w.active.rounding = Rounding::same(9.0);

    w.open.bg_fill = PANEL_LIGHT;
    w.open.weak_bg_fill = PANEL_LIGHT;
    w.open.bg_stroke = Stroke::new(1.0_f32, BORDER_LIGHT);
    w.open.fg_stroke = Stroke::new(1.0_f32, TEXT_LIGHT);
    w.open.rounding = Rounding::same(9.0);
    v
}

/// Lightweight translucent chrome, with an edge highlight in both appearances.
pub fn glass(ui: &egui::Ui, rect: egui::Rect, radius: f32) {
    if crate::ui::desktop::active(ui.ctx()) {
        // Match the web-TV material: one tinted panel and a soft diagonal
        // highlight, rather than dozens of horizontal reflection bands.
        ui.painter().rect_filled(
            rect.translate(egui::vec2(0.0, 4.0)),
            radius,
            Color32::from_black_alpha(18),
        );
        ui.painter()
            .rect_filled(rect, radius, ui.visuals().window_fill);
        ui.painter()
            .rect_stroke(rect.shrink(0.5), radius, ui.visuals().window_stroke);
        return;
    }
    let dark = ui.visuals().dark_mode;
    let base = if warm(ui) {
        normal_color("panel").gamma_multiply(0.92)
    } else if is_cinema(ui.visuals()) {
        ui.visuals().window_fill
    } else if dark {
        Color32::from_rgba_unmultiplied(31, 43, 51, 185)
    } else {
        Color32::from_rgba_unmultiplied(247, 252, 253, 225)
    };
    ui.painter().rect_filled(
        rect.translate(egui::vec2(0.0, 4.0)),
        radius,
        Color32::from_black_alpha(if dark { 40 } else { 12 }),
    );
    ui.painter().rect_filled(rect, radius, base);
    // Edge-to-edge bars must not look like framed boxes around the safe area.
    if radius < 1.0 {
        return;
    }
    // A broad reflection and shaded lower edge give the material depth without
    // the old white outlines. Keep every vertex inside the rounded silhouette.
    let r = radius.min(rect.width() * 0.5).min(rect.height() * 0.5);
    let mut reflection = egui::Mesh::default();
    for i in 0..=32 {
        let t = i as f32 / 32.0;
        let y = rect.top() + rect.height() * t;
        let edge = (y - rect.top()).min(rect.bottom() - y);
        let inset = if edge < r {
            r - (r * r - (r - edge).powi(2)).max(0.0).sqrt()
        } else {
            0.0
        };
        let light = (1.0 - t * 2.8).max(0.0);
        let color = if t < 0.5 {
            Color32::from_white_alpha((light * if dark { 5.0 } else { 32.0 }) as u8)
        } else {
            Color32::from_black_alpha(((t - 0.5) * 24.0) as u8)
        };
        reflection.colored_vertex(egui::pos2(rect.left() + inset, y), color);
        reflection.colored_vertex(egui::pos2(rect.right() - inset, y), color);
        if i > 0 {
            let n = (i * 2) as u32;
            reflection.add_triangle(n - 2, n - 1, n);
            reflection.add_triangle(n - 1, n + 1, n);
        }
    }
    ui.painter().add(egui::Shape::mesh(reflection));
    let inner = rect.shrink(0.5);
    ui.painter().rect_stroke(
        inner,
        radius,
        Stroke::new(
            0.5_f32,
            Color32::from_white_alpha(if dark { 6 } else { 60 }),
        ),
    );
}
/// Ambient light beneath translucent navigation and library surfaces.
pub fn ambient(ui: &egui::Ui, rect: egui::Rect) {
    ui.painter().add(ambient_shape(ui, rect, None));
}

pub fn ambient_shape(ui: &egui::Ui, rect: egui::Rect, cutout: Option<egui::Rect>) -> egui::Shape {
    static LIGHTS: std::sync::OnceLock<std::collections::HashMap<String, [egui::Rgba; 2]>> =
        std::sync::OnceLock::new();
    let lights = LIGHTS.get_or_init(|| {
        let colors: std::collections::HashMap<String, std::collections::HashMap<String, String>> =
            serde_json::from_str(include_str!("../shared/ambient-palette.json"))
                .expect("bundled ambient palette");
        colors
            .into_iter()
            .map(|(theme, pair)| {
                let colors = ["near", "far"].map(|name| {
                    egui::Rgba::from(Color32::from_hex(&pair[name]).expect("valid ambient color"))
                });
                (theme, colors)
            })
            .collect()
    });
    let theme = if warm(ui) {
        "blue"
    } else if ui.visuals().dark_mode {
        "dark"
    } else {
        "light"
    };
    let [near, far] = if is_cinema(ui.visuals()) {
        [egui::Rgba::from(ui.visuals().panel_fill); 2]
    } else {
        lights[theme]
    };
    let base = egui::Rgba::from(ui.visuals().panel_fill);
    let light = |x: f32, y: f32, cx: f32, cy: f32, rx: f32, ry: f32| {
        let distance = ((x - cx) / rx).powi(2) + ((y - cy) / ry).powi(2);
        (1.0 - distance.sqrt()).clamp(0.0, 1.0).powi(2)
    };
    let mut mesh = egui::Mesh::default();
    let hole = cutout.unwrap_or(egui::Rect::NOTHING).intersect(rect);
    let patches = if hole.is_positive() {
        [
            egui::Rect::from_min_max(rect.min, egui::pos2(rect.right(), hole.top())),
            egui::Rect::from_min_max(egui::pos2(rect.left(), hole.bottom()), rect.max),
            egui::Rect::from_min_max(egui::pos2(rect.left(), hole.top()), hole.left_bottom()),
            egui::Rect::from_min_max(hole.right_top(), egui::pos2(rect.right(), hole.bottom())),
        ]
    } else {
        [
            rect,
            egui::Rect::NOTHING,
            egui::Rect::NOTHING,
            egui::Rect::NOTHING,
        ]
    };
    for patch in patches.into_iter().filter(egui::Rect::is_positive) {
        let index = mesh.vertices.len() as u32;
        const COLUMNS: u32 = 14;
        const ROWS: u32 = 10;
        for row in 0..=ROWS {
            for column in 0..=COLUMNS {
                let pos = egui::pos2(
                    egui::lerp(patch.left()..=patch.right(), column as f32 / COLUMNS as f32),
                    egui::lerp(patch.top()..=patch.bottom(), row as f32 / ROWS as f32),
                );
                let x = (pos.x - rect.left()) / rect.width();
                let y = (pos.y - rect.top()) / rect.height();
                let warm = light(x, y, 0.14, 0.08, 0.87, 1.1);
                let cool = light(x, y, 0.91, 0.30, 0.63, 0.86);
                let under = base * (1.0 - cool) + far * cool;
                mesh.colored_vertex(pos, (under * (1.0 - warm) + near * warm).into());
                if row > 0 && column > 0 {
                    let bottom_right = index + row * (COLUMNS + 1) + column;
                    let top_right = bottom_right - COLUMNS - 1;
                    mesh.add_triangle(top_right - 1, top_right, bottom_right);
                    mesh.add_triangle(top_right - 1, bottom_right, bottom_right - 1);
                }
            }
        }
    }
    egui::Shape::mesh(mesh)
}

#[cfg(test)]
mod tests {
    #[cfg(windows)]
    #[test]
    fn display_text_keeps_the_arrow_and_inputs_keep_the_text_cursor() {
        let ctx = egui::Context::default();
        super::apply(&ctx, true);
        let mut label = egui::Pos2::ZERO;
        let mut field = egui::Pos2::ZERO;
        let mut text = String::new();
        let mut frame = |events, label: &mut egui::Pos2, field: &mut egui::Pos2| {
            ctx.run(
                egui::RawInput {
                    events,
                    ..Default::default()
                },
                |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        *label = ui.label("Sendername").rect.center();
                        *field = ui.text_edit_singleline(&mut text).rect.center();
                    });
                },
            )
        };
        let _ = frame(vec![], &mut label, &mut field);
        let label_pos = label;
        let field_pos = field;
        let output = frame(
            vec![egui::Event::PointerMoved(label_pos)],
            &mut label,
            &mut field,
        );
        assert_eq!(
            output.platform_output.cursor_icon,
            egui::CursorIcon::Default
        );
        let output = frame(
            vec![egui::Event::PointerMoved(field_pos)],
            &mut label,
            &mut field,
        );
        assert_eq!(output.platform_output.cursor_icon, egui::CursorIcon::Text);
    }

    #[test]
    fn blue_material_keeps_readable_text_and_keeps_a_distinct_midnight_mode() {
        fn luminance(c: egui::Color32) -> f32 {
            let f = |v: u8| {
                let v = f32::from(v) / 255.0;
                if v <= 0.04045 {
                    v / 12.92
                } else {
                    ((v + 0.055) / 1.055).powf(2.4)
                }
            };
            0.2126 * f(c.r()) + 0.7152 * f(c.g()) + 0.0722 * f(c.b())
        }
        let ctx = egui::Context::default();
        super::apply(&ctx, false);
        super::apply_warm(&ctx);
        let v = ctx.style().visuals.clone();
        assert!(v.dark_mode);
        assert!((luminance(v.text_color()) + 0.05) / (luminance(v.panel_fill) + 0.05) > 7.0);
        assert!(
            (luminance(egui::Color32::WHITE) + 0.05)
                / (luminance(super::normal_color("accentFill")) + 0.05)
                > 4.5
        );
        super::apply(&ctx, true);
        assert!(ctx.style().visuals.dark_mode);
        assert_eq!(ctx.style().visuals.panel_fill, super::BG_DARK);
        let _ = ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                assert_eq!(super::accent(ui), super::ACCENT);
                assert_eq!(super::accent_fill(ui), super::ACCENT_FILL);
            });
        });
    }
}
