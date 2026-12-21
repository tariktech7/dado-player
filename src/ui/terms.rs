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
    reached_end: bool,
    save_failed: bool,
}

impl Gate {
    fn observe_end(&mut self, offset: f32, page_height: f32, text_height: f32) {
        self.offset = offset;
        self.reached_end |= offset + page_height + 1.0 >= text_height;
    }

    fn accept(
        &mut self,
        settings: &mut Settings,
        persist: impl FnOnce(&Settings) -> anyhow::Result<()>,
    ) -> bool {
        if !self.reached_end {
            return false;
        }
        let previous = settings.terms_accepted;
        settings.terms_accepted = terms().version;
        self.save_failed = persist(settings).is_err();
        if self.save_failed {
            settings.terms_accepted = previous;
        }
        !self.save_failed
    }

    pub(crate) fn show(&mut self, ctx: &egui::Context, settings: &mut Settings) -> bool {
        use crate::platform::RemoteKey;

        crate::fonts::install(ctx);
        // The bundled font families only exist after the next frame starts.
        if !crate::fonts::ready(ctx) {
            ctx.request_repaint();
            return false;
        }
        // A slow driver can drop the very first frame; keep the text visible.
        ctx.request_repaint_after(std::time::Duration::from_millis(500));
        let keys = crate::platform::drain_remote_keys();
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
        let left = consume(Key::ArrowLeft) || keys.contains(&RemoteKey::Left);
        let right = consume(Key::ArrowRight) || keys.contains(&RemoteKey::Right);
        let up = consume(Key::ArrowUp) || keys.contains(&RemoteKey::Up);
        let down = consume(Key::ArrowDown) || keys.contains(&RemoteKey::Down);
        let page_up = consume(Key::PageUp);
        let page_down = consume(Key::PageDown);
        let end = consume(Key::End);
        let enter = keys.contains(&RemoteKey::Ok)
            || (ctx.memory(|memory| memory.focused().is_none()) && consume(Key::Enter));
        let mut decline = android_back || keys.contains(&RemoteKey::Back) || consume(Key::Escape);
        let mut next = language;
        if left || right {
            let options = AppLanguage::OPTIONS;
            let index = options
                .iter()
                .position(|(value, _)| *value == language)
                .unwrap_or(0);
            next = options[(index + if right { 1 } else { options.len() - 1 }) % options.len()].0;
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
                let button = if small { 42.0 } else { 46.0 * zoom };
                let stacked = inner.width() < 460.0;

                let mut header = ui.child_ui(inner, Layout::top_down(Align::Min));
                header.set_clip_rect(card);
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
                        .min_size(egui::vec2(0.0, if small { 34.0 } else { 36.0 * zoom }));
                        if ui.add(chip).clicked() {
                            next = value;
                        }
                    }
                });
                if next != language {
                    settings.language = next;
                    self.save_failed = crate::store::save_settings(settings).is_err();
                    self.offset = 0.0;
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
                let footer = if self.reached_end && !self.save_failed {
                    0.0
                } else {
                    hint + gap
                } + if stacked && cfg!(not(target_os = "ios")) {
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
                } else if down {
                    height * 0.25
                } else if up {
                    -height * 0.25
                } else {
                    0.0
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
                ui.painter().hline(
                    inner.x_range(),
                    body.bottom() + gap * 0.5,
                    Stroke::new(1.0_f32, theme::hairline(ui)),
                );

                let area =
                    Rect::from_min_max(egui::pos2(inner.left(), body.bottom() + gap), inner.max);
                let mut actions = ui.child_ui(area, Layout::top_down(Align::Min));
                actions.spacing_mut().item_spacing = egui::vec2(10.0, gap);
                let note = if self.save_failed {
                    Some(next.text(
                        "Speichern fehlgeschlagen. Versuche es erneut.",
                        "Could not save. Try again.",
                    ))
                } else if !self.reached_end {
                    Some(terms.scroll.as_str())
                } else {
                    None
                };
                if let Some(note) = note {
                    let color = theme::accent(&actions);
                    actions.label(RichText::new(note).font(tokens::medium(size)).color(color));
                }
                let ready = self.reached_end;
                let mut buttons = |ui: &mut egui::Ui| {
                    let wide = if stacked { inner.width() } else { 0.0 };
                    let agree = egui::Button::new(
                        RichText::new(&terms.accept)
                            .font(tokens::bold(size))
                            .color(egui::Color32::WHITE),
                    )
                    .fill(theme::accent_fill(ui))
                    .rounding(Rounding::same(12.0))
                    .min_size(egui::vec2(wide, button));
                    accept = ui.add_enabled(ready, agree).clicked();
                    #[cfg(not(target_os = "ios"))]
                    {
                        let color = tokens::text(ui);
                        let refuse = egui::Button::new(
                            RichText::new(&terms.decline)
                                .font(tokens::medium(size))
                                .color(color),
                        )
                        .fill(tokens::surface(ui))
                        .rounding(Rounding::same(12.0))
                        .min_size(egui::vec2(wide, button));
                        decline |= ui.add(refuse).clicked();
                    }
                };
                if stacked {
                    buttons(&mut actions);
                } else {
                    actions.spacing_mut().button_padding.x = 18.0;
                    actions.horizontal(buttons);
                }
            });
        if decline {
            #[cfg(target_os = "android")]
            crate::platform::android::entry::close_after_declining_terms(ctx);
            #[cfg(not(any(target_os = "ios", target_os = "android")))]
            ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            return false;
        }
        (accept || enter && next == language) && self.accept(settings, crate::store::save_settings)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_requires_scroll_and_persists_only_successful_consent() {
        let mut gate = Gate::default();
        let mut settings = Settings::default();
        gate.observe_end(99.0, 100.0, 400.0);
        assert!(!gate.accept(&mut settings, |_| panic!("premature acceptance")));
        gate.observe_end(300.0, 100.0, 400.0);
        assert!(!gate.accept(&mut settings, |_| anyhow::bail!("disk full")));
        assert!(required(settings.terms_accepted));
        let mut saved = Vec::new();
        assert!(gate.accept(&mut settings, |settings| {
            saved = serde_json::to_vec(settings)?;
            Ok(())
        }));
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
}
