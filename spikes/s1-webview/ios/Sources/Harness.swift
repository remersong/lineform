import Foundation
import WebKit

/// Loads the probe bundle as app-a, then app-b (on a deep link), then app-a again, each in a fresh WKWebView,
/// and prints one `S1RESULT <json>` line per step. Run the app twice to check persistence across launches.
final class Harness: NSObject, ObservableObject, WKScriptMessageHandler {
    // connect-src must match ALLOWED_URL in web/src/probes.ts.
    static let csp = [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src https://httpbin.org",
        "frame-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
    ].joined(separator: "; ")

    // Steps 3+ load into a web view created and warmed (about:blank) a second earlier, like a hub keeping a spare.
    static let steps: [(appId: String, path: String, prewarm: Bool)] = [
        ("app-a", "/", false),
        ("app-b", "/deep/link", false),
        ("app-a", "/", false),
        ("app-b", "/", true),
        ("app-a", "/", true),
    ]

    @Published private(set) var webView: WKWebView?
    @Published private(set) var lines: [String] = []

    private let handler: BundleSchemeHandler
    private let bundlesRoot: URL
    private let runNumber: Int
    private var stepIndex = 0
    private var stepStartedAt: CFAbsoluteTime = 0
    private var helloMs: Int?
    private var helloJsStartMs: Int?
    private var spare: WKWebView?

    override init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        bundlesRoot = support.appendingPathComponent("bundles", isDirectory: true)
        handler = BundleSchemeHandler(root: bundlesRoot, csp: Self.csp)
        runNumber = UserDefaults.standard.integer(forKey: "s1.run") + 1
        UserDefaults.standard.set(runNumber, forKey: "s1.run")
        super.init()
    }

    func start() {
        do {
            try installBundles()
        } catch {
            emit("S1ERROR install \(error)")
            return
        }
        if ProcessInfo.processInfo.environment["S1_SMOKE"] == "1" { runSmoke() } else { runStep() }
    }

    /// Smoke mode (spike S2): load whatever app is in Bundles/test-app as app-a, then report what rendered and any
    /// CSP violations or uncaught errors. Used to check builder output, which doesn't post S1 results itself.
    private func runSmoke() {
        let view = makeWebView()
        let collector = """
        window.__s1 = { violations: [], errors: [] };
        document.addEventListener('securitypolicyviolation', e => __s1.violations.push(e.effectiveDirective + ' ' + e.blockedURI));
        addEventListener('error', e => __s1.errors.push(String(e.message)));
        addEventListener('unhandledrejection', e => __s1.errors.push(String(e.reason)));
        """
        view.configuration.userContentController.addUserScript(
            WKUserScript(source: collector, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView = view
        view.load(URLRequest(url: URL(string: "\(BundleSchemeHandler.scheme)://app-a/")!))
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            let probe = """
            JSON.stringify({
              title: document.title,
              h1: document.querySelector('h1')?.textContent ?? null,
              buttons: [...document.querySelectorAll('button')].map(b => b.textContent.trim()),
              chartRendered: !!document.querySelector('.recharts-wrapper svg'),
              primaryButtonBackground: getComputedStyle(document.querySelector('button') ?? document.body).backgroundColor,
              violations: __s1.violations,
              errors: __s1.errors,
            })
            """
            view.evaluateJavaScript(probe) { value, error in
                self?.emit("S1SMOKE " + ((value as? String) ?? "{\"evalError\":\"\(String(describing: error))\"}"))
                if ProcessInfo.processInfo.environment["S1_AUTOEXIT"] == "1" {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { exit(0) }
                }
            }
        }
    }

    /// Stands in for "download bundle into the cache": copy the bundled build under each app id.
    private func installBundles() throws {
        let fm = FileManager.default
        guard let source = Bundle.main.url(forResource: "test-app", withExtension: nil, subdirectory: "Bundles") else {
            throw CocoaError(.fileNoSuchFile)
        }
        try fm.createDirectory(at: bundlesRoot, withIntermediateDirectories: true)
        for appId in Set(Self.steps.map(\.appId)) {
            let dest = bundlesRoot.appendingPathComponent(appId, isDirectory: true)
            if fm.fileExists(atPath: dest.path) { try fm.removeItem(at: dest) }
            try fm.copyItem(at: source, to: dest)
        }
    }

    private func runStep() {
        guard stepIndex < Self.steps.count else {
            emit("S1DONE run=\(runNumber)")
            if ProcessInfo.processInfo.environment["S1_AUTOEXIT"] == "1" {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { exit(0) }
            }
            return
        }
        let step = Self.steps[stepIndex]
        if step.prewarm && spare == nil {
            let warm = makeWebView()
            warm.loadHTMLString("", baseURL: nil)
            spare = warm
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.runStep() }
            return
        }
        let view = spare ?? makeWebView()
        spare = nil
        webView = view
        helloMs = nil
        helloJsStartMs = nil
        stepStartedAt = CFAbsoluteTimeGetCurrent()
        view.load(URLRequest(url: URL(string: "\(BundleSchemeHandler.scheme)://\(step.appId)\(step.path)")!))

        let index = stepIndex
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
            guard let self, self.stepIndex == index else { return }
            self.emit("S1RESULT " + Self.json(["step": index, "run": self.runNumber, "timeout": true]))
            self.stepIndex += 1
            self.runStep()
        }
    }

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(handler, forURLScheme: BundleSchemeHandler.scheme)
        config.userContentController.add(WeakMessageHandler(self), name: "lineform")
        let view = WKWebView(frame: .zero, configuration: config)
        view.isInspectable = true
        return view
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let elapsedMs = Int((CFAbsoluteTimeGetCurrent() - stepStartedAt) * 1000)
        switch type {
        case "s1.hello":
            helloMs = elapsedMs
            helloJsStartMs = body["jsStartMs"] as? Int
        case "s1.result":
            var out = body["payload"] as? [String: Any] ?? [:]
            out["step"] = stepIndex
            out["run"] = runNumber
            out["prewarmed"] = Self.steps[stepIndex].prewarm
            out["nativeLoadToHelloMs"] = helloMs ?? NSNull()
            out["pageNavStartToHelloMs"] = helloJsStartMs ?? NSNull()
            out["nativeLoadToResultMs"] = elapsedMs
            emit("S1RESULT " + Self.json(out))
            stepIndex += 1
            runStep()
        default:
            break
        }
    }

    private func emit(_ line: String) {
        print(line)
        fflush(stdout)
        lines.append(line)
    }

    private static func json(_ object: [String: Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}

/// WKUserContentController retains its handlers; this breaks the cycle.
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}
