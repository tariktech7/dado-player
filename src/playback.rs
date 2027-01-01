use crate::mpv::Mpv;
use std::time::{Duration, Instant};

/// Detect a frozen playback clock only after the stream has started.
#[derive(Default)]
pub(crate) struct LiveStall {
    last: Option<(f64, Instant)>,
    observed_at: Option<Instant>,
    pub(crate) failed: bool,
}

impl LiveStall {
    pub(crate) fn should_retry(
        &mut self,
        position: f64,
        now: Instant,
        retries: &mut u8,
        last_retry: &mut Option<Instant>,
    ) -> bool {
        if position.is_finite() && self.last.is_some_and(|(previous, _)| position > previous) {
            self.failed = false;
            if last_retry.is_some_and(|last| now.duration_since(last) >= Duration::from_secs(30)) {
                *retries = 0;
                *last_retry = None;
            }
        }
        if !self.stalled(position, now) {
            return false;
        }
        // A frozen clock must never replenish its own retry budget.
        *last_retry = Some(now);
        if *retries >= 2 {
            self.failed = true;
            return false;
        }
        self.reset();
        *retries += 1;
        true
    }

    pub(crate) fn stalled(&mut self, position: f64, now: Instant) -> bool {
        let resumed = self
            .observed_at
            .replace(now)
            .is_none_or(|last| now.duration_since(last) > Duration::from_secs(1));
        if !position.is_finite() || position <= 0.0 {
            return false;
        }
        match self.last {
            Some((previous, advanced)) if !resumed && previous == position => {
                now.duration_since(advanced)
                    >= Duration::from_millis(crate::release_info::LIVE_STALL_MS)
            }
            _ => {
                self.last = Some((position, now));
                false
            }
        }
    }

    pub(crate) fn reset(&mut self) {
        *self = Self::default();
    }
}

#[cfg(not(any(target_os = "android", target_os = "windows")))]
pub(crate) type Playback = Mpv;

#[cfg(any(target_os = "android", target_os = "windows"))]
pub(crate) use embedded::Playback;

#[cfg(any(target_os = "android", target_os = "windows"))]
mod embedded {
    use super::Mpv;
    use crate::{
        platform::vlc::Vlc,
        types::{DesktopAspect, PlayerBackend, Settings},
    };

    pub(crate) enum Playback {
        Mpv(Mpv),
        Vlc(Box<Vlc>),
    }

    macro_rules! delegate {
        ($($name:ident($($arg:ident: $ty:ty),*) $(-> $ret:ty)?;)+) => {
            $(pub(crate) fn $name(&self $(,$arg: $ty)*) $(-> $ret)? {
                match self {
                    Self::Mpv(player) => player.$name($($arg),*),
                    Self::Vlc(player) => player.$name($($arg),*),
                }
            })+
        };
    }

    impl Playback {
        pub(crate) fn new(window: isize, settings: &Settings) -> Result<Self, String> {
            match settings.effective_player_backend() {
                PlayerBackend::Vlc => {
                    Vlc::new(window, settings).map(|vlc| Self::Vlc(Box::new(vlc)))
                }
                _ => Mpv::new(window, settings).map(Self::Mpv),
            }
        }

        pub(crate) fn is_vlc(&self) -> bool {
            matches!(self, Self::Vlc(_))
        }

        #[cfg(windows)]
        pub(crate) fn can_save_progress(&self) -> bool {
            match self {
                Self::Mpv(_) => true,
                #[cfg(feature = "windows-store")]
                Self::Vlc(player) => player.can_save_progress(),
                #[cfg(not(feature = "windows-store"))]
                Self::Vlc(_) => true,
            }
        }

        pub(crate) fn error(&self) -> bool {
            matches!(self, Self::Vlc(player) if player.error())
        }

        // With keep-open=no mpv can already be idle by the next UI poll.
        // Only check this after the trailer has actually started.
        pub(crate) fn trailer_ended(&self) -> bool {
            self.ended() || matches!(self, Self::Mpv(p) if p.idle())
        }

        pub(crate) fn ended(&self) -> bool {
            match self {
                Self::Mpv(player) => player.eof(),
                Self::Vlc(player) => player.ended(),
            }
        }

        #[cfg(windows)]
        pub(crate) fn set_video_size(&self, width: u32, height: u32) {
            if let Self::Vlc(player) = self {
                player.set_video_size(width, height);
            }
        }

        #[cfg(target_os = "android")]
        pub(crate) fn paint(&self, ui: &egui::Ui, rect: egui::Rect) {
            match self {
                Self::Mpv(_) => {
                    ui.painter()
                        .add(crate::platform::android::render::shape(rect));
                }
                Self::Vlc(player) => player.paint(ui, rect),
            }
        }

        pub(crate) fn load_at(&self, url: &str, seconds: f64) {
            match self {
                #[cfg(target_os = "android")]
                Self::Mpv(_) => crate::platform::android::render::request_load(url, seconds),
                #[cfg(windows)]
                Self::Mpv(player) => player.load_at(url, seconds),
                Self::Vlc(player) => player.load_at(url, seconds),
            }
        }

        #[cfg(target_os = "android")]
        pub(crate) fn load_live(&self, url: &str) {
            match self {
                Self::Mpv(_) => crate::platform::android::render::request_load(url, 0.0),
                Self::Vlc(player) => player.load_live(url),
            }
        }

        #[cfg(target_os = "android")]
        pub(crate) fn load_after_render_ready(&self, url: &str, seconds: f64) {
            if let Self::Mpv(player) = self {
                player.load_at(url, seconds);
            }
        }

        #[cfg(target_os = "android")]
        delegate! { set_speed(speed: f32); }

        delegate! {
            configure(settings: &Settings);
            stop();
            disable_video();
            enable_video();
            set_desktop_aspect(aspect: DesktopAspect);
            set_pause(paused: bool);
            toggle_pause();
            seek_absolute(seconds: f64);
            seek_relative(seconds: f64);
            set_volume(volume: i64);
            position() -> f64;
            duration() -> f64;
            cache_time() -> f64;
            paused() -> bool;
            fps() -> f64;
            width() -> i64;
            height() -> i64;
            video_codec() -> String;
            audio_codec() -> String;
            container() -> String;
            current_audio() -> i64;
            current_sub() -> i64;
            track_list_json() -> Option<String>;
            set_audio_track(id: i64);
            set_sub_track(id: i64);
            disable_sub();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frozen_live_clock_gets_two_retries_until_playback_recovers() {
        let start = Instant::now();
        let mut clock = LiveStall::default();
        let (mut retries, mut last) = (0, None);
        let mut step = |tick, pos| {
            clock.should_retry(
                pos,
                start + Duration::from_millis(tick * 250u64),
                &mut retries,
                &mut last,
            )
        };
        assert_eq!((0u64..380).filter(|&t| step(t, 10.0)).count(), 2);
        assert!(!(380..520).any(|t| step(t, t as f64 / 4.0)));
        assert_eq!((520..600).filter(|&t| step(t, 130.0)).count(), 2);
        assert!(clock.failed);
        assert!(!clock.should_retry(
            131.0,
            start + Duration::from_secs(150),
            &mut retries,
            &mut last
        ));
        assert!(!clock.failed);
    }
}
