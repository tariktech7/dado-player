use crate::types::{AppLanguage, Settings};
use crate::{theme, ui::mobile::tokens};
use egui::{Align, Key, Layout, Modifiers, Rect, RichText, Rounding, ScrollArea, Stroke};
use serde::Deserialize;
use std::{collections::HashMap, sync::OnceLock};

#[derive(Deserialize)]
struct Terms {
    version: u32,
    #[serde(flatten)]
    languages: HashMap<String, Text>,
}

#[derive(Deserialize)]
struct Text {
    title: String,
    intro: String,
    accept: String,
    #[cfg_attr(target_os = "ios", allow(dead_code))]
    decline: String,
    scroll: String,
    menu: String,
    sections: Vec<Section>,
}

#[derive(Deserialize)]
struct Section {
    title: String,
    text: String,
}

fn terms() -> &'static Terms {
    static TERMS: OnceLock<Terms> = OnceLock::new();
    TERMS.get_or_init(|| {
        serde_json::from_str(include_str!("../../shared/terms.json")).expect("bundled terms")
    })
}

fn text(language: AppLanguage) -> &'static Text {
    &terms().languages[language.code()]
}

pub(crate) fn required(accepted: u32) -> bool {
    accepted < terms().version
}

pub(crate) fn menu(language: AppLanguage) -> &'static str {
    &text(language).menu
}

fn sections(ui: &mut egui::Ui, terms: &Text, size: f32) {
    let color = tokens::text(ui);
    for (index, section) in terms.sections.iter().enumerate() {
        if index > 0 {
            ui.add_space(size);
        }
        ui.label(
            RichText::new(&section.title)
                .font(tokens::bold(size + 1.5))
                .color(color),
        );
        ui.add_space(2.0);
        ui.label(
            RichText::new(&section.text)
                .font(tokens::reg(size))
                .line_height(Some(size * 1.45))
                .color(color.gamma_multiply(0.86)),
        );
    }
}

pub(crate) fn read(ui: &mut egui::Ui, language: AppLanguage) {
    let size = if super::desktop::handheld() {
        15.5
    } else {
        16.0
    };
    ui.with_layout(Layout::top_down(Align::Min), |ui| {
        sections(ui, text(language), size);
    });
}

#[derive(Default)]
pub(crate) struct Gate {
    offset: f32,
    at_bottom: bool,
    reached_end: bool,
    focus_initialized: bool,
    focus_accept_pending: bool,
}

impl Gate {
    fn observe_end(&mut self, offset: f32, page_height: f32, text_height: f32) {
        self.offset = offset;
        self.at_bottom = offset + page_height + 1.0 >= text_height;
        self.reached_end |= self.at_bottom;
    }

    fn accept(
        &mut self,
        settings: &mut Settings,
        persist: impl FnOnce(&Settings) -> anyhow::Result<()>,
    ) -> bool {
        if !self.reached_end {
            return false;
        }
        // Keep consent for this session even if saving fails. Later settings
        // writes persist the same in-memory version when storage recovers.
        settings.terms_accepted = terms().version;
        let _ = persist(settings);
        true
    }

    pub(crate) fn show(&mut self, ctx: &egui::Context, settings: &mut Settings) -> bool {
        use crate::platform::RemoteKey;
        use crate::ui::mobile::focus;

        crate::fonts::install(ctx);
        // The bundled font families only exist after the next frame starts.
        if !crate::fonts::ready(ctx) {
            ctx.request_repaint();
            return false;
        }
        // A slow driver can drop the very first frame; keep the text visible.
        ctx.request_repaint_after(std::time::Duration::from_millis(500));
        let mut keys = crate::platform::drain_remote_keys();
        #[cfg(target_os = "android")]
        let android_back = {
            use crate::platform::android::jni_bridge;
            jni_bridge::bind_context(ctx);
            jni_bridge::set_can_back(true);
            jni_bridge::take_back()
        };
        #[cfg(not(target_os = "android"))]
        let android_back = false;
        let language = settings.language;
        let consume = |key| ctx.input_mut(|input| input.consume_key(Modifiers::NONE, key));
        if consume(Key::ArrowLeft) {
            keys.push(RemoteKey::Left);
        }
        if consume(Key::ArrowRight) {
            keys.push(RemoteKey::Right);
        }
        if consume(Key::ArrowUp) {
            keys.push(RemoteKey::Up);
        }
        if consume(Key::ArrowDown) {
            keys.push(RemoteKey::Down);
        }
        if consume(Key::Enter) {
            keys.push(RemoteKey::Ok);
        }
        let page_up = consume(Key::PageUp);
        let page_down = consume(Key::PageDown);
        let end = consume(Key::End);
        let mut decline = android_back || keys.contains(&RemoteKey::Back) || consume(Key::Escape);
        let mut next = language;
        let pointer_used = focus::pointer_used(ctx);
        let body_id = egui::Id::new("first-run-terms-body");
        let on_body = focus::active() && focus::focused_id() == Some(body_id);
        let mut scroll_dir = 0.0_f32;
        let mut scroll_page = false;
        let mut focus_keys = Vec::with_capacity(keys.len());
        for key in keys {
            if on_body && key == RemoteKey::Down && !self.at_bottom {
                scroll_dir += 1.0;
            } else if on_body && key == RemoteKey::Up && self.offset > 0.5 {
                scroll_dir -= 1.0;
            } else if on_body && key == RemoteKey::Ok && !self.at_bottom {
                scroll_page = true;
            } else if on_body && key == RemoteKey::Ok && self.at_bottom {
                focus_keys.push(RemoteKey::Down);
            } else if key != RemoteKey::Back {
                focus_keys.push(key);
            }
        }
        let focus_screen = 0x7E23_0001_u64;
        focus::begin(&focus_keys, focus_screen, pointer_used, false, true);
        if !self.focus_initialized {
            self.focus_initialized = true;
            focus::prefer_entry(body_id);
        }

        let mut accept = false;
        egui::CentralPanel::default()
            .frame(egui::Frame::none().fill(ctx.style().visuals.panel_fill))
            .show(ctx, |ui| {
                theme::ambient(ui, ctx.screen_rect());
                let safe = super::desktop::safe_rect(ctx, false);
                // Televisions are read from the sofa, so the type grows with them.
                let zoom = if crate::platform::tv_device() {
                    (safe.height() / 540.0).clamp(1.0, 2.0)
                } else {
                    1.0
                };
                let small = safe.width() < 600.0 || safe.height() < 480.0;
                let margin = if small { 8.0 } else { 28.0 * zoom };
                let padding = if small { 12.0 } else { 26.0 * zoom };
                let size = if small { 15.0 } else { 16.0 * zoom };
                let card = Rect::from_center_size(
                    safe.center(),
                    egui::vec2(
                        (safe.width() - 2.0 * margin).clamp(1.0, 940.0 * zoom),
                        (safe.height() - 2.0 * margin).clamp(1.0, 900.0 * zoom),
                    ),
                );
                theme::glass(ui, card, if small { 16.0 } else { 24.0 });
                let inner = card.shrink(padding);
                let button = if cfg!(target_os = "android") {
                    (46.0 * zoom).max(44.0)
                } else if small {
                    42.0
                } else {
                    46.0 * zoom
                };
                let chip_height = if cfg!(target_os = "android") {
                    (36.0 * zoom).max(44.0)
                } else if small {
                    34.0
                } else {
                    36.0 * zoom
                };
                let stacked = inner.width() < 460.0;

                let mut header = ui.child_ui(inner, Layout::top_down(Align::Min));
                header.set_clip_rect(card);
                focus::set_header_zone();
                header.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = egui::vec2(6.0, 6.0);
                    for (value, label) in AppLanguage::OPTIONS {
                        let selected = value == next;
                        let color = if selected {
                            egui::Color32::WHITE
                        } else {
                            tokens::text(ui)
                        };
                        let chip = egui::Button::new(
                            RichText::new(label)
                                .font(tokens::medium(size - 1.0))
                                .color(color),
                        )
                        .rounding(Rounding::same(10.0))
                        .fill(if selected {
                            theme::accent_fill(ui)
                        } else {
                            tokens::surface(ui)
                        })
                        .min_size(egui::vec2(0.0, chip_height));
                        let resp = ui.add(chip);
                        if selected {
                            focus::set_header_entry(resp.id);
                        }
                        if focus::clicked_with_rounding(ui, &resp, Rounding::same(10.0)) {
                            next = value;
                        }
                    }
                });
                if next != language {
                    settings.language = next;
                    let _ = crate::store::save_settings(settings);
                    self.offset = 0.0;
                    self.at_bottom = false;
                    self.reached_end = false;
                }
                let terms = text(next);
                header.add_space(if small { 6.0 } else { 14.0 });
                header.label(
                    RichText::new(&terms.title)
                        .font(tokens::bold(if small { 21.0 } else { 28.0 * zoom }))
                        .color(tokens::text(ui)),
                );
                let top = header.min_rect().bottom() + if small { 4.0 } else { 10.0 };

                let hint = size * 1.45;
                let gap = 8.0;
                let footer = if self.reached_end { 0.0 } else { hint + gap }
                    + if stacked && cfg!(not(target_os = "ios")) {
                        2.0 * button + gap
                    } else {
                        button
                    };
                let body = Rect::from_min_max(
                    egui::pos2(inner.left(), top),
                    egui::pos2(
                        inner.right(),
                        (inner.bottom() - footer - gap).max(top + 28.0),
                    ),
                );
                let height = body.height();
                let delta = if page_down {
                    height * 0.9
                } else if page_up {
                    -height * 0.9
                } else if scroll_page {
                    height * 0.85
                } else {
                    scroll_dir * height * 0.25
                };
                let mut scroll = ScrollArea::vertical()
                    .id_source(("first-run-terms", next.code()))
                    .max_height(height)
                    .animated(false)
                    .auto_shrink([false, false]);
                if delta != 0.0 || next != language {
                    scroll = scroll.vertical_scroll_offset((self.offset + delta).max(0.0));
                }
                let mut content = ui.child_ui(body, Layout::top_down(Align::Min));
                let out = scroll.show(&mut content, |ui| {
                    // Keep the text clear of the scroll bar.
                    ui.set_max_width((ui.available_width() - 14.0).max(1.0));
                    ui.label(
                        RichText::new(&terms.intro)
                            .font(tokens::reg(size))
                            .color(tokens::muted(ui)),
                    );
                    ui.add_space(size);
                    sections(ui, terms, size);
                    if end && next == language {
                        // The scroll area expands its clip rect past the viewport.
                        // Target beyond that margin so egui clamps to the actual bottom.
                        let target = ui
                            .min_rect()
                            .translate(egui::vec2(0.0, 2.0 * ui.visuals().clip_rect_margin));
                        ui.scroll_to_rect(target, Some(Align::BOTTOM));
                    }
                });
                self.observe_end(
                    out.state.offset.y,
                    out.inner_rect.height(),
                    out.content_size.y,
                );
                focus::set_row(1);
                // Sense::hover keeps drag/wheel scrolling in the ScrollArea untouched.
                let body_resp = ui.interact(body, body_id, egui::Sense::hover());
                body_resp.widget_info(|| {
                    egui::WidgetInfo::labeled(egui::WidgetType::Label, &terms.title)
                });
                let _ = focus::clicked_with_rounding(ui, &body_resp, Rounding::same(8.0));
                ui.painter().hline(
                    inner.x_range(),
                    body.bottom() + gap * 0.5,
                    Stroke::new(1.0_f32, theme::hairline(ui)),
                );

                let area =
                    Rect::from_min_max(egui::pos2(inner.left(), body.bottom() + gap), inner.max);
                let mut actions = ui.child_ui(area, Layout::top_down(Align::Min));
                actions.spacing_mut().item_spacing = egui::vec2(10.0, gap);
                if !self.reached_end {
                    let color = theme::accent(&actions);
                    actions.label(
                        RichText::new(&terms.scroll)
                            .font(tokens::medium(size))
                            .color(color),
                    );
                }
                let ready = self.reached_end;
                let mut agree_id = None;
                let mut buttons = |ui: &mut egui::Ui| {
                    let wide = if stacked { inner.width() } else { 0.0 };
                    focus::set_row(2);
                    let agree = egui::Button::new(
                        RichText::new(&terms.accept)
                            .font(tokens::bold(size))
                            .color(crate::theme::primary(ui).1),
                    )
                    .fill(theme::primary(ui).0)
                    .rounding(Rounding::same(12.0))
                    .min_size(egui::vec2(wide, button));
                    let agree_resp = ui.add_enabled(ready, agree);
                    agree_id = Some(agree_resp.id);
                    if ready && std::mem::take(&mut self.focus_accept_pending) {
                        focus::request_id(agree_resp.id);
                    }
                    accept = focus::clicked_with_rounding(ui, &agree_resp, Rounding::same(12.0));
                    #[cfg(not(target_os = "ios"))]
                    {
                        if stacked {
                            focus::set_row(3);
                        }
                        let color = tokens::text(ui);
                        let refuse = egui::Button::new(
                            RichText::new(&terms.decline)
                                .font(tokens::medium(size))
                                .color(color),
                        )
                        .fill(tokens::surface(ui))
                        .rounding(Rounding::same(12.0))
                        .min_size(egui::vec2(wide, button));
                        let refuse_resp = ui.add(refuse);
                        decline |=
                            focus::clicked_with_rounding(ui, &refuse_resp, Rounding::same(12.0));
                    }
                };
                if stacked {
                    buttons(&mut actions);
                } else {
                    actions.spacing_mut().button_padding.x = 18.0;
                    actions.horizontal(buttons);
                }
                if end && next == language && self.reached_end && agree_id.is_some() {
                    self.focus_accept_pending = true;
                }
            });
        focus::end();
        if decline {
            #[cfg(target_os = "android")]
            crate::platform::android::entry::close_after_declining_terms(ctx);
            #[cfg(not(any(target_os = "ios", target_os = "android")))]
            ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            return false;
        }
        accept && self.accept(settings, crate::store::save_settings)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_requires_scroll_and_accepts_for_the_session_when_storage_fails() {
        let mut gate = Gate::default();
        let mut settings = Settings::default();
        gate.observe_end(99.0, 100.0, 400.0);
        assert!(!gate.accept(&mut settings, |_| panic!("premature acceptance")));
        gate.observe_end(300.0, 100.0, 400.0);
        assert!(gate.accept(&mut settings, |_| anyhow::bail!("disk full")));
        assert!(!required(settings.terms_accepted));
        let saved = serde_json::to_vec(&settings).unwrap();
        let mut restored: Settings = serde_json::from_slice(&saved).unwrap();
        restored.automatic_playback();
        assert!(!required(restored.terms_accepted));
    }

    #[test]
    fn end_key_reaches_bottom_on_a_small_screen() {
        for (language, _) in AppLanguage::OPTIONS {
            for size in [egui::vec2(320.0, 568.0), egui::vec2(568.0, 320.0)] {
                let ctx = egui::Context::default();
                let mut gate = Gate::default();
                let mut settings = Settings {
                    language,
                    ..Settings::default()
                };
                let input = |events| egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(egui::Pos2::ZERO, size)),
                    events,
                    ..Default::default()
                };
                for _ in 0..3 {
                    let _ = ctx.run(input(Vec::new()), |ctx| {
                        assert!(!gate.show(ctx, &mut settings));
                    });
                }
                assert!(!gate.reached_end);
                let _ = ctx.run(
                    input(vec![egui::Event::Key {
                        key: Key::End,
                        physical_key: None,
                        pressed: true,
                        repeat: false,
                        modifiers: Modifiers::NONE,
                    }]),
                    |ctx| {
                        assert!(!gate.show(ctx, &mut settings));
                    },
                );
                assert!(gate.reached_end, "{language:?} {size:?}: {}", gate.offset);
            }
        }
    }

    #[test]
    fn remote_left_right_moves_chip_focus_without_changing_language_until_ok() {
        let ctx = egui::Context::default();
        let mut gate = Gate::default();
        let mut settings = Settings {
            language: AppLanguage::De,
            ..Settings::default()
        };
        let key_event = |key| egui::Event::Key {
            key,
            physical_key: None,
            pressed: true,
            repeat: false,
            modifiers: Modifiers::NONE,
        };
        let run = |ctx: &egui::Context, gate: &mut Gate, settings: &mut Settings, events| {
            let mut accepted = false;
            let _ = ctx.run(
                egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(
                        egui::Pos2::ZERO,
                        egui::vec2(1280.0, 720.0),
                    )),
                    events,
                    ..Default::default()
                },
                |ctx| {
                    accepted = gate.show(ctx, settings);
                },
            );
            accepted
        };
        // Load fonts and settle initial layout.
        for _ in 0..3 {
            assert!(!run(&ctx, &mut gate, &mut settings, Vec::new()));
        }
        // First key activates remote focus on the text body.
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::ArrowUp)],
        ));
        // Move up to the language chip row (at scroll offset 0).
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::ArrowUp)],
        ));
        // Move right onto the next chip: language must NOT change before OK.
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::ArrowRight)],
        ));
        assert_eq!(settings.language, AppLanguage::De);
        // Pressing OK selects the focused language chip.
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::Enter)],
        ));
        assert_ne!(settings.language, AppLanguage::De);
    }

    #[test]
    fn remote_navigation_reaches_accept_and_decline_without_accidental_accept() {
        let ctx = egui::Context::default();
        let mut gate = Gate::default();
        let mut settings = Settings {
            language: AppLanguage::De,
            ..Settings::default()
        };
        let key_event = |key| egui::Event::Key {
            key,
            physical_key: None,
            pressed: true,
            repeat: false,
            modifiers: Modifiers::NONE,
        };
        let run = |ctx: &egui::Context, gate: &mut Gate, settings: &mut Settings, events| {
            let mut accepted = false;
            let _ = ctx.run(
                egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(
                        egui::Pos2::ZERO,
                        egui::vec2(1280.0, 720.0),
                    )),
                    events,
                    ..Default::default()
                },
                |ctx| {
                    accepted = gate.show(ctx, settings);
                },
            );
            accepted
        };
        for _ in 0..3 {
            assert!(!run(&ctx, &mut gate, &mut settings, Vec::new()));
        }
        // Jump to bottom and confirm focus lands on Accept (not yet activated).
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::End)],
        ));
        assert!(gate.reached_end);
        // Settle focus transfer requested after observe_end.
        assert!(!run(&ctx, &mut gate, &mut settings, Vec::new()));
        // Right moves to Decline; pressing Enter must NOT accept.
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::ArrowRight)],
        ));
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::Enter)],
        ));
        assert!(required(settings.terms_accepted));
        // Move back left onto Accept and confirm OK accepts.
        assert!(!run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::ArrowLeft)],
        ));
        assert!(run(
            &ctx,
            &mut gate,
            &mut settings,
            vec![key_event(Key::Enter)],
        ));
        assert!(!required(settings.terms_accepted));
    }
}
