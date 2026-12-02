import Foundation

enum PlaybackEngine: String { case auto, apple, vlc }

enum PlaybackTarget: Int32 {
    case onDemand = 0
    case preview = 1
    case live = 2

    var selectionDelay: TimeInterval {
        self == .onDemand ? 0 : 0.12
    }

    func startupLimit(_ configured: Double) -> TimeInterval {
        let limit = min(120, max(5, configured))
        return self == .preview ? min(8, limit) : limit
    }

    func bufferDuration(_ configured: Double) -> TimeInterval {
        let duration = min(600, max(5, configured))
        // A preview must start before its short deadline, even when the
        // configured playback buffer is much longer.
        return self == .preview ? 3 : duration
    }

    func vlcBufferDuration(_ configured: Double) -> TimeInterval {
        // A VLC network buffer delays presentation as well as read-ahead.
        // A short delay keeps the demux and audio clocks close during boosts.
        self == .onDemand ? 1 : bufferDuration(configured)
    }
}

enum PlaybackPolicy {
    static func initial(url: URL, preference: String, nativeControls: Bool) -> PlaybackEngine {
        if nativeControls { return .apple }
        switch PlaybackEngine(rawValue: preference) ?? .auto {
        case .apple: return .apple
        case .vlc: return .vlc
        case .auto: return url.pathExtension.lowercased() == "m3u8" ? .apple : .vlc
        }
    }

    static func canFallback(preference: String, nativeControls: Bool, triedVLC: Bool) -> Bool {
        !nativeControls && !triedVLC && (PlaybackEngine(rawValue: preference) ?? .auto) == .auto
    }
}
