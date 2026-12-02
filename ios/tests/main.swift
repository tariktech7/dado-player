import Foundation

let fixtures: [(String, PlaybackEngine)] = [
    ("https://provider.invalid/live/u/p/1.m3u8?token=opaque", .apple),
    ("https://provider.invalid/live/u/p/1.M3U8", .apple),
    ("https://provider.invalid/movie/u/p/1.mkv", .vlc),
    ("https://provider.invalid/series/u/p/1.avi", .vlc),
    ("https://provider.invalid/movie/u/p/1.mp4", .vlc),
    ("https://provider.invalid/live/u/p/1.ts", .vlc),
    ("https://provider.invalid/opaque", .vlc),
]
for (value, expected) in fixtures {
    let url = URL(string: value)!
    precondition(PlaybackPolicy.initial(url: url, preference: "auto", nativeControls: false) == expected)
    precondition(PlaybackPolicy.initial(url: url, preference: "vlc", nativeControls: false) == .vlc)
    precondition(PlaybackPolicy.initial(url: url, preference: "auto", nativeControls: true) == .apple)
    precondition(PlaybackPolicy.initial(url: url, preference: "apple", nativeControls: false) == .apple)
}
precondition(PlaybackPolicy.canFallback(preference: "auto", nativeControls: false, triedVLC: false))
precondition(!PlaybackPolicy.canFallback(preference: "auto", nativeControls: false, triedVLC: true))
precondition(!PlaybackPolicy.canFallback(preference: "auto", nativeControls: true, triedVLC: false))
precondition(!PlaybackPolicy.canFallback(preference: "apple", nativeControls: false, triedVLC: false))
precondition(PlaybackTarget.preview.selectionDelay > 0)
precondition(PlaybackTarget.live.selectionDelay == PlaybackTarget.preview.selectionDelay)
precondition(PlaybackTarget.onDemand.selectionDelay == 0)
precondition(PlaybackTarget.preview.startupLimit(20) == 8)
precondition(PlaybackTarget.preview.bufferDuration(45) < PlaybackTarget.preview.startupLimit(5))
precondition(PlaybackTarget.live.startupLimit(20) == 20)
precondition(PlaybackTarget.onDemand.bufferDuration(45) == 45)
precondition(PlaybackTarget.onDemand.vlcBufferDuration(45) == 1)
precondition(PlaybackTarget.preview.vlcBufferDuration(45) == 3)
print("Playback policy: HLS/files/opaque URLs, expert choices and bounded fallback passed")
