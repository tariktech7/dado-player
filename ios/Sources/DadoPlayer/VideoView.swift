//
//  VideoView.swift
//  Dado Player — AVPlayer and embedded VLCKit video surfaces.
//
//  This is the iOS equivalent of the Android mpv surface: a plain UIView whose
//  backing layer *is* an AVPlayerLayer, so no extra sublayer bookkeeping is
//  needed when the frame changes.
//
//  Threading: every method here is expected to be called on the main thread
//  (AVFoundation is main-thread-affine for UI-visible playback). HostBridge
//  guarantees that by dispatching; KVO and notification callbacks hop back to
//  main before touching state.
//
//  Logging: the URL carries provider credentials. Nothing in this file ever
//  logs a URL — only "item loaded" and numeric error codes.
//

import UIKit
import AVFoundation
import CoreMedia
import DadoBridge
import MobileVLCKit

final class VideoView: UIView, VLCMediaPlayerDelegate {
    private enum VLCSession { case idle, starting, opening, ready }

    private let vlcOutput = VLCVideoOutput()
    private lazy var pictureInPicture = PlaybackPictureInPicture(video: self)
    private(set) var fullscreenVideo = false
    private var speed: Float = 1.0
    private var pictureSeek: (target: Double, completion: () -> Void)?
    private var pictureSeekTimeout: DispatchWorkItem?
    private var decoder: VLCMediaPlayer?
    private var vlcSession = VLCSession.idle
    private var vlcPosition: Double = 0
    private var activeVLC: VLCMediaPlayer? { vlcSession == .idle ? nil : decoder }
    private var sourceURL: URL?
    private var target = PlaybackTarget.onDemand
    private var nativeControls = false
    private var triedVLC = false
    private var requestedPause = false
    private var volume = 100
    private var generation = 0

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        vlcOutput.layer.frame = bounds
        CATransaction.commit()
        VideoHost.shared.keepVideoBehindControls()
    }

    override class var layerClass: AnyClass { AVPlayerLayer.self }

    private var playerLayer: AVPlayerLayer {
        // Safe: layerClass above guarantees the type.
        return layer as! AVPlayerLayer
    }

    let player = AVPlayer()
    private var itemObservers: [NSKeyValueObservation] = []
    private var endObserver: NSObjectProtocol?
    private var mediaGroupsTask: Task<Void, Never>?
    private var audioGroup: AVMediaSelectionGroup?
    private var subtitleGroup: AVMediaSelectionGroup?

    /// Forward-buffer end, in seconds, refreshed by KVO on `loadedTimeRanges`.
    /// `cacheTime` is this minus the current position, i.e. what mpv calls
    /// `demuxer-cache-time`.
    private var bufferedEnd: Double = 0
    private var pendingSeek: Double?
    private var playbackOptions: [String: Any] = [:]
    private var pendingStart: DispatchWorkItem?
    private var startupTimeout: DispatchWorkItem?

    var isLoading: Bool { pendingStart != nil || startupTimeout != nil }

    /// Set by AVPlayerItemDidPlayToEndTime, cleared on load/seek/stop.
    private(set) var eof: Bool = false

    /// Decoded video size in points (already scaled by the item's
    /// presentationSize). Zero until the item is ready.
    private(set) var videoSize: CGSize = .zero

    /// Last failure code, exposed through dado_host_error_code after fallback.
    private(set) var errorCode: Int?

    // MARK: - Init

    override init(frame: CGRect) {
        super.init(frame: frame)
        commonInit()
    }

    required init?(coder: NSCoder) {
        // Built programmatically only; a nib would never provide the right layer.
        fatalError("VideoView is created in code only")
    }

    private func commonInit() {
        backgroundColor = .black
        isOpaque = true
        clipsToBounds = true
        playerLayer.player = player
        playerLayer.videoGravity = .resizeAspect
        vlcOutput.layer.frame = bounds
        vlcOutput.layer.isHidden = true
        layer.addSublayer(vlcOutput.layer)
        player.actionAtItemEnd = .pause
        NotificationCenter.default.addObserver(self, selector: #selector(lostForeground),
            name: UIApplication.willResignActiveNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(enteredBackground),
            name: UIApplication.didEnterBackgroundNotification, object: nil)
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
            try AVAudioSession.sharedInstance().setActive(true)
        } catch { NSLog("Dado: audio session unavailable") }
    }

    // MARK: - Control

    func configure(options: [String: Any]) { playbackOptions = options }

    func setAspect(_ mode: Int32) {
        let gravity: AVLayerVideoGravity = mode == 1 ? .resizeAspectFill : mode == 2 ? .resize : .resizeAspect
        playerLayer.videoGravity = gravity
        vlcOutput.layer.videoGravity = gravity
    }

    func load(url: URL, target: PlaybackTarget, nativeControls: Bool) {
        stop()
        sourceURL = url
        self.target = target
        self.nativeControls = nativeControls
        triedVLC = false
        requestedPause = false
        let request = generation
        let start = DispatchWorkItem { [weak self] in
            guard let self, self.generation == request else { return }
            self.pendingStart = nil
            self.start(url: url)
        }
        // Fold quick selections into the final request and let pending VLC
        // events from the old input drain before starting a new one.
        pendingStart = start
        DispatchQueue.main.asyncAfter(deadline: .now() + target.selectionDelay, execute: start)
    }

    private func start(url: URL) {
        beginStartupTimeout()
        let engine = playbackOptions["engine"] as? String ?? "auto"
        // AVFoundation is excellent for HLS. File streams need a demuxer that
        // understands providers' real containers (MKV/AVI/TS), not renamed URLs.
        if PlaybackPolicy.initial(url: url, preference: engine, nativeControls: nativeControls) == .vlc {
            startVLC(url: url)
            return
        }
        loadApple(url: url)
    }

    private func loadApple(url: URL) {
        var assetOptions: [String: Any] = [:]
        if #available(iOS 16.0, *), let agent = playbackOptions["userAgent"] as? String, !agent.isEmpty {
            assetOptions[AVURLAssetHTTPUserAgentKey] = agent
        }
        let item = AVPlayerItem(asset: AVURLAsset(url: url, options: assetOptions))
        item.audioTimePitchAlgorithm = .timeDomain
        item.preferredForwardBufferDuration = target.bufferDuration((playbackOptions["buffer"] as? Double) ?? 45)
        let size = min(120, max(20, (playbackOptions["subtitleSize"] as? Double) ?? 55))
        item.textStyleRules = [AVTextStyleRule(textMarkupAttributes: [kCMTextMarkupAttribute_RelativeFontSize as String: size * 100 / 55])].compactMap { $0 }
        observe(item)

        // EOF is per item, so bind the observer to this item instance.
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self, weak item] _ in
            guard let self, let item, self.player.currentItem === item else { return }
            self.eof = true
        }

        player.replaceCurrentItem(with: item)
        updatePictureInPicture()
        if !requestedPause { player.play() }
        #if targetEnvironment(simulator)
        if ProcessInfo.processInfo.environment["DADO_VIDEO_SMOKE"] == "1" {
            DispatchQueue.main.asyncAfter(deadline: .now()+4) { [weak self, weak item] in
                guard let self, let item, self.player.currentItem === item,
                      item.status == .readyToPlay, self.player.currentTime().seconds > 0.5 else { return }
                FileManager.default.createFile(atPath: NSHomeDirectory()+"/Documents/video-ready", contents: Data())
            }
        }
        #endif
    }

    func stop() {
        generation += 1
        resetTemporarySpeed()
        endPictureSeek()
        pictureInPicture.end()
        pendingStart?.cancel()
        pendingStart = nil
        finishStartup()
        sourceURL = nil
        let active = activeVLC
        vlcSession = .idle
        vlcPosition = 0
        // Reuse the player and drawable. Releasing the player here would join
        // VLC's worker while it can still be closing a slow network input.
        active?.stop()
        active?.media = nil
        vlcOutput.reset(acceptFrames: false)
        vlcOutput.layer.isHidden = true
        playerLayer.player = player
        clearAppleItem()
        pendingSeek = nil
        eof = false
        errorCode = nil
        videoSize = .zero
    }

    func setPaused(_ paused: Bool) {
        if paused { resetTemporarySpeed() }
        requestedPause = paused
        if let vlc = activeVLC {
            if vlcSession == .ready {
                if paused { vlc.pause() } else { vlc.play() }
            }
            updateVLCClock()
            pictureInPicture.invalidatePlaybackState()
            return
        }
        if paused {
            player.pause()
            if player.currentItem?.status == .readyToPlay { finishStartup() }
        } else if player.currentItem != nil {
            player.play()
        }
    }

    func setSpeed(_ speed: Float) {
        guard speed != self.speed, speed == 1.0 || target == .onDemand else { return }
        if let vlc = activeVLC, vlcSession == .ready {
            vlc.rate = speed
            self.speed = speed
            updateVLCClock()
        } else if !requestedPause && player.currentItem?.status == .readyToPlay
                    && player.timeControlStatus != .paused {
            player.playImmediately(atRate: speed)
            self.speed = speed
        } else if speed == 1.0 {
            self.speed = speed
        }
    }

    func seek(to seconds: Double) {
        guard target == .onDemand, seconds.isFinite else { return }
        let clamped = max(0, seconds)
        if let vlc = activeVLC {
            eof = false
            if vlcSession == .ready && vlc.isSeekable { vlc.time = VLCTime(number: NSNumber(value: clamped * 1000)) }
            else { pendingSeek = clamped }
            return
        }
        guard player.currentItem?.status == .readyToPlay else {pendingSeek=clamped;return}
        eof = false
        player.seek(to: CMTime(seconds: clamped, preferredTimescale: 600))
    }

    /// 0..100, matching mpv's volume scale.
    func setVolume(_ volume: Int) {
        let clamped = min(100, max(0, volume))
        self.volume = clamped
        if vlcSession == .ready { activeVLC?.audio?.volume = Int32(clamped) }
        player.volume = Float(clamped) / 100.0
    }

    // MARK: - State (read-only, safe to call from the ABI layer)

    var position: Double {
        if vlcSession != .idle { return vlcPosition }
        let time = player.currentTime()
        guard time.isNumeric else { return 0 }
        let seconds = time.seconds
        return seconds.isFinite ? seconds : 0
    }

    var duration: Double {
        if let vlc = activeVLC {
            return vlcSession == .ready ? max(0, (vlc.media?.length.value?.doubleValue ?? 0) / 1000) : 0
        }
        guard let item = player.currentItem, item.status == .readyToPlay else { return 0 }
        let time = item.duration
        guard time.isNumeric else { return 0 }
        let seconds = time.seconds
        return (seconds.isFinite && seconds > 0) ? seconds : 0
    }

    var cacheTime: Double {
        if vlcSession != .idle { return 0 } // VLCKit does not expose seconds buffered.
        guard bufferedEnd > 0 else { return 0 }
        return max(0, bufferedEnd - position)
    }

    var paused: Bool {
        if vlcSession != .idle || pendingStart != nil { return requestedPause }
        return player.rate == 0
    }

    /// Real frame rate from the active video track. 0 when AVFoundation does
    /// not report one (e.g. before playback starts) — never a guess.
    var fps: Double {
        guard let item = player.currentItem, item.status == .readyToPlay else { return 0 }
        for track in item.tracks {
            let rate = track.currentVideoFrameRate
            if rate.isFinite && rate > 0 {
                return Double(rate)
            }
        }
        return 0
    }

    // MARK: - Observation

    private func observe(_ item: AVPlayerItem) {
        itemObservers = [
            item.observe(\.status, options: [.new, .initial]) { [weak self] item, _ in
                // KVO may fire on a background queue; state lives on main.
                let status = item.status
                let error = item.error
                DispatchQueue.main.async {
                    guard self?.player.currentItem === item else { return }
                    self?.apply(status: status, error: error)
                }
            },
            item.observe(\.presentationSize, options: [.new]) { [weak self] item, _ in
                let size = item.presentationSize
                DispatchQueue.main.async {
                    guard self?.player.currentItem === item else { return }
                    self?.videoSize = size
                }
            },
            item.observe(\.loadedTimeRanges, options: [.new]) { [weak self] item, _ in
                let end = item.loadedTimeRanges.last?.timeRangeValue.end.seconds ?? 0
                DispatchQueue.main.async {
                    guard self?.player.currentItem === item else { return }
                    self?.bufferedEnd = end.isFinite ? end : 0
                }
            },
            player.observe(\.timeControlStatus, options: [.new]) { [weak self, weak item] _, _ in
                DispatchQueue.main.async {
                    guard let self, let item, self.player.currentItem === item else { return }
                    if self.player.timeControlStatus == .playing { self.finishStartup() }
                }
            }
        ]
    }

    private func apply(status: AVPlayerItem.Status, error: Error?) {
        switch status {
        case .readyToPlay:
            if requestedPause || player.timeControlStatus == .playing { finishStartup() }
            if let seconds = pendingSeek {
                pendingSeek = nil
                seek(to: seconds)
            }
            if let item = player.currentItem {
                videoSize = item.presentationSize
                loadMediaGroups(for: item)
            }
            NSLog("%@", "Dado: video item loaded")
        case .failed:
            // Never log the URL — only the code.
            let code: Int
            if let error = error {
                code = (error as NSError).code
            } else {
                code = -1
            }
            failOrFallback(code)
            NSLog("%@", "Dado: video item failed (code \(code))")
        default:
            break
        }
    }

    private func loadMediaGroups(for item: AVPlayerItem) {
        let asset = item.asset
        mediaGroupsTask?.cancel()
        mediaGroupsTask = Task { @MainActor [weak self, weak item] in
            async let audio = try? asset.loadMediaSelectionGroup(for: .audible)
            async let subtitles = try? asset.loadMediaSelectionGroup(for: .legible)
            let groups = await (audio, subtitles)
            guard !Task.isCancelled, let self, let item, self.player.currentItem === item else { return }
            self.audioGroup = groups.0
            self.subtitleGroup = groups.1
        }
    }

    private func beginStartupTimeout() {
        let request = generation
        let timeout = DispatchWorkItem { [weak self] in
            guard let self, self.generation == request else { return }
            self.finishStartup()
            if self.vlcSession != .idle {
                self.finishWithError(-1001)
            } else {
                self.failOrFallback(-1001)
            }
        }
        startupTimeout = timeout
        let limit = target.startupLimit((playbackOptions["timeout"] as? Double) ?? 20)
        DispatchQueue.main.asyncAfter(deadline: .now() + limit, execute: timeout)
    }

    private func finishStartup() {
        startupTimeout?.cancel()
        startupTimeout = nil
    }

    private func failOrFallback(_ code: Int) {
        let engine = playbackOptions["engine"] as? String ?? "auto"
        guard !(code == -1001 && target == .preview),
              PlaybackPolicy.canFallback(preference: engine, nativeControls: nativeControls, triedVLC: triedVLC),
              let url = sourceURL else {
            finishWithError(code)
            return
        }
        let resume = pendingSeek ?? position
        clearAppleItem()
        pendingSeek = resume > 0 ? resume : nil
        if startupTimeout == nil { beginStartupTimeout() }
        startVLC(url: url)
    }

    private func finishWithError(_ code: Int) {
        stop()
        errorCode = code
        VideoHost.shared.showError(code)
    }

    private func startVLC(url: URL) {
        triedVLC = true
        player.pause()
        playerLayer.player = nil
        vlcOutput.reset(acceptFrames: true)
        vlcOutput.layer.isHidden = false
        // Disable library logging: URLs contain provider credentials.
        let decoder: VLCMediaPlayer
        if let existing = self.decoder {
            decoder = existing
        } else {
            decoder = VLCMediaPlayer(options: ["--quiet", "--no-video-title-show", "--audio-time-stretch"])
            decoder.delegate = self
            vlcOutput.attach(to: decoder)
            self.decoder = decoder
        }
        vlcSession = .starting
        let media = VLCMedia(url: url)
        let cache = Int(target.vlcBufferDuration((playbackOptions["buffer"] as? Double) ?? 45) * 1000)
        let seconds = target.startupLimit((playbackOptions["timeout"] as? Double) ?? 20)
        media.addOptions(["network-caching": cache, "file-caching": target == .onDemand ? 300 : 1000,
                          "http-reconnect": true, "tcp-timeout": Int(seconds * 1000000)])
        if let agent = playbackOptions["userAgent"] as? String, !agent.isEmpty {
            media.addOption(":http-user-agent=\(agent)")
        }
        let size = min(120, max(20, (playbackOptions["subtitleSize"] as? Double) ?? 55))
        media.addOption(":freetype-rel-fontsize=\(Int(size * 16 / 55))")
        decoder.media = media
        decoder.play()
        updatePictureInPicture()
    }

    // Consume each VLC event at delivery so later events cannot overwrite its state.
    func mediaPlayerStateChanged(_ notification: Notification) {
        guard let vlc = activeVLC, notification.object as? VLCMediaPlayer === vlc else { return }
        switch vlc.state {
        case .opening where vlcSession == .starting:
            vlcSession = .opening
        case .playing, .paused:
            guard vlcSession == .opening || vlcSession == .ready else { return }
            if vlcSession == .opening {
                vlcSession = .ready
                vlc.audio?.volume = Int32(volume)
                finishStartup()
            }
            updateVLCVideo(vlc)
            if requestedPause && vlc.state == .playing { vlc.pause() }
            updateVLCClock()
            pictureInPicture.invalidatePlaybackState()
        case .ended where vlcSession == .opening || vlcSession == .ready:
            eof = true
            finishStartup()
            updateVLCClock()
            pictureInPicture.invalidatePlaybackState()
        case .error where vlcSession == .opening || vlcSession == .ready:
            finishWithError(-2)
        default:
            break
        }
    }

    func mediaPlayerTimeChanged(_ notification: Notification) {
        guard vlcSession == .ready, let vlc = activeVLC, notification.object as? VLCMediaPlayer === vlc else { return }
        vlcPosition = max(0, (vlc.time.value?.doubleValue ?? 0) / 1000)
        updateVLCVideo(vlc)
        updateVLCClock()
        if let pending = pictureSeek, abs(vlcPosition - pending.target) < 1 { endPictureSeek() }
        #if targetEnvironment(simulator)
        if ProcessInfo.processInfo.environment["DADO_VIDEO_SMOKE"] == "1",
           vlc.hasVideoOut, vlcPosition > 0.5 {
            FileManager.default.createFile(atPath: NSHomeDirectory()+"/Documents/video-ready", contents: Data())
        }
        #endif
    }

    private func updateVLCVideo(_ vlc: VLCMediaPlayer) {
        VideoHost.shared.keepVideoBehindControls()
        let size = vlc.videoSize
        if videoSize != size {
            videoSize = size
            setNeedsLayout()
        }
        if let seconds = pendingSeek, vlc.isSeekable {
            pendingSeek = nil
            seek(to: seconds)
        }
    }

    func setFullscreenVideo(_ visible: Bool) {
        guard fullscreenVideo != visible else { return }
        fullscreenVideo = visible
        updatePictureInPicture()
    }

    private func updatePictureInPicture() {
        let enabled = fullscreenVideo && !nativeControls && sourceURL != nil
        pictureInPicture.update(
            apple: enabled && player.currentItem != nil ? playerLayer : nil,
            decoded: enabled && activeVLC != nil ? vlcOutput.layer : nil,
            live: target != .onDemand)
    }

    private func updateVLCClock() {
        vlcOutput.setClock(position: vlcPosition, rate: requestedPause || eof ? 0 : Double(speed))
    }

    func seekForPictureInPicture(by seconds: Double, completion: @escaping () -> Void) {
        let duration = self.duration
        guard seconds.isFinite, duration.isFinite, duration > 0 else { completion(); return }
        endPictureSeek()
        let target = max(0, min(position + seconds, max(0, duration - 0.25)))
        pictureSeek = (target, completion)
        seek(to: target)
        let deadline = DispatchWorkItem { [weak self] in self?.endPictureSeek() }
        pictureSeekTimeout = deadline
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: deadline)
    }

    private func endPictureSeek() {
        pictureSeekTimeout?.cancel()
        pictureSeekTimeout = nil
        let completion = pictureSeek?.completion
        pictureSeek = nil
        if let completion {
            pictureInPicture.invalidatePlaybackState()
            completion()
        }
    }

    private func resetTemporarySpeed() { setSpeed(1.0) }

    @objc private func lostForeground() {
        resetTemporarySpeed()
        dado_app_cancel_player_gesture()
    }

    @objc private func enteredBackground() {
        // Give the system's automatic PiP transition a chance to start.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.pauseIfBackgrounded() }
    }

    func pauseIfBackgrounded() {
        guard sourceURL != nil, UIApplication.shared.applicationState == .background,
              !pictureInPicture.activeOrStarting, !VideoHost.shared.nativePictureInPicture else { return }
        setPaused(true)
    }

    private func mediaGroup(_ kind: Int32) -> AVMediaSelectionGroup? {
        kind == 0 ? audioGroup : subtitleGroup
    }

    var tracks: [[String: Any]] {
        var result: [[String: Any]] = []
        for kind in [Int32(0), Int32(1)] {
            if let vlc = activeVLC, vlcSession == .ready {
                let ids = (kind == 0 ? vlc.audioTrackIndexes : vlc.videoSubTitlesIndexes) as? [NSNumber] ?? []
                let names = (kind == 0 ? vlc.audioTrackNames : vlc.videoSubTitlesNames) as? [String] ?? []
                let metadata = vlc.media?.tracksInformation as? [[String: Any]] ?? []
                for (offset, id) in ids.enumerated() where id.intValue >= 0 {
                    let type = kind == 0 ? VLCMediaTracksInformationTypeAudio : VLCMediaTracksInformationTypeText
                    let info = metadata.first { ($0[VLCMediaTracksInformationId] as? NSNumber)?.intValue == id.intValue && ($0[VLCMediaTracksInformationType] as? String) == type }
                    // Shared UI reserves <=0 for disabled, VLC IDs start at 0.
                    result.append(["id": id.intValue + 1, "type": kind == 0 ? "audio" : "sub",
                                   "lang": info?[VLCMediaTracksInformationLanguage] as? String ?? "", "title": offset < names.count ? names[offset] : "Spur \(offset + 1)"])
                }
            } else if let group = mediaGroup(kind) {
                for (index, option) in group.options.enumerated() {
                    result.append(["id": index + 1, "type": kind == 0 ? "audio" : "sub",
                                   "lang": option.extendedLanguageTag ?? "", "title": option.displayName])
                }
            }
        }
        return result
    }
    func currentTrack(_ kind: Int32) -> Int64 {
        if let vlc = activeVLC, vlcSession == .ready {
            let native = kind == 0 ? vlc.currentAudioTrackIndex : vlc.currentVideoSubTitleIndex
            return native < 0 ? -1 : Int64(native) + 1
        }
        guard let item = player.currentItem, let group = mediaGroup(kind),
              let selected = item.currentMediaSelection.selectedMediaOption(in: group),
              let index = group.options.firstIndex(of: selected) else { return -1 }
        return Int64(index + 1)
    }
    func selectTrack(_ kind: Int32, _ id: Int64) {
        if let vlc = activeVLC, vlcSession == .ready {
            let native: Int32 = id <= 0 ? -1 : Int32(clamping: id - 1)
            if kind == 0 { vlc.currentAudioTrackIndex = native } else { vlc.currentVideoSubTitleIndex = native }
            return
        }
        guard let item = player.currentItem, let group = mediaGroup(kind) else { return }
        if id <= 0 { if group.allowsEmptySelection { item.select(nil, in: group) }; return }
        guard id <= Int64(group.options.count) else { return }
        item.select(group.options[Int(id - 1)], in: group)
    }

    private func clearAppleItem() {
        mediaGroupsTask?.cancel()
        mediaGroupsTask = nil
        audioGroup = nil
        subtitleGroup = nil
        for observer in itemObservers {
            observer.invalidate()
        }
        itemObservers.removeAll()

        if let endObserver = endObserver {
            NotificationCenter.default.removeObserver(endObserver)
            self.endObserver = nil
        }

        if let item = player.currentItem {
            player.pause()
            player.replaceCurrentItem(with: nil)
            item.asset.cancelLoading()
        }
        bufferedEnd = 0
    }
}
