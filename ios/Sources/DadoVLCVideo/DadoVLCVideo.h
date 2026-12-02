#pragma once
#import <MobileVLCKit/VLCMediaPlayer.h>

// MobileVLCKit 3.7 exposes the LibVLC handle through this category. The
// vmem callbacks use the stable LibVLC 3 API; no UIKit internals are involved.
@interface VLCMediaPlayer (DadoLibVLCBridge)
@property (readonly) void *libVLCMediaPlayer;
@end

typedef struct libvlc_media_player_t libvlc_media_player_t;
typedef unsigned (*DadoVideoSetup)(void **, char *, unsigned *, unsigned *, unsigned *, unsigned *);
typedef void (*DadoVideoCleanup)(void *);
typedef void *(*DadoVideoLock)(void *, void **);
typedef void (*DadoVideoUnlock)(void *, void *, void *const *);

void libvlc_video_set_callbacks(libvlc_media_player_t *, DadoVideoLock, DadoVideoUnlock,
                               void (*display)(void *, void *), void *);
void libvlc_video_set_format_callbacks(libvlc_media_player_t *, DadoVideoSetup, DadoVideoCleanup);

static inline void dado_bind_vlc_video(VLCMediaPlayer *player, void *owner,
    DadoVideoSetup setup, DadoVideoCleanup cleanup, DadoVideoLock lock, DadoVideoUnlock unlock)
{
    libvlc_media_player_t *raw = player.libVLCMediaPlayer;
    libvlc_video_set_callbacks(raw, lock, unlock, NULL, owner);
    libvlc_video_set_format_callbacks(raw, setup, cleanup);
}
