import SwiftUI
import WebKit

/// One running app: its web view, bridge and what the UI shows about it.
@MainActor
final class RunningApp: ObservableObject, Identifiable {
    let id: String
    let summary: AppSummary
    let webView: WKWebView
    let bridge: AppBridge?
    let offline: Bool
    @Published var title: String?
    @Published var started = false
    @Published var didntStart = false
    @Published var lastError: String?
    /// A newer live version exists (found when coming back to the hub); the UI offers to reload.
    @Published var updateAvailable: Int?
    var lastUsed = Date()
    var deploymentNumber: Int { bridge?.deploymentNumber ?? 0 }

    init(summary: AppSummary, webView: WKWebView, bridge: AppBridge?, offline: Bool) {
        id = summary.id
        self.summary = summary
        self.webView = webView
        self.bridge = bridge
        self.offline = offline
    }
}

/// Runs apps: launches them (or opens the saved copy when offline), keeps a warm spare web view so opening is
/// instant (spike S1: ~30 ms warm vs ~1 s cold), and keeps the last few apps alive so switching back keeps their place.
@MainActor
final class AppHost: ObservableObject {
    static let keepAlive = 3
    static let startTimeout: TimeInterval = 10

    @Published var presented: RunningApp?
    @Published private(set) var running: [String: RunningApp] = [:]
    @Published var openError: String?
    @Published var opening: String?

    let cache = BundleCache()
    private lazy var schemeHandler = SchemeHandler(cache: cache)
    private var spare: WKWebView?

    /// Create the next app's web view ahead of time; the expensive part is the web content process starting.
    func prewarm() {
        guard spare == nil else { return }
        let view = makeWebView()
        view.loadHTMLString("", baseURL: nil)
        spare = view
    }

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: SchemeHandler.scheme)
        config.websiteDataStore = .default()
        let view = WKWebView(frame: .zero, configuration: config)
        view.isOpaque = false
        view.backgroundColor = .systemBackground
        view.scrollView.contentInsetAdjustmentBehavior = .never // apps lay out under the safe areas themselves
        view.hideFormAccessoryBar()
        #if DEBUG
        view.isInspectable = true
        #endif
        return view
    }

    func open(_ app: AppSummary, session: Session) async {
        openError = nil
        if let existing = running[app.id] {
            existing.lastUsed = Date()
            // Reopening from the library: if a newer version went live since, start fresh on it (nobody is mid-task
            // here). A slow or failed check just reopens what's running.
            if !existing.offline, let latest = try? await session.api.app(id: app.id, timeout: 2),
               let live = latest.liveDeploymentNumber, live > existing.deploymentNumber {
                log("updating \(app.slug) from version \(existing.deploymentNumber) to \(live)")
                close(existing)
                await open(latest, session: session)
                return
            }
            presented = existing
            return
        }
        opening = app.id
        defer { opening = nil }
        let apiUrl = session.serverURL
        var bridge: AppBridge?
        var offline = false
        do {
            let launch = try await session.api.launch(appId: app.id)
            let cached = try await cache.install(appId: app.id, launch: launch, apiUrl: apiUrl, api: session.api)
            bridge = AppBridge(appId: app.id, appName: app.name, role: launch.role, deploymentNumber: cached.number, user: session.me,
                               apiUrl: apiUrl, device: cached.capabilities?.device ?? [], api: session.api, token: launch.appToken, expiresAt: launch.appTokenExpiresAt)
        } catch is CancellationError {
            return
        } catch let e as APIError where e.isOffline {
            // Offline: open the version saved on the phone. Without a token its data calls fail; the UI says so.
            guard let cached = cache.cached(appId: app.id) else {
                openError = "You're offline and \(app.name) hasn't been opened on this phone yet."
                return
            }
            offline = true
            bridge = AppBridge(appId: app.id, appName: app.name, role: app.role, deploymentNumber: cached.number, user: session.me,
                               apiUrl: apiUrl, device: cached.capabilities?.device ?? [], api: session.api, token: "", expiresAt: "1970-01-01T00:00:00Z")
        } catch {
            openError = error.localizedDescription
            return
        }

        let view = spare ?? makeWebView()
        spare = nil
        let runningApp = RunningApp(summary: app, webView: view, bridge: bridge, offline: offline)
        if let bridge {
            bridge.webView = view
            view.configuration.userContentController.add(WeakMessageHandler(bridge), name: "euclid")
            bridge.onHome = { [weak self] in self?.presented = nil }
            bridge.onTitle = { [weak runningApp] in runningApp?.title = $0 }
            bridge.onStarted = { [weak runningApp] in
                runningApp?.started = true
                runningApp?.didntStart = false
            }
            bridge.onAppError = { [weak runningApp] in runningApp?.lastError = $0 }
        }
        view.load(URLRequest(url: URL(string: "\(SchemeHandler.scheme)://\(app.id)/")!))
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.startTimeout) { [weak runningApp] in
            if let r = runningApp, !r.started { r.didntStart = true }
        }
        running[app.id] = runningApp
        evictIfNeeded(keeping: app.id)
        presented = runningApp
        log("opened \(app.slug) (version \(runningApp.bridge?.deploymentNumber ?? 0)\(offline ? ", offline" : ""))")
        prewarm()
    }

    /// Coming back to the hub with an app open: note a newer version instead of swapping it mid-use.
    func checkForUpdate(_ app: RunningApp, session: Session) async {
        guard !app.offline, let latest = try? await session.api.app(id: app.id, timeout: 3),
              let live = latest.liveDeploymentNumber, live > app.deploymentNumber else { return }
        app.updateAvailable = live
        log("version \(live) of \(app.summary.slug) is available")
    }

    func reload(_ app: RunningApp, session: Session) async {
        close(app)
        await open(app.summary, session: session)
    }

    /// Stops an app (frees its web view).
    func close(_ app: RunningApp) {
        app.webView.configuration.userContentController.removeScriptMessageHandler(forName: "euclid")
        running[app.id] = nil
        if presented?.id == app.id { presented = nil }
    }

    func closeAll() {
        running.values.forEach(close)
    }

    private func evictIfNeeded(keeping current: String) {
        while running.count > Self.keepAlive {
            guard let oldest = running.values.filter({ $0.id != current }).min(by: { $0.lastUsed < $1.lastUsed }) else { return }
            close(oldest)
        }
    }
}

/// Lines prefixed for the test script (run.sh greps them from the simulator console).
func log(_ message: String) {
    print("EUCLID: \(message)")
    fflush(stdout)
}
