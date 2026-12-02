import AVFoundation
import CoreVideo
import DadoVLCVideo
import MobileVLCKit

/// One decoder supplies the in-app and system PiP surfaces. Retain at most
/// one pending frame when the main thread or compositor is busy.
final class VLCVideoOutput {
    let layer = AVSampleBufferDisplayLayer()
    private let lock = NSLock()
    private var generation = 0
    private var receiving = false
    private var scheduled = false
    private var pending: CMSampleBuffer?

    init() {
        var clock: CMTimebase?
        CMTimebaseCreateWithSourceClock(allocator: kCFAllocatorDefault,
            sourceClock: CMClockGetHostTimeClock(), timebaseOut: &clock)
        layer.controlTimebase = clock
        layer.isOpaque = true
    }

    func attach(to player: VLCMediaPlayer) {
        dado_bind_vlc_video(player, Unmanaged.passUnretained(self).toOpaque(),
            vlcVideoSetup, vlcVideoCleanup, vlcVideoLock, vlcVideoUnlock)
    }

    func reset(acceptFrames: Bool) {
        lock.lock()
        generation += 1
        receiving = acceptFrames
        pending = nil
        lock.unlock()
        layer.flushAndRemoveImage()
        setClock(position: 0, rate: 0)
    }

    func setClock(position: Double, rate: Double) {
        guard let clock = layer.controlTimebase else { return }
        let current = CMTimebaseGetTime(clock).seconds
        if !current.isFinite || abs(current - position) > 0.3 || CMTimebaseGetRate(clock) != rate {
            CMTimebaseSetTime(clock, time: CMTime(seconds: position, preferredTimescale: 1000))
            CMTimebaseSetRate(clock, rate: rate)
        }
    }

    fileprivate func formatGeneration() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return generation
    }

    fileprivate func show(_ sample: CMSampleBuffer, generation frameGeneration: Int) {
        lock.lock()
        guard receiving && generation == frameGeneration else { lock.unlock(); return }
        pending = sample
        if scheduled { lock.unlock(); return }
        scheduled = true
        lock.unlock()
        DispatchQueue.main.async { [weak self] in self?.displayLatest() }
    }

    private func displayLatest() {
        lock.lock()
        let latest = pending
        pending = nil
        scheduled = false
        lock.unlock()
        guard let latest else { return }
        if layer.status == .failed { layer.flush() }
        if layer.isReadyForMoreMediaData { layer.enqueue(latest) }
    }
}

private final class VLCFrameFormat {
    let output: VLCVideoOutput
    let generation: Int
    let width: Int
    let height: Int
    let pitch: Int
    let pool: CVPixelBufferPool
    let description: CMVideoFormatDescription
    let fallback: UnsafeMutableRawPointer
    private let bufferLimit = [kCVPixelBufferPoolAllocationThresholdKey: 6] as CFDictionary

    init?(output: VLCVideoOutput, width: UInt32, height: UInt32) {
        guard width > 0, height > 0 else { return nil }
        let scale = min(1.0, 1920.0 / Double(max(width, height)))
        self.width = max(1, Int((Double(width) * scale).rounded()))
        self.height = max(1, Int((Double(height) * scale).rounded()))
        var pool: CVPixelBufferPool?
        let attributes: [CFString: Any] = [
            kCVPixelBufferWidthKey: self.width,
            kCVPixelBufferHeightKey: self.height,
            kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
            kCVPixelBufferBytesPerRowAlignmentKey: 64,
            kCVPixelBufferIOSurfacePropertiesKey: [:] as [String: Any],
        ]
        guard CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &pool) == kCVReturnSuccess,
              let pool else { return nil }
        var probe: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &probe) == kCVReturnSuccess,
              let probe else { return nil }
        var description: CMVideoFormatDescription?
        guard CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: probe,
                formatDescriptionOut: &description) == noErr, let description else { return nil }
        self.pitch = CVPixelBufferGetBytesPerRow(probe)
        self.pool = pool
        self.description = description
        self.output = output
        self.generation = output.formatGeneration()
        self.fallback = .allocate(byteCount: self.pitch * self.height, alignment: 64)
    }

    deinit { fallback.deallocate() }

    func lock(_ planes: UnsafeMutablePointer<UnsafeMutableRawPointer?>) -> UnsafeMutableRawPointer? {
        var pixel: CVPixelBuffer?
        if CVPixelBufferPoolCreatePixelBufferWithAuxAttributes(nil, pool, bufferLimit, &pixel) == kCVReturnSuccess,
           let pixel, CVPixelBufferLockBaseAddress(pixel, []) == kCVReturnSuccess {
            if let base = CVPixelBufferGetBaseAddress(pixel),
               Int(bitPattern: base) % 32 == 0, CVPixelBufferGetBytesPerRow(pixel) == pitch {
                planes.pointee = base
                return Unmanaged.passRetained(pixel).toOpaque()
            }
            CVPixelBufferUnlockBaseAddress(pixel, [])
        }
        planes.pointee = fallback
        return nil
    }

    func unlock(_ opaquePixel: UnsafeMutableRawPointer) {
        let pixel = Unmanaged<CVPixelBuffer>.fromOpaque(opaquePixel).takeRetainedValue()
        CVPixelBufferUnlockBaseAddress(pixel, [])
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: .zero, decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        guard CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: pixel,
                formatDescription: description, sampleTiming: &timing, sampleBufferOut: &sample) == noErr,
              let sample, let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true)
        else { return }
        let attachment = unsafeBitCast(CFArrayGetValueAtIndex(attachments, 0), to: CFMutableDictionary.self)
        CFDictionarySetValue(attachment, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
            Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
        output.show(sample, generation: generation)
    }
}

private let vlcVideoSetup: DadoVideoSetup = { opaque, chroma, width, height, pitch, lines in
    guard let opaque, let owner = opaque.pointee, let chroma, let width, let height, let pitch, let lines,
          let format = VLCFrameFormat(output: Unmanaged<VLCVideoOutput>.fromOpaque(owner).takeUnretainedValue(),
                                      width: width.pointee, height: height.pointee) else { return 0 }
    for (index, byte) in "BGRA".utf8.enumerated() { chroma[index] = CChar(byte) }
    width.pointee = UInt32(format.width)
    height.pointee = UInt32(format.height)
    pitch.pointee = UInt32(format.pitch)
    lines.pointee = UInt32(format.height)
    opaque.pointee = Unmanaged.passRetained(format).toOpaque()
    return 1
}

private let vlcVideoCleanup: DadoVideoCleanup = { opaque in
    if let opaque { Unmanaged<VLCFrameFormat>.fromOpaque(opaque).release() }
}

private let vlcVideoLock: DadoVideoLock = { opaque, planes in
    guard let opaque, let planes else { return nil }
    return Unmanaged<VLCFrameFormat>.fromOpaque(opaque).takeUnretainedValue().lock(planes)
}

private let vlcVideoUnlock: DadoVideoUnlock = { opaque, pixel, _ in
    guard let opaque, let pixel else { return }
    Unmanaged<VLCFrameFormat>.fromOpaque(opaque).takeUnretainedValue().unlock(pixel)
}
