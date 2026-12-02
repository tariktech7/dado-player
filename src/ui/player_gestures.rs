use egui::{Pos2, Rect};

const TAP_WINDOW: f64 = 0.32;
const HOLD_DELAY: f64 = 0.42;
const DRAG_DISTANCE: f32 = 14.0;
const SEEK_SETTLE: f64 = 0.48;

#[derive(Clone, Copy)]
struct PendingSeek {
    origin: f64,
    seconds: i32,
    right: bool,
    deadline: f64,
}

impl PendingSeek {
    fn destination(self, duration: f64) -> f64 {
        (self.origin + f64::from(self.seconds)).clamp(0.0, duration.max(0.0))
    }

    fn amount(self, duration: f64) -> i32 {
        (self.destination(duration) - self.origin).round() as i32
    }
}

#[derive(Clone, Copy)]
enum Mode {
    Pending,
    Vertical,
    Horizontal,
    Boost,
    Cancelled,
}

#[derive(Clone, Copy)]
struct Touch {
    start: Pos2,
    time: f64,
    right: bool,
    mode: Mode,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Action {
    Seek(bool),
    Channel(i32),
    Level {
        right: bool,
        delta: f32,
        started: bool,
    },
    Speed(f32),
}

#[derive(Clone, Default)]
struct Gesture {
    touch: Option<Touch>,
    tap: Option<Touch>,
    seek: Option<PendingSeek>,
}

impl Gesture {
    fn queue_seek(&mut self, right: bool, time: f64, position: f64, duration: f64) {
        let step = crate::release_info::SEEK_STEP_SECONDS as i32;
        let delta = if right { step } else { -step };
        let seek = self.seek.get_or_insert(PendingSeek {
            origin: position.clamp(0.0, duration),
            seconds: 0,
            right,
            deadline: time,
        });
        seek.seconds = seek.seconds.saturating_add(delta);
        seek.right = right;
        seek.deadline = time + SEEK_SETTLE;
    }

    fn take_ready_seek(&mut self, now: f64) -> Option<PendingSeek> {
        if self.touch.is_none() && self.seek.is_some_and(|seek| now >= seek.deadline) {
            self.seek.take()
        } else {
            None
        }
    }

    fn take_single_tap(&mut self, time: f64, wait_for_double_tap: bool) -> bool {
        if self.touch.is_some()
            || self.seek.is_some()
            || !self
                .tap
                .is_some_and(|tap| !wait_for_double_tap || time - tap.time >= TAP_WINDOW)
        {
            return false;
        }
        self.tap = None;
        true
    }

    fn begin(&mut self, pos: Pos2, time: f64, bounds: Rect) {
        self.touch = Some(Touch {
            start: pos,
            time,
            right: pos.x >= bounds.center().x,
            mode: Mode::Pending,
        });
    }

    fn update(&mut self, pos: Pos2, time: f64, height: f32, may_boost: bool) -> Option<Action> {
        let touch = self.touch.as_mut()?;
        let movement = pos - touch.start;
        let mut started = false;
        if matches!(touch.mode, Mode::Pending) && movement.length() > DRAG_DISTANCE {
            self.tap = None;
            self.seek = None;
            touch.mode = if movement.y.abs() > movement.x.abs() * 1.2 {
                started = true;
                Mode::Vertical
            } else if movement.x.abs() > movement.y.abs() * 1.2 {
                Mode::Horizontal
            } else {
                Mode::Cancelled
            };
        }
        match touch.mode {
            Mode::Vertical => Some(Action::Level {
                right: touch.right,
                delta: -movement.y / (height * 0.62).max(1.0),
                started,
            }),
            Mode::Pending if touch.right && may_boost && time - touch.time >= HOLD_DELAY => {
                self.tap = None;
                self.seek = None;
                touch.mode = Mode::Boost;
                Some(Action::Speed(1.5))
            }
            _ => None,
        }
    }

    fn finish(
        &mut self,
        time: f64,
        position: Option<Pos2>,
        channel_swipe_distance: Option<f32>,
    ) -> Option<Action> {
        let touch = self.touch.take()?;
        if matches!(touch.mode, Mode::Boost) {
            return Some(Action::Speed(1.0));
        }
        let Some(pos) = position else {
            self.tap = None;
            return None;
        };
        let movement = pos - touch.start;
        if matches!(touch.mode, Mode::Pending | Mode::Horizontal)
            && channel_swipe_distance.is_some_and(|distance| movement.x.abs() >= distance)
            && movement.x.abs() > movement.y.abs() * 1.2
        {
            self.tap = None;
            return Some(Action::Channel(if movement.x < 0.0 { 1 } else { -1 }));
        }
        if !matches!(touch.mode, Mode::Pending)
            || movement.length() > DRAG_DISTANCE
            || time - touch.time >= HOLD_DELAY
        {
            self.tap = None;
            return None;
        }
        let second_tap = self.tap.take().is_some_and(|first| {
            first.right == touch.right
                && time - first.time <= TAP_WINDOW
                && pos.distance(first.start) <= 56.0
        });
        let more = self
            .seek
            .is_some_and(|seek| seek.right == touch.right && touch.time <= seek.deadline);
        if second_tap || more {
            return Some(Action::Seek(touch.right));
        }
        self.tap = Some(Touch {
            start: pos,
            time,
            ..touch
        });
        None
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile {
    use super::*;
    use crate::app::App;
    use egui::{pos2, vec2, Align2, Color32, Context, FontId, Id, LayerId, Order};
    use std::time::Duration;

    #[cfg(target_os = "android")]
    use crate::platform::android::jni_bridge::player_brightness;
    #[cfg(target_os = "ios")]
    use crate::platform::ios::bridge::player_brightness;

    #[derive(Clone, Copy)]
    enum Feedback {
        Jump(i32),
        Level { right: bool, value: f32 },
        Speed,
    }

    #[derive(Clone, Default)]
    struct State {
        gesture: Gesture,
        base: f32,
        feedback: Option<(Feedback, f64)>,
    }

    pub(crate) fn cancel(app: &App, ctx: &Context) {
        let Some(item) = &app.current_play else {
            return;
        };
        let id = Id::new(("touch-playback-gestures", &item.progress_key));
        let boosted = ctx.data_mut(|data| {
            let boosted = data
                .get_temp::<State>(id)
                .and_then(|state| state.gesture.touch)
                .is_some_and(|touch| matches!(touch.mode, Mode::Boost));
            data.remove::<State>(id);
            boosted
        });
        if boosted {
            if let Some(player) = &app.player {
                player.mpv.set_speed(1.0);
            }
        }
    }

    pub(crate) fn frame(
        app: &mut App,
        ctx: &Context,
        bounds: Rect,
        live: bool,
        blocked: &[Rect],
        modal: bool,
    ) -> bool {
        let Some(item) = app.current_play.as_ref() else {
            return false;
        };
        let Some(player) = app.player.as_ref() else {
            return false;
        };
        let may_seek = !live
            && player.position.is_finite()
            && player.duration.is_finite()
            && player.duration > 0.0;
        let may_boost = may_seek && !player.paused;
        let duration = player.duration;
        let position = player.position;
        let id = Id::new(("touch-playback-gestures", &item.progress_key));
        let mut state = ctx
            .data(|data| data.get_temp::<State>(id))
            .unwrap_or_default();
        let (time, pos, press, release, down, cancelled) = ctx.input(|input| {
            (
                input.time,
                input.pointer.interact_pos(),
                input.pointer.primary_pressed(),
                input.pointer.primary_released(),
                input.pointer.primary_down(),
                !input.focused
                    || input.events.iter().any(|event| {
                        matches!(
                            event,
                            egui::Event::Touch {
                                phase: egui::TouchPhase::Cancel,
                                ..
                            }
                        )
                    }),
            )
        });
        let action = if cancelled || modal {
            state.gesture.tap = None;
            state.gesture.seek = None;
            state.gesture.finish(time, None, None)
        } else {
            if press {
                if let Some(pos) = pos.filter(|&pos| {
                    bounds.contains(pos) && !blocked.iter().any(|rect| rect.contains(pos))
                }) {
                    state.gesture.begin(pos, time, bounds);
                } else {
                    state.gesture.tap = None;
                    state.gesture.seek = None;
                }
            }
            if release {
                state.gesture.finish(
                    time,
                    pos,
                    live.then(|| (bounds.width() * 0.08).clamp(44.0, 80.0)),
                )
            } else if down {
                pos.and_then(|pos| state.gesture.update(pos, time, bounds.height(), may_boost))
            } else {
                state.gesture.finish(time, None, None)
            }
        };
        if state.gesture.take_single_tap(time, may_seek) {
            app.ui_activity = if app.player_chrome {
                f64::NEG_INFINITY
            } else {
                time
            };
            app.player_reveal = false;
        } else if let Some(tap) = state.gesture.tap.filter(|_| !down) {
            ctx.request_repaint_after(Duration::from_secs_f64(
                (tap.time + TAP_WINDOW - time).max(0.0),
            ));
        }
        if let Some(action) = action {
            let feedback = match action {
                Action::Channel(delta) => {
                    state.feedback = None;
                    app.step_channel(delta);
                    ctx.request_repaint();
                    None
                }
                Action::Seek(right) if may_seek => {
                    state.gesture.queue_seek(right, time, position, duration);
                    state.feedback = None;
                    None
                }
                Action::Seek(_) => None,
                Action::Speed(speed) => {
                    player.mpv.set_speed(speed);
                    if speed == 1.0 {
                        state.feedback = None;
                        None
                    } else {
                        Some(Feedback::Speed)
                    }
                }
                Action::Level {
                    right,
                    delta,
                    started,
                } => {
                    if started {
                        state.base = if right {
                            app.volume as f32 / 100.0
                        } else {
                            player_brightness(-1.0).unwrap_or(0.5)
                        };
                    }
                    let value = (state.base + delta).clamp(0.0, 1.0);
                    if right {
                        let volume = (value * 100.0).round() as i64;
                        if volume != app.volume {
                            app.volume = volume;
                            player.mpv.set_volume(volume);
                        }
                    } else if !matches!(state.feedback, Some((Feedback::Level { value: old, .. }, _)) if (old - value).abs() < 0.003)
                    {
                        player_brightness(value);
                    }
                    Some(Feedback::Level { right, value })
                }
            };
            if let Some(feedback) = feedback {
                let seconds = if matches!(feedback, Feedback::Speed) {
                    2.0
                } else {
                    1.1
                };
                state.feedback = Some((feedback, time + seconds));
            }
        }
        if let Some(touch) = state.gesture.touch {
            if touch.right && matches!(touch.mode, Mode::Pending) && may_boost {
                ctx.request_repaint_after(Duration::from_secs_f64(
                    (touch.time + HOLD_DELAY - time).max(0.0),
                ));
            }
        }
        if !may_seek {
            state.gesture.seek = None;
        }
        if let Some(seek) = state.gesture.take_ready_seek(time) {
            let target = seek.destination(duration);
            if target != seek.origin {
                if let Some(player) = &app.player {
                    player.mpv.seek_absolute(target);
                }
            }
            state.feedback = Some((Feedback::Jump(seek.amount(duration)), time + 0.25));
        }
        if let Some(seek) = state.gesture.seek {
            draw(app, ctx, bounds, Feedback::Jump(seek.amount(duration)));
            if time < seek.deadline {
                ctx.request_repaint_after(Duration::from_secs_f64(seek.deadline - time));
            }
        }
        if let Some((feedback, expiry)) = state.feedback {
            if time < expiry {
                draw(app, ctx, bounds, feedback);
                ctx.request_repaint_after(Duration::from_secs_f64(expiry - time));
            } else {
                state.feedback = None;
            }
        }
        let boosting = state
            .gesture
            .touch
            .is_some_and(|touch| matches!(touch.mode, Mode::Boost));
        ctx.data_mut(|data| data.insert_temp(id, state));
        boosting
    }

    fn draw(app: &App, ctx: &Context, bounds: Rect, feedback: Feedback) {
        let language = app.settings.language;
        let (text, right, level) = match feedback {
            Feedback::Jump(seconds) => (format!("{seconds:+} s"), seconds > 0, None),
            Feedback::Speed => (language.text("1,5×", "1.5×").into(), true, None),
            Feedback::Level { right, value } => {
                let label = if right {
                    language.text("Lautstärke", "Volume")
                } else {
                    language.text("Helligkeit", "Brightness")
                };
                (
                    format!("{label} {:.0} %", value * 100.0),
                    right,
                    Some(value),
                )
            }
        };
        let center = pos2(
            bounds.left() + bounds.width() * if right { 0.75 } else { 0.25 },
            bounds.center().y,
        );
        let painter = ctx.layer_painter(LayerId::new(
            Order::Foreground,
            Id::new("touch-playback-feedback"),
        ));
        let background = Color32::from_black_alpha(218);
        let font = FontId::proportional(17.0);
        let Some(value) = level else {
            let label = painter.layout_no_wrap(text, font, Color32::WHITE);
            let radius = label.mesh_bounds.size().length() * 0.5 + 11.0;
            painter.circle_filled(center, radius.max(28.0), background);
            let position = center - label.mesh_bounds.center().to_vec2();
            painter.galley(position, label, Color32::WHITE);
            return;
        };
        let card = Rect::from_center_size(center, vec2((bounds.width() * 0.42).min(190.0), 70.0));
        painter.rect_filled(card, 13.0, background);
        painter.text(
            center - vec2(0.0, 11.0),
            Align2::CENTER_CENTER,
            text,
            font,
            Color32::WHITE,
        );
        let track = Rect::from_min_size(
            card.left_bottom() + vec2(16.0, -23.0),
            vec2(card.width() - 32.0, 7.0),
        );
        painter.rect_filled(track, 4.0, Color32::from_white_alpha(85));
        painter.rect_filled(
            Rect::from_min_size(track.min, vec2(track.width() * value, track.height())),
            4.0,
            Color32::from_rgb(170, 218, 255),
        );
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub(crate) use mobile::cancel;
#[cfg(any(target_os = "android", target_os = "ios"))]
pub(super) use mobile::frame;

#[cfg(test)]
mod tests {
    use super::*;
    use egui::pos2;

    #[test]
    fn single_taps_toggle_without_interrupting_double_tap_seeks() {
        let bounds = Rect::from_min_max(Pos2::ZERO, pos2(640.0, 360.0));
        let right = pos2(480.0, 150.0);
        let mut gesture = Gesture::default();
        gesture.begin(right, 0.0, bounds);
        assert_eq!(gesture.finish(0.05, Some(right), None), None);
        assert!(!gesture.take_single_tap(0.1, true));
        gesture.begin(right, 0.15, bounds);
        assert_eq!(
            gesture.finish(0.2, Some(right), None),
            Some(Action::Seek(true))
        );
        assert!(!gesture.take_single_tap(1.0, true));
        gesture.begin(right, 2.0, bounds);
        assert_eq!(gesture.finish(2.05, Some(right), None), None);
        assert!(gesture.take_single_tap(2.5, true));
        assert!(!gesture.take_single_tap(2.6, true));
        gesture.begin(right, 3.0, bounds);
        assert_eq!(gesture.finish(3.05, Some(right), None), None);
        assert!(gesture.take_single_tap(3.05, false));
    }

    #[test]
    fn taps_require_the_same_side_and_holding_restores_normal_speed() {
        let bounds = Rect::from_min_max(Pos2::ZERO, pos2(640.0, 360.0));
        let left = pos2(150.0, 140.0);
        let right = pos2(490.0, 140.0);
        let mut gesture = Gesture::default();
        gesture.begin(left, 0.0, bounds);
        assert_eq!(gesture.finish(0.05, Some(left), None), None);
        gesture.begin(right, 0.1, bounds);
        assert_eq!(gesture.finish(0.15, Some(right), None), None);
        gesture.begin(right, 0.2, bounds);
        assert_eq!(
            gesture.finish(0.25, Some(right), None),
            Some(Action::Seek(true))
        );
        gesture.begin(right, 1.0, bounds);
        assert_eq!(
            gesture.update(right, 1.5, bounds.height(), true),
            Some(Action::Speed(1.5))
        );
        assert_eq!(gesture.update(right, 4.0, bounds.height(), true), None);
        assert_eq!(gesture.finish(4.1, None, None), Some(Action::Speed(1.0)));
    }

    #[test]
    fn vertical_swipes_lock_the_initial_side_and_do_not_turn_into_holds_or_taps() {
        let bounds = Rect::from_min_max(Pos2::ZERO, pos2(640.0, 360.0));
        let start = pos2(321.0, 170.0);
        let end = pos2(312.0, 130.0);
        let mut gesture = Gesture::default();
        gesture.begin(start, 1.0, bounds);
        assert!(matches!(gesture.update(end, 1.2, bounds.height(), true),
            Some(Action::Level {right: true, delta, started: true}) if delta > 0.0));
        assert!(matches!(
            gesture.update(end, 1.8, bounds.height(), true),
            Some(Action::Level {
                right: true,
                started: false,
                ..
            })
        ));
        // Even if the thumb ends far sideways, the initial gesture stays vertical.
        assert_eq!(
            gesture.finish(1.9, Some(pos2(190.0, 160.0)), Some(50.0)),
            None
        );
    }

    #[test]
    fn a_seek_burst_counts_additional_taps_and_commits_only_once() {
        let bounds = Rect::from_min_max(Pos2::ZERO, pos2(640.0, 360.0));
        let right = pos2(480.0, 150.0);
        let mut gesture = Gesture::default();
        gesture.begin(right, 0.0, bounds);
        assert_eq!(gesture.finish(0.06, Some(right), None), None);

        for (tap, expected) in [(0.18, 10), (0.32, 20), (0.55, 30)] {
            gesture.begin(right, tap, bounds);
            assert_eq!(
                gesture.finish(tap + 0.05, Some(right), None),
                Some(Action::Seek(true))
            );
            gesture.queue_seek(true, tap + 0.05, 140.0 + tap, 600.0);
            assert_eq!(gesture.seek.unwrap().amount(600.0), expected);
            assert!(gesture.take_ready_seek(tap + 0.20).is_none());
            assert!(!gesture.take_single_tap(tap + 0.20, true));
        }
        let seek = gesture.take_ready_seek(1.09).unwrap();
        assert!((seek.destination(600.0) - 170.18).abs() < 0.001);
        assert!(gesture.take_ready_seek(2.0).is_none());
    }

    #[test]
    fn the_skip_feedback_accounts_for_the_start_and_end_of_the_video() {
        let mut gesture = Gesture::default();
        gesture.queue_seek(false, 0.0, 3.0, 80.0);
        assert_eq!(gesture.take_ready_seek(1.0).unwrap().amount(80.0), -3);
        gesture.queue_seek(true, 2.0, 76.0, 80.0);
        assert_eq!(gesture.take_ready_seek(3.0).unwrap().amount(80.0), 4);
    }

    #[test]
    fn only_a_completed_horizontal_live_swipe_steps_one_channel() {
        let bounds = Rect::from_min_max(Pos2::ZERO, pos2(640.0, 360.0));
        let start = pos2(320.0, 160.0);
        let left = pos2(220.0, 165.0);
        let right = pos2(415.0, 170.0);
        let distance = Some(50.0);
        let mut gesture = Gesture::default();

        gesture.begin(start, 0.0, bounds);
        assert_eq!(gesture.update(left, 0.1, bounds.height(), false), None);
        assert_eq!(
            gesture.finish(0.2, Some(left), distance),
            Some(Action::Channel(1))
        );
        assert_eq!(gesture.finish(0.21, Some(left), distance), None);
        assert!(!gesture.take_single_tap(0.6, false));

        // A fast swipe may deliver movement and release in the same UI frame.
        gesture.begin(start, 1.0, bounds);
        assert_eq!(
            gesture.finish(1.1, Some(right), distance),
            Some(Action::Channel(-1))
        );

        for (end, threshold) in [
            (Some(left), None),                   // movie or episode
            (Some(pos2(289.0, 159.0)), distance), // short drag
            (Some(pos2(245.0, 230.0)), distance), // diagonal
            (None, distance),                     // lost focus or system-cancelled
        ] {
            gesture.begin(start, 2.0, bounds);
            assert_eq!(gesture.finish(2.1, end, threshold), None);
            assert!(!gesture.take_single_tap(2.6, false));
        }
    }
}
