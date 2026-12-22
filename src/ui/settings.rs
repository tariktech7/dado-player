use crate::app::App;
use crate::types::{
    AppLanguage, ClockFormat, HwDec, InterfaceLayout, SettingsMode, Theme, VideoOut, VideoSync,
};
use egui::{RichText, Ui};

/// Every settings section with the words that should find it. One table so the
/// filter and the section headers can never drift apart.
const SECTIONS: &[(&str, &str)] = &[
    (
        "Sprachen",
        "sprachen audio ton untertitel subtitles language standard",
    ),
    (
        "Lizenz & Gerät",
        "lizenz aktivierung freischaltung test tage trial unlimited mac adresse geräte-id",
    ),
    (
        "Darstellung",
        "design farbschema theme dunkel hell system dark light aussehen appearance",
    ),
    (
        "Wiedergabe",
        "wiedergabe playback preset standard schwacher pc beste qualität profil",
    ),
    ("Puffer", "puffer cache buffering sekunden vorladen"),
    ("Start", "start autoplay zuletzt kanal automatisch"),
    (
        "Schnellauswahl",
        "schnellauswahl preset standard schonmodus qualität profile",
    ),
    (
        "Bild & Decoder",
        "bild decoder hwdec hardware video vo ausgabe vsync synchronisation interpolation deband",
    ),
    (
        "Ton",
        "ton audio wasapi exklusiv passthrough surround ac3 dts normalisieren lautstärke",
    ),
    ("Untertitel", "untertitel subtitles schrift größe font size"),
    (
        "Netzwerk & Puffer",
        "netzwerk timeout user agent tls zertifikat puffer cache http",
    ),
    ("Allgemein", "allgemein autoplay letzten kanal start"),
];

fn keywords(title: &str) -> &'static str {
    SECTIONS
        .iter()
        .find(|(t, _)| *t == title)
        .map(|(_, k)| *k)
        .unwrap_or("")
}

fn hits(q: &str, title: &str) -> bool {
    if q.is_empty() {
        return true;
    }
    title.to_lowercase().contains(q) || keywords(title).contains(q)
}

/// Draws the section header when it matches the filter; returns whether it did.
fn sec(ui: &mut Ui, q: &str, title: &str) -> bool {
    if !hits(q, title) {
        return false;
    }
    section(ui, title);
    true
}

#[derive(serde::Deserialize)]
struct Section {
    id: String,
    de: String,
    en: String,
}

fn sections() -> &'static [Section] {
    static SECTIONS: std::sync::OnceLock<Vec<Section>> = std::sync::OnceLock::new();
    SECTIONS.get_or_init(|| {
        let mut sections: Vec<Section> =
            serde_json::from_str(include_str!("../../shared/settings-sections.json"))
                .expect("bundled settings sections");
        sections.push(Section {
            id: "terms".into(),
            de: String::new(),
            en: String::new(),
        });
        sections
    })
}

pub(crate) fn focus_option(ui: &Ui, response: &egui::Response) {
    let pending = egui::Id::new("settings-option-entry");
    if response.enabled() && ui.data_mut(|data| data.remove_temp::<bool>(pending)) == Some(true) {
        response.request_focus();
        super::mobile::focus::prefer_entry(response.id);
    }
}

pub(crate) fn activate(ui: &Ui, response: &egui::Response) -> bool {
    focus_option(ui, response);
    super::mobile::focus::clicked(ui, response)
}

pub(crate) fn editing(ctx: &egui::Context) -> bool {
    let editor = ctx.data(|data| data.get_temp::<egui::Id>(egui::Id::new("desktop-search-editor")));
    editor.is_some() && editor == ctx.memory(|memory| memory.focused())
}

pub(crate) fn edit_option(ui: &Ui, response: &egui::Response) {
    if super::mobile::focus::clicked(ui, response) {
        response.request_focus();
    }
    if response.has_focus() {
        ui.data_mut(|data| data.insert_temp(egui::Id::new("desktop-search-editor"), response.id));
    }
}

fn action(ui: &mut Ui, label: &str) -> bool {
    let text_width = ui
        .painter()
        .layout_no_wrap(
            label.to_owned(),
            egui::TextStyle::Button.resolve(ui.style()),
            ui.visuals().text_color(),
        )
        .size()
        .x;
    let width = (ui.available_width() * 0.62)
        .max(280.0)
        .max(text_width + 2.0 * ui.spacing().button_padding.x + 2.0)
        .min(ui.available_width());
    let response = ui.add_sized(
        [width, ui.spacing().interact_size.y],
        egui::Button::new(label),
    );
    activate(ui, &response)
}

#[cfg_attr(target_os = "linux", allow(dead_code))]
pub(crate) fn update_actions(
    ui: &mut Ui,
    enabled: bool,
    allow_restore: bool,
    language: AppLanguage,
) -> Option<bool> {
    let size = [ui.available_width(), ui.spacing().interact_size.y];
    ui.add_enabled_ui(enabled, |ui| {
        let check = ui.add_sized(
            size,
            egui::Button::new(language.text(
                "App-Update prüfen und installieren",
                "Check for and install app updates",
            )),
        );
        let restore = allow_restore.then(|| {
            ui.add_sized(
                size,
                egui::Button::new(language.text(
                    "Vorherige Version wiederherstellen",
                    "Restore previous version",
                )),
            )
        });
        if activate(ui, &check) {
            Some(false)
        } else if restore.is_some_and(|restore| activate(ui, &restore)) {
            Some(true)
        } else {
            None
        }
    })
    .inner
}

fn choice_label(label: &str, current: bool) -> egui::RichText {
    if current {
        egui::RichText::new(format!("✓  {label}")).strong()
    } else {
        egui::RichText::new(label)
    }
}

#[derive(Clone, Copy)]
struct Dropdown {
    id: egui::Id,
    index: usize,
    count: usize,
    accept: bool,
    reveal: bool,
}

fn dropdown_key() -> egui::Id {
    egui::Id::new("settings-dropdown")
}

pub(crate) fn close_dropdown(ctx: &egui::Context) -> bool {
    if ctx.data_mut(|data| {
        let existed = data.get_temp::<Dropdown>(dropdown_key()).is_some();
        data.remove::<Dropdown>(dropdown_key());
        existed
    }) {
        ctx.memory_mut(|memory| memory.close_popup());
        ctx.request_repaint();
        true
    } else {
        false
    }
}

pub(crate) fn dropdown_keys(ctx: &egui::Context, keys: &mut Vec<crate::platform::RemoteKey>) {
    use crate::platform::RemoteKey;
    let Some(mut menu) = ctx.data(|data| data.get_temp::<Dropdown>(dropdown_key())) else {
        return;
    };
    let mut close = false;
    let previous = menu.index;
    keys.retain(|key| match key {
        RemoteKey::Up => {
            menu.index = menu.index.saturating_sub(1);
            false
        }
        RemoteKey::Down => {
            menu.index = (menu.index + 1).min(menu.count - 1);
            false
        }
        RemoteKey::Ok => {
            menu.accept = true;
            false
        }
        RemoteKey::Back => {
            close = true;
            false
        }
        RemoteKey::Left | RemoteKey::Right => false,
        _ => true,
    });
    if close {
        close_dropdown(ctx);
    } else {
        menu.reveal |= menu.index != previous;
        ctx.data_mut(|data| data.insert_temp(dropdown_key(), menu));
    }
}

fn setting_row(
    ui: &mut Ui,
    label: &str,
    draw_control: impl FnOnce(&mut Ui, f32, f32) -> egui::Response,
) -> (egui::Response, egui::Response) {
    let height = ui.spacing().interact_size.y;
    let padding = (height * 0.25).clamp(8.0, 20.0);
    egui::Frame::none()
        .fill(ui.visuals().widgets.inactive.weak_bg_fill)
        .rounding(ui.visuals().widgets.inactive.rounding)
        .inner_margin(egui::Margin::symmetric(padding, 4.0))
        .show(ui, |ui| {
            let width = ui.available_width();
            ui.horizontal(|ui| {
                let columns = width - ui.spacing().item_spacing.x;
                let control_width = columns * 0.44;
                let label_width = columns - control_width;
                let label_response = ui
                    .allocate_ui_with_layout(
                        egui::vec2(label_width, height),
                        egui::Layout::left_to_right(egui::Align::Center),
                        |ui| {
                            ui.set_min_width(label_width);
                            ui.add(
                                egui::Label::new(label)
                                    .wrap(true)
                                    .sense(egui::Sense::click()),
                            )
                        },
                    )
                    .inner;
                (label_response, draw_control(ui, control_width, height))
            })
            .inner
        })
        .inner
}

fn demo_dropdown_requested(ui: &Ui, label: &str) -> bool {
    static LABEL: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    let requested = LABEL.get_or_init(|| {
        std::env::var_os("IPTV_DEMO")?;
        std::env::var("IPTV_DEMO_DROPDOWN").ok()
    });
    if requested.as_deref() != Some(label) {
        return false;
    }
    ui.data_mut(|data| {
        let opened = egui::Id::new("demo-dropdown-opened");
        if data.get_temp::<bool>(opened).unwrap_or(false) {
            return false;
        }
        data.insert_temp(opened, true);
        eprintln!("QA opened settings dropdown: {label}");
        true
    })
}

pub(crate) fn select<T: Copy + PartialEq>(
    ui: &mut Ui,
    label: &str,
    value: &mut T,
    options: &[(T, &str)],
) -> bool {
    select_with_placeholder(ui, label, value, options, None)
}

pub(crate) fn select_with_placeholder<T: Copy + PartialEq>(
    ui: &mut Ui,
    label: &str,
    value: &mut T,
    options: &[(T, &str)],
    placeholder: Option<&str>,
) -> bool {
    let Some((_, first)) = options.first() else {
        return false;
    };
    let current = options
        .iter()
        .position(|(option, _)| option == value)
        .or(placeholder.is_none().then_some(0));
    let caption = current.map_or(placeholder.unwrap_or(first), |index| options[index].1);
    let width = ui.available_width();
    let height = ui.spacing().interact_size.y;
    let button = egui::Button::new(format!("{caption}  ▾"));
    let (label_clicked, response) = if label.is_empty() {
        (false, ui.add_sized([width, height], button))
    } else if width >= 360.0 {
        let (label_response, control) = setting_row(ui, label, |ui, width, height| {
            ui.add_sized([width, height], button)
        });
        (label_response.clicked(), control)
    } else {
        let control = ui
            .scope(|ui| {
                ui.spacing_mut().item_spacing.y = (ui.spacing().item_spacing.y * 0.4).max(6.0);
                ui.label(label);
                ui.add_sized([width, height], button)
            })
            .inner;
        (false, control)
    };
    let id = response.id.with("settings-dropdown");
    if activate(ui, &response) || label_clicked || demo_dropdown_requested(ui, label) {
        if ui.memory(|memory| memory.is_popup_open(id)) {
            close_dropdown(ui.ctx());
        } else {
            ui.memory_mut(|memory| memory.open_popup(id));
            ui.data_mut(|data| {
                data.insert_temp(
                    dropdown_key(),
                    Dropdown {
                        id,
                        index: current.unwrap_or(0),
                        count: options.len(),
                        accept: false,
                        reveal: true,
                    },
                )
            });
        }
    }
    let Some(menu) = ui.data(|data| {
        data.get_temp::<Dropdown>(dropdown_key())
            .filter(|menu| menu.id == id)
    }) else {
        return false;
    };
    let safe = super::desktop::safe_rect(ui.ctx(), true).intersect(ui.clip_rect());
    let popup_inset = egui::Frame::popup(ui.style()).total_margin().sum().y;
    let row_font = ui
        .text_style_height(&egui::TextStyle::Button)
        .clamp(14.0, 24.0);
    let row_height = (height * 0.8).max(row_font * 1.2 + 8.0);
    let gap = 4.0;
    let list_height =
        row_height * options.len() as f32 + gap * options.len().saturating_sub(1) as f32;
    let below = (safe.bottom() - response.rect.bottom() - popup_inset).max(0.0);
    let above = (response.rect.top() - safe.top() - popup_inset).max(0.0);
    let (placement, room) = if list_height > below && above > below {
        (egui::AboveOrBelow::Above, above)
    } else {
        (egui::AboveOrBelow::Below, below)
    };
    let visible_rows = ((room.min(safe.height() * 0.6) + gap) / (row_height + gap))
        .floor()
        .max(1.0)
        .min(options.len() as f32);
    let viewport_height = (row_height + gap) * visible_rows - gap;
    let chosen = egui::popup::popup_above_or_below_widget(ui, id, &response, placement, |ui| {
        let mut clicked = None;
        let spacing = ui.spacing_mut();
        spacing.item_spacing.y = gap;
        spacing.interact_size.y = row_height;
        spacing.button_padding = egui::vec2(spacing.button_padding.x.min(6.0), 3.0);
        ui.style_mut().wrap = Some(false);
        egui::ScrollArea::vertical()
            .max_height(viewport_height)
            .auto_shrink([false, true])
            .show(ui, |ui| {
                let text_width =
                    (ui.available_width() - 2.0 * ui.spacing().button_padding.x - 1.0).max(1.0);
                let widest =
                    options
                        .iter()
                        .enumerate()
                        .fold(0.0_f32, |width, (index, (_, text))| {
                            let label = egui::WidgetText::from(
                                choice_label(text, Some(index) == current).size(row_font),
                            );
                            width.max(
                                label
                                    .into_galley(
                                        ui,
                                        Some(false),
                                        text_width,
                                        egui::TextStyle::Button,
                                    )
                                    .size()
                                    .x,
                            )
                        });
                let option_font = row_font * (text_width / widest.max(1.0)).min(1.0);
                for (index, &(_, text)) in options.iter().enumerate() {
                    let row = ui.add_sized(
                        [ui.available_width(), row_height],
                        egui::SelectableLabel::new(
                            index == menu.index,
                            choice_label(text, Some(index) == current).size(option_font),
                        ),
                    );
                    if row.clicked() {
                        clicked = Some(index);
                    }
                    if menu.reveal && index == menu.index && !ui.clip_rect().contains_rect(row.rect)
                    {
                        row.scroll_to_me(None);
                    }
                }
            });
        clicked
    })
    .flatten();
    if menu.reveal {
        ui.data_mut(|data| {
            data.insert_temp(
                dropdown_key(),
                Dropdown {
                    reveal: false,
                    ..menu
                },
            )
        });
    }
    if let Some(index) = chosen.or_else(|| menu.accept.then_some(menu.index)) {
        close_dropdown(ui.ctx());
        let next = options[index].0;
        let changed = *value != next;
        *value = next;
        return changed;
    }
    if !ui.memory(|memory| memory.is_popup_open(id)) {
        close_dropdown(ui.ctx());
    }
    false
}

fn switch(ui: &mut Ui, label: &str, value: &mut bool) -> bool {
    let before = *value;
    let (label_clicked, response) = if ui.available_width() >= 360.0 {
        let (label_response, control) = setting_row(ui, label, |ui, width, height| {
            ui.allocate_ui_with_layout(
                egui::vec2(width, height),
                egui::Layout::right_to_left(egui::Align::Center),
                |ui| ui.add_sized([height, height], egui::Checkbox::without_text(value)),
            )
            .inner
        });
        control
            .widget_info(|| egui::WidgetInfo::selected(egui::WidgetType::Checkbox, *value, label));
        (label_response.clicked(), control)
    } else {
        (false, ui.checkbox(value, label))
    };
    if (activate(ui, &response) || label_clicked) && *value == before {
        *value = !before;
    }
    *value != before
}

pub fn show(app: &mut App, ui: &mut Ui) {
    use super::mobile::{components, focus, tokens};
    use components::Icon;

    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let scale = super::desktop::scale(ui.ctx());
    let mut changed = false;
    let mut playback_changed = false;
    let draft = ui.id().with("settings-draft");
    let available = ui.available_size();
    let section_key = egui::Id::new("last-settings-section");
    let pending = egui::Id::new("settings-option-entry");
    ui.data_mut(|data| {
        let previous = data.remove_temp::<(usize, bool)>(section_key);
        if let Some(index) = app.settings_section {
            let page = (index, app.adding_profile);
            data.insert_temp(section_key, page);
            if previous != Some(page) {
                data.insert_temp(pending, true);
            }
        }
    });
    let show_version = app
        .settings_section
        .is_some_and(|index| sections()[index].id == "updates");
    let footer_height = if show_version {
        super::version_caption_height(ui)
    } else {
        0.0
    };
    let viewport = ui.available_rect_before_wrap();
    let body_height = (available.y - footer_height).max(1.0);
    egui::ScrollArea::vertical()
        .max_height(body_height)
        .id_source(("settings-page", app.settings_section, app.adding_profile))
        .auto_shrink([false, false])
        .show(ui, |ui| {
            if let Some(index) = app.settings_section {
                let section = &sections()[index];
                focus::set_ordered_zone(1);
                centered_contents(
                    ui,
                    if section.id == "profiles" {
                        let profile_width = if app.adding_profile {
                            (790.0 * scale).clamp(580.0, 940.0)
                        } else {
                            (700.0 * scale).clamp(540.0, 840.0)
                        };
                        (available.x * 0.94).min(profile_width)
                    } else if section.id == "device-sync" {
                        (available.x * 0.96).min((820.0 * scale).clamp(580.0, 1000.0))
                    } else if section.id == "updates" {
                        (available.x * 0.94).min((720.0 * scale).clamp(480.0, 900.0))
                    } else {
                        (available.x * 0.91).min(
                            (super::desktop::appearance().settings_panel_width * scale).max(480.0),
                        )
                    },
                    draft.with((index, app.adding_profile)),
                    if app.adding_profile {
                        available.y
                    } else {
                        300.0 * scale
                    },
                    egui::Align::Center,
                    |ui| {
                        panel(
                            app,
                            ui,
                            section,
                            body_height,
                            draft.with(index).with("choice"),
                            &mut changed,
                            &mut playback_changed,
                        );
                    },
                );
            } else {
                let render_overview = |ui: &mut Ui| {
                    ui.spacing_mut().item_spacing.y = 0.0;
                    let heading_top = ui.next_widget_position().y;
                    ui.vertical_centered(|ui| {
                        ui.heading(
                            egui::RichText::new(t("Einstellungen", "Settings"))
                                .size((available.y * 0.06).clamp(24.0, 52.0)),
                        );
                    });
                    ui.add_space((18.0 * scale).max(10.0));
                    let width = ui.available_width();
                    let three_column_width = if super::desktop::handheld() {
                        390.0
                    } else {
                        580.0
                    };
                    let columns = if width < three_column_width { 2 } else { 3 };
                    let gap = (18.0 * scale).max(10.0);
                    let tile_width =
                        ((width - (columns - 1) as f32 * gap) / columns as f32 - 2.0).max(1.0);
                    let tiles: Vec<_> = sections()
                        .iter()
                        .enumerate()
                        .filter(|(_, section)| section_available(&section.id))
                        .filter(|(_, section)| {
                            section_title(section, language)
                                .to_lowercase()
                                .contains(&app.settings_q.trim().to_lowercase())
                        })
                        .collect();
                    let rows = tiles.len().div_ceil(columns).max(1);
                    let heading_height = ui.next_widget_position().y - heading_top;
                    let row_gaps = gap * (rows - 1) as f32;
                    // Reserve the heading's rendered height and both outer margins
                    // before assigning any space to the tiles.
                    let tile_height = ((available.y - heading_height - row_gaps - 28.0)
                        / rows as f32)
                        .clamp((90.0 * scale).max(50.0), (240.0 * scale).max(82.0));
                    focus::set_zone(1);
                    for (row_index, row) in tiles.chunks(columns).enumerate() {
                        if row_index > 0 {
                            ui.add_space(gap);
                        }
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = gap;
                            for &(index, section) in row {
                                let label = section_title(section, language);
                                let icon = match section.id.as_str() {
                                    "clock" => Icon::Clock,
                                    "updates" => Icon::Refresh,
                                    "player" | "playback" => Icon::Play,
                                    "stream" => Icon::Tv,
                                    "audio" => Icon::Volume,
                                    "profiles" => Icon::User,
                                    "cache" => Icon::Trash,
                                    "parental" => Icon::EyeOff,
                                    "license" | "terms" => Icon::Info,
                                    "device-sync" => Icon::Refresh,
                                    _ => Icon::Settings,
                                };
                                let (rect, response) = ui.allocate_exact_size(
                                    egui::vec2(tile_width, tile_height),
                                    egui::Sense::click(),
                                );
                                if app.settings_return_tile.is_none() {
                                    focus::prefer_entry(response.id);
                                }
                                if app.settings_return_tile == Some(index) {
                                    app.settings_return_tile = None;
                                    response.request_focus();
                                    focus::request_id(response.id);
                                }
                                let style = ui.style().interact(&response);
                                let radius = (super::desktop::appearance().settings_panel_radius
                                    * scale)
                                    .max(14.0);
                                ui.painter()
                                    .rect(rect, radius, style.bg_fill, style.bg_stroke);
                                if response.has_focus() && !focus::active() {
                                    focus::paint_ring(ui, rect, radius, 3.0);
                                }
                                let icon_size = (tile_height * 0.30).min(tile_width * 0.28);
                                components::icon(
                                    ui,
                                    egui::Rect::from_center_size(
                                        egui::pos2(
                                            rect.center().x,
                                            rect.top() + tile_height * 0.34,
                                        ),
                                        egui::Vec2::splat(icon_size),
                                    ),
                                    icon,
                                    crate::theme::accent(ui),
                                );
                                let font_size = (31.0 * scale).max(16.0);
                                let font = tokens::bold(font_size);
                                let label_width = ui
                                    .painter()
                                    .layout_no_wrap(
                                        label.into(),
                                        font.clone(),
                                        ui.visuals().text_color(),
                                    )
                                    .size()
                                    .x;
                                let font = tokens::bold(
                                    font_size
                                        * ((tile_width - 12.0).max(1.0) / label_width).min(1.0),
                                );
                                ui.painter().text(
                                    egui::pos2(rect.center().x, rect.top() + tile_height * 0.73),
                                    egui::Align2::CENTER_CENTER,
                                    label,
                                    font,
                                    ui.visuals().text_color(),
                                );
                                response.widget_info(|| {
                                    egui::WidgetInfo::labeled(egui::WidgetType::Button, label)
                                });
                                let clicked = if app.shared_remote_navigation() {
                                    focus::clicked_with_rounding(ui, &response, radius)
                                } else {
                                    response.clicked()
                                };
                                if clicked {
                                    app.settings_section = Some(index);
                                    if section.id == "cache" {
                                        ui.ctx().data_mut(|data| {
                                            data.remove::<bool>(egui::Id::new(
                                                "settings-cache-cleared",
                                            ))
                                        });
                                    }
                                    ui.ctx().data_mut(|data| {
                                        data.remove::<usize>(draft.with(index).with("choice"))
                                    });
                                    ui.ctx().request_repaint();
                                }
                            }
                        });
                    }
                };
                centered_contents(
                    ui,
                    available.x * 0.95,
                    draft.with("overview"),
                    available.y,
                    egui::Align::Min,
                    render_overview,
                );
            }
        });
    if show_version {
        super::version_caption(ui, viewport);
    }
    ui.data_mut(|data| data.remove::<bool>(pending));
    if changed || playback_changed {
        app.save_settings_now();
        ui.ctx().request_repaint();
    }
    if playback_changed && !super::mobile::active(ui.ctx()) {
        app.reset_player();
    }
}

fn centered_contents(
    ui: &mut Ui,
    max_width: f32,
    id: egui::Id,
    estimate: f32,
    align: egui::Align,
    draw: impl FnOnce(&mut Ui),
) {
    let width = (ui.available_width() - 16.0)
        .min(max_width.max(520.0))
        .max(1.0);
    let inset = ((ui.available_width() - width) * 0.5).max(0.0);
    super::centered_block(ui, id, estimate, |ui| {
        ui.horizontal_top(|ui| {
            ui.spacing_mut().item_spacing.x = 0.0;
            ui.add_space(inset);
            ui.push_id(id, |ui| {
                ui.allocate_ui_with_layout(
                    egui::vec2(width, 0.0),
                    egui::Layout::top_down(align),
                    |ui| {
                        ui.set_width(width);
                        draw(ui);
                    },
                );
            });
        });
    });
}

pub(super) fn open_profiles(app: &mut App) {
    app.profiles_from_home = true;
    app.settings_section = section_index("profiles");
}

pub(crate) fn section_index(id: &str) -> Option<usize> {
    sections()
        .iter()
        .position(|section| section.id == id && section_available(id))
}

/// On Windows the license tile becomes the voluntary support tile.
fn section_title(section: &Section, language: AppLanguage) -> &str {
    if cfg!(target_os = "windows") && section.id == "license" {
        return language.text("Unterstützen", "Support");
    }
    if section.id == "terms" {
        super::terms::menu(language)
    } else {
        language.text(&section.de, &section.en)
    }
}

fn section_available(id: &str) -> bool {
    #[cfg(target_os = "ios")]
    {
        if id == "license" {
            return crate::platform::ios::purchase::enabled();
        }
        if id == "updates" {
            return !crate::platform::ios::purchase::enabled();
        }
    }
    #[cfg(target_os = "android")]
    if id == "updates" {
        return !crate::platform::android::purchase::enabled();
    }
    id != "license" || cfg!(any(windows, target_os = "android"))
}

fn quick_choice<T: Copy + PartialEq>(
    ui: &mut Ui,
    key: egui::Id,
    current: T,
    options: &[(T, &str)],
    language: AppLanguage,
    compact: bool,
) -> Option<T> {
    let saved_index = options
        .iter()
        .position(|(value, _)| *value == current)
        .unwrap_or(0);
    let mut index = ui
        .data(|data| data.get_temp::<usize>(key))
        .unwrap_or(saved_index);
    let rounding = ui.visuals().widgets.inactive.rounding;
    let height = ui.spacing().interact_size.y.max(40.0);
    let width = ui.available_width();
    let gap = ui.spacing().item_spacing.x;
    let columns = if compact {
        let font = egui::TextStyle::Button.resolve(ui.style());
        let min_width = options
            .iter()
            .map(|&(_, label)| {
                ui.painter()
                    .layout_no_wrap(format!("✓  {label}"), font.clone(), egui::Color32::WHITE)
                    .size()
                    .x
            })
            .fold(0.0, f32::max)
            + 2.0 * ui.spacing().button_padding.x
            + 8.0;
        let column_limit = if options.len() <= 3 { 3 } else { 2 };
        (((width + gap) / (min_width + gap)).floor() as usize)
            .clamp(1, options.len().min(column_limit).max(1))
    } else {
        1
    };
    let column_width = (width - (columns - 1) as f32 * gap) / columns as f32;
    let mut option = |ui: &mut Ui, slot, value: &T, label| {
        let response = ui.add_sized(
            [column_width, height],
            egui::Button::new(choice_label(label, *value == current))
                .selected(slot == index)
                .rounding(rounding),
        );
        focus_option(ui, &response);
        if super::mobile::focus::clicked(ui, &response) {
            index = slot;
            ui.ctx().data_mut(|data| data.insert_temp(key, index));
            ui.ctx().request_repaint();
        }
    };
    for (row, choices) in options.chunks(columns).enumerate() {
        if columns == 1 {
            let (value, label) = &choices[0];
            option(ui, row, value, *label);
        } else {
            ui.horizontal(|ui| {
                for (offset, (value, label)) in choices.iter().enumerate() {
                    option(ui, row * columns + offset, value, *label);
                }
            });
        }
    }
    if index != saved_index {
        ui.label(
            language
                .text(
                    "Ausgewählt, noch nicht gespeichert: {value}",
                    "Selected, not saved: {value}",
                )
                .replace("{value}", options[index].1),
        );
    }
    let save_label = language.text("Änderungen speichern", "Save changes");
    let save = if compact {
        ui.add_sized([width.min(250.0), height], egui::Button::new(save_label))
    } else {
        ui.button(save_label)
    };
    if super::mobile::focus::clicked(ui, &save) {
        ui.ctx().data_mut(|data| data.remove::<usize>(key));
        return options.get(index).map(|(value, _)| *value);
    }
    None
}

fn profiles(app: &mut App, ui: &mut Ui) {
    use super::mobile::focus;
    let t = app.settings.language;
    let scale = super::desktop::scale(ui.ctx());
    if app.adding_profile {
        ui.vertical(|ui| profile_form(app, ui, scale));
        return;
    }
    // The settings pane has less room than the screen once the header and
    // system insets are reserved, especially in landscape on Android.
    let short_phone = super::desktop::handheld() && ui.clip_rect().height() < 420.0;
    let padding = if short_phone { 4.0 } else { 6.0 };
    let control_height = ui.spacing().interact_size.y;
    let row_height = if short_phone {
        control_height.max(44.0)
    } else {
        control_height
    } + 2.0 * padding;
    let row_inset = 14.0;
    let row_width = ui.available_width();
    let mut select = None;
    let mut remove = None;
    for (index, profile) in app.profiles.iter().enumerate() {
        ui.push_id(&profile.id, |ui| {
            let active = app
                .active_profile
                .as_ref()
                .is_some_and(|p| p.id == profile.id);
            egui::Frame::none()
                .stroke(ui.visuals().widgets.inactive.bg_stroke)
                .rounding(ui.visuals().widgets.inactive.rounding)
                .inner_margin(egui::Margin::symmetric(row_inset, padding))
                .show(ui, |ui| {
                    ui.set_width((row_width - 2.0 * row_inset).max(1.0));
                    ui.horizontal(|ui| {
                        let select_width =
                            (184.0 * scale).max(112.0).min(ui.available_width() * 0.34);
                        let height = row_height - 2.0 * padding;
                        let name_width = (ui.available_width()
                            - 2.0 * (select_width + ui.spacing().item_spacing.x))
                            .max(1.0);
                        ui.allocate_ui_with_layout(
                            egui::vec2(name_width, height),
                            egui::Layout::left_to_right(egui::Align::Center),
                            |ui| {
                                ui.set_width(name_width);
                                ui.add(
                                    egui::Label::new(
                                        egui::RichText::new(&profile.name)
                                            .text_style(egui::TextStyle::Button)
                                            .strong(),
                                    )
                                    .truncate(true),
                                );
                            },
                        );
                        let response = ui
                            .add_enabled_ui(!active && !app.busy, |ui| {
                                ui.add_sized(
                                    [select_width, height],
                                    egui::Button::new(t.text("Auswählen", "Select")),
                                )
                            })
                            .inner;
                        focus_option(ui, &response);
                        if focus::clicked(ui, &response) {
                            select = Some(index);
                        }
                        let response = ui.add_sized(
                            [select_width, height],
                            egui::Button::new(t.text("Entfernen", "Remove")),
                        );
                        focus_option(ui, &response);
                        if focus::clicked(ui, &response) {
                            remove = Some(profile.id.clone());
                        }
                    });
                });
        });
    }
    if remove.is_some() {
        app.pending_delete = remove;
        return;
    }
    if app.active_profile.is_some() {
        let response = ui.add_sized(
            [ui.available_width(), row_height],
            egui::Button::new(t.text("Abmelden", "Sign out")),
        );
        focus_option(ui, &response);
        ui.label(t.text(
            "Deine Zugangsdaten bleiben gespeichert.",
            "Your sign-in details stay saved.",
        ));
        if focus::clicked(ui, &response) {
            app.logout();
            return;
        }
    }
    if let Some(index) = select {
        app.start_login(app.profiles[index].clone());
    }
    if app.busy {
        ui.spinner();
    }
    let add = ui.add_sized(
        [ui.available_width(), row_height],
        egui::Button::new(t.text("Profil hinzufügen", "Add profile")),
    );
    focus_option(ui, &add);
    if focus::clicked(ui, &add) {
        app.begin_profile_add();
    }
    app.cloud_profiles_ui(ui, row_height);
    if let Some(error) = &app.error {
        ui.label(error);
    }
}

fn profile_button_pair(
    ui: &mut Ui,
    height: f32,
    gap: f32,
    buttons: [egui::Button<'_>; 2],
) -> [egui::Response; 2] {
    let width = ((ui.available_width() - gap) * 0.5).max(1.0);
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = gap;
        let rounding = ui.visuals().widgets.inactive.rounding;
        buttons.map(|button| ui.add_sized([width, height], button.rounding(rounding)))
    })
    .inner
}

fn profile_form(app: &mut App, ui: &mut Ui, scale: f32) {
    use super::mobile::{components::Kb, focus, login};
    use crate::types::ProfileKind;

    let t = app.settings.language;
    let height = (54.0 * scale).max(42.0).max(ui.spacing().interact_size.y);
    let gap = (22.0 * scale).max(14.0);
    ui.spacing_mut().item_spacing.y = (18.0 * scale).max(10.0);
    let methods = [
        (ProfileKind::Xtream, "Xtream Codes"),
        (ProfileKind::M3u, "M3U"),
    ];
    let rounding = ui.visuals().widgets.inactive.rounding;
    let method_buttons = methods.map(|(kind, label)| {
        egui::Button::new(label)
            .selected(app.login_kind == kind)
            .rounding(rounding)
    });
    for ((kind, _), response) in
        methods
            .into_iter()
            .zip(profile_button_pair(ui, height, gap, method_buttons))
    {
        focus_option(ui, &response);
        if focus::clicked(ui, &response) {
            app.login_kind = kind;
        }
    }
    let mut focused = None;
    let mut show = false;
    let mut field = |ui: &mut Ui, label, text: &mut String, hint, kb, show: &mut bool| {
        ui.scope(|ui| {
            ui.spacing_mut().item_spacing.y = 2.0;
            login::field(ui, label, text, hint, kb, &mut focused, show);
        });
    };
    field(
        ui,
        t.text("Profilname", "Profile name"),
        &mut app.f_name,
        "",
        Kb::Text,
        &mut show,
    );
    if app.login_kind == crate::types::ProfileKind::Xtream {
        field(
            ui,
            t.text("Server-Adresse", "Server address"),
            &mut app.f_host,
            "https://…",
            Kb::Url,
            &mut show,
        );
        field(
            ui,
            t.text("Benutzername", "Username"),
            &mut app.f_user,
            "",
            Kb::Text,
            &mut show,
        );
        field(
            ui,
            t.text("Passwort", "Password"),
            &mut app.f_pass,
            "",
            Kb::Password,
            &mut app.show_password,
        );
    } else {
        field(
            ui,
            t.text("M3U-Adresse", "M3U address"),
            &mut app.f_m3u_url,
            "https://…",
            Kb::Url,
            &mut show,
        );
        #[cfg(any(windows, target_os = "linux"))]
        field(
            ui,
            t.text("Oder lokale Playlistdatei", "Or local playlist file"),
            &mut app.f_m3u_file,
            "",
            Kb::Text,
            &mut show,
        );
    }

    if let Some(error) = &app.error {
        ui.label(error);
    }
    let [save, cancel] = profile_button_pair(
        ui,
        height,
        gap,
        [
            egui::Button::new(t.text("Profil speichern", "Save profile"))
                .selected(true)
                .rounding(rounding),
            egui::Button::new(t.text("Abbrechen", "Cancel")),
        ],
    );
    if focus::clicked(ui, &save) {
        app.save_added_profile();
    }
    if focus::clicked(ui, &cancel) {
        app.close_settings_section();
    }
    if !app.adding_profile {
        ui.ctx().request_repaint();
    }
}

fn panel(
    app: &mut App,
    ui: &mut Ui,
    section: &Section,
    viewport_height: f32,
    draft: egui::Id,
    changed: &mut bool,
    playback_changed: &mut bool,
) {
    let mobile = super::mobile::active(ui.ctx());
    let language = app.settings.language;
    let t = |de, en| language.text(de, en);
    let scale = super::desktop::scale(ui.ctx());
    let heading_size = (viewport_height * 0.055).clamp(23.0, 45.0);
    let short_phone = super::desktop::handheld() && viewport_height < 420.0;
    let compact_updates = section.id == "updates" && viewport_height < 420.0;
    let (inset, spacing, heading_gap) = if section.id == "device-sync" {
        (14.0, 8.0, 14.0)
    } else if compact_updates {
        (10.0, 6.0, 14.0)
    } else if section.id == "updates" {
        let inset = (26.0 * scale).clamp(12.0, 36.0);
        let gap = (14.0 * scale).clamp(7.0, 22.0);
        (inset, gap, inset)
    } else if short_phone
        && viewport_height < 335.0
        && matches!(section.id.as_str(), "general" | "audio")
    {
        // These panels have four rows. Recover space around them without
        // reducing the height of the touch controls.
        (10.0, 8.0, 14.0)
    } else if short_phone && section.id == "profiles" && !app.adding_profile {
        (12.0, 9.0, 16.0)
    } else if short_phone {
        (14.0, 12.0, 18.0)
    } else {
        let inset = (32.0 * scale).max(16.0);
        (inset, (32.0 * scale).max(17.0), inset + 10.0)
    };
    egui::Frame::none()
        .fill(ui.visuals().window_fill)
        .stroke(ui.visuals().window_stroke)
        .rounding(
            (super::desktop::appearance().settings_panel_radius * super::desktop::scale(ui.ctx()))
                .max(16.0),
        )
        .inner_margin(egui::Margin::same(inset))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.spacing_mut().item_spacing = egui::vec2((18.0 * scale).max(12.0), spacing);
            if !short_phone {
                let appearance = super::desktop::appearance();
                let font_size = (appearance.settings_body_font * scale).max(17.0);
                let style = ui.style_mut();
                for text_style in [egui::TextStyle::Body, egui::TextStyle::Button] {
                    let font = style.text_styles.get_mut(&text_style).unwrap();
                    font.size = font.size.max(font_size);
                }
                style.spacing.interact_size.y = style
                    .spacing
                    .interact_size
                    .y
                    .max(appearance.settings_control_height * scale);
                style.spacing.icon_width = style.spacing.icon_width.max(font_size * 0.95);
                style.spacing.icon_width_inner = style.spacing.icon_width * 0.68;
            }
            let title = if app.adding_profile {
                t("Profil hinzufügen", "Add profile")
            } else {
                section_title(section, language)
            };
            let heading = ui.heading(egui::RichText::new(title).size(heading_size));
            if !app.adding_profile {
                ui.add_space((heading_gap - spacing).max(0.0));
            }
            if compact_updates {
                // Reserve the padding, title, five gaps and both checkbox frames.
                let overhead =
                    2.0 * inset + heading.rect.height() + heading_gap + 5.0 * spacing + 18.0;
                let spacing = ui.spacing_mut();
                spacing.interact_size.y = ((viewport_height - overhead) / 6.0)
                    .max(26.0)
                    .min(spacing.interact_size.y);
                spacing.button_padding.y = spacing.button_padding.y.min(4.0);
            }
            match section.id.as_str() {
                "clock" => {
                    if let Some(value) = quick_choice(
                        ui,
                        draft,
                        app.settings.clock_format,
                        &[
                            (ClockFormat::H24, "24 h · 18:30"),
                            (ClockFormat::H12, "12 h · 06:30 PM"),
                        ],
                        language,
                        short_phone,
                    ) {
                        app.settings.clock_format = value;
                        *changed = true;
                        app.close_settings_section();
                    }
                }
                "stream" => {
                    use crate::types::LiveFormat;
                    let options = [
                        (LiveFormat::Automatic, t("Standard", "Default")),
                        (LiveFormat::Ts, "MPEG-TS (.ts)"),
                        (LiveFormat::Hls, "HLS (.m3u8)"),
                    ];
                    ui.label(t(
                        "Gilt für Xtream-Live-TV. M3U verwendet das Format der Wiedergabeliste.",
                        "Applies to Xtream live TV. M3U uses the playlist's stream format.",
                    ));
                    if let Some(value) = quick_choice(
                        ui,
                        draft,
                        app.settings.live_format,
                        &options,
                        language,
                        short_phone,
                    ) {
                        app.settings.live_format = value;
                        app.apply_live_format();
                        *changed = true;
                        app.close_settings_section();
                    }
                }
                "player" => {
                    #[cfg(any(target_os = "android", target_os = "windows"))]
                    if let Some(value) = quick_choice(
                        ui,
                        draft,
                        app.settings.effective_player_backend(),
                        &crate::types::PlayerBackend::all()
                            .iter()
                            .map(|&player| (player, player.label()))
                            .collect::<Vec<_>>(),
                        language,
                        short_phone,
                    ) {
                        app.settings.player_backend = value;
                        *changed = true;
                        app.close_settings_section();
                    }
                    #[cfg(target_os = "ios")]
                    {
                        use crate::types::IosPlaybackEngine as Engine;
                        let current = (
                            app.settings.ios_native_player,
                            app.settings.ios_playback_engine,
                        );
                        let options = [
                            (
                                (false, Engine::Auto),
                                t("Dado Player · automatisch", "Dado Player · automatic"),
                            ),
                            ((true, Engine::Apple), "Apple Player"),
                            ((false, Engine::Apple), "Dado Player · AVPlayer"),
                            ((false, Engine::Vlc), "Dado Player · VLC"),
                        ];
                        if let Some((native, engine)) =
                            quick_choice(ui, draft, current, &options, language, short_phone)
                        {
                            app.settings.settings_mode = SettingsMode::Expert;
                            app.settings.ios_native_player = native;
                            app.settings.ios_playback_engine = engine;
                            crate::platform::ios::bridge::native_player(native);
                            *changed = true;
                            app.close_settings_section();
                        }
                    }
                    #[cfg(not(any(
                        target_os = "android",
                        target_os = "ios",
                        target_os = "windows"
                    )))]
                    ui.label(t("Integrierter Dado Player", "Built-in Dado Player"));
                }
                "cache" => {
                    ui.label(t(
                        "Temporäre Bilder, Programmdaten und Episodeninfos leeren?",
                        "Clear temporary images, programme data and episode details?",
                    ));
                    ui.label(t(
                        "Profile, Favoriten, Verlauf und Lizenz bleiben erhalten.",
                        "Profiles, favourites, history and licence are kept.",
                    ));
                    if ui
                        .add_enabled_ui(!app.busy && !app.catalog_refreshing, |ui| {
                            action(ui, t("Jetzt leeren", "Clear now"))
                        })
                        .inner
                        && app.clear_app_cache()
                    {
                        ui.ctx().data_mut(|data| {
                            data.insert_temp(egui::Id::new("settings-cache-cleared"), true)
                        });
                    }
                    if ui
                        .ctx()
                        .data(|data| data.get_temp::<bool>(egui::Id::new("settings-cache-cleared")))
                        .unwrap_or(false)
                    {
                        ui.label(t("Cache geleert.", "Cache cleared."));
                    }
                }
                "general" => {
                    if switch(
                        ui,
                        t(
                            "Fortsetzen und Wiedergabeverlauf",
                            "Continue watching and watch history",
                        ),
                        &mut app.settings.watch_history,
                    ) {
                        if !app.settings.watch_history {
                            app.clear_resume();
                            if app.series_cat == "continue" {
                                app.series_cat = "all".into();
                            }
                            if app.vod_cat == "continue" {
                                app.vod_cat = "all".into();
                            }
                        }
                        *changed = true;
                    }
                    *changed |= select(
                        ui,
                        t("Oberfläche", "Interface layout"),
                        &mut app.settings.interface_layout,
                        &[
                            (InterfaceLayout::Modern, t("Modern", "Modern")),
                            (InterfaceLayout::Classic, t("Klassisch", "Classic")),
                        ],
                    );
                    *changed |= select(
                        ui,
                        t("App-Sprache", "App language"),
                        &mut app.settings.language,
                        &AppLanguage::OPTIONS,
                    );
                    let themes = [
                        (Theme::Warm, t("Blau", "Blue")),
                        (Theme::Dark, t("Dunkel", "Dark")),
                        (Theme::Light, t("Hell", "Light")),
                        (Theme::System, language.text("System", "System")),
                    ];
                    *changed |= select(
                        ui,
                        t("Farbschema", "Appearance"),
                        &mut app.settings.theme,
                        &themes,
                    );
                    if mobile && !super::desktop::active(ui.ctx()) {
                        use crate::types::TvMode;
                        *changed |= select(
                            ui,
                            t("TV-Modus", "TV mode"),
                            &mut app.settings.tv_mode,
                            &[
                                (TvMode::Auto, t("Automatisch", "Automatic")),
                                (TvMode::Always, t("Ein", "On")),
                                (TvMode::Never, t("Aus", "Off")),
                            ],
                        );
                    }
                }
                "playback" => {
                    *changed |= switch(
                        ui,
                        t(
                            "Letzten Sender beim Start öffnen",
                            "Open the last channel at startup",
                        ),
                        &mut app.settings.auto_play_last,
                    );
                    if action(
                        ui,
                        t(
                            "Automatische Wiedergabe wiederherstellen",
                            "Restore automatic playback",
                        ),
                    ) {
                        app.settings.automatic_playback();
                        *playback_changed = true;
                    }
                }
                "audio" => {
                    *playback_changed |= language_field(
                        ui,
                        t("Bevorzugte Audiosprache", "Preferred audio language"),
                        &mut app.settings.audio_language,
                        language,
                    );
                    *playback_changed |= language_field(
                        ui,
                        t("Untertitelsprache", "Subtitle language"),
                        &mut app.settings.subtitle_language,
                        language,
                    );
                    *playback_changed |= switch(
                        ui,
                        t("Untertitel automatisch", "Enable subtitles automatically"),
                        &mut app.settings.subtitles_enabled,
                    );
                    *playback_changed |= select(
                        ui,
                        t("Untertitelgröße", "Subtitle size"),
                        &mut app.settings.sub_size,
                        &[
                            (26.0, t("Klein", "Small")),
                            (32.0, t("Normal", "Normal")),
                            (40.0, t("Groß", "Large")),
                            (48.0, t("Sehr groß", "Extra large")),
                        ],
                    );
                    if cfg!(all(windows, feature = "windows-store"))
                        && app.settings.effective_player_backend()
                            == crate::types::PlayerBackend::Vlc
                    {
                        expert_hint(
                            ui,
                            t("Gilt für Textuntertitel.", "Applies to text subtitles."),
                        );
                    }
                }
                "profiles" => profiles(app, ui),
                "parental" => super::parental::entry(app, ui),
                "updates" => {
                    #[cfg(not(target_os = "linux"))]
                    {
                        *changed |= switch(
                            ui,
                            t("Automatische Updates", "Automatic updates"),
                            &mut app.settings.automatic_updates,
                        );
                        #[cfg(not(all(windows, feature = "windows-store")))]
                        {
                            *changed |= switch(
                                ui,
                                t("Beta-Updates erhalten", "Include beta updates"),
                                &mut app.settings.beta_updates,
                            );
                        }
                    }
                    #[cfg(target_os = "linux")]
                    {
                        const LINUX_RELEASES_URL: &str =
                            "https://github.com/tariktech7/dado-player/releases";
                        let note = match app.settings.language {
                            AppLanguage::De => {
                                "Automatische Updates sind unter Linux noch nicht verfügbar. Neue Versionen (.deb und .tar.gz) findest du auf der Release-Seite:"
                            }
                            AppLanguage::Tr => {
                                "Linux'ta otomatik güncellemeler henüz mevcut değil. Yeni sürümleri (.deb ve .tar.gz) sürüm sayfasında bulabilirsin:"
                            }
                            AppLanguage::Fr => {
                                "Les mises à jour automatiques ne sont pas encore disponibles sous Linux. Les nouvelles versions (.deb et .tar.gz) sont disponibles sur la page des releases :"
                            }
                            AppLanguage::It => {
                                "Gli aggiornamenti automatici non sono ancora disponibili su Linux. Trovi le nuove versioni (.deb e .tar.gz) nella pagina delle release:"
                            }
                            _ => {
                                "Automatic updates are not available on Linux yet. New releases (.deb and .tar.gz) are available on the releases page:"
                            }
                        };
                        let open_label = match app.settings.language {
                            AppLanguage::De => "Release-Seite öffnen",
                            AppLanguage::Tr => "Sürüm sayfasını aç",
                            AppLanguage::Fr => "Ouvrir la page des releases",
                            AppLanguage::It => "Apri la pagina delle release",
                            _ => "Open releases page",
                        };
                        ui.label(note);
                        ui.hyperlink_to(LINUX_RELEASES_URL, LINUX_RELEASES_URL);
                        if action(ui, open_label) {
                            ui.ctx()
                                .open_url(egui::OpenUrl::new_tab(LINUX_RELEASES_URL));
                        }
                    }
                    #[cfg(all(windows, not(feature = "windows-store")))]
                    crate::platform::windows::update::show(
                        ui,
                        app.settings.beta_updates,
                        app.settings.language,
                    );
                    #[cfg(all(windows, feature = "windows-store"))]
                    crate::platform::windows::update::show(
                        ui,
                        app.main_hwnd,
                        app.settings.language,
                    );
                    #[cfg(any(target_os = "ios", target_os = "android"))]
                    super::mobile::update::show(
                        ui,
                        app.settings.beta_updates,
                        app.settings.language,
                    );
                }
                "device-sync" => app.device_sync_ui(ui),
                "terms" => super::terms::read(ui, language),
                "license" => {
                    #[cfg(target_os = "windows")]
                    super::support::settings(ui, app.settings.language);
                    #[cfg(target_os = "linux")]
                    ui.label(match app.settings.language {
                        AppLanguage::De => {
                            "Kostenlos auf Linux – keine Lizenzprüfung erforderlich."
                        }
                        AppLanguage::Tr => "Linux'ta ücretsiz – lisans kontrolü gerekmez.",
                        AppLanguage::Fr => {
                            "Gratuit sous Linux – aucune vérification de licence requise."
                        }
                        AppLanguage::It => {
                            "Gratuito su Linux – nessuna verifica della licenza richiesta."
                        }
                        _ => "Free on Linux – no license check required.",
                    });
                    #[cfg(target_os = "android")]
                    crate::licensing::settings(ui, app.settings.language);
                    #[cfg(target_os = "ios")]
                    crate::platform::ios::purchase::controls(ui, app.settings.language);
                }
                "advanced" => {
                    let mut enabled = app.settings.settings_mode == SettingsMode::Expert;
                    if switch(ui, t("Expertenmodus", "Expert mode"), &mut enabled) {
                        app.settings.settings_mode = if enabled {
                            SettingsMode::Expert
                        } else {
                            SettingsMode::Easy
                        };
                        if !enabled {
                            app.settings.automatic_playback();
                            *playback_changed = true;
                        }
                        *changed = true;
                    }
                    if enabled {
                        if mobile {
                            super::mobile::settings::advanced(app, ui, playback_changed);
                        } else {
                            let before = app.settings.live_format;
                            *playback_changed |= select(
                                ui,
                                t("Live-Format", "Live stream format"),
                                &mut app.settings.live_format,
                                &crate::types::LiveFormat::all().map(|v| (v, v.label(language))),
                            );
                            if before != app.settings.live_format {
                                app.apply_live_format();
                            }
                            expert_field(
                                ui,
                                t("Optionen filtern", "Filter options"),
                                &mut app.settings_q,
                                t("Suchbegriff eingeben …", "Enter a search term …"),
                            );
                            let query = app.settings_q.trim().to_lowercase();
                            expert(app, ui, &query, playback_changed);
                        }
                    }
                    ui.add_space(ui.spacing().item_spacing.y);
                    crate::fonts::license(ui, language);
                    #[cfg(any(windows, target_os = "linux"))]
                    crate::fonts::player_licenses(ui, language);
                }
                _ => {}
            }
        });
}

fn language_field(ui: &mut Ui, label: &str, value: &mut String, language: AppLanguage) -> bool {
    #[derive(serde::Deserialize)]
    struct Language {
        code: String,
        de: String,
        en: String,
    }
    static LANGUAGES: std::sync::OnceLock<Vec<Language>> = std::sync::OnceLock::new();
    let languages = LANGUAGES.get_or_init(|| {
        serde_json::from_str(include_str!("../../shared/playback-languages.json"))
            .expect("bundled playback languages")
    });
    let mut selected = languages
        .iter()
        .position(|option| option.code == *value)
        .unwrap_or(languages.len());
    let mut choices: Vec<_> = languages
        .iter()
        .enumerate()
        .map(|(i, option)| (i, language.text(&option.de, &option.en)))
        .collect();
    choices.push((languages.len(), language.text("Andere …", "Other …")));
    let custom_key = ui.id().with(("custom-language", label));
    let editing = ui
        .ctx()
        .data(|data| data.get_temp::<bool>(custom_key).unwrap_or(false));
    if editing {
        selected = languages.len();
    }
    let mut changed = false;
    if select(ui, label, &mut selected, &choices) {
        let custom = selected == languages.len();
        ui.ctx()
            .data_mut(|data| data.insert_temp(custom_key, custom));
        if let Some(choice) = languages.get(selected) {
            value.clone_from(&choice.code);
            changed = true;
        }
    }
    if selected == languages.len() {
        let custom_label = language.text("Eigener Sprachcode", "Custom language code");
        if super::mobile::active(ui.ctx()) {
            let response = ui
                .vertical(|ui| {
                    super::mobile::components::field(
                        ui,
                        custom_label,
                        value,
                        "ISO 639",
                        super::mobile::components::Kb::Text,
                        &mut false,
                    )
                })
                .inner;
            edit_option(ui, &response);
            changed |= response.changed();
        } else {
            ui.label(custom_label);
            let response = ui.add(super::text_field(value, "ISO 639", None, |edit| edit));
            edit_option(ui, &response);
            changed |= response.changed();
        }
    }
    changed
}

fn expert_control(
    ui: &mut Ui,
    label: &str,
    draw: impl FnOnce(&mut Ui, f32, f32) -> egui::Response,
) -> egui::Response {
    if ui.available_width() >= 360.0 {
        return setting_row(ui, label, draw).1;
    }
    ui.label(label);
    draw(ui, ui.available_width(), ui.spacing().interact_size.y)
}

fn expert_field(ui: &mut Ui, label: &str, value: &mut String, hint: &str) -> bool {
    let response = expert_control(ui, label, |ui, width, height| {
        ui.add(super::text_field(value, hint, None, move |edit| {
            edit.desired_width(width)
                .min_size(egui::vec2(width, height))
        }))
    });
    edit_option(ui, &response);
    response.changed()
}

fn expert_stepper(
    ui: &mut Ui,
    label: &str,
    value: &mut u64,
    bounds: std::ops::RangeInclusive<u64>,
    unit: &str,
) -> bool {
    let before = *value;
    expert_control(ui, label, |ui, width, height| {
        ui.horizontal(|ui| {
            let gap = ui.spacing().item_spacing.x.min(8.0);
            ui.spacing_mut().item_spacing.x = gap;
            let button_width = ((width - 2.0 * gap) / 3.0).min(height);
            let value_width = width - 2.0 * (button_width + gap);
            let minus = ui
                .add_enabled_ui(before > *bounds.start(), |ui| {
                    ui.add_sized([button_width, height], egui::Button::new("−"))
                })
                .inner;
            minus.widget_info(|| {
                egui::WidgetInfo::labeled(egui::WidgetType::Button, format!("{label} −"))
            });
            if activate(ui, &minus) {
                *value = before.saturating_sub(1).max(*bounds.start());
            }
            let caption = format!("{value}{unit}");
            ui.allocate_ui_with_layout(
                egui::vec2(value_width, height),
                egui::Layout::centered_and_justified(egui::Direction::LeftToRight),
                |ui| ui.label(caption),
            );
            let plus = ui
                .add_enabled_ui(before < *bounds.end(), |ui| {
                    ui.add_sized([button_width, height], egui::Button::new("+"))
                })
                .inner;
            plus.widget_info(|| {
                egui::WidgetInfo::labeled(egui::WidgetType::Button, format!("{label} +"))
            });
            if activate(ui, &plus) {
                *value = before.saturating_add(1).min(*bounds.end());
            }
        })
        .response
    });
    *value != before
}

type Preset = (&'static str, &'static str, fn(&mut crate::types::Settings));

fn expert(app: &mut App, ui: &mut Ui, q: &str, changed: &mut bool) {
    let language = app.settings.language;
    let store = cfg!(all(windows, feature = "windows-store"))
        && app.settings.effective_player_backend() == crate::types::PlayerBackend::Vlc;
    // ---------- presets ----------
    if !store && sec(ui, q, language.text("Schnellauswahl", "Presets")) {
        let presets: [Preset; 3] = [
            (
                language.text("Standard", "Default"),
                language.text("Ausgewogene Einstellungen", "Balanced settings"),
                crate::types::Settings::preset_standard,
            ),
            (
                language.text("Schonmodus", "Low resource mode"),
                language.text(
                    "Wenig GPU-Last, kleiner Puffer",
                    "Low GPU load, smaller buffer",
                ),
                crate::types::Settings::preset_light,
            ),
            (
                language.text("Maximale Qualität", "Maximum quality"),
                language.text(
                    "Interpolation und Debanding, größerer Puffer",
                    "Interpolation and debanding, larger buffer",
                ),
                crate::types::Settings::preset_quality,
            ),
        ];
        let width = ui.available_width();
        let height = ui.spacing().interact_size.y;
        let column_width = (width - 2.0 * ui.spacing().item_spacing.x) / 3.0;
        let font = egui::TextStyle::Button.resolve(ui.style());
        let fits = presets.iter().all(|(label, _, _)| {
            ui.painter()
                .layout_no_wrap((*label).to_owned(), font.clone(), ui.visuals().text_color())
                .size()
                .x
                + 2.0 * ui.spacing().button_padding.x
                <= column_width
        });
        let layout = if fits {
            egui::Layout::left_to_right(egui::Align::Center)
        } else {
            egui::Layout::top_down(egui::Align::Min)
        };
        ui.with_layout(layout, |ui| {
            let width = if fits { column_width } else { width };
            for (label, hint, apply) in presets {
                let button = ui
                    .add_sized([width, height], egui::Button::new(label))
                    .on_hover_text(hint);
                if activate(ui, &button) {
                    apply(&mut app.settings);
                    *changed = true;
                }
            }
        });
    }

    // ---------- picture / decoder ----------
    if !store
        && sec(
            ui,
            q,
            language.text("Bild & Decoder", "Picture and decoder"),
        )
    {
        let decoders: &[HwDec] = if cfg!(target_os = "linux") {
            &[
                HwDec::AutoSafe,
                HwDec::Auto,
                HwDec::Off,
                HwDec::Nvdec,
                HwDec::Vulkan,
            ]
        } else {
            &[
                HwDec::AutoSafe,
                HwDec::Auto,
                HwDec::Off,
                HwDec::D3d11va,
                HwDec::Nvdec,
                HwDec::Vulkan,
            ]
        };
        let decoder_options: Vec<_> = decoders
            .iter()
            .map(|&mode| (mode, mode.label(language)))
            .collect();
        *changed |= select(
            ui,
            language.text("Hardware-Dekodierung", "Hardware decoding"),
            &mut app.settings.hwdec,
            &decoder_options,
        );
        expert_hint(
            ui,
            language.text(
                "Bei Problemen ist „Aus (nur CPU)“ am kompatibelsten.",
                "If you encounter problems, ‘Off (CPU only)’ is the most compatible option.",
            ),
        );
        let outputs: &[VideoOut] = if cfg!(target_os = "linux") {
            &[VideoOut::Gpu, VideoOut::GpuNext]
        } else {
            &[VideoOut::Gpu, VideoOut::GpuNext, VideoOut::Direct3d]
        };
        let output_options: Vec<_> = outputs
            .iter()
            .map(|&mode| (mode, mode.label(language)))
            .collect();
        *changed |= select(
            ui,
            language.text("Video-Ausgabe", "Video output"),
            &mut app.settings.vo,
            &output_options,
        );
        let syncs = [VideoSync::Audio, VideoSync::DisplayResample];
        *changed |= select(
            ui,
            language.text("Bildsynchronisation", "Video synchronization"),
            &mut app.settings.video_sync,
            &syncs.map(|mode| (mode, mode.label(language))),
        );

        *changed |= switch(
            ui,
            language.text(
                "Interpolation (flüssigere Bewegung, mehr GPU-Last)",
                "Interpolation (smoother motion, higher GPU load)",
            ),
            &mut app.settings.interpolation,
        );
        *changed |= switch(
            ui,
            language.text(
                "Debanding (weniger Farbstufen)",
                "Debanding (smoother color gradients)",
            ),
            &mut app.settings.deband,
        );
    }

    if !store && sec(ui, q, language.text("Ton", "Audio")) {
        #[cfg(not(target_os = "linux"))]
        {
            *changed |= switch(
                ui,
                language.text(
                    "Exklusiver Audio-Modus (WASAPI)",
                    "Exclusive audio mode (WASAPI)",
                ),
                &mut app.settings.audio_exclusive,
            );
        }
        *changed |= switch(
            ui,
            language.text(
                "Surround durchreichen (AC3/DTS/TrueHD)",
                "Surround passthrough (AC3/DTS/TrueHD)",
            ),
            &mut app.settings.audio_passthrough,
        );
        *changed |= switch(
            ui,
            language.text("Lautstärke normalisieren", "Normalize volume"),
            &mut app.settings.audio_normalize,
        );
    }

    if sec(ui, q, language.text("Untertitel", "Subtitles")) {
        let mut size = app.settings.sub_size.round() as u64;
        if expert_stepper(
            ui,
            language.text("Schriftgröße", "Font size"),
            &mut size,
            20..=120,
            "",
        ) {
            app.settings.sub_size = size as f32;
            *changed = true;
        }
    }

    if sec(
        ui,
        q,
        language.text("Netzwerk & Puffer", "Network and buffer"),
    ) {
        #[cfg(not(all(windows, feature = "windows-store")))]
        {
            *changed |= expert_stepper(
                ui,
                language.text("Puffer (Sekunden)", "Buffer (seconds)"),
                &mut app.settings.cache_secs,
                5..=180,
                " s",
            );
        }
        #[cfg(all(windows, feature = "windows-store"))]
        if !store {
            *changed |= expert_stepper(
                ui,
                language.text("Puffer (Sekunden)", "Buffer (seconds)"),
                &mut app.settings.cache_secs,
                5..=180,
                " s",
            );
        } else {
            let language = app.settings.language;
            let limit = crate::platform::vlc::STORE_START_BUFFER_TENTHS as f64 / 10.0;
            let hint = language.text(
                "VLC-Startpuffer bis zu {limit} s. Der Wert wird automatisch begrenzt.",
                "VLC startup buffer up to {limit} s. The limit is applied automatically.",
            );
            let limit = format!("{limit:.1}");
            let limit = language.decimal(&limit);
            expert_hint(ui, &hint.replace("{limit}", &limit));
        }
        *changed |= expert_stepper(
            ui,
            if store {
                app.settings.language.text(
                    "Netzwerk-Timeout für Katalog und EPG",
                    "Network timeout for catalog and guide",
                )
            } else {
                language.text("Netzwerk-Timeout", "Network timeout")
            },
            &mut app.settings.network_timeout_s,
            5..=60,
            " s",
        );
        *changed |= expert_field(
            ui,
            "User-Agent",
            &mut app.settings.user_agent,
            language.text("Standard", "Default"),
        );
        *changed |= switch(
            ui,
            language.text(
                "TLS-Zertifikat des Anbieters streng prüfen",
                "Strictly verify the provider’s TLS certificate",
            ),
            &mut app.settings.tls_verify,
        );
        expert_hint(ui, language.text("Bei selbstsignierten Anbieter-Zertifikaten kann die Prüfung die Wiedergabe verhindern.", "Verification may prevent playback if the provider uses a self-signed certificate."));
    }

    if sec(ui, q, language.text("Allgemein", "General"))
        && switch(
            ui,
            language.text(
                "Letzten Kanal beim Start automatisch abspielen",
                "Automatically play the last channel on startup",
            ),
            &mut app.settings.auto_play_last,
        )
    {
        app.save_settings_now();
    }
}

fn section(ui: &mut Ui, title: &str) {
    let font = egui::TextStyle::Body.resolve(ui.style());
    ui.add_space(ui.spacing().item_spacing.y * 0.5);
    let color = crate::theme::muted(ui);
    ui.add(egui::Label::new(
        RichText::new(title).size(font.size).strong().color(color),
    ));
}

fn expert_hint(ui: &mut Ui, message: &str) {
    let size = egui::TextStyle::Body.resolve(ui.style()).size * 0.82;
    ui.add(
        egui::Label::new(
            RichText::new(message)
                .size(size)
                .color(crate::theme::muted(ui)),
        )
        .wrap(true),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_stream_settings_keep_the_save_button_in_the_viewport() {
        let context = egui::Context::default();
        let viewport = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(460.0, 245.0));
        let output = context.run(
            egui::RawInput {
                screen_rect: Some(viewport),
                ..Default::default()
            },
            |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    ui.spacing_mut().interact_size.y = 48.0;
                    ui.spacing_mut().item_spacing = egui::vec2(12.0, 12.0);
                    ui.heading("Streamformat");
                    ui.label(
                        "Gilt für Xtream-Live-TV. M3U verwendet das Format der Wiedergabeliste.",
                    );
                    let id = ui.id().with("format");
                    ui.data_mut(|data| data.insert_temp(id, 2usize));
                    quick_choice(
                        ui,
                        id,
                        0,
                        &[(0, "Standard"), (1, "MPEG-TS (.ts)"), (2, "HLS (.m3u8)")],
                        AppLanguage::De,
                        true,
                    );
                    assert!(ui.min_rect().bottom() <= viewport.bottom());
                });
            },
        );
        let text_rect = |label: &str| {
            output
                .shapes
                .iter()
                .find_map(|clipped| match &clipped.shape {
                    egui::Shape::Text(text) if text.galley.text().contains(label) => {
                        Some(text.galley.rect.translate(text.pos.to_vec2()))
                    }
                    _ => None,
                })
                .unwrap_or_else(|| panic!("Missing control label: {label}"))
        };
        let rows = [
            text_rect("Standard"),
            text_rect("MPEG-TS"),
            text_rect("HLS"),
        ];
        assert!(rows.windows(2).all(|pair| {
            (pair[0].center().y - pair[1].center().y).abs() <= 1.0
                && pair[0].right() < pair[1].left()
        }));
        assert!(viewport.contains_rect(text_rect("Änderungen speichern")));
    }

    #[test]
    fn release_placeholder_never_appears_as_a_choice() {
        let context = egui::Context::default();
        let viewport = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(640.0, 360.0));
        let versions = [(1, "v0.8.7"), (2, "v0.8.6")];
        let placeholder = "Version auswählen";
        let mut selected = 0;
        let mut draw = |events| {
            context.run(
                egui::RawInput {
                    screen_rect: Some(viewport),
                    events,
                    ..Default::default()
                },
                |ctx| {
                    egui::CentralPanel::default().show(ctx, |ui| {
                        select_with_placeholder(
                            ui,
                            "",
                            &mut selected,
                            &versions,
                            Some(placeholder),
                        );
                    });
                },
            )
        };
        let initial = draw(Vec::new());
        let Some(position) = initial
            .shapes
            .iter()
            .find_map(|clipped| match &clipped.shape {
                egui::Shape::Text(text) if text.galley.text().contains(placeholder) => {
                    Some(text.visual_bounding_rect().center())
                }
                _ => None,
            })
        else {
            panic!("missing closed version picker");
        };
        let click = |pressed| egui::Event::PointerButton {
            pos: position,
            button: egui::PointerButton::Primary,
            pressed,
            modifiers: egui::Modifiers::NONE,
        };
        draw(vec![egui::Event::PointerMoved(position), click(true)]);
        draw(vec![click(false)]);
        let opened = draw(Vec::new());
        let labels: Vec<_> = opened
            .shapes
            .iter()
            .filter_map(|shape| match &shape.shape {
                egui::Shape::Text(text) => Some(text.galley.text()),
                _ => None,
            })
            .collect();
        assert_eq!(
            labels
                .iter()
                .filter(|label| label.contains(placeholder))
                .count(),
            1
        );
        assert!(labels.contains(&"v0.8.7"));
        assert!(!labels.iter().any(|label| label.contains('✓')));
        dropdown_keys(&context, &mut vec![crate::platform::RemoteKey::Ok]);
        draw(Vec::new());
        assert_eq!(selected, 1);
    }

    #[test]
    fn short_labels_do_not_pull_controls_away_from_the_right_inset() {
        let context = egui::Context::default();
        let _ = context.run(
            egui::RawInput {
                screen_rect: Some(egui::Rect::from_min_size(
                    egui::Pos2::ZERO,
                    egui::vec2(1000.0, 500.0),
                )),
                ..Default::default()
            },
            |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    let right = ui.available_rect_before_wrap().right();
                    ui.spacing_mut().interact_size.y = 56.0;
                    let (_, control) = setting_row(ui, "Bildformat", |ui, width, height| {
                        ui.add_sized([width, height], egui::Button::new("Automatisch"))
                    });
                    assert!((right - control.rect.right() - 14.0).abs() <= 2.0);
                    let (_, control) = setting_row(ui, "Untertitel", |ui, width, height| {
                        ui.allocate_ui_with_layout(
                            egui::vec2(width, height),
                            egui::Layout::right_to_left(egui::Align::Center),
                            |ui| {
                                ui.add_sized(
                                    [height, height],
                                    egui::Checkbox::without_text(&mut false),
                                )
                            },
                        )
                        .inner
                    });
                    assert!((right - control.rect.right() - 14.0).abs() <= 2.0);
                });
            },
        );
    }

    #[test]
    fn settings_panel_and_option_share_the_screen_center() {
        for width in [390.0, 1400.0] {
            let context = egui::Context::default();
            for frame in 0..2 {
                let _ = context.run(
                    egui::RawInput {
                        screen_rect: Some(egui::Rect::from_min_size(
                            egui::Pos2::ZERO,
                            egui::vec2(width, 780.0),
                        )),
                        ..Default::default()
                    },
                    |ctx| {
                        egui::CentralPanel::default().show(ctx, |ui| {
                            let center = ui.available_rect_before_wrap().center();
                            centered_contents(
                                ui,
                                840.0,
                                egui::Id::new("settings-panel-test"),
                                300.0,
                                egui::Align::Center,
                                |ui| {
                                    let card = egui::Frame::none()
                                        .inner_margin(egui::Margin::same(18.0))
                                        .show(ui, |ui| {
                                            ui.set_width(ui.available_width());
                                            ui.button("Oberfläche").rect
                                        });
                                    assert!((card.response.rect.center().x - center.x).abs() < 1.0);
                                    assert!((card.inner.center().x - center.x).abs() < 1.0);
                                    if frame == 1 {
                                        assert!(
                                            (card.response.rect.center().y - center.y).abs() <= 1.0
                                        );
                                    }
                                },
                            );
                        });
                    },
                );
            }
        }
    }
}
