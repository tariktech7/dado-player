#[cfg(any(windows, target_os = "linux", target_os = "android"))]
use crate::types::DesktopAspect;
use crate::types::Settings;
use egui::{Rect, Ui};

pub(crate) struct TilePlayer {
    #[cfg(any(windows, target_os = "linux"))]
    playback: crate::playback::Playback,
    #[cfg(any(windows, target_os = "linux"))]
    surface: super::VideoSurface,
    #[cfg(any(windows, target_os = "linux"))]
    output: std::cell::Cell<Option<[i32; 4]>>,
    #[cfg(target_os = "android")]
    playback: super::vlc::Vlc,
    #[cfg(target_os = "ios")]
    slot: i32,
}

#[cfg(target_os = "ios")]
extern "C" {
    fn dado_host_multiview_load(slot: i32, url: *const std::ffi::c_char) -> i32;
    fn dado_host_multiview_position(slot: i32, x: f64, y: f64, width: f64, height: f64);
    fn dado_host_multiview_volume(slot: i32, volume: i32);
    fn dado_host_multiview_failed(slot: i32) -> i32;
    fn dado_host_multiview_ready(slot: i32) -> i32;
    fn dado_host_multiview_time(slot: i32) -> f64;
    fn dado_host_multiview_close(slot: i32);
    fn dado_host_multiview_camera_side() -> i32;
}

/// Only iPhones with symmetric horizontal insets need the physical camera side.
pub(crate) fn camera_side() -> std::cmp::Ordering {
    #[cfg(target_os = "ios")]
    return unsafe { dado_host_multiview_camera_side() }.cmp(&0);
    #[cfg(not(target_os = "ios"))]
    return std::cmp::Ordering::Equal;
}

impl TilePlayer {
    pub(crate) fn open(
        _slot: usize,
        _window: isize,
        item: &crate::types::PlayItem,
        _settings: &Settings,
    ) -> Result<Self, String> {
        #[cfg(windows)]
        {
            let surface = super::VideoSurface::create(_window as *mut std::ffi::c_void)
                .ok_or("Das Videofenster konnte nicht geöffnet werden.")?;
            let playback = open_windows_tile(surface.native_handle(), _settings)?;
            playback.set_volume(0);
            playback.set_desktop_aspect(DesktopAspect::Fit);
            playback.disable_sub();
            playback.load_at(&item.url, 0.0);
            Ok(Self {
                playback,
                surface,
                output: std::cell::Cell::new(None),
            })
        }
        #[cfg(target_os = "linux")]
        {
            let surface = super::VideoSurface::create(_window as *mut std::ffi::c_void)
                .ok_or("Das Videofenster konnte nicht geöffnet werden.")?;
            let playback = crate::playback::Playback::new(surface.native_handle(), _settings)?;
            playback.set_volume(0);
            playback.set_desktop_aspect(DesktopAspect::Fit);
            playback.disable_sub();
            playback.load_at(&item.url, 0.0);
            Ok(Self {
                playback,
                surface,
                output: std::cell::Cell::new(None),
            })
        }
        #[cfg(target_os = "android")]
        {
            let playback = super::vlc::Vlc::new_multiview(_settings)?;
            playback.set_volume(0);
            playback.set_desktop_aspect(DesktopAspect::Fit);
            playback.disable_sub();
            playback.load_live(&item.url);
            Ok(Self { playback })
        }
        #[cfg(target_os = "ios")]
        {
            let slot = _slot as i32;
            let url =
                std::ffi::CString::new(item.url.as_bytes()).map_err(|error| error.to_string())?;
            if unsafe { dado_host_multiview_load(slot, url.as_ptr()) } == 0 {
                return Err("Der Stream konnte nicht geöffnet werden.".into());
            }
            Ok(Self { slot })
        }
    }

    pub(crate) fn failed(&self) -> bool {
        #[cfg(any(windows, target_os = "android"))]
        return self.playback.error() || self.playback.ended();
        #[cfg(target_os = "linux")]
        return self.playback.eof();
        #[cfg(target_os = "ios")]
        return unsafe { dado_host_multiview_failed(self.slot) != 0 };
    }

    pub(crate) fn ready(&self) -> bool {
        #[cfg(any(windows, target_os = "linux", target_os = "android"))]
        return self.playback.width() > 0 || self.playback.position() > 0.0;
        #[cfg(target_os = "ios")]
        return unsafe { dado_host_multiview_ready(self.slot) != 0 };
    }

    pub(crate) fn time(&self) -> f64 {
        #[cfg(any(windows, target_os = "linux", target_os = "android"))]
        return self.playback.position();
        #[cfg(target_os = "ios")]
        return unsafe { dado_host_multiview_time(self.slot) };
    }

    pub(crate) fn volume(&self, value: i64) {
        #[cfg(any(windows, target_os = "linux", target_os = "android"))]
        self.playback.set_volume(value);
        #[cfg(target_os = "ios")]
        unsafe {
            dado_host_multiview_volume(self.slot, value.clamp(0, 100) as i32);
        }
    }

    pub(crate) fn draw(&self, _ui: &Ui, rect: Option<Rect>) {
        #[cfg(any(windows, target_os = "linux"))]
        {
            #[cfg(all(windows, feature = "windows-store"))]
            if let crate::playback::Playback::Vlc(player) = &self.playback {
                player.set_tile_repaint_context(_ui.ctx());
            }
            let frame = rect.map(|rect| {
                let pixels = _ui.ctx().pixels_per_point();
                [rect.left(), rect.top(), rect.width(), rect.height()]
                    .map(|value| (value * pixels).round() as i32)
            });
            if self.output.replace(frame) != frame {
                if let Some([x, y, width, height]) = frame {
                    self.surface.position(x, y, width, height);
                    #[cfg(windows)]
                    self.playback
                        .set_video_size(width.max(0) as u32, height.max(0) as u32);
                } else {
                    self.surface.hide();
                }
            }
        }
        #[cfg(target_os = "android")]
        if let Some(rect) = rect {
            self.playback.paint(_ui, rect);
        }
        #[cfg(target_os = "ios")]
        {
            let rect = rect.unwrap_or(Rect::ZERO);
            unsafe {
                dado_host_multiview_position(
                    self.slot,
                    rect.left() as f64,
                    rect.top() as f64,
                    rect.width() as f64,
                    rect.height() as f64,
                );
            }
        }
    }

    #[cfg(all(windows, feature = "windows-store"))]
    pub(crate) fn is_vlc(&self) -> bool {
        self.playback.is_vlc()
    }

    #[cfg(windows)]
    pub(crate) fn surface_handle(&self) -> isize {
        self.surface.native_handle()
    }
}

#[cfg(windows)]
fn open_windows_tile(
    window: isize,
    settings: &Settings,
) -> Result<crate::playback::Playback, String> {
    #[cfg(feature = "windows-store")]
    {
        if settings.effective_player_backend() == crate::types::PlayerBackend::Mpv {
            if let Ok(mpv) = crate::mpv::Mpv::new(window, settings) {
                return Ok(crate::playback::Playback::Mpv(mpv));
            }
        }
        let vlc_settings = Settings {
            subtitles_enabled: false,
            ..settings.clone()
        };
        super::vlc::Vlc::new_store_tile(window, &vlc_settings)
            .map(|vlc| crate::playback::Playback::Vlc(Box::new(vlc)))
    }
    #[cfg(not(feature = "windows-store"))]
    crate::playback::Playback::new(window, settings)
}

impl Drop for TilePlayer {
    fn drop(&mut self) {
        #[cfg(any(windows, target_os = "linux"))]
        self.playback.stop();
        #[cfg(target_os = "ios")]
        unsafe {
            dado_host_multiview_close(self.slot);
        }
    }
}
