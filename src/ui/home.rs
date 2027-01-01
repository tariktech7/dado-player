use crate::app::{App, View};
use crate::theme;
use crate::types::{PlayItem, PlayKind};
use crate::ui;
use crate::ui::mobile::{active as mobile_active, tokens::GAP};
use egui::{Align, Color32, Id, Layout, Pos2, Rect, RichText, Sense, Stroke, Ui, Vec2};
use std::hash::Hash;

const POSTER_W: f32 = 112.0;
const POSTER_H: f32 = 166.0;

/// The rails were drawn in fixed points and shrank next to the scaled shell on
/// large windows. Phones and small windows keep the original sizes.
fn grow(ui: &Ui) -> f32 {
    if super::desktop::active(ui.ctx()) && !super::desktop::handheld() {
        (super::desktop::scale(ui.ctx()) * 1.7).clamp(1.0, 2.2)
    } else {
        1.0
    }
}

fn text_size(ui: &Ui, size: f32, handheld: f32) -> f32 {
    super::desktop::handheld_type(size * grow(ui), handheld)
}

#[derive(Clone, Copy)]
struct HomeSwipe {
    origin: Pos2,
    last: Pos2,
    horizontal: Option<bool>,
}

/// Choose an axis once. egui's nested ScrollAreas otherwise give the entire
/// drag to one area, even when the finger moves across the other axis.
pub(super) fn prepare_swipe(ui: &Ui) {
    let key = ui.id().with("home-swipe");
    let delta_key = Id::new("home-touch-delta");
    let (start, position, down) = ui.input(|i| {
        (
            i.events.iter().find_map(|event| match event {
                egui::Event::PointerButton {
                    pos,
                    button: egui::PointerButton::Primary,
                    pressed: true,
                    ..
                } => Some(*pos),
                _ => None,
            }),
            i.pointer.interact_pos(),
            i.pointer.primary_down(),
        )
    });
    ui.data_mut(|data| {
        let mut swipe = start
            .map(|origin| HomeSwipe {
                origin,
                last: origin,
                horizontal: None,
            })
            .or_else(|| data.get_temp::<HomeSwipe>(key));
        data.remove::<(Pos2, bool, f32)>(delta_key);
        if let (Some(swipe), Some(position)) = (&mut swipe, position) {
            let displacement = position - swipe.origin;
            if swipe.horizontal.is_none() && displacement.length() > 6.0 {
                swipe.horizontal = Some(displacement.x.abs() > displacement.y.abs());
            }
            if let Some(horizontal) = swipe.horizontal {
                let delta = position - swipe.last;
                swipe.last = position;
                data.insert_temp(
                    delta_key,
                    (
                        swipe.origin,
                        horizontal,
                        if horizontal { delta.x } else { delta.y },
                    ),
                );
            }
        }
        if let Some(swipe) = swipe.filter(|_| down) {
            data.insert_temp(key, swipe);
        } else {
            data.remove::<HomeSwipe>(key);
        }
    });
}

pub(super) fn home_scroll(
    ui: &Ui,
    id: impl Hash + Copy,
    horizontal: bool,
    height: f32,
) -> egui::ScrollArea {
    let handheld = super::desktop::handheld();
    let mut scroll = if horizontal {
        egui::ScrollArea::horizontal()
    } else {
        egui::ScrollArea::vertical()
    };
    scroll = scroll.id_source(id).drag_to_scroll(!handheld);
    if !handheld {
        return scroll;
    }
    let viewport = Rect::from_min_size(
        ui.next_widget_position(),
        Vec2::new(ui.available_width(), height),
    )
    .intersect(ui.clip_rect());
    if let Some((origin, on_rail, delta)) =
        ui.data(|data| data.get_temp::<(Pos2, bool, f32)>(Id::new("home-touch-delta")))
    {
        if delta != 0.0 && on_rail == horizontal && viewport.contains(origin) {
            let offset =
                egui::scroll_area::State::load(ui.ctx(), ui.make_persistent_id(Id::new(id)))
                    .unwrap_or_default()
                    .offset;
            scroll = if horizontal {
                scroll.horizontal_scroll_offset((offset.x - delta).max(0.0))
            } else {
                scroll.vertical_scroll_offset((offset.y - delta).max(0.0))
            };
            ui.ctx().request_repaint();
        }
    }
    scroll
}

/// Full-width content dashboard inspired by the supplied reference capture.
pub fn show(app: &mut App, ui: &mut Ui) {
    if super::desktop::handheld() {
        prepare_swipe(ui);
        show_content(app, ui, None);
        return;
    }
    let shared = super::desktop::active(ui.ctx());
    if !shared && mobile_active(ui.ctx()) && !app.tv && ui.available_width() < 940.0 {
        let pad = if ui.available_width() < 360.0 {
            12.0
        } else {
            16.0
        };
        egui::Frame::none()
            .inner_margin(egui::Margin::symmetric(pad, 8.0))
            .show(ui, |ui| show_content(app, ui, None));
        return;
    }
    if ui.available_width()
        >= if shared {
            350.0
        } else if app.tv {
            620.0
        } else {
            940.0
        }
    {
        let scale = if shared {
            super::desktop::scale(ui.ctx())
        } else {
            1.0
        };
        let width = (ui.available_width() * 0.28).clamp(180.0 * scale, 440.0 * scale);
        show_content(app, ui, Some((width, 20.0 * scale)));
    } else {
        show_content(app, ui, None);
    }
}

/// `column` is the width of the channels on the right and their distance. Without
/// it they stand between the other rows.
fn show_content(app: &mut App, ui: &mut Ui, column: Option<(f32, f32)>) {
    let language = app.settings.language;
    let localized = |de, en| language.text(de, en);
    crate::ui::mobile::focus::set_zone(1);
    let series: Vec<_> = app
        .visible_history()
        .iter()
        .filter_map(|h| {
            h.key
                .strip_prefix("ep:")
                .and_then(|v| v.split(':').next())
                .and_then(|v| v.parse::<u32>().ok())
        })
        .collect();
    for id in series.into_iter().take(3) {
        app.request_series(id);
    }
    home_scroll(ui, "home-page-scroll", false, ui.available_height())
        .auto_shrink([false, false])
        .show(ui, |ui| {
            theme::ambient(ui,ui.max_rect());
            ui.spacing_mut().item_spacing = Vec2::new(8.0, 8.0);
            // Home is the landing view on desktop AND mobile (mobile/mod.rs
            // routes View::Home here), so one banner covers both platforms.
            ui::catalog_banner(app, ui);
            let full = ui.available_width();
            let top = ui.cursor().top();
            let bottom = column.map_or(top, |(width, _)| {
                let right = ui.max_rect().right();
                let area = Rect::from_min_max(Pos2::new(right - width, top), Pos2::new(right, f32::INFINITY));
                let mut side = ui.child_ui(area, Layout::top_down(Align::Min));
                favorite_epg(app, &mut side, 30);
                side.min_rect().bottom() + 20.0
            });
            // Rows beside the channels end at their edge, rows below take the whole width.
            let fit = |ui: &mut Ui| {
                let beside = ui.cursor().top() < bottom;
                let taken = column.filter(|_| beside).map_or(0.0, |(width, gap)| width + gap);
                ui.set_max_width(full - taken);
            };
            fit(ui);
            crate::ui::mobile::focus::set_zone(1);
            let name=app.active_profile.as_ref().map(|p|p.name.as_str()).unwrap_or("");
            let desktop=super::desktop::active(ui.ctx());let scale=super::desktop::scale(ui.ctx());
            if desktop && !super::desktop::handheld() {ui.label(RichText::new(localized("DEIN PROGRAMM", "YOUR PROGRAMME")).size(18.0*scale).color(theme::muted(ui)));}
            ui.label(RichText::new(localized("Guten Tag, {name}.", "Hello, {name}.").replace("{name}", name)).size(if desktop{super::desktop::handheld_type(44.0*scale, 26.0)}else if app.tv{22.0}else{26.0}).strong());
            if !super::desktop::handheld() { ui.label(RichText::new(localized("Dein Programm. Dein Überblick.", "Your programmes at a glance.")).size(13.0 * grow(ui)).color(theme::muted(ui))); }
            let multiview = ui.add(
                egui::Button::new(RichText::new(localized("Multiview", "Multiview")).size(14.0 * grow(ui)))
                    .min_size(Vec2::new(
                        0.0,
                        if cfg!(target_os = "android") {
                            44.0
                        } else {
                            0.0
                        },
                    )),
            );
            if crate::ui::mobile::focus::clicked(ui, &multiview) {
                app.close_preview();
                app.multiview = Some(super::multiview::Multiview::default());
                ui.ctx().request_repaint();
            }
            ui.add_space(10.0);
            let featured = featured_item(app);
            if let Some(item) = featured {
                hero(app, ui, &item);
            } else if app.library.channels.is_empty() {
                empty_hero(app, ui);
            }

            let recent = continue_items(app);
            if !recent.is_empty() {
                // "Weiter ansehen" gets split by category so each type has its
                // own rail: series, movies and live TV.
                let series_items = filter_by_kind(&recent, PlayKind::Episode);
                let vod_items = filter_by_kind(&recent, PlayKind::Vod);
                let live_items = filter_by_kind(&recent, PlayKind::Live);
                if !series_items.is_empty() {
                    fit(ui);
                    poster_rail(app, ui, "Weiter ansehen · Serien", &series_items, true, Some(View::Continue));
                }
                if !vod_items.is_empty() {
                    fit(ui);
                    poster_rail(app, ui, "Weiter ansehen · Filme", &vod_items, true, Some(View::Continue));
                }
                if !live_items.is_empty() {
                        let channels:Vec<_>=live_items.iter().map(|(key,name,logo,url,_)|(key.clone(),name.clone(),logo.clone(),url.clone())).collect();
                        fit(ui);
                        live_rail(app,ui,"Zuletzt gesehene Sender",&channels,Some(View::Continue));
                }
            }

            let live = favorite_live_items(app, ui);
            if column.is_none() {
                favorite_epg(app, ui, usize::MAX);
            } else if !cfg!(target_os="windows") && !live.is_empty() {
                fit(ui);
                live_rail(app, ui, "Live jetzt auf deinen Favoriten", &live, Some(View::Favorites));
            }

            crate::ui::mobile::focus::set_zone(1);
            let favorites = favorite_vod_items(app, ui);
            if !favorites.is_empty() {
                fit(ui);
                poster_rail(app, ui, "Favoriten: Filme & Serien", &favorites, false, Some(View::Favorites));
            }

            let cache_id=ui.id().with("discovery-rails");
            let signature=(app.catalog_generation(),app.library.movies.len(),app.library.series.len());
            type Rail=Vec<(String,String,String,String,PlayKind)>;
            type Cached=((u64,usize,usize),std::sync::Arc<(Rail,Rail)>);
            let rails=ui.data(|d|d.get_temp::<Cached>(cache_id)).filter(|c|c.0==signature).map(|c|c.1).unwrap_or_else(||{
                let result=std::sync::Arc::new((recently_added_items(app),discover_series_items(app)));
                ui.data_mut(|d|d.insert_temp(cache_id,(signature,result.clone())));
                result
            });
            let (movies,series)=rails.as_ref();
            if !movies.is_empty() {
                fit(ui);
                poster_rail(app, ui, localized("Zuletzt hinzugefügt", "Recently added"), movies, false, Some(View::Movies));
            }


            if !series.is_empty() {
                fit(ui);
                poster_rail(app, ui, "Serien entdecken", series, false, Some(View::Series));
            }

            if recent.is_empty() && live.is_empty() && favorites.is_empty() && movies.is_empty() && series.is_empty() {
                ui.add_space(18.0);
                ui.label(RichText::new(localized("Deine Playlist ist bereit. Markiere Sender und Titel als Favoriten, damit sie hier erscheinen.", "Your playlist is ready. Add channels and titles to your favorites to see them here."))
                    .size(12.0).color(theme::muted(ui)));
            }
            ui.add_space((bottom - ui.cursor().top()).max(0.0));
            // Mobile: the bottom navigation bar is a fixed overlay above the
            // central panel, so leave a full nav-height + gap of clearance so
            // the last rail can scroll clear instead of straddling the tabs.
            if mobile_active(ui.ctx()) {
                ui.add_space(GAP);
            } else {
                ui.add_space(20.0);
            }
        });
}

fn filter_by_kind(
    items: &[(String, String, String, String, PlayKind)],
    kind: PlayKind,
) -> Vec<(String, String, String, String, PlayKind)> {
    items
        .iter()
        .filter(|(_, _, _, _, k)| *k == kind)
        .cloned()
        .collect()
}

fn featured_item(app: &App) -> Option<PlayItem> {
    app.visible_history()
        .iter()
        .filter_map(|h| {
            app.resolve_play(&h.key).or_else(|| {
                let sid = h
                    .key
                    .strip_prefix("ep:")?
                    .split(':')
                    .next()?
                    .parse::<u32>()
                    .ok()?;
                let series = app.library.series.iter().find(|s| s.id == sid)?;
                Some(PlayItem {
                    title: series.name.clone(),
                    url: String::new(),
                    kind: PlayKind::Episode,
                    progress_key: h.key.clone(),
                })
            })
        })
        .find(|item| item.kind != PlayKind::Live)
        .or_else(|| {
            app.library.movies.first().map(|m| PlayItem {
                title: m.name.clone(),
                url: m.stream_url.clone(),
                kind: PlayKind::Vod,
                progress_key: format!("vod:{}", m.id),
            })
        })
}

fn hero(app: &mut App, ui: &mut Ui, item: &PlayItem) {
    let width = ui.available_width();
    let compact = width < 560.0;
    let h = if compact {
        (width * 0.56).clamp(164.0, 232.0)
    } else {
        (width * 0.27).clamp(228.0, 320.0)
    };
    let (rect, _) = ui.allocate_exact_size(Vec2::new(width, h), Sense::hover());
    theme::glass(ui, rect, 24.0);
    let image_width = if compact { width * 0.28 } else { width * 0.40 };
    hero_art(app, ui, item, rect, image_width);
    let pad = if compact { 16.0 } else { 28.0 };
    let area = egui::Rect::from_min_max(
        rect.min + Vec2::splat(pad),
        egui::pos2(rect.right() - image_width - pad, rect.bottom() - pad),
    );
    let mut info = ui.child_ui(area, Layout::top_down(Align::Min));
    info.label(
        RichText::new(match item.kind {
            PlayKind::Live => "Live-TV",
            PlayKind::Vod => "Film",
            PlayKind::Episode => "Serie",
        })
        .color(theme::accent(&info)),
    );
    info.add_space(6.0);
    let font = egui::FontId::proportional(if compact { 22.0 } else { 32.0 });
    let mut job = egui::text::LayoutJob::simple(
        item.title.clone(),
        font,
        ui.visuals().text_color(),
        area.width(),
    );
    job.wrap.max_rows = 2;
    info.label(job);
    let play_h = if cfg!(target_os = "android") {
        44.0
    } else {
        40.0
    };
    let button = egui::Rect::from_min_size(
        egui::pos2(area.left(), area.bottom() - play_h),
        Vec2::new(area.width().min(152.0), play_h),
    );
    let label = if app.get_progress(&item.progress_key) > 1 {
        "Fortsetzen"
    } else {
        "Abspielen"
    };
    let play_response = info.put(
        button,
        egui::Button::new(RichText::new(label).strong().color(theme::primary(&info).1))
            .fill(theme::primary(&info).0)
            .rounding(20.0),
    );
    super::desktop::remember_favorite_target(&play_response, &item.progress_key);
    let play_hit = if app.shared_remote_navigation() {
        crate::ui::mobile::focus::clicked(&info, &play_response)
    } else {
        play_response.clicked()
    };
    if play_hit {
        app.play_history_key(&item.progress_key);
    }
}

/// A wide scene that fades into the card. Without one the whole poster, tilted in its own light.
fn hero_art(app: &mut App, ui: &mut Ui, item: &PlayItem, rect: Rect, width: f32) {
    let key = &item.progress_key;
    let title = key
        .strip_prefix("vod:")
        .map(|id| (false, id))
        .or_else(|| Some((true, key.strip_prefix("ep:")?.split(':').next()?)))
        .and_then(|(series, id)| Some((series, id.parse().ok()?)));
    let info = title.and_then(|(series, id)| app.detail_info(series, id));
    let scene = info.as_ref().map(super::kino::backdrop).unwrap_or_default();
    let wide = Rect::from_min_max(Pos2::new(rect.right() - width * 1.55, rect.top()), rect.max);
    let scene_key = format!("hero:{key}");
    if !scene.is_empty() && !app.images.failed.contains(&scene_key) {
        app.request_image(scene_key.clone(), scene);
        if let Some(texture) = app.image(&scene_key) {
            ui.painter().add(picture(texture, wide, 24.0, 0.55, 1.0));
        }
        return;
    }
    // The poster waits for the answer. Otherwise it would flash up before the scene.
    if title.is_some() && info.as_ref().is_none_or(|info| info.pending()) {
        return;
    }
    let cover = cover_for(app, key);
    if cover.is_empty() {
        if super::desktop::active(ui.ctx()) {
            let size = (width * 0.56).min(rect.height() * 0.65);
            let center = Pos2::new(rect.right() - width * 0.5, rect.center().y);
            let area = Rect::from_center_size(center, Vec2::splat(size));
            let mut logo = ui.child_ui(area, Layout::top_down(Align::Min));
            logo.set_clip_rect(area);
            super::brand_mark(&mut logo, size);
        }
        return;
    }
    let poster_key = format!("poster:hero:{key}");
    app.request_image(poster_key.clone(), cover);
    if let Some(glow) = app.images.glows.get(&poster_key) {
        ui.painter().add(picture(glow, wide, 24.0, 0.55, 0.7));
    }
    if let Some(texture) = app.image(&poster_key) {
        let bounds = Vec2::new(width * 0.8, rect.height() * 0.84);
        let size = texture.size_vec2();
        let size = size * (bounds.x / size.x).min(bounds.y / size.y);
        let center = Pos2::new(rect.right() - width * 0.5, rect.center().y);
        let frame = Rect::from_center_size(center, size);
        let turn = egui::emath::Rot2::from_angle(0.087);
        let corners = [
            frame.left_top(),
            frame.right_top(),
            frame.right_bottom(),
            frame.left_bottom(),
        ]
        .map(|corner| center + turn * (corner - center));
        for (grow, alpha) in [(9.0_f32, 22), (5.0, 34), (2.0, 46)] {
            let edge = Stroke::new(grow * 2.0, Color32::from_black_alpha(alpha));
            let under = corners.map(|corner| corner + Vec2::new(0.0, 4.0));
            ui.painter()
                .add(egui::Shape::closed_line(under.into(), edge));
        }
        let mut poster = picture(texture, frame, 0.0, 0.0, 1.0);
        poster.rotate(turn, center);
        ui.painter().add(poster);
        // The line also smooths the slanted edges.
        let edge = Stroke::new(1.5_f32, Color32::from_white_alpha(90));
        ui.painter()
            .add(egui::Shape::closed_line(corners.into(), edge));
    }
}

/// Fills `rect` with the picture. It fades in from the left over the share `fade`
/// and follows the round right corners of a card.
fn picture(
    texture: &egui::TextureHandle,
    rect: Rect,
    radius: f32,
    fade: f32,
    strength: f32,
) -> egui::Mesh {
    let ratio = rect.aspect_ratio() / texture.aspect_ratio();
    let visible = Vec2::new(ratio.min(1.0), ratio.recip().min(1.0));
    let corner = Pos2::new(
        0.5 - visible.x * 0.5,
        (0.3 - visible.y * 0.5).clamp(0.0, 1.0 - visible.y),
    );
    let mut columns = vec![rect.left(), rect.left() + rect.width() * fade];
    let steps = if radius > 0.0 { 12 } else { 0 };
    columns.push(rect.right() - radius);
    columns.extend((1..=steps).map(|step| {
        let angle = step as f32 * std::f32::consts::FRAC_PI_2 / steps as f32;
        rect.right() - radius * (1.0 - angle.sin())
    }));
    let mut mesh = egui::Mesh::with_texture(texture.id());
    for (index, x) in columns.into_iter().enumerate() {
        let over = (x - (rect.right() - radius)).max(0.0);
        let inset = radius - (radius * radius - over * over).max(0.0).sqrt();
        let alpha = if index == 0 && fade > 0.0 {
            0.0
        } else {
            strength
        };
        for y in [rect.top() + inset, rect.bottom() - inset] {
            let at = (Pos2::new(x, y) - rect.min) / rect.size();
            mesh.vertices.push(egui::epaint::Vertex {
                pos: Pos2::new(x, y),
                uv: corner + at * visible,
                color: Color32::WHITE.gamma_multiply(alpha),
            });
        }
        if index > 0 {
            let n = index as u32 * 2;
            mesh.add_triangle(n - 2, n - 1, n);
            mesh.add_triangle(n - 1, n + 1, n);
        }
    }
    mesh
}

fn empty_hero(app: &mut App, ui: &mut Ui) {
    let language = app.settings.language;
    let localized = |de, en| language.text(de, en);
    let (rect, _) = ui.allocate_exact_size(Vec2::new(ui.available_width(), 250.0), Sense::hover());
    ui.painter().rect_filled(rect, 0.0, theme::CARD_DARK);
    let mut child = ui.child_ui(rect.shrink(24.0), Layout::top_down(Align::Min));
    child.label(
        RichText::new(localized(
            "DADO PLAYER  ·  STARTSEITE",
            "DADO PLAYER  ·  HOME",
        ))
        .size(10.0)
        .strong()
        .color(theme::accent(&child)),
    );
    child.add_space(28.0);
    child.label(
        RichText::new(localized(
            "Dein IPTV. Dein Überblick.",
            "Your IPTV at a glance.",
        ))
        .size(25.0)
        .strong(),
    );
    child.add_space(8.0);
    child.label(
        RichText::new(localized(
            "Entdecke Live-TV, Filme und Serien aus deiner Playlist.",
            "Explore live TV, movies and series from your playlist.",
        ))
        .size(13.0)
        .color(theme::muted(&child)),
    );
    child.add_space(14.0);
    let response = child.button(localized("Live-TV öffnen", "Open live TV"));
    if hit(app, &child, &response) {
        app.navigate(View::Live);
    }
}

fn continue_items(app: &App) -> Vec<(String, String, String, String, PlayKind)> {
    crate::types::resume_history(app.visible_history())
        .filter_map(|h| {
            if let Some(series_id) = h
                .key
                .strip_prefix("ep:")
                .and_then(|key| key.split_once(':'))
                .and_then(|(id, _)| id.parse::<u32>().ok())
            {
                let series = app
                    .library
                    .series
                    .iter()
                    .find(|series| series.id == series_id)?;
                return Some((
                    h.key.clone(),
                    series.name.clone(),
                    series.cover.clone(),
                    String::new(),
                    PlayKind::Episode,
                ));
            }
            let item = app.resolve_play(&h.key)?;
            let key = item.progress_key.clone();
            let cover = cover_for(app, &key);
            Some((key, item.title, cover, item.url, item.kind))
        })
        .take(10)
        .collect()
}

fn recently_added_items(app: &App) -> Vec<(String, String, String, String, PlayKind)> {
    // Rank by (timestamp, kind, index) first and clone only the 12 winners.
    // The previous version cloned name + cover + URL for EVERY movie and
    // series on every single frame, even on a 20,000-title provider, only to
    // throw all but 12 away. That was the largest avoidable allocation on Home.
    let mut ranked: Vec<(i64, u8, usize)> = Vec::new();
    for (i, m) in app.library.movies.iter().enumerate() {
        if let Some(added) = m.added.filter(|t| *t > 0) {
            ranked.push((added, 0, i));
        }
    }
    // IPTVnator parity: recently added series share the rail with movies.
    for (i, s) in app.library.series.iter().enumerate() {
        if let Some(added) = s.added.filter(|t| *t > 0) {
            ranked.push((added, 1, i));
        }
    }
    ranked.sort_unstable_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    ranked
        .into_iter()
        .take(12)
        .map(|(_, kind, i)| {
            if kind == 0 {
                let m = &app.library.movies[i];
                (
                    format!("vod:{}", m.id),
                    m.name.clone(),
                    m.cover.clone(),
                    m.stream_url.clone(),
                    PlayKind::Vod,
                )
            } else {
                let s = &app.library.series[i];
                (
                    format!("series:{}", s.id),
                    s.name.clone(),
                    s.cover.clone(),
                    String::new(),
                    PlayKind::Episode,
                )
            }
        })
        .collect()
}

fn discover_series_items(app: &App) -> Vec<(String, String, String, String, PlayKind)> {
    // Keep this rail distinct from "Zuletzt hinzugefügt": only series without
    // provider timestamps appear here, avoiding duplicate series posters while
    // ensuring providers that omit `added` still expose their catalogue.
    // Lowercased sort keys are built once per series, not once per comparison
    // inside the sort (which would be O(n log n) String allocations).
    let mut items: Vec<(usize, String)> = app
        .library
        .series
        .iter()
        .enumerate()
        .filter(|(_, s)| s.added.filter(|timestamp| *timestamp > 0).is_none())
        .map(|(i, s)| (i, s.name.to_lowercase()))
        .collect();
    items.sort_by(|a, b| {
        a.1.cmp(&b.1)
            .then(app.library.series[a.0].id.cmp(&app.library.series[b.0].id))
    });
    items
        .into_iter()
        .take(12)
        .map(|(i, _)| {
            let s = &app.library.series[i];
            (
                format!("series:{}", s.id),
                s.name.clone(),
                s.cover.clone(),
                String::new(),
                PlayKind::Episode,
            )
        })
        .collect()
}

type HomeVodItem = (String, String, String, String, PlayKind);
type HomeVodList = std::sync::Arc<Vec<HomeVodItem>>;

fn favorite_vod_items(app: &App, ui: &Ui) -> HomeVodList {
    type Cached = ((u64, u64, usize, usize), HomeVodList);
    let cache_id = ui.id().with("home-favorite-vod");
    let sig = (
        app.catalog_generation(),
        app.favorites_version,
        app.library.movies.len(),
        app.library.series.len(),
    );
    if let Some((old, items)) = ui.data(|d| d.get_temp::<Cached>(cache_id)) {
        if old == sig {
            return items;
        }
    }
    let mut out: Vec<HomeVodItem> = app
        .library
        .movies
        .iter()
        .filter(|m| app.is_favorite_id("vod", m.id))
        .map(|m| {
            (
                format!("vod:{}", m.id),
                m.name.clone(),
                m.cover.clone(),
                m.stream_url.clone(),
                PlayKind::Vod,
            )
        })
        .collect();
    out.extend(
        app.library
            .series
            .iter()
            .filter(|s| app.is_favorite_id("series", s.id))
            .map(|s| {
                (
                    format!("series:{}", s.id),
                    s.name.clone(),
                    s.cover.clone(),
                    String::new(),
                    PlayKind::Episode,
                )
            }),
    );
    let out: HomeVodList = std::sync::Arc::new(out);
    ui.data_mut(|d| d.insert_temp(cache_id, (sig, out.clone())));
    out
}

fn cover_for(app: &App, key: &str) -> String {
    if let Some(id) = key
        .strip_prefix("live:")
        .and_then(|s| s.parse::<u32>().ok())
    {
        return app
            .library
            .channels
            .iter()
            .find(|c| c.id == id)
            .map(|c| c.logo.clone())
            .unwrap_or_default();
    }
    if let Some(id) = key.strip_prefix("vod:").and_then(|s| s.parse::<u32>().ok()) {
        return app
            .library
            .movies
            .iter()
            .find(|m| m.id == id)
            .map(|m| m.cover.clone())
            .unwrap_or_default();
    }
    if let Some(rest) = key.strip_prefix("ep:") {
        if let Some(id) = rest.split(':').next().and_then(|s| s.parse::<u32>().ok()) {
            return app
                .library
                .series
                .iter()
                .find(|s| s.id == id)
                .map(|s| s.cover.clone())
                .unwrap_or_default();
        }
    }
    String::new()
}

fn poster_rail(
    app: &mut App,
    ui: &mut Ui,
    title: &str,
    items: &[(String, String, String, String, PlayKind)],
    show_progress: bool,
    target: Option<View>,
) {
    section_title(app, ui, title, items.len(), target);
    let grow = grow(ui);
    let mut play = None;
    home_scroll(
        ui,
        ("home-poster-rail", title),
        true,
        (POSTER_H + 60.0) * grow,
    )
    .auto_shrink([false, true])
    .show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing.x = 12.0;
            for (key, name, cover, url, kind) in items {
                ui.vertical(|ui| {
                    ui.set_width(POSTER_W * grow);
                    let resp = home_poster(app, ui, key, cover, name);
                    if hit(app, ui, &resp) {
                        if let Some(id) = key
                            .strip_prefix("series:")
                            .and_then(|s| s.parse::<u32>().ok())
                        {
                            app.open_series(id);
                            ui.ctx().request_repaint();
                        } else if key.starts_with("ep:") {
                            app.play_history_key(key);
                            ui.ctx().request_repaint();
                        } else if let Some(item) = app.resolve_play(key) {
                            play = Some(item);
                        } else if !url.is_empty() {
                            play = Some(PlayItem {
                                title: name.clone(),
                                url: url.clone(),
                                kind: *kind,
                                progress_key: key.clone(),
                            });
                        }
                    }
                    ui.add_space(3.0);
                    ui::one_line(ui, name, text_size(ui, 12.0, 16.0), true);
                    if show_progress {
                        if let Some(pos) = app.progress.get(key) {
                            ui.label(
                                RichText::new(format!("Bei {}", ui::fmt_time(*pos as f64)))
                                    .size(text_size(ui, 10.0, 14.0))
                                    .color(theme::muted(ui)),
                            );
                        }
                    }
                });
            }
            ui.add_space(8.0);
        });
    });
    if let Some(item) = play {
        app.play(item);
        ui.ctx().request_repaint();
    }
}

fn home_poster(app: &mut App, ui: &mut Ui, key: &str, url: &str, title: &str) -> egui::Response {
    let size = Vec2::new(POSTER_W, POSTER_H) * grow(ui);
    let (rect, resp) = ui.allocate_exact_size(size, Sense::click());
    super::desktop::remember_favorite_target(&resp, key);
    if super::desktop::active(ui.ctx()) && resp.gained_focus() {
        resp.scroll_to_me(None);
    }
    if !ui.is_rect_visible(rect) {
        return resp;
    }
    ui.painter().rect_filled(rect, 7.0, theme::WIDGET_DARK);
    if !url.is_empty() {
        let image_key = format!("home-poster:{}", key);
        app.request_image(image_key.clone(), url.to_string());
        if let Some(tex) = app.image(&image_key) {
            // "Contain" fit: keep the artwork's aspect ratio, centred in the
            // card, so wide channel logos are never squashed into the portrait
            // poster format.
            let ts = tex.size();
            let tr = ts[0] as f32 / ts[1] as f32;
            let cr = rect.width() / rect.height();
            let draw = if tr > cr {
                let w = rect.width();
                let h = w / tr;
                egui::Rect::from_center_size(rect.center(), Vec2::new(w, h))
            } else {
                let h = rect.height();
                let w = h * tr;
                egui::Rect::from_center_size(rect.center(), Vec2::new(w, h))
            };
            ui.painter().image(
                tex.id(),
                draw,
                egui::Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0)),
                Color32::WHITE,
            );
        } else {
            poster_art(ui, rect, title, key);
        }
    } else {
        poster_art(ui, rect, title, key);
    }
    if resp.hovered() || resp.has_focus() {
        ui.painter().rect_stroke(
            rect.shrink(1.0),
            7.0,
            Stroke::new(1.0_f32, theme::accent(ui)),
        );
    }
    resp
}

fn poster_art(ui: &Ui, rect: egui::Rect, title: &str, key: &str) {
    let colors = [
        Color32::from_rgb(0x9C, 0x77, 0x43),
        Color32::from_rgb(0x3C, 0x55, 0x62),
        Color32::from_rgb(0x8B, 0x8A, 0x67),
        Color32::from_rgb(0x72, 0x75, 0x78),
        Color32::from_rgb(0xB1, 0x3D, 0x36),
        Color32::from_rgb(0x3F, 0x50, 0x68),
    ];
    let seed = key.bytes().fold(0usize, |a, b| a.wrapping_add(b as usize));
    let color = colors[seed % colors.len()];
    ui.painter().rect_filled(rect, 7.0, color);
    ui.painter()
        .rect_filled(rect, 7.0, Color32::from_black_alpha(28));
    ui.painter().text(
        egui::pos2(rect.left() + 8.0, rect.top() + 12.0),
        egui::Align2::LEFT_TOP,
        title.to_uppercase(),
        egui::FontId::proportional(13.0 * grow(ui)),
        Color32::from_white_alpha(225),
    );
    let horizon = rect.top() + rect.height() * 0.68;
    ui.painter().line_segment(
        [
            egui::pos2(rect.left(), horizon),
            egui::pos2(rect.right(), horizon),
        ],
        Stroke::new(1.0_f32, Color32::from_white_alpha(80)),
    );
    ui.painter().circle_filled(
        egui::pos2(rect.center().x, horizon - 8.0),
        12.0,
        Color32::from_black_alpha(35),
    );
}

fn favorite_live_items(
    app: &App,
    ui: &Ui,
) -> std::sync::Arc<Vec<(String, String, String, String)>> {
    type Cached = (
        (u64, u64, usize),
        std::sync::Arc<Vec<(String, String, String, String)>>,
    );
    let cache_id = ui.id().with("home-favorite-live");
    let sig = (
        app.catalog_generation(),
        app.favorites_version,
        app.library.channels.len(),
    );
    if let Some((old, items)) = ui.data(|d| d.get_temp::<Cached>(cache_id)) {
        if old == sig {
            return items;
        }
    }
    let out: std::sync::Arc<Vec<(String, String, String, String)>> = std::sync::Arc::new(
        app.library
            .channels
            .iter()
            .filter(|c| app.is_favorite_id("live", c.id))
            .take(10)
            .map(|c| {
                (
                    format!("live:{}", c.id),
                    c.name.clone(),
                    c.logo.clone(),
                    c.stream_url.clone(),
                )
            })
            .collect(),
    );
    ui.data_mut(|d| d.insert_temp(cache_id, (sig, out.clone())));
    out
}

fn live_rail(
    app: &mut App,
    ui: &mut Ui,
    title: &str,
    items: &[(String, String, String, String)],
    target: Option<View>,
) {
    section_title(app, ui, title, items.len(), target);
    let mut play = None;
    let grow = grow(ui);
    let height = super::desktop::handheld_size(58.0 * grow, 68.0);
    let width = super::desktop::handheld_size(160.0 * grow, 190.0);
    home_scroll(ui, ("home-live-rail", title), true, height)
        .auto_shrink([false, true])
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                for (key, name, logo, url) in items {
                    let (rect, resp) =
                        ui.allocate_exact_size(Vec2::new(width, height), Sense::click());
                    if super::desktop::active(ui.ctx()) && resp.gained_focus() {
                        resp.scroll_to_me(None);
                    }
                    if ui.is_rect_visible(rect) {
                        theme::glass(ui, rect, 12.0);
                        channel_logo(
                            app,
                            ui,
                            key,
                            logo,
                            egui::Rect::from_min_size(
                                egui::pos2(rect.left() + 8.0 * grow, rect.center().y - 20.0 * grow),
                                Vec2::splat(40.0 * grow),
                            ),
                            name,
                        );
                        let text_rect = egui::Rect::from_min_max(
                            rect.min + Vec2::new(56.0, 12.0) * grow,
                            rect.max - Vec2::splat(8.0 * grow),
                        );
                        let mut child = ui.child_ui(text_rect, Layout::top_down(Align::Min));
                        ui::one_line(&mut child, name, text_size(ui, 12.0, 16.0), true);
                        child.label(
                            RichText::new(app.settings.language.text("Live-TV", "Live TV"))
                                .size(text_size(ui, 10.0, 14.0))
                                .color(theme::muted(ui)),
                        );
                    }
                    super::desktop::remember_favorite_target(&resp, key);
                    if hit(app, ui, &resp) {
                        play = Some(PlayItem {
                            title: name.clone(),
                            url: url.clone(),
                            kind: PlayKind::Live,
                            progress_key: key.clone(),
                        });
                    }
                }
                ui.add_space(8.0);
            });
        });
    if let Some(item) = play {
        if !super::desktop::active(ui.ctx()) && mobile_active(ui.ctx()) && !app.tv {
            app.play(item);
        } else {
            app.start_preview(item);
            app.navigate(View::Live);
            if super::desktop::handheld() {
                app.nav_collapsed = true;
            }
        }
        ui.ctx().request_repaint();
    }
}

fn channel_logo(app: &mut App, ui: &Ui, key: &str, url: &str, rect: egui::Rect, name: &str) {
    ui.painter()
        .rect_filled(rect, 8.0, ui.visuals().faint_bg_color);
    if !url.is_empty() {
        let cache = format!("home-channel:{key}");
        app.request_image(cache.clone(), url.to_owned());
        if let Some(tex) = app.image(&cache) {
            let image_rect = crate::ui::contain_rect(rect, tex.size_vec2());
            ui.painter().image(
                tex.id(),
                image_rect,
                egui::Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0)),
                Color32::WHITE,
            );
            return;
        }
    }
    ui.painter().text(
        rect.center(),
        egui::Align2::CENTER_CENTER,
        name.chars().take(2).collect::<String>(),
        egui::FontId::proportional(13.0),
        theme::muted(ui),
    );
}

fn favorite_epg(app: &mut App, ui: &mut Ui, most: usize) {
    let language = app.settings.language;
    let localized = |de, en| language.text(de, en);
    let grow = grow(ui);
    crate::ui::mobile::focus::set_zone(2);
    ui.add_space(8.0);
    ui.label(
        RichText::new(localized(
            "Das läuft auf deinen Favoriten",
            "On your favorite channels",
        ))
        .size(18.0 * grow.min(1.5))
        .strong(),
    );
    ui.add_space(12.0);
    let fav_cache_id = ui.id().with("home-favorite-epg-channels");
    let fav_sig = (
        app.catalog_generation(),
        app.favorites_version,
        app.library.channels.len(),
    );
    let channels: std::sync::Arc<Vec<usize>> = ui
        .data(|d| d.get_temp::<((u64, u64, usize), std::sync::Arc<Vec<usize>>)>(fav_cache_id))
        .filter(|(old, _)| *old == fav_sig)
        .map(|(_, list)| list)
        .unwrap_or_else(|| {
            let list: std::sync::Arc<Vec<usize>> = std::sync::Arc::new(
                app.library
                    .channels
                    .iter()
                    .enumerate()
                    .filter(|(_, c)| app.is_favorite_id("live", c.id))
                    .map(|(i, _)| i)
                    .collect(),
            );
            ui.data_mut(|d| d.insert_temp(fav_cache_id, (fav_sig, list.clone())));
            list
        });
    if channels.is_empty() {
        ui.label(
            RichText::new(localized(
                "Markiere Live-Sender als Favoriten, um hier ihr Programm zu sehen.",
                "Favorite live channels to see their schedule here.",
            ))
            .color(theme::muted(ui)),
        );
        return;
    }
    let now = chrono::Utc::now().timestamp();
    let mut play = None;
    for &index in channels.iter().take(most) {
        let Some(channel) = app.library.channels.get(index) else {
            continue;
        };
        let channel_id = channel.id;
        let (rect, resp) =
            ui.allocate_exact_size(Vec2::new(ui.available_width(), 96.0 * grow), Sense::click());
        if !ui.is_rect_visible(rect) {
            continue;
        }
        let channel_name = channel.name.clone();
        let channel_logo_url = channel.logo.clone();
        let channel_url = channel.stream_url.clone();
        app.request_epg(channel_id);
        if app.epg_pending(channel_id) {
            ui.ctx()
                .request_repaint_after(std::time::Duration::from_millis(250));
        }
        let current = app
            .epg_for(channel_id)
            .and_then(|entries| entries.iter().find(|e| e.start <= now && now < e.end))
            .cloned();
        if current.is_none() && app.epg_for(channel_id).is_some() && !app.epg_pending(channel_id) {
            let key = ui
                .id()
                .with(("favorite-epg-refresh", app.catalog_generation(), channel_id));
            let last = ui.data(|d| d.get_temp::<i64>(key)).unwrap_or(0);
            if now - last >= 60 {
                ui.data_mut(|d| d.insert_temp(key, now));
                app.retry_epg(channel_id);
            }
        }
        theme::glass(ui, rect, 14.0);
        channel_logo(
            app,
            ui,
            &format!("live:{channel_id}"),
            &channel_logo_url,
            egui::Rect::from_min_size(
                rect.min + Vec2::new(12.0, 16.0) * grow,
                Vec2::splat(40.0 * grow),
            ),
            &channel_name,
        );
        let text = egui::Rect::from_min_max(
            rect.min + Vec2::new(64.0, 12.0) * grow,
            rect.max - Vec2::splat(12.0 * grow),
        );
        let mut child = ui.child_ui(text, Layout::top_down(Align::Min));
        ui::one_line(&mut child, &channel_name, 13.0 * grow, true);
        if let Some(entry) = current {
            ui::one_line(&mut child, &entry.title, 13.0 * grow, false);
            let local = |ts| app.settings.clock_format.format(ts);
            child.label(
                RichText::new(format!("{} – {}", local(entry.start), local(entry.end)))
                    .size(11.0 * grow)
                    .color(theme::muted(ui)),
            );
            let fraction = ((now - entry.start) as f32 / (entry.end - entry.start).max(1) as f32)
                .clamp(0.0, 1.0);
            let track = egui::Rect::from_min_size(
                egui::pos2(rect.left() + 12.0, rect.bottom() - 7.0),
                Vec2::new(rect.width() - 24.0, 2.0),
            );
            ui.painter().rect_filled(track, 1.0, theme::hairline(ui));
            ui.painter().rect_filled(
                egui::Rect::from_min_size(track.min, Vec2::new(track.width() * fraction, 2.0)),
                1.0,
                theme::accent(ui),
            );
        } else {
            let status = if app.epg_pending(channel_id) {
                "Programm wird geladen …"
            } else if app.epg_failed(channel_id) {
                "EPG nicht erreichbar"
            } else {
                "Keine aktuelle EPG-Sendung"
            };
            child.label(
                RichText::new(status)
                    .size(11.0 * grow)
                    .color(theme::muted(ui)),
            );
        }
        if hit(app, ui, &resp) {
            play = Some(PlayItem {
                title: channel_name,
                url: channel_url,
                kind: PlayKind::Live,
                progress_key: format!("live:{channel_id}"),
            });
        }
    }
    ui.ctx()
        .request_repaint_after(std::time::Duration::from_secs(30));
    if let Some(item) = play {
        app.play(item);
    }
}

fn section_title(app: &mut App, ui: &mut Ui, title: &str, count: usize, target: Option<View>) {
    let language = app.settings.language;
    let localized = |de, en| language.text(de, en);
    ui.add_space(8.0);
    ui.horizontal(|ui| {
        ui.label(
            RichText::new(title)
                .size(text_size(ui, 15.0, 20.0))
                .strong(),
        );
        ui.label(
            RichText::new(format!("({})", count))
                .size(text_size(ui, 11.0, 15.0))
                .color(theme::muted(ui)),
        );
        if let Some(view) = target {
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let btn = ui.add(
                    egui::Button::new(
                        RichText::new(localized("Alle anzeigen  ›", "See all  ›"))
                            .size(text_size(ui, 11.0, 15.0))
                            .color(theme::accent(ui)),
                    )
                    .frame(false)
                    .min_size(Vec2::new(
                        0.0,
                        if cfg!(target_os = "android") {
                            44.0
                        } else {
                            0.0
                        },
                    )),
                );
                if btn.hovered() {
                    ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
                }
                if hit(app, ui, &btn) {
                    app.navigate(view);
                }
            });
        }
    });
    ui.add_space(3.0);
}

fn hit(app: &App, ui: &Ui, response: &egui::Response) -> bool {
    if app.shared_remote_navigation() {
        crate::ui::mobile::focus::clicked(ui, response)
    } else {
        response.clicked()
    }
}
