//! Mouse samples arrive in Surface pixels, egui works in logical points.
use egui::{pos2, vec2, Event, PointerButton, RawInput};
use std::collections::VecDeque;

pub(crate) struct Mouse {
    samples: VecDeque<(f32, f32, i32, f32, f32)>,
    held: i32,
}

impl Mouse {
    pub const fn new() -> Self {
        Self {
            samples: VecDeque::new(),
            held: 0,
        }
    }

    pub fn push(&mut self, x: f32, y: f32, buttons: i32, dx: f32, dy: f32) {
        if let Some(last) = self.samples.back_mut() {
            if last.2 == buttons {
                *last = (x, y, buttons, last.3 + dx, last.4 + dy);
                return;
            }
        }
        if self.samples.len() >= 64 {
            self.samples.pop_front();
        }
        self.samples.push_back((x, y, buttons, dx, dy));
    }

    pub fn drain(&mut self, input: &mut RawInput, scale: f32) {
        for (x, y, buttons, dx, dy) in self.samples.drain(..) {
            let pos = pos2(x, y) / scale.max(0.1);
            if buttons < 0 {
                input.events.push(Event::PointerGone);
            } else {
                input.events.push(Event::PointerMoved(pos));
            }
            let down = buttons.max(0);
            for (mask, button) in [(1, PointerButton::Primary), (2, PointerButton::Secondary)] {
                if (self.held ^ down) & mask != 0 {
                    input.events.push(Event::PointerButton {
                        pos,
                        button,
                        pressed: down & mask != 0,
                        modifiers: input.modifiers,
                    });
                }
            }
            self.held = down;
            if dx != 0.0 || dy != 0.0 {
                input.events.push(Event::Scroll(vec2(dx, dy) * 48.0));
            }
        }
    }
}

#[test]
fn air_mouse_scales_hover_preserves_right_click_and_accumulates_wheel() {
    let mut mouse = Mouse::new();
    let mut input = RawInput::default();
    mouse.push(90., 50., 2, 0., 0.);
    mouse.push(90., 50., 0, 1., -2.);
    mouse.push(90., 50., 0, 0., 1.);
    mouse.drain(&mut input, 2.);
    assert!(matches!(input.events.as_slice(), [
        Event::PointerMoved(p),
        Event::PointerButton{button:PointerButton::Secondary, pressed:true,..},
        Event::PointerMoved(_),
        Event::PointerButton{button:PointerButton::Secondary, pressed:false,..},
        Event::Scroll(d)
    ] if *p == pos2(45.,25.) && *d == vec2(48.,-48.)));
}
