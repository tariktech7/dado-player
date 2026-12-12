use crate::{
    app::App,
    platform::{multiview::TilePlayer, RemoteKey},
    types::{PlayItem, PlayKind},
};
use egui::{Align2, Color32, Context, FontId, Rect, Sense, Stroke, Vec2};
use std::time::{Duration, Instant};

struct Tile {
    item: PlayItem,
    player: Option<TilePlayer>,
    startup_deadline: Option<Instant>,
}

#[derive(Default)]
pub(crate) struct Multiview {
    tiles: Vec<Option<Tile>>,
    layout_choice: usize,
    focused: usize,
    audible: Option<usize>,
    fullscreen: Option<usize>,
    picker: Option<Picker>,
}

struct Picker {
    slot: usize,
    category: Option<usize>,
    channels: Vec<usize>,
    row: usize,
    scroll_to_row: bool,
    pending: bool,
}

impl Multiview {
    /// Returns true if Back closes the entire feature.
    pub(crate) fn back(&mut self) -> bool {
        if let Some(picker) = &mut self.picker {
            if let Some(category) = picker.category.take() {
                picker.row = category;
                picker.scroll_to_row = true;
            } else {
                self.picker = None;
            }
        } else if let Some(fullscreen) = self.fullscreen.take() {
            self.focused = fullscreen;
        } else {
            return true;
        }
        false
    }

    fn select_layout(&mut self, choice: usize) {
        self.tiles.resize_with(2 + choice * 2, || None);
        self.focused = 0;
    }

    fn change_channel(&mut self, slot: usize) {
        self.focused = slot;
        self.picker = Some(Picker {
            slot,
            row: 0,
            category: None,
            channels: Vec::new(),
            scroll_to_row: true,
            pending: false,
        });
    }

    fn select_tile(&mut self, slot: usize, volume: i64) {
        self.focused = slot;
        if self.tiles[slot]
            .as_ref()
            .is_none_or(|tile| tile.player.is_none())
        {
            self.change_channel(slot);
        } else if self.audible == Some(slot) {
            self.fullscreen = Some(slot);
        } else {
            self.audio(slot, volume);
        }
    }

    fn audio(&mut self, slot: usize, volume: i64) {
        if let Some(old) = self.audible {
            if let Some(player) = self.tiles[old]
                .as_ref()
                .and_then(|tile| tile.player.as_ref())
            {
                player.volume(0);
            }
        }
        self.audible = Some(slot);
        if let Some(player) = self.tiles[slot]
            .as_ref()
            .and_then(|tile| tile.player.as_ref())
        {
            player.volume(volume);
        }
    }

    fn install(&mut self, app: &App, slot: usize, item: PlayItem) {
        // Release the old decoder before opening another one, in particular on TVs
        // and phones with a limited number of simultaneous decoders.
        self.tiles[slot] = None;
        let player = TilePlayer::open(slot, app.main_hwnd, &item, &app.settings).ok();
        let startup_deadline = player.as_ref().map(|_| {
            Instant::now() + Duration::from_secs(app.settings.network_timeout_s.clamp(5, 120))
        });
        self.tiles[slot] = Some(Tile {
            item,
            player,
            startup_deadline,
        });
        self.picker = None;
        self.audio(slot, app.volume);
    }

    fn select_row(&mut self, app: &mut App, row: usize) {
        let Some(picker) = &mut self.picker else {
            return;
        };
        if picker.category.is_none() {
            let category = row
                .checked_sub(1)
                .and_then(|index| app.library.live_categories.get(index));
            picker.channels = app
                .library
                .channels
                .iter()
                .enumerate()
                .filter(|(_, channel)| {
                    category.is_none_or(|category| channel.category_id == category.id)
                })
                .map(|(index, _)| index)
                .collect();
            picker.category = Some(row);
            picker.row = 0;
            picker.scroll_to_row = true;
            return;
        }
        let Some(channel) = picker
            .channels
            .get(row)
            .and_then(|&index| app.library.channels.get(index))
        else {
            return;
        };
        let item = PlayItem {
            title: channel.name.clone(),
            url: channel.stream_url.clone(),
            kind: PlayKind::Live,
            progress_key: format!("live:{}", channel.id),
        };
        let slot = picker.slot;
        if app.parental_gate(&item, false) {
            self.install(app, slot, item);
        } else {
            picker.pending = true;
        }
    }

    pub(crate) fn complete_parental(&mut self, app: &mut App, item: &PlayItem) -> bool {
        let Some(picker) = self.picker.as_mut().filter(|picker| picker.pending) else {
            return false;
        };
        let slot = picker.slot;
        picker.pending = false;
        if app.parental_gate(item, false) {
            self.install(app, slot, item.clone());
        }
        true
    }

    pub(crate) fn key(&mut self, app: &mut App, key: RemoteKey) -> bool {
        if key == RemoteKey::Back {
            return self.back();
        }
        if let Some(picker) = &mut self.picker {
            let count = if picker.category.is_none() {
                1 + app.library.live_categories.len()
            } else {
                picker.channels.len()
            };
            match key {
                RemoteKey::Up => picker.row = picker.row.saturating_sub(1),
                RemoteKey::Down => picker.row = (picker.row + 1).min(count.saturating_sub(1)),
                RemoteKey::Ok if count > 0 => {
                    let row = picker.row;
                    self.select_row(app, row);
                    return false;
                }
                _ => return false,
            }
            picker.scroll_to_row = true;
        } else if self.tiles.is_empty() {
            match key {
                RemoteKey::Left => self.layout_choice = 0,
                RemoteKey::Right => self.layout_choice = 1,
                RemoteKey::Ok => self.select_layout(self.layout_choice),
                _ => {}
            }
        } else if self.fullscreen.is_none() {
            match key {
                RemoteKey::Left if self.focused % 2 == 1 => self.focused -= 1,
                RemoteKey::Right if self.focused.is_multiple_of(2) => self.focused += 1,
                RemoteKey::Up if self.focused >= 2 => self.focused -= 2,
                RemoteKey::Down if self.focused + 2 < self.tiles.len() => self.focused += 2,
                RemoteKey::Blue => self.change_channel(self.focused),
                RemoteKey::Ok => self.select_tile(self.focused, app.volume),
                _ => {}
            }
        }
        false
    }

    pub(crate) fn draw(&mut self, app: &mut App, ctx: &Context) -> bool {
        let language = app.settings.language;
        let t = |de, en| language.text(de, en);
        let mut close = false;
        #[cfg(windows)]
        if self.picker.is_none() && !app.parental.open {
            let clicked = crate::platform::windows::video_surface::take_clicked_surface();
            if clicked != 0 && self.fullscreen.is_none() {
                if let Some(index) = self.tiles.iter().position(|tile| {
                    tile.as_ref()
                        .and_then(|tile| tile.player.as_ref())
                        .is_some_and(|player| player.surface_handle() == clicked)
                }) {
                    self.select_tile(index, app.volume);
                }
            }
        }
        egui::CentralPanel::default().show(ctx, |ui| {
            ui.horizontal(|ui| {
                if ui.button(t("‹ Zurück", "‹ Back")).clicked() {
                    close = self.back();
                }
                ui.heading("Multiview / PiP");
                if !self.tiles.is_empty()
                    && self.fullscreen.is_none()
                    && ui.button(t("Sender ändern", "Change channel")).clicked()
                {
                    self.change_channel(self.focused);
                }
            });
            if self.tiles.is_empty() {
                return;
            }
            ui.add_space(10.0);
            let area = ui.available_rect_before_wrap().shrink(8.0);
            let mut selected = None;
            for (index, rect) in rectangles(area, self.tiles.len(), self.fullscreen) {
                let response =
                    ui.interact(rect, ui.id().with(("multiview", index)), Sense::click());
                if response.clicked()
                    && self.picker.is_none()
                    && !app.parental.open
                    && self.fullscreen.is_none()
                {
                    selected = Some(index);
                }
                let color = if index == self.focused {
                    Color32::WHITE
                } else {
                    Color32::from_gray(95)
                };
                let painter = ui.painter();
                if index == self.focused {
                    painter.rect_stroke(
                        rect.expand(3.0),
                        11.0,
                        Stroke::new(5.0_f32, Color32::from_white_alpha(44)),
                    );
                }
                painter.rect(rect, 9.0, Color32::BLACK, Stroke::new(2.0_f32, color));
                if let Some(tile) = &mut self.tiles[index] {
                    if let Some(player) = &tile.player {
                        if tile.startup_deadline.is_some() && player.ready() {
                            tile.startup_deadline = None;
                        }
                        if player.failed()
                            || tile
                                .startup_deadline
                                .is_some_and(|end| Instant::now() >= end)
                        {
                            tile.player = None;
                            tile.startup_deadline = None;
                        }
                    }
                    let label = if self.audible == Some(index) {
                        format!("♫  {}", tile.item.title)
                    } else {
                        tile.item.title.clone()
                    };
                    let footer = 26.0;
                    if let Some(player) = &tile.player {
                        let video = Rect::from_min_max(
                            rect.min + Vec2::splat(3.0),
                            rect.max - Vec2::new(3.0, footer),
                        );
                        player.draw(
                            ui,
                            (self.picker.is_none()
                                && !app.parental.open
                                && tile.startup_deadline.is_none())
                            .then_some(video),
                        );
                    }
                    ui.painter().with_clip_rect(rect.shrink(5.0)).text(
                        rect.center_bottom() - Vec2::new(0.0, footer / 2.0),
                        Align2::CENTER_CENTER,
                        label,
                        FontId::proportional(16.0),
                        Color32::WHITE,
                    );
                    if tile.player.is_none() || tile.startup_deadline.is_some() {
                        painter.text(
                            rect.center(),
                            Align2::CENTER_CENTER,
                            if tile.player.is_none() {
                                t("Stream nicht verfügbar", "Stream unavailable")
                            } else {
                                t("Lädt …", "Loading…")
                            },
                            FontId::proportional(16.0),
                            Color32::WHITE,
                        );
                    }
                } else {
                    painter.circle_stroke(
                        rect.center(),
                        22.0,
                        Stroke::new(2.0_f32, Color32::WHITE),
                    );
                    let center = rect.center();
                    for direction in [Vec2::X, Vec2::Y] {
                        painter.line_segment(
                            [center - direction * 9.0, center + direction * 9.0],
                            Stroke::new(2.0_f32, Color32::WHITE),
                        );
                    }
                }
            }
            if let Some(index) = selected {
                self.select_tile(index, app.volume);
            }
            if self.fullscreen.is_some() {
                for (index, tile) in self.tiles.iter().enumerate() {
                    if self.fullscreen != Some(index) {
                        if let Some(player) = tile.as_ref().and_then(|tile| tile.player.as_ref()) {
                            player.draw(ui, None);
                        }
                    }
                }
            }
        });
        if close {
            return true;
        }
        if self.tiles.is_empty() {
            let (choice, dismissed) = super::centered_dialog(
                ctx,
                egui::Id::new("multiview-layout"),
                460.0,
                |ui, width, _| {
                    ui.heading(t("Fenster auswählen", "Choose window layout"));
                    let mut selected = None;
                    ui.horizontal(|ui| {
                        for (choice, count) in [2, 4].into_iter().enumerate() {
                            let (rect, response) = ui.allocate_exact_size(
                                Vec2::new((width - 18.0) / 2.0, 100.0),
                                Sense::click(),
                            );
                            ui.painter().rect(
                                rect,
                                12.0,
                                Color32::from_rgb(25, 46, 70),
                                Stroke::new(
                                    if self.layout_choice == choice {
                                        3.0
                                    } else {
                                        1.0_f32
                                    },
                                    Color32::WHITE,
                                ),
                            );
                            let symbol = Rect::from_center_size(
                                rect.center() - Vec2::new(0.0, 10.0),
                                Vec2::new(62.0, 36.0),
                            );
                            let stroke = Stroke::new(2.0_f32, Color32::WHITE);
                            ui.painter().rect_stroke(symbol, 5.0, stroke);
                            ui.painter().line_segment(
                                [symbol.center_top(), symbol.center_bottom()],
                                stroke,
                            );
                            if count == 4 {
                                ui.painter().line_segment(
                                    [symbol.left_center(), symbol.right_center()],
                                    stroke,
                                );
                            }
                            ui.painter().text(
                                rect.center_bottom() - Vec2::new(0.0, 18.0),
                                Align2::CENTER_CENTER,
                                count,
                                FontId::proportional(21.0),
                                Color32::WHITE,
                            );
                            response.widget_info(|| {
                                egui::WidgetInfo::labeled(
                                    egui::WidgetType::Button,
                                    format!("{count} {}", t("Fenster", "windows")),
                                )
                            });
                            if response.clicked() {
                                selected = Some(choice);
                            }
                        }
                    });
                    selected
                },
            );
            if let Some(choice) = choice {
                self.select_layout(choice);
            }
            return dismissed;
        }
        if !app.parental.open && self.picker.is_some() {
            let (row, back) = self.draw_picker(app, ctx);
            if let Some(row) = row {
                self.select_row(app, row);
            }
            if back {
                self.back();
            }
        }
        if self
            .tiles
            .iter()
            .any(|tile| tile.as_ref().is_some_and(|tile| tile.player.is_some()))
        {
            ctx.request_repaint_after(std::time::Duration::from_millis(
                if cfg!(target_os = "android") { 33 } else { 200 },
            ));
        }
        false
    }

    fn draw_picker(&mut self, app: &App, ctx: &Context) -> (Option<usize>, bool) {
        let picker = self.picker.as_mut().unwrap();
        let language = app.settings.language;
        let t = |de, en| language.text(de, en);
        let ((selected, back), dismissed) = super::centered_dialog(
            ctx,
            egui::Id::new("multiview-picker"),
            660.0,
            |ui, width, height| {
                let back = ui.button(t("‹ Zurück", "‹ Back")).clicked();
                let categories = picker.category.is_none();
                let title = match picker.category {
                    None => t("Kategorien", "Categories"),
                    Some(0) => t("Alle Sender", "All channels"),
                    Some(category) => app
                        .library
                        .live_categories
                        .get(category - 1)
                        .map_or("", |item| item.name.as_str()),
                };
                ui.heading(title);
                let count = if categories {
                    app.library.live_categories.len() + 1
                } else {
                    picker.channels.len()
                };
                if count == 0 {
                    ui.label(t(
                        "Keine Sender in dieser Kategorie.",
                        "No channels in this category.",
                    ));
                }
                let row_height = 42.0;
                let max_height = (height * 0.62).max(row_height);
                let mut scroll = egui::ScrollArea::vertical()
                    .id_source(picker.category)
                    .max_height(max_height);
                if std::mem::take(&mut picker.scroll_to_row) {
                    const ROW_SPACING: f32 = 6.0;
                    let offset = (picker.row as f32 * (row_height + ROW_SPACING)
                        - max_height / 2.0)
                        .max(0.0);
                    scroll = scroll.vertical_scroll_offset(offset);
                }
                let mut selected = None;
                ui.spacing_mut().item_spacing.y = 6.0;
                scroll.show_rows(ui, row_height, count, |ui, rows| {
                    for row in rows {
                        let label = if categories && row == 0 {
                            t("Alle Sender", "All channels")
                        } else if categories {
                            &app.library.live_categories[row - 1].name
                        } else {
                            picker
                                .channels
                                .get(row)
                                .and_then(|&index| app.library.channels.get(index))
                                .map_or("", |channel| channel.name.as_str())
                        };
                        let button = egui::Button::new(label).selected(picker.row == row);
                        if ui.add_sized([width - 10.0, row_height], button).clicked() {
                            selected = Some(row);
                        }
                    }
                });
                (selected, back)
            },
        );
        (selected, back || dismissed)
    }
}

fn rectangles(area: Rect, count: usize, fullscreen: Option<usize>) -> Vec<(usize, Rect)> {
    let rows = if count == 2 { 1 } else { 2 };
    let (columns, rows) = if fullscreen.is_some() {
        (1, 1)
    } else {
        (2, rows)
    };
    let gap = 14.0_f32.min(area.height() * 0.1);
    let width = ((area.width() - gap * (columns - 1) as f32) / columns as f32)
        .min((area.height() - gap * (rows - 1) as f32) / rows as f32 * 16.0 / 9.0)
        .max(1.0);
    let size = Vec2::new(width, width * 9.0 / 16.0);
    let total = Vec2::new(
        size.x * columns as f32 + gap * (columns - 1) as f32,
        size.y * rows as f32 + gap * (rows - 1) as f32,
    );
    let origin = area.center() - total * 0.5;
    if let Some(index) = fullscreen {
        return vec![(index, Rect::from_min_size(origin, size))];
    }
    (0..count)
        .map(|index| {
            let offset = Vec2::new(
                (index % 2) as f32 * (size.x + gap),
                (index / 2) as f32 * (size.y + gap),
            );
            (index, Rect::from_min_size(origin + offset, size))
        })
        .collect()
}
