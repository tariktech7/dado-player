import AVFoundation
import UIKit

private final class MultiviewSurface: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    let player = AVPlayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        isUserInteractionEnabled = false
        isHidden = true
        let output = layer as! AVPlayerLayer
        output.videoGravity = .resizeAspect
        output.player = player
        player.isMuted = true
    }

    required init?(coder: NSCoder) { return nil }
}

private final class MultiviewHost {
    static let shared = MultiviewHost()
    var slots: [Int32: MultiviewSurface] = [:]
    private var observers: [NSObjectProtocol] = []

    private init() {
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) {
            [weak self] _ in self?.slots.values.forEach { $0.player.pause() }
        })
        observers.append(center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) {
            [weak self] _ in self?.slots.values.forEach { $0.player.play() }
        })
    }

    func close(_ slot: Int32) {
        guard let surface = slots.removeValue(forKey: slot) else { return }
        surface.player.pause()
        surface.player.replaceCurrentItem(with: nil)
        surface.removeFromSuperview()
    }
}

@_cdecl("dado_host_multiview_load")
func dadoHostMultiviewLoad(_ slot: Int32, _ path: UnsafePointer<CChar>?) -> Int32 {
    guard Thread.isMainThread, let path, let url = URL(string: String(cString: path)),
          let controller = VideoHost.keyWindow()?.rootViewController else { return 0 }
    let host = MultiviewHost.shared
    host.close(slot)
    let surface = MultiviewSurface(frame: .zero)
    controller.view.addSubview(surface)
    host.slots[slot] = surface
    surface.player.replaceCurrentItem(with: AVPlayerItem(url: url))
    surface.player.play()
    return 1
}

@_cdecl("dado_host_multiview_position")
func dadoHostMultiviewPosition(_ slot: Int32, _ x: Double, _ y: Double, _ width: Double, _ height: Double) {
    guard Thread.isMainThread, let surface = MultiviewHost.shared.slots[slot] else { return }
    surface.isHidden = width <= 0 || height <= 0
    let frame = CGRect(x: x, y: y, width: width, height: height)
    if !surface.isHidden && surface.frame != frame { surface.frame = frame }
}

@_cdecl("dado_host_multiview_volume")
func dadoHostMultiviewVolume(_ slot: Int32, _ volume: Int32) {
    guard Thread.isMainThread, let player = MultiviewHost.shared.slots[slot]?.player else { return }
    player.isMuted = volume == 0
    player.volume = Float(volume) / 100
}

@_cdecl("dado_host_multiview_failed")
func dadoHostMultiviewFailed(_ slot: Int32) -> Int32 {
    guard Thread.isMainThread, let player = MultiviewHost.shared.slots[slot]?.player else { return 0 }
    return player.status == .failed || player.currentItem?.status == .failed ? 1 : 0
}

@_cdecl("dado_host_multiview_ready")
func dadoHostMultiviewReady(_ slot: Int32) -> Int32 {
    guard Thread.isMainThread, let player = MultiviewHost.shared.slots[slot]?.player else { return 0 }
    return player.currentItem?.status == .readyToPlay ? 1 : 0
}

@_cdecl("dado_host_multiview_close")
func dadoHostMultiviewClose(_ slot: Int32) {
    if Thread.isMainThread { MultiviewHost.shared.close(slot) }
}

@_cdecl("dado_host_multiview_time")
func dadoHostMultiviewTime(_ slot: Int32) -> Double {
    guard Thread.isMainThread, let player = MultiviewHost.shared.slots[slot]?.player else { return 0 }
    return player.currentTime().seconds
}

/// UIKit can reserve the camera inset on both sides in iPhone landscape.
/// Keep the real inset on the camera side and the default safe area elsewhere.
@_cdecl("dado_host_multiview_camera_side")
func dadoHostMultiviewCameraSide() -> Int32 {
    guard Thread.isMainThread, UIDevice.current.userInterfaceIdiom == .phone,
          let window = VideoHost.keyWindow(), let scene = window.windowScene,
          let view = window.rootViewController?.viewIfLoaded else { return 0 }
    let insets = view.safeAreaInsets
    guard min(insets.left, insets.right) >= 24,
          abs(insets.left - insets.right) < 1 else { return 0 }
    switch scene.interfaceOrientation {
    case .landscapeLeft: return 1
    case .landscapeRight: return -1
    default: return 0
    }
}
