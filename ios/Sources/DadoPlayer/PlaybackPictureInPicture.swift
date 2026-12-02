import AVKit
import UIKit

final class PlaybackPictureInPicture: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    private weak var video: VideoView?
    private var controller: AVPictureInPictureController?
    private weak var layer: CALayer?
    private var starting = false
    private var isLive = false

    init(video: VideoView) { self.video = video }

    var activeOrStarting: Bool { starting || controller?.isPictureInPictureActive == true }

    func update(apple: AVPlayerLayer?, decoded: AVSampleBufferDisplayLayer?, live: Bool) {
        guard AVPictureInPictureController.isPictureInPictureSupported() else { return }
        let next = (decoded as CALayer?) ?? apple
        if layer !== next {
            end()
            layer = next
            if let decoded {
                let source = AVPictureInPictureController.ContentSource(
                    sampleBufferDisplayLayer: decoded, playbackDelegate: self)
                controller = AVPictureInPictureController(contentSource: source)
            } else if let apple {
                controller = AVPictureInPictureController(playerLayer: apple)
            }
            controller?.delegate = self
            controller?.canStartPictureInPictureAutomaticallyFromInline = true
        }
        isLive = live
        controller?.requiresLinearPlayback = live
    }

    func end() {
        if controller?.isPictureInPictureActive == true { controller?.stopPictureInPicture() }
        controller?.canStartPictureInPictureAutomaticallyFromInline = false
        controller = nil
        layer = nil
        starting = false
    }

    func invalidatePlaybackState() { controller?.invalidatePlaybackState() }

    func pictureInPictureControllerWillStartPictureInPicture(_ pic: AVPictureInPictureController) {
        if controller === pic { starting = true }
    }

    func pictureInPictureControllerDidStartPictureInPicture(_ pic: AVPictureInPictureController) {
        if controller === pic { starting = false }
    }

    func pictureInPictureController(_ pic: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
        guard controller === pic else { return }
        starting = false
        video?.pauseIfBackgrounded()
    }

    func pictureInPictureControllerDidStopPictureInPicture(_ pic: AVPictureInPictureController) {
        guard controller === pic else { return }
        starting = false
        video?.pauseIfBackgrounded()
    }

    func pictureInPictureController(_ pic: AVPictureInPictureController,
            restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completion: @escaping (Bool) -> Void) {
        // The Rust player remains the current screen during the system session.
        completion(video?.fullscreenVideo == true)
    }

    func pictureInPictureController(_ pic: AVPictureInPictureController, setPlaying playing: Bool) {
        guard controller === pic else { return }
        video?.setPaused(!playing)
    }

    func pictureInPictureControllerIsPlaybackPaused(_ pic: AVPictureInPictureController) -> Bool {
        video?.paused ?? true
    }

    func pictureInPictureControllerTimeRangeForPlayback(_ pic: AVPictureInPictureController) -> CMTimeRange {
        let duration = video?.duration ?? 0
        return isLive || duration <= 0
            ? CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
            : CMTimeRange(start: .zero, duration: CMTime(seconds: duration, preferredTimescale: 1000))
    }

    func pictureInPictureController(_ pic: AVPictureInPictureController, didTransitionToRenderSize size: CMVideoDimensions) {}

    func pictureInPictureController(_ pic: AVPictureInPictureController, skipByInterval interval: CMTime,
                                    completion completionHandler: @escaping () -> Void) {
        guard controller === pic, !isLive, let video else { completionHandler(); return }
        video.seekForPictureInPicture(by: interval.seconds, completion: completionHandler)
    }
}
