use crate::{
    app::App,
    platform::{multiview::TilePlayer, RemoteKey},
    playback::LiveStall,
    types::{PlayItem, PlayKind},
};
use egui::{pos2, vec2, Align2, Color32, Context, FontId, Rect, Sense, Stroke, Vec2};

const BUILTIN_CATEGORIES: usize = 2;
const CONTROLS_TIMEOUT: Duration = Duration::from_millis(2500);

fn channel_label(name: &str) -> String {
    let name: String = name
        .chars()
        .filter(|ch| {
            !ch.is_control()
                && !matches!(ch,
                    '\u{200b}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' |
                    '\u{e000}'..='\u{f8ff}' | '\u{feff}' | '\u{fffd}'
                )
        })
        .collect();
    let name = name.trim();
    if name.is_empty() {
        "—".into()
    } else {
        name.into()
    }
}
use std::{
    cmp::Ordering,
    time::{Duration, Instant},
};

struct Tile {
    item: PlayItem,
    player: Option<TilePlayer>,
    startup_deadline: Option<Instant>,
    playing_since: Option<Instant>,
    retry_at: Option<Instant>,
    retries: u8,
    stall: LiveStall,
    parked: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum HeaderFocus {
    #[default]
    None,
    Back,
    Change,
}

#[derive(Default)]
pub(crate) struct Multiview {
    tiles: Vec<Option<Tile>>,
    layout_choice: usize,
    focused: usize,
    header_focus: HeaderFocus,
    columns: usize,
    audible: Option<usize>,
    fullscreen: Option<usize>,
    controls_until: Option<Instant>,
    picker: Option<Picker>,
}

struct Picker {
    slot: usize,
    category: Option<usize>,
    channels: Vec<usize>,
    row: usize,
    on_back: bool,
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
            self.header_focus = HeaderFocus::None;
            self.controls_until = None;
            for tile in self.tiles.iter_mut().flatten().filter(|tile| tile.parked) {
                tile.parked = false;
                tile.retry_at = Some(Instant::now());
            }
        } else {
            return true;
        }
        false
    }

    /// Returns true if the one-time notice was open and is now closed for good.
    pub(crate) fn dismiss_notice(&self, app: &mut App) -> bool {
        if app.settings.multiview_notice_seen {
            return false;
        }
        app.settings.multiview_notice_seen = true;
        app.save_settings_now();
        true
    }

    fn select_layout(&mut self, choice: usize) {
        self.tiles.resize_with(2 + choice * 2, || None);
        self.focused = 0;
        self.header_focus = HeaderFocus::None;
        self.columns = 2;
    }

    fn change_channel(&mut self, slot: usize) {
        self.focused = slot;
        self.header_focus = HeaderFocus::None;
        self.picker = Some(Picker {
            slot,
            row: 0,
            on_back: false,
            category: None,
            channels: Vec::new(),
            scroll_to_row: true,
            pending: false,
        });
    }

    #[cfg(all(windows, feature = "windows-store"))]
    fn store_vlc_audio(&self, app: &App) -> bool {
        app.settings.effective_player_backend() == crate::types::PlayerBackend::Vlc
            || self
                .tiles
                .iter()
                .flatten()
                .any(|tile| tile.player.as_ref().is_some_and(|p| p.is_vlc()))
    }

    fn select_tile(&mut self, slot: usize, app: &mut App) {
        self.focused = slot;
        if self.tiles[slot]
            .as_ref()
            .is_none_or(|tile| tile.player.is_none())
        {
            #[cfg(all(windows, feature = "windows-store"))]
            if self.store_vlc_audio(app) {
                self.audio(slot, app.volume);
            }
            self.change_channel(slot);
        } else if self.audible == Some(slot) {
            for (index, tile) in self.tiles.iter_mut().enumerate() {
                let Some(tile) = tile else { continue };
                if index == slot || (tile.player.is_none() && tile.retry_at.is_none()) {
                    continue;
                }
                tile.player = None;
                tile.retry_at = None;
                tile.startup_deadline = None;
                tile.playing_since = None;
                tile.stall.reset();
                tile.parked = true;
            }
            self.fullscreen = Some(slot);
            self.controls_until = None;
        } else {
            self.audio(slot, app.volume);
        }
    }

    fn show_controls(&mut self) {
        self.controls_until = Some(Instant::now() + CONTROLS_TIMEOUT);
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
            playing_since: None,
            retry_at: None,
            retries: 0,
            stall: LiveStall::default(),
            parked: false,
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
                .checked_sub(BUILTIN_CATEGORIES)
                .and_then(|index| app.library.live_categories.get(index));
            picker.channels = app
                .library
                .channels
                .iter()
                .enumerate()
                .filter(|(_, channel)| match row {
                    1 => app.is_favorite(&format!("live:{}", channel.id)),
                    _ => category.is_none_or(|category| channel.category_id == category.id),
                })
                .map(|(index, _)| index)
                .collect();
            picker.category = Some(row);
            picker.row = 0;
            picker.on_back = false;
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
        if !app.settings.multiview_notice_seen {
            if matches!(key, RemoteKey::Back | RemoteKey::Ok) {
                self.dismiss_notice(app);
            }
            return false;
        }
        if key == RemoteKey::Back {
            return self.back();
        }
        if let Some(picker) = &mut self.picker {
            let count = if picker.category.is_none() {
                BUILTIN_CATEGORIES + app.library.live_categories.len()
            } else {
                picker.channels.len()
            };
            if count == 0 {
                picker.on_back = true;
            }
            match key {
                RemoteKey::Up if picker.on_back => return false,
                RemoteKey::Up if picker.row == 0 => {
                    picker.on_back = true;
                    return false;
                }
                RemoteKey::Up => picker.row = picker.row.saturating_sub(1),
                RemoteKey::Down if picker.on_back => {
                    if count > 0 {
                        picker.on_back = false;
                        picker.row = picker.row.min(count - 1);
                    } else {
                        return false;
                    }
                }
                RemoteKey::Down => picker.row = (picker.row + 1).min(count.saturating_sub(1)),
                RemoteKey::Ok if picker.on_back => return self.back(),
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
            let columns = self.columns.max(1);
            #[cfg(all(windows, feature = "windows-store"))]
            let previous_focus = self.focused;
            let can_change = self.tiles.get(self.focused).is_some_and(Option::is_some);
            match self.header_focus {
                HeaderFocus::Back => match key {
                    RemoteKey::Right if can_change => self.header_focus = HeaderFocus::Change,
                    RemoteKey::Down => self.header_focus = HeaderFocus::None,
                    RemoteKey::Ok => return self.back(),
                    _ => {}
                },
                HeaderFocus::Change => match key {
                    RemoteKey::Left => self.header_focus = HeaderFocus::Back,
                    RemoteKey::Down => self.header_focus = HeaderFocus::None,
                    RemoteKey::Ok => self.change_channel(self.focused),
                    _ => {}
                },
                HeaderFocus::None => match key {
                    RemoteKey::Left if !self.focused.is_multiple_of(columns) => self.focused -= 1,
                    RemoteKey::Right if self.focused % columns + 1 < columns => self.focused += 1,
                    RemoteKey::Up if self.focused >= columns => self.focused -= columns,
                    RemoteKey::Up => {
                        self.header_focus = if can_change {
                            HeaderFocus::Change
                        } else {
                            HeaderFocus::Back
                        };
                    }
                    RemoteKey::Down if self.focused + columns < self.tiles.len() => {
                        self.focused += columns
                    }
                    RemoteKey::Blue => self.change_channel(self.focused),
                    RemoteKey::Ok => self.select_tile(self.focused, app),
                    _ => {}
                },
            }
            #[cfg(all(windows, feature = "windows-store"))]
            if self.store_vlc_audio(app)
                && self.focused != previous_focus
                && self.audible != Some(self.focused)
            {
                self.audio(self.focused, app.volume);
            }
        } else {
            let visible = self
                .controls_until
                .is_some_and(|until| until > Instant::now());
            match key {
                RemoteKey::Up | RemoteKey::Left | RemoteKey::Right => {
                    self.show_controls();
                    self.header_focus = HeaderFocus::Back;
                }
                RemoteKey::Down => {
                    if self.header_focus == HeaderFocus::Back {
                        self.header_focus = HeaderFocus::None;
                        self.controls_until = None;
                    } else {
                        self.show_controls();
                    }
                }
                RemoteKey::Ok if visible && self.header_focus == HeaderFocus::Back => {
                    return self.back();
                }
                RemoteKey::Ok => {
                    self.show_controls();
                    self.header_focus = HeaderFocus::Back;
                }
                _ => {}
            }
        }
        false
    }

    fn maintain_streams(&mut self, app: &App, now: Instant) {
        let timeout = Duration::from_secs(app.settings.network_timeout_s.clamp(5, 120));
        for (index, tile) in self.tiles.iter_mut().enumerate() {
            let Some(tile) = tile else { continue };
            if tile.parked {
                continue;
            }
            if tile.retry_at.is_some_and(|retry| now >= retry) {
                tile.retry_at = None;
                tile.player =
                    TilePlayer::open(index, app.main_hwnd, &tile.item, &app.settings).ok();
                tile.startup_deadline = tile.player.as_ref().map(|player| {
                    player.volume(if self.audible == Some(index) {
                        app.volume
                    } else {
                        0
                    });
                    now + timeout
                });
            }
            if let Some(player) = &tile.player {
                if tile.startup_deadline.is_some() && player.ready() {
                    tile.startup_deadline = None;
                    tile.playing_since = Some(now);
                }
                let stalled =
                    tile.playing_since.is_some() && tile.stall.stalled(player.time(), now);
                if player.failed() || stalled || tile.startup_deadline.is_some_and(|end| now >= end)
                {
                    if tile
                        .playing_since
                        .take()
                        .is_some_and(|since| now - since >= Duration::from_secs(30))
                    {
                        tile.retries = 0;
                    }
                    tile.player = None;
                    tile.startup_deadline = None;
                    tile.stall.reset();
                    if tile.retries < 2 {
                        tile.retry_at =
                            Some(now + Duration::from_millis(400 * u64::from(tile.retries)));
                        tile.retries += 1;
                    }
                }
            }
        }
    }

    pub(crate) fn draw(&mut self, app: &mut App, ctx: &Context) -> bool {
        let language = app.settings.language;
        let t = |de, en| language.text(de, en);
        let mut close = false;
        let now = Instant::now();
        self.maintain_streams(app, now);
        #[cfg(windows)]
        if self.picker.is_none() && !app.parental.open {
            let clicked = crate::platform::windows::video_surface::take_clicked_surface();
            if clicked != 0 {
                if self.fullscreen.is_some() {
                    self.show_controls();
                } else if let Some(index) = self.tiles.iter().position(|tile| {
                    tile.as_ref()
                        .and_then(|tile| tile.player.as_ref())
                        .is_some_and(|player| player.surface_handle() == clicked)
                }) {
                    self.select_tile(index, app);
                }
            }
        }
        egui::CentralPanel::default().show(ctx, |ui| {
            let screen = super::desktop::safe_rect(ctx, false);
            let scale = super::desktop::scale(ctx);
            let edge = super::desktop::handheld_size(22.0 * scale, 8.0);
            let controls_height = if cfg!(target_os = "android") {
                (super::desktop::appearance().classic_header_height * 0.75 * scale).max(44.0)
            } else {
                super::desktop::handheld_size(
                    (super::desktop::appearance().classic_header_height * 0.75 * scale).max(34.0),
                    44.0,
                )
            };
            let header = Rect::from_min_size(
                screen.min + Vec2::splat(edge),
                vec2((screen.width() - 2.0 * edge).max(1.0), controls_height),
            );
            let show_back =
                self.fullscreen.is_none() || self.controls_until.is_some_and(|until| until > now);
            if let Some(until) = self
                .controls_until
                .filter(|until| self.fullscreen.is_some() && *until > now)
            {
                ctx.request_repaint_after(until - now);
            }
            let (back, change) = if show_back {
                let font_size = super::desktop::handheld_type(20.0 * scale, 16.0);
                let width = (190.0 * scale)
                    .max(if super::desktop::handheld() {
                        134.0
                    } else {
                        112.0
                    })
                    .min(header.width() * 0.30);
                let back_rect = Rect::from_min_size(header.min, vec2(width, controls_height));
                let action_rect = back_rect.translate(vec2(header.width() - width, 0.0));
                let bar_gap = (16.0 * scale).clamp(8.0, 20.0);
                let title_rect = Rect::from_min_max(
                    pos2(back_rect.right() + bar_gap, header.top()),
                    pos2(action_rect.left() - bar_gap, header.bottom()),
                );
                let focused_back = self.picker.is_none()
                    && !app.parental.open
                    && self.header_focus == HeaderFocus::Back
                    && (self.fullscreen.is_some() || !self.tiles.is_empty());
                let back = header_button(
                    ui,
                    back_rect,
                    t("‹ Zurück", "‹ Back"),
                    font_size,
                    true,
                    focused_back,
                );
                let change = if self.fullscreen.is_none() {
                    let title =
                        FontId::proportional((font_size * 1.15).min(title_rect.width() / 4.8));
                    if title_rect.width() > 0.0 {
                        ui.painter().with_clip_rect(title_rect).text(
                            title_rect.center(),
                            Align2::CENTER_CENTER,
                            "Multiview",
                            title,
                            ui.visuals().text_color(),
                        );
                    }
                    !self.tiles.is_empty()
                        && header_button(
                            ui,
                            action_rect,
                            t("Sender ändern", "Change channel"),
                            font_size,
                            self.tiles[self.focused].is_some(),
                            self.picker.is_none()
                                && !app.parental.open
                                && self.header_focus == HeaderFocus::Change,
                        )
                } else {
                    false
                };
                (back, change)
            } else {
                (false, false)
            };
            if back {
                close = self.back();
            } else if change {
                self.change_channel(self.focused);
            }
            if self.tiles.is_empty() || close {
                return;
            }
            let gutter = (10.0 * scale).clamp(7.0, 12.0);
            let video_screen = if self.fullscreen.is_none() {
                video_safe_rect(
                    ctx.screen_rect(),
                    screen,
                    crate::platform::multiview::camera_side(),
                )
            } else {
                screen
            };
            let area = Rect::from_min_max(
                pos2(video_screen.left() + gutter, header.bottom() + gutter),
                pos2(
                    video_screen.right() - gutter,
                    (video_screen.bottom() - gutter).max(header.bottom() + gutter + 1.0),
                ),
            );
            let caption_height = (24.0 * scale).clamp(23.0, 30.0);
            let (columns, mut tiles) = rectangles(
                area,
                self.tiles.len(),
                caption_height,
                (gutter * 2.0).max(14.0),
            );
            self.columns = columns;
            // Put the previously fullscreen surface back in its tile before
            // showing its siblings. This also applies to the native child HWNDs.
            tiles.swap(0, self.focused);
            let single_tile;
            let pictures = if let Some(index) = self.fullscreen {
                single_tile = [(index, area)];
                &single_tile[..]
            } else {
                &tiles[..]
            };
            let mut selected = None;
            for &(index, rect) in pictures {
                let response =
                    ui.interact(rect, ui.id().with(("multiview", index)), Sense::click());
                if response.secondary_clicked()
                    && self.picker.is_none()
                    && !app.parental.open
                    && self.fullscreen.is_none()
                {
                    self.change_channel(index);
                } else if response.clicked()
                    && self.picker.is_none()
                    && !app.parental.open
                    && self.fullscreen.is_none()
                {
                    selected = Some(index);
                }
                if self.fullscreen.is_some() && response.clicked() {
                    self.show_controls();
                    ctx.request_repaint();
                }
                let painter = ui.painter();
                if self.fullscreen.is_none()
                    && self.header_focus == HeaderFocus::None
                    && index == self.focused
                {
                    painter.rect_stroke(
                        rect.expand(3.0),
                        11.0,
                        Stroke::new(5.0_f32, Color32::from_white_alpha(44)),
                    );
                    painter.rect_stroke(
                        rect.expand(1.0),
                        9.0,
                        Stroke::new(2.0_f32, Color32::WHITE),
                    );
                }
                painter.rect_filled(rect, 8.0, Color32::BLACK);
                if let Some(tile) = &mut self.tiles[index] {
                    if let Some(player) = &tile.player {
                        player.draw(
                            ui,
                            (self.picker.is_none()
                                && !app.parental.open
                                && tile.startup_deadline.is_none())
                            .then_some(rect),
                        );
                    }
                    if self.fullscreen.is_none() {
                        let caption = Rect::from_min_size(
                            rect.left_bottom() + vec2(0.0, 4.0),
                            vec2(rect.width(), caption_height - 4.0),
                        );
                        let painter = painter.with_clip_rect(caption);
                        let label = channel_label(&tile.item.title);
                        let label_rect = painter.text(
                            caption.center(),
                            Align2::CENTER_CENTER,
                            label,
                            FontId::proportional(caption_height * 0.68),
                            Color32::WHITE,
                        );
                        if self.audible == Some(index) {
                            painter.circle_filled(
                                label_rect.right_center() + vec2(8.0, 0.0),
                                2.4,
                                Color32::WHITE,
                            );
                        }
                    }
                    if tile.player.is_none() || tile.startup_deadline.is_some() {
                        painter.text(
                            rect.center(),
                            Align2::CENTER_CENTER,
                            if tile.player.is_none() && tile.retry_at.is_none() {
                                t("Stream nicht verfügbar", "Stream unavailable")
                            } else {
                                t("Lädt …", "Loading…")
                            },
                            FontId::proportional(16.0),
                            Color32::WHITE,
                        );
                    }
                } else {
                    let radius = (rect.height() * 0.11).clamp(10.0, 24.0);
                    painter.circle_stroke(
                        rect.center(),
                        radius,
                        Stroke::new(2.0_f32, Color32::WHITE),
                    );
                    let center = rect.center();
                    for direction in [Vec2::X, Vec2::Y] {
                        painter.line_segment(
                            [
                                center - direction * radius * 0.42,
                                center + direction * radius * 0.42,
                            ],
                            Stroke::new(2.0_f32, Color32::WHITE),
                        );
                    }
                }
            }
            if let Some(index) = selected {
                self.select_tile(index, app);
            }
        });
        if close {
            return true;
        }
        if !app.settings.multiview_notice_seen {
            let (confirmed, dismissed) = super::centered_dialog(
                ctx,
                egui::Id::new("multiview-notice"),
                520.0,
                |ui, width, _| {
                    ui.heading(t("Hinweis zu Multiview", "About Multiview"));
                    ui.label(t(
                        "Multiview spielt mehrere Sender gleichzeitig. Erlaubt dein Anbieter nur eine Verbindung, kann es immer wieder zu Stopps und Rucklern kommen.",
                        "Multiview plays several channels at once. If your provider allows only one connection, playback can stop and stutter repeatedly.",
                    ));
                    let confirm =
                        ui.add_sized([width, 44.0], egui::Button::new(t("Verstanden", "Got it")));
                    super::mobile::focus::paint_ring(
                        ui,
                        confirm.rect,
                        ui.style().interact(&confirm).rounding,
                        super::mobile::tokens::SEL_RING,
                    );
                    confirm.clicked()
                },
            );
            if confirmed || dismissed {
                self.dismiss_notice(app);
                ctx.request_repaint();
            }
            return false;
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
                            if self.layout_choice == choice {
                                super::mobile::focus::paint_ring(
                                    ui,
                                    rect,
                                    12.0,
                                    super::mobile::tokens::SEL_RING,
                                );
                            }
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
        if self.tiles.iter().any(|tile| {
            tile.as_ref()
                .is_some_and(|tile| tile.player.is_some() || tile.retry_at.is_some())
        }) {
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
                let back_button = ui.add(
                    egui::Button::new(t("‹ Zurück", "‹ Back"))
                        .selected(picker.on_back)
                        .min_size(vec2(
                            132.0,
                            if cfg!(target_os = "android") {
                                44.0
                            } else {
                                36.0
                            },
                        )),
                );
                if picker.on_back {
                    super::mobile::focus::paint_ring(
                        ui,
                        back_button.rect,
                        ui.style().interact(&back_button).rounding,
                        super::mobile::tokens::SEL_RING,
                    );
                }
                let back = back_button.clicked();
                let categories = picker.category.is_none();
                let title = match picker.category {
                    None => t("Kategorien", "Categories"),
                    Some(0) => t("Alle Sender", "All channels"),
                    Some(1) => t("Favoriten", "Favorites"),
                    Some(category) => app
                        .library
                        .live_categories
                        .get(category - BUILTIN_CATEGORIES)
                        .map_or("", |item| item.name.as_str()),
                };
                ui.heading(title);
                let count = if categories {
                    app.library.live_categories.len() + BUILTIN_CATEGORIES
                } else {
                    picker.channels.len()
                };
                if count == 0 {
                    ui.label(t(
                        "Keine Sender in dieser Kategorie.",
                        "No channels in this category.",
                    ));
                }
                let row_height = if cfg!(target_os = "android") {
                    44.0
                } else {
                    42.0
                };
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
                        let label = if categories {
                            match row {
                                0 => t("Alle Sender", "All channels"),
                                1 => t("Favoriten", "Favorites"),
                                _ => &app.library.live_categories[row - BUILTIN_CATEGORIES].name,
                            }
                        } else {
                            picker
                                .channels
                                .get(row)
                                .and_then(|&index| app.library.channels.get(index))
                                .map_or("", |channel| channel.name.as_str())
                        };
                        let selected_row = !picker.on_back && picker.row == row;
                        let button = egui::Button::new(channel_label(label)).selected(selected_row);
                        let resp = ui.add_sized([width - 10.0, row_height], button);
                        if selected_row {
                            super::mobile::focus::paint_ring(
                                ui,
                                resp.rect,
                                ui.style().interact(&resp).rounding,
                                super::mobile::tokens::SEL_RING,
                            );
                        }
                        if resp.clicked() {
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

fn video_safe_rect(window: Rect, safe: Rect, camera_side: Ordering) -> Rect {
    let mut video = safe;
    match camera_side {
        Ordering::Less => video.max.x = window.right(),
        Ordering::Greater => video.min.x = window.left(),
        Ordering::Equal => {}
    }
    video
}

fn header_button(
    ui: &mut egui::Ui,
    rect: Rect,
    text: &str,
    size: f32,
    enabled: bool,
    focused: bool,
) -> bool {
    let fill = crate::theme::accent_fill(ui);
    let response = ui
        .add_enabled_ui(enabled, |ui| {
            ui.put(
                rect,
                egui::Button::new(
                    egui::RichText::new(text)
                        .size(size)
                        .strong()
                        .color(Color32::WHITE),
                )
                .fill(fill)
                .stroke(Stroke::new(1.0_f32, Color32::from_white_alpha(140))),
            )
        })
        .inner;
    if focused {
        super::mobile::focus::paint_ring(
            ui,
            response.rect,
            ui.style().interact(&response).rounding,
            super::mobile::tokens::SEL_RING,
        );
    }
    response.clicked()
}

fn rectangles(area: Rect, count: usize, caption: f32, gap: f32) -> (usize, Vec<(usize, Rect)>) {
    let fit = |columns: usize| {
        let rows = count / columns;
        ((area.width() - gap * (columns - 1) as f32) / columns as f32)
            .min(((area.height() - gap * (rows - 1) as f32) / rows as f32 - caption) * 16.0 / 9.0)
    };
    let columns = if fit(1) > fit(2) { 1 } else { 2 };
    let rows = count / columns;
    let width = fit(columns).max(1.0);
    let size = vec2(width, width * 9.0 / 16.0);
    let total = vec2(
        size.x * columns as f32 + gap * (columns - 1) as f32,
        (size.y + caption) * rows as f32 + gap * (rows - 1) as f32,
    );
    let origin = area.center() - total * 0.5;
    let tiles = (0..count)
        .map(|index| {
            let offset = vec2(
                (index % columns) as f32 * (size.x + gap),
                (index / columns) as f32 * (size.y + caption + gap),
            );
            (index, Rect::from_min_size(origin + offset, size))
        })
        .collect();
    (columns, tiles)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_reclaims_only_the_edge_opposite_the_camera() {
        let window = Rect::from_min_size(egui::Pos2::ZERO, vec2(844.0, 390.0));
        let safe = Rect::from_min_max(pos2(47.0, 0.0), pos2(797.0, 369.0));
        let left = video_safe_rect(window, safe, Ordering::Less);
        let right = video_safe_rect(window, safe, Ordering::Greater);
        assert_eq!((left.left(), left.right()), (47.0, 844.0));
        assert_eq!((right.left(), right.right()), (0.0, 797.0));
        assert_eq!(video_safe_rect(window, safe, Ordering::Equal), safe);
        assert_eq!((left.top(), left.bottom()), (safe.top(), safe.bottom()));

        let (_, before) = rectangles(safe, 2, 24.0, 14.0);
        let (_, after) = rectangles(left, 2, 24.0, 14.0);
        assert!(after[0].1.width() > before[0].1.width());
        assert!(((after[0].1.width() / after[0].1.height()) - 16.0 / 9.0).abs() < 0.001);
        assert!(after[0].1.left() >= safe.left());
    }

    fn test_app() -> App {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        App::new(runtime)
    }

    #[test]
    fn remote_reaches_header_back_and_change_in_grid_and_fullscreen() {
        let mut app = test_app();
        app.settings.multiview_notice_seen = true;
        let mut view = Multiview::default();
        view.select_layout(0);
        // Empty tile 0: Up reaches Back; OK closes Multiview.
        assert!(!view.key(&mut app, RemoteKey::Up));
        assert_eq!(view.header_focus, HeaderFocus::Back);
        assert!(view.key(&mut app, RemoteKey::Ok));
        // Down returns to tile 0.
        assert!(!view.key(&mut app, RemoteKey::Down));
        assert_eq!(view.header_focus, HeaderFocus::None);
        // With a channel on tile 0, Up reaches Change, Left moves to Back.
        view.tiles[0] = Some(Tile {
            item: PlayItem {
                title: "Test".into(),
                url: "http://example.invalid/live.ts".into(),
                kind: PlayKind::Live,
                progress_key: "live:1".into(),
            },
            player: None,
            startup_deadline: None,
            playing_since: None,
            retry_at: None,
            retries: 0,
            stall: LiveStall::default(),
            parked: false,
        });
        assert!(!view.key(&mut app, RemoteKey::Up));
        assert_eq!(view.header_focus, HeaderFocus::Change);
        assert!(!view.key(&mut app, RemoteKey::Left));
        assert_eq!(view.header_focus, HeaderFocus::Back);
        assert!(!view.key(&mut app, RemoteKey::Right));
        assert_eq!(view.header_focus, HeaderFocus::Change);
        // OK on Change opens the picker.
        assert!(!view.key(&mut app, RemoteKey::Ok));
        assert!(view.picker.is_some());
        // Fullscreen: Up reveals controls and focuses Back; OK exits fullscreen.
        view.picker = None;
        view.fullscreen = Some(0);
        view.controls_until = None;
        assert!(!view.key(&mut app, RemoteKey::Up));
        assert_eq!(view.header_focus, HeaderFocus::Back);
        assert!(!view.key(&mut app, RemoteKey::Ok));
        assert!(view.fullscreen.is_none());
    }

    #[test]
    fn remote_reaches_picker_back_button_from_top_and_empty_category() {
        let mut app = test_app();
        app.settings.multiview_notice_seen = true;
        let mut view = Multiview::default();
        view.select_layout(0);
        view.change_channel(0);
        // Up from category row 0 focuses the picker Back button; OK closes picker.
        assert!(!view.key(&mut app, RemoteKey::Up));
        assert!(view.picker.as_ref().unwrap().on_back);
        assert!(!view.key(&mut app, RemoteKey::Ok));
        assert!(view.picker.is_none());
        // Empty category places focus directly on Back; OK returns to categories.
        view.change_channel(0);
        assert!(!view.key(&mut app, RemoteKey::Ok));
        assert_eq!(view.picker.as_ref().unwrap().category, Some(0));
        assert!(!view.key(&mut app, RemoteKey::Down));
        assert!(view.picker.as_ref().unwrap().on_back);
        assert!(!view.key(&mut app, RemoteKey::Ok));
        assert!(view.picker.as_ref().unwrap().category.is_none());
    }
}
