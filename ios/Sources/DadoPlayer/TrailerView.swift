import UIKit
import WebKit
import DadoBridge

/// Plays a trailer inside Dado Player. The page comes from outside, so it gets a web view
/// of its own without any bridge to the app. It reports its state through its title.
private final class TrailerController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let page: URL
    private var web: WKWebView?
    private var titles: NSKeyValueObservation?
    private var late: Timer?
    private var finished = false

    init(page: URL) {
        self.page = page
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }
    required init?(coder: NSCoder) { nil }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: view.bounds, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(web)
        self.web = web

        let close = UIButton(type: .system)
        close.setImage(UIImage(systemName: "xmark", withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .semibold)), for: .normal)
        close.tintColor = .white
        close.backgroundColor = UIColor.black.withAlphaComponent(0.7)
        close.layer.cornerRadius = 22
        close.accessibilityLabel = NSLocalizedString("Close", comment: "Close the trailer")
        close.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)
        close.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(close)
        // The player keeps its own buttons at the top right.
        NSLayoutConstraint.activate([
            close.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
            close.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            close.widthAnchor.constraint(equalToConstant: 44),
            close.heightAnchor.constraint(equalToConstant: 44),
        ])

        titles = web.observe(\.title) { [weak self] web, _ in
            let title = web.title
            DispatchQueue.main.async { self?.report(title) }
        }
        // A trailer that has not started by then will not start.
        late = Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { [weak self] _ in self?.finish(failed: true) }
        web.load(URLRequest(url: page))
    }

    private func report(_ title: String?) {
        switch title {
        case "dado-trailer:playing": late?.invalidate()
        case "dado-trailer:error": finish(failed: true)
        case "dado-trailer:ended": finish(failed: false)
        default: break
        }
    }

    @objc private func closeTapped() { finish(failed: false) }

    private func finish(failed: Bool) {
        guard !finished else { return }
        finished = true
        late?.invalidate()
        titles = nil
        web?.stopLoading()
        web?.removeFromSuperview()
        web = nil
        dismiss(animated: true) { if failed { dado_app_trailer_failed() } }
    }

    // Links of the player never leave for another app or page.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let inFrame = action.targetFrame?.isMainFrame == false
        let scheme = action.request.url?.scheme
        decisionHandler(action.request.url == page || (inFrame && (scheme == "https" || scheme == "about")) ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { nil }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        finish(failed: true)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { finish(failed: true) }
}

@_cdecl("dado_host_open_trailer")
public func openTrailer(_ id: UnsafePointer<CChar>) {
    let id = String(cString: id)
    DispatchQueue.main.async {
        guard let page = URL(string: "https://dado-connect.dado-licensing.workers.dev/trailer?v=" + id),
              let parent = presentingController(), !(parent is TrailerController) else {
            dado_app_trailer_failed()
            return
        }
        parent.present(TrailerController(page: page), animated: true)
    }
}
