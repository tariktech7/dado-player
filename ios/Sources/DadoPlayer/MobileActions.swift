import UIKit
import AVFoundation
import DadoBridge

private func presentingController() -> UIViewController? {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    var controller = (windows.first { $0.isKeyWindow } ?? UIApplication.shared.windows.first { $0.isKeyWindow })?.rootViewController
    while let shown = controller?.presentedViewController { controller = shown }
    return controller
}

private final class DadoSyncScanner: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "dado.sync.camera")
    private var preview: AVCaptureVideoPreviewLayer?
    private var camera: AVCaptureDevice?
    private var finished = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let close = UIButton(type: .system)
        close.setTitle("Abbrechen", for: .normal)
        close.backgroundColor = .systemBackground
        close.layer.cornerRadius = 12
        close.addTarget(self, action: #selector(cancel), for: .touchUpInside)
        close.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(close)
        NSLayoutConstraint.activate([
            close.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 12),
            close.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            close.widthAnchor.constraint(greaterThanOrEqualToConstant: 110),
            close.heightAnchor.constraint(equalToConstant: 44)
        ])
        guard let camera = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: camera),
              session.canAddInput(input) else { cameraUnavailable(); return }
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else { cameraUnavailable(); return }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        guard output.availableMetadataObjectTypes.contains(.qr) else { cameraUnavailable(); return }
        output.metadataObjectTypes = [.qr]
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = view.bounds
        view.layer.insertSublayer(layer, at: 0)
        preview = layer
        self.camera = camera
        addZoomSlider(camera)
        let session = self.session
        queue.async { session.startRunning() }
    }

    private func addZoomSlider(_ camera: AVCaptureDevice) {
        let minimum = Float(camera.minAvailableVideoZoomFactor)
        let maximum = Float(camera.maxAvailableVideoZoomFactor)
        guard maximum > minimum else { return }
        let slider = UISlider()
        slider.minimumValue = minimum
        slider.maximumValue = maximum
        slider.value = Float(camera.videoZoomFactor)
        slider.accessibilityLabel = NSLocalizedString("Camera zoom", comment: "QR scanner zoom slider")
        slider.minimumTrackTintColor = .white
        slider.maximumTrackTintColor = UIColor.white.withAlphaComponent(0.55)
        slider.addTarget(self, action: #selector(changeZoom(_:)), for: .valueChanged)
        slider.translatesAutoresizingMaskIntoConstraints = false
        let track = UIView()
        track.backgroundColor = UIColor.black.withAlphaComponent(0.76)
        track.layer.cornerRadius = 20
        track.translatesAutoresizingMaskIntoConstraints = false
        track.addSubview(slider)
        view.addSubview(track)
        let safe = view.safeAreaLayoutGuide
        let preferredWidth = track.widthAnchor.constraint(equalToConstant: 280)
        preferredWidth.priority = .defaultHigh
        NSLayoutConstraint.activate([
            track.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            track.topAnchor.constraint(equalTo: safe.topAnchor, constant: 12),
            track.leadingAnchor.constraint(greaterThanOrEqualTo: safe.leadingAnchor, constant: 136),
            track.trailingAnchor.constraint(lessThanOrEqualTo: safe.trailingAnchor, constant: -16),
            track.heightAnchor.constraint(equalToConstant: 44),
            preferredWidth,
            slider.leadingAnchor.constraint(equalTo: track.leadingAnchor, constant: 16),
            slider.trailingAnchor.constraint(equalTo: track.trailingAnchor, constant: -16),
            slider.topAnchor.constraint(equalTo: track.topAnchor),
            slider.bottomAnchor.constraint(equalTo: track.bottomAnchor),
        ])
    }

    @objc private func changeZoom(_ slider: UISlider) {
        guard let camera, !finished else { return }
        let target = CGFloat(slider.value)
        queue.async {
            do {
                try camera.lockForConfiguration()
            } catch {
                return
            }
            defer { camera.unlockForConfiguration() }
            camera.videoZoomFactor = min(max(target, camera.minAvailableVideoZoomFactor),
                                         camera.maxAvailableVideoZoomFactor)
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
        if let connection = preview?.connection, connection.isVideoOrientationSupported {
            switch view.window?.windowScene?.interfaceOrientation {
            case .landscapeLeft: connection.videoOrientation = .landscapeLeft
            case .landscapeRight: connection.videoOrientation = .landscapeRight
            default: connection.videoOrientation = .portrait
            }
        }
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        let session = self.session
        queue.async { if session.isRunning { session.stopRunning() } }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject],
                        from connection: AVCaptureConnection) {
        guard let value = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue,
              value.hasPrefix("dado-sync://pair/"), !finished else { return }
        finished = true
        value.withCString { dado_app_sync_scan($0) }
        dismiss(animated: true)
    }

    private func cameraUnavailable() {
        "".withCString { dado_app_sync_scan($0) }
        DispatchQueue.main.async { [weak self] in self?.cancel() }
    }

    @objc private func cancel() {
        finished = true
        dismiss(animated: true)
    }
}

@_cdecl("dado_host_scan_sync_qr")
public func scanDadoSyncQr() {
    AVCaptureDevice.requestAccess(for: .video) { granted in
        DispatchQueue.main.async {
            guard granted, let parent = presentingController(), !(parent is DadoSyncScanner) else {
                if !granted { "".withCString { dado_app_sync_scan($0) } }
                return
            }
            InlineEditor.shared.close()
            let scanner = DadoSyncScanner()
            scanner.modalPresentationStyle = .fullScreen
            parent.present(scanner, animated: true)
        }
    }
}

private final class InlineEditor: NSObject, UITextFieldDelegate {
    static let shared = InlineEditor()
    private(set) var field: UITextField?
    private var id: UInt64 = 0

    func update(id: UInt64, label: String, value: String, kind: Int32, rect: CGRect, mode: Int32, dark: Bool) {
        if mode < 0 {
            if id == self.id || id == 0 { close() }
            return
        }
        guard let root = presentingController()?.view else { return }
        let needsField = self.id != id || field == nil
        if needsField {
            close()
            self.id = id
            let input = UITextField()
            input.delegate = self
            input.accessibilityLabel = label
            input.text = value
            input.keyboardType = kind == 1 ? .URL : .default
            input.autocapitalizationType = .none
            input.autocorrectionType = .no
            input.spellCheckingType = .no
            input.font = .systemFont(ofSize: 16)
            input.contentVerticalAlignment = .center
            input.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
            input.leftViewMode = .always
            input.rightView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
            input.rightViewMode = .always
            input.returnKeyType = kind == 2 ? .done : .next
            input.addTarget(self, action: #selector(changed), for: .editingChanged)
            field = input
            root.addSubview(input)
        }
        guard self.id == id, let input = field else { return }
        input.overrideUserInterfaceStyle = dark ? .dark : .light
        input.backgroundColor = .secondarySystemBackground
        input.textColor = .label
        if input.isSecureTextEntry != (kind == 2) { input.isSecureTextEntry = kind == 2 }
        input.layer.cornerRadius = 8
        input.frame = rect
        if (needsField || mode == 1) && !input.isFirstResponder {
            input.becomeFirstResponder()
        }
    }

    @objc private func changed() {
        (field?.text ?? "").withCString { dado_app_edited(id, $0) }
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        let current = id
        let next = textField.returnKeyType == .next
        close()
        dado_app_edit_finished(current, next ? 1 : 0)
        return false
    }

    func close() {
        guard let input = field else { return }
        changed()
        field = nil
        input.resignFirstResponder()
        input.removeFromSuperview()
        id = 0
    }
}

@_cdecl("dado_host_edit")
public func editField(_ id: UInt64, _ title: UnsafePointer<CChar>, _ initial: UnsafePointer<CChar>, _ kind: Int32,
                      _ x: Double, _ y: Double, _ w: Double, _ h: Double, _ mode: Int32, _ dark: Int32) {
    InlineEditor.shared.update(id: id, label: String(cString: title), value: String(cString: initial), kind: kind,
                              rect: CGRect(x: x, y: y, width: w, height: h), mode: mode, dark: dark != 0)
}

@_cdecl("dado_host_copy_device_address")
public func copyDeviceAddress(_ address: UnsafePointer<CChar>) {
    let value = String(cString: address)
    DispatchQueue.main.async {
        UIPasteboard.general.string = value
    }
}

@_cdecl("dado_host_mobile_update")
public func mobileUpdate(_ install: Int32) {
    DispatchQueue.main.async {
        if install == 0 {
            UIApplication.shared.open(URL(string: "https://github.com/tariktech7/dado-player/releases")!)
            return
        }
        guard UIApplication.shared.applicationState == .active,
              let root = presentingController(), !(root is UIActivityViewController) else { return }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("Dado-Player.ipa")
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        if let pop = share.popoverPresentationController {
            pop.sourceView = root.view
            pop.sourceRect = CGRect(x: root.view.bounds.midX, y: root.view.bounds.midY, width: 1, height: 1)
        }
        root.present(share, animated: true)
    }
}
