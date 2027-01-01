//
//  DadoBridge.h
//  Dado Player — C ABI between the Swift/UIKit host and the Rust core.
//
//  This header is the SINGLE SOURCE OF TRUTH for the boundary. It is included
//  by the Swift host (via the module map) and mirrored by
//  `src/platform/ios/bridge.rs` (Rust `extern "C"` declarations). If you change
//  a signature here, change it there in the same commit — a mismatch is not a
//  compile error on either side, it is a crash at runtime.
//
//  Naming convention encodes the direction of the call:
//
//    dado_app_*   implemented in RUST,  called from SWIFT
//    dado_host_*  implemented in SWIFT, called from RUST
//
//  All strings are NUL-terminated UTF-8. The callee must copy anything it
//  needs; no pointer passed across this boundary stays valid after the call
//  returns. Geometry is in UIKit POINTS (not pixels); Rust converts with the
//  reported `scale`.
//

#ifndef DADO_BRIDGE_H
#define DADO_BRIDGE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// ---------------------------------------------------------------------------
// Rust API — implemented in Rust, called by Swift
// ---------------------------------------------------------------------------

/// Boots the Rust application. Calls into eframe/winit, which takes over the
/// main thread and runs the UIKit application loop. This function does not
/// return under normal operation.
///
/// Must be called exactly once, from the Swift `main.swift` entry point, after
/// `dado_app_set_storage_dir` has been called. Calling it from a SwiftUI
/// `@main` App would mean two owners of `UIApplicationMain`; don't.
void dado_app_start(void);

/// Absolute path of the writable per-app directory (Application Support).
/// Must be called before `dado_app_start`. Rust points `directories` at it so
/// `profiles.json` / `settings.json` land inside the app sandbox.
void dado_app_set_storage_dir(const char *utf8_path);

/// Pushes the current environment. Called by the host on every layout pass and
/// on appearance changes; cheap and idempotent.
///
/// @param top/bottom/left/right  Safe-area insets in points.
/// @param ime                    Keyboard overlap in points (already included
///                               in `bottom`).
/// @param dark                   1 = dark appearance, 0 = light.
/// @param scale                  UIScreen scale factor (points -> pixels).
/// @param width/height           Root view bounds in points. Rust uses these for
///                               aspect-ratio math; the video rect itself is
///                               pushed back with `dado_host_video_frame`.
void dado_app_set_env(double top,
                      double bottom,
                      double left,
                      double right,
                      double ime,
                      int32_t dark,
                      double scale,
                      double width,
                      double height);

// ---------------------------------------------------------------------------
// Swift host API — implemented in Swift, called by Rust
// ---------------------------------------------------------------------------

/// Creates the AVPlayerLayer-backed view and adds it to the root view, behind
/// any UI overlay. Idempotent.
void dado_host_attach(void);
/// UTF-8 playback options JSON, copied synchronously by the host. Never logged.
void dado_host_options(const char *json);
void dado_host_aspect(int32_t mode);
void dado_host_native_player(int32_t enabled);
int32_t dado_host_tracks(char *buffer, int32_t capacity);
int64_t dado_host_current_track(int32_t kind);
void dado_host_select_track(int32_t kind, int64_t id);

/// Places the native video view. Coordinates are in points, relative to the
/// host's root view. Called every frame while the player is visible; the host
/// is expected to ignore no-op changes (comparing against the current frame).
void dado_host_video_frame(double x, double y, double w, double h);

/// Shows (1) or hides (0) the native video view.
void dado_host_video_visible(int32_t visible);
void dado_host_fullscreen_video(int32_t visible);

/// Replaces the current item. `url` may be an HLS playlist, a progressive file
/// or a provider stream URL. Credentials embedded in the URL must never be
/// logged by the host.
// target: 0 = on demand, 1 = inline live preview, 2 = full-screen live.
void dado_host_load(const char *url, int32_t target);
int32_t dado_host_is_loading(void);

/// Decode one RGBX preview frame on a worker thread into caller-owned storage.
int32_t dado_host_episode_frame(const char *source, void *bytes, int32_t width, int32_t height,
                                const double *moments, int32_t count);

/// Stops playback and releases the current item.
void dado_host_stop(void);

/// 1 = pause, 0 = play.
void dado_host_pause(int32_t paused);

/// Absolute seek in seconds. Negative values are clamped to 0.
void dado_host_seek(double secs);

/// 0..100, matching mpv's volume scale.
void dado_host_volume(int32_t vol);
float dado_host_brightness(float requested);
void dado_host_speed(float speed);

double  dado_host_position(void);
double  dado_host_duration(void);
/// Seconds of forward buffer, mirroring mpv's `demuxer-cache-time`.
double  dado_host_cache_time(void);
int32_t dado_host_paused(void);
int32_t dado_host_eof(void);

/// Decoded video dimensions, 0 when unknown.
int64_t dado_host_width(void);
int64_t dado_host_height(void);
double  dado_host_fps(void);
void dado_app_player_closed(void);
// Writes UTF-8 JSON without a terminator. Returns the required byte count.
size_t dado_app_playback_error(int32_t code, uint8_t *output, size_t capacity);
void dado_app_cancel_player_gesture(void);
void dado_app_step_live_channel(int32_t delta);
void dado_app_edit_finished(uint64_t id, int32_t next);
void dado_app_edited(uint64_t id, const char *value);
void dado_app_sync_scan(const char *value);
void dado_host_scan_sync_qr(void);
/// Plays a YouTube trailer on top of the app. `id` is the 11 character video ID.
void dado_host_open_trailer(const char *id);
/// The trailer did not start; Rust then offers a code for another device.
void dado_app_trailer_failed(void);
void dado_host_edit(uint64_t id, const char *title, const char *value, int32_t kind, double x, double y, double w, double h, int32_t mode, int32_t dark);
int32_t dado_host_error_code(void);
void dado_host_mobile_update(int32_t install);
void dado_host_copy_device_address(const char *address);
void dado_host_motion_active(int32_t active);
int32_t dado_host_store_enabled(void);
void dado_host_store_action(int32_t action);
void dado_app_store_state(int32_t status, int64_t until, const char *price, int32_t message);
int32_t dado_host_multiview_load(int32_t slot, const char *url);
void dado_host_multiview_position(int32_t slot, double x, double y, double width, double height);
void dado_host_multiview_volume(int32_t slot, int32_t volume);
int32_t dado_host_multiview_failed(int32_t slot);
int32_t dado_host_multiview_ready(int32_t slot);
double dado_host_multiview_time(int32_t slot);
void dado_host_multiview_close(int32_t slot);
int32_t dado_host_multiview_camera_side(void);

#ifdef __cplusplus
}
#endif

#endif /* DADO_BRIDGE_H */
