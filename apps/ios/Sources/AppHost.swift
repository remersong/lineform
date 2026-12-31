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
    /// Set for live previews: the build on screen (reloads when the desktop app or editor sends a newer one).
    @Published var previewBuild: Int?
    var lastUsed = Date()
    var deploymentNumber: Int { bridge?.deploymentNumber ?? 0 }

    init(id: String, summary: AppSummary, webView: WKWebView, bridge: AppBridge?, offline: Bool) {
        self.id = id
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

    /// The app on screen. Leaving one keeps a snapshot of it for the library.
    @Published var presented: RunningApp? {
        didSet {
            if let old = oldValue, old !== presented { snapshots.capture(old) }
            if let now = presented { zoomSource = now.summary.id } // the icon to grow from, and shrink back into
        }
    }
    @Published var zoomSource: String?
    @Published private(set) var running: [String: RunningApp] = [:]
    @Published var openError: String?
    @Published var opening: String?
    /// An app being opened from the library: the app screen is already up, showing its splash, while it loads.
    @Published var launching: AppSummary?

    let cache = BundleCache()
    let snapshots = SnapshotStore()
    let cards = CardStore()
    let state = HubState()
    /// With "Open the last app" on: the app to open at launch, known from the saved library before anything loads, so
    /// the hub can start on its splash (RootView) like an app opened from the home screen.
    lazy var reopening: AppSummary? = {
        guard state.reopenLast, let id = state.lastAppId else { return nil }
        return cache.savedLibrary().first { $0.id == id && $0.liveDeploymentId != nil }
    }()
    private lazy var schemeHandler = SchemeHandler(cache: cache)
    private var spare: AppWebView?

    /// Create the next app's web view ahead of time; the expensive part is the web content process starting.
    func prewarm() {
        guard spare == nil else { return }
        let view = makeWebView()
        view.loadHTMLString("", baseURL: nil)
        spare = view
    }

    private func makeWebView() -> AppWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: SchemeHandler.scheme)
        config.websiteDataStore = .default()
        // Tell pages how much of the top-right to keep clear for the app's handle (AppCapsule).
        let reserve = "document.documentElement.style.setProperty('--lineform-capsule-width', '\(Int(AppCapsule.reservedWidth))px');" +
            "document.documentElement.style.setProperty('--lineform-capsule-height', '\(Int(AppCapsule.rowHeight))px');"
        config.userContentController.addUserScript(WKUserScript(source: reserve, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let view = AppWebView(frame: .zero, configuration: config)
        view.isOpaque = false
        view.backgroundColor = .systemBackground
        view.scrollView.contentInsetAdjustmentBehavior = .never // apps lay out under the safe areas themselves
        view.scrollView.bounces = false // the page itself never rubber-bands; apps' own scroll areas still do
        view.hideFormAccessoryBar()
        #if DEBUG
        view.isInspectable = true
        #endif
        return view
    }

    /// Switching with the dial: the chosen icon blooms from where it sat into a full-screen tile in the app's colors
    /// (AppStage), the app gets drawn underneath, then the tile dissolves into it.
    struct Bloom: Equatable {
        let id: String
        let design: IconDesign
        let from: CGPoint
        var ready = false
    }
    @Published var bloom: Bloom?

    /// Records the open for the library's recency order once the app covers the library, without animation, so the
    /// tile doesn't jump to the top while it's zooming open.
    private func noteOpened(_ id: String) {
        Task {
            try? await Task.sleep(for: .milliseconds(700))
            var quiet = Transaction()
            quiet.disablesAnimations = true
            withTransaction(quiet) { state.opened(id) }
        }
    }

    func switchTo(_ app: AppSummary, from: CGPoint, session: Session) async {
        let began = Date()
        bloom = Bloom(id: app.id, design: app.design, from: from)
        if running[app.id] == nil { await open(app, session: session, present: false) }
        guard let next = running[app.id] else { bloom = nil; return }
        for _ in 0..<40 where !next.started && !next.didntStart { try? await Task.sleep(for: .milliseconds(50)) }
        let left = 0.42 - Date().timeIntervalSince(began) // let the bloom finish growing
        if left > 0 { try? await Task.sleep(for: .seconds(left)) }
        state.opened(app.id)
        next.lastUsed = Date()
        var swap = Transaction()
        swap.disablesAnimations = true
        withTransaction(swap) { presented = next }
        try? await Task.sleep(for: .milliseconds(120)) // a frame or two for the web view to paint under the tile
        bloom?.ready = true
        try? await Task.sleep(for: .milliseconds(380))
        if bloom?.id == app.id { bloom = nil }
    }

    func open(_ app: AppSummary, session: Session, present: Bool = true, animated: Bool = true) async {
        openError = nil
        if app.blocked == nil { noteOpened(app.id) }
        if let existing = running[app.id] {
            existing.lastUsed = Date()
            // Reopening from the library: if a newer version went live since, start fresh on it (nobody is mid-task
            // here). A slow or failed check just reopens what's running.
            let latest = existing.offline ? nil : try? await session.api.app(id: app.id, timeout: 2)
            // Its age rating went up since it was opened.
            if (latest ?? app).blocked != nil {
                close(existing)
                openError = app.closedForAge
                return
            }
            if let latest, let live = latest.liveDeploymentNumber, live > existing.deploymentNumber {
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
        // Up at once, zooming from the icon into the app's splash; the app replaces it when it's drawn.
        if present {
            var instant = Transaction()
            instant.disablesAnimations = !animated
            withTransaction(instant) {
                zoomSource = app.id
                launching = app
            }
        }
        defer { launching = nil }
        let apiUrl = session.serverURL
        var bridge: AppBridge?
        var offline = false
        do {
            var launch: LaunchResponse
            do { launch = try await session.api.launch(appId: app.id) } catch let e as APIError where e.code == "privacy_changed" {
                guard let changed = e.deploymentId, await Ask.wider(app: app, changes: e.details) else { return }
                try await session.api.agree(appId: app.id, deploymentId: changed)
                launch = try await session.api.launch(appId: app.id)
            }
            // Asked once per app, before any of it runs. The new answer changes what the launch says about them.
            if launch.permissions.profile == nil, let share = await Ask.profile(app: app, me: session.me) {
                try await session.api.setPermission("profile", share, appId: app.id)
                launch = try await session.api.launch(appId: app.id)
            }
            let cached = try await cache.install(appId: app.id, launch: launch, apiUrl: apiUrl, api: session.api)
            bridge = AppBridge(appId: app.id, appName: app.name, role: launch.role, deploymentNumber: cached.number, user: launch.user,
                               apiUrl: apiUrl, device: cached.capabilities?.device ?? [], api: session.api, token: launch.appToken, expiresAt: launch.appTokenExpiresAt)
            bridge?.space = launch.space
            bridge?.permissions = launch.permissions
            bridge?.accent = app.design.fill.main
        } catch is CancellationError {
            return
        } catch let e as APIError where e.isOffline {
            // Offline: open the version saved on the phone. Without a token its data calls fail; the UI says so.
            if app.blocked != nil {
                openError = app.closedForAge
                return
            }
            guard let cached = cache.cached(appId: app.id) else {
                openError = "You're offline and \(app.name) hasn't been opened on this phone yet."
                return
            }
            offline = true
            bridge = AppBridge(appId: app.id, appName: app.name, role: app.role, deploymentNumber: cached.number, user: session.me.map { me in
                let shares = app.role == "owner" || cached.permissions?.profile == true
                return AppUser(id: me.id, displayName: shares ? me.displayName : nil, picture: shares ? me.picture : nil)
            },
                               apiUrl: apiUrl, device: cached.capabilities?.device ?? [], api: session.api, token: "", expiresAt: "1970-01-01T00:00:00Z")
            bridge?.permissions = cached.permissions ?? AppPermissions()
        } catch {
            openError = error.localizedDescription
            return
        }

        let runningApp = start(app, key: app.id, bridge: bridge, offline: offline, present: present)
        // Switching groups: opening that group makes it the one the app opens in next, then the app reopens there.
        bridge?.onOpenSpace = { [weak self, weak runningApp] spaceId in
            _ = try await session.api.launch(appId: app.id, spaceId: spaceId)
            guard let self, let runningApp else { return }
            await self.reload(runningApp, session: session)
        }
        // It went live while they had it open, and it shows more: opening it again asks.
        bridge?.onPrivacyChanged = { [weak self, weak runningApp] in
            guard let self, let runningApp else { return }
            if self.presented === runningApp { Task { await self.reload(runningApp, session: session) } } else { self.close(runningApp) }
        }
        log("opened \(app.slug) (version \(runningApp.bridge?.deploymentNumber ?? 0)\(offline ? ", offline" : ""))")
    }

    /// Puts an app on screen in a (pre-warmed) web view, served from the cache entry `key`.
    @discardableResult
    private func start(_ app: AppSummary, key: String, bridge: AppBridge?, offline: Bool, present: Bool = true) -> RunningApp {
        let view = spare ?? makeWebView()
        spare = nil
        view.stay.host = key.lowercased() // URLs lowercase their host
        let runningApp = RunningApp(id: key, summary: app, webView: view, bridge: bridge, offline: offline)
        if let bridge {
            bridge.webView = view
            view.configuration.userContentController.add(WeakMessageHandler(bridge), name: "lineform")
            bridge.onHome = { [weak self] in self?.presented = nil }
            bridge.onTitle = { [weak runningApp] in runningApp?.title = $0 }
            bridge.onStarted = { [weak runningApp] in
                runningApp?.started = true
                runningApp?.didntStart = false
            }
            bridge.onAppError = { [weak runningApp] in runningApp?.lastError = $0 }
        }
        view.load(URLRequest(url: URL(string: "\(SchemeHandler.scheme)://\(key)/")!))
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.startTimeout) { [weak runningApp] in
            if let r = runningApp, !r.started { r.didntStart = true }
        }
        running[key] = runningApp
        evictIfNeeded(keeping: key)
        if present { presented = runningApp }
        prewarm()
        return runningApp
    }

#if LIVE_PREVIEWS
    // MARK: Live preview (builds sent from the desktop app or web editor; preview data only)

    private var watchers: [String: Task<Void, Never>] = [:]
    private var consoleBuffers: [String: [[String: String]]] = [:]

    func openPreview(_ app: AppSummary, session: Session) async {
        openError = nil
        let key = "dev-\(app.id)"
        if let existing = running[key] {
            existing.lastUsed = Date()
            presented = existing
            return
        }
        opening = app.id
        defer { opening = nil }
        do {
            let build = try await session.api.devBuild(appId: app.id)
            _ = try cache.installDev(appId: app.id, build: build, apiUrl: session.serverURL)
            let bridge = AppBridge(appId: app.id, appName: app.name, role: build.role, deploymentNumber: build.build, user: session.me.map { AppUser(id: $0.id, displayName: $0.displayName, picture: $0.picture) },
                                   apiUrl: session.serverURL, device: build.capabilities?.device ?? [], api: session.api,
                                   token: build.appToken, expiresAt: build.appTokenExpiresAt)
            bridge.env = "preview"
            bridge.refresh = { [api = session.api] in
                let s = try await api.devBuildStatus(appId: app.id, token: true)
                return TokenResponse(appToken: s.appToken ?? "", appTokenExpiresAt: s.appTokenExpiresAt ?? "")
            }
            bridge.onConsole = { [weak self] level, text in
                guard let self else { return }
                var lines = self.consoleBuffers[app.id, default: []]
                if lines.count < 100 { lines.append(["level": level, "text": text, "at": ISO8601DateFormatter().string(from: Date())]) }
                self.consoleBuffers[app.id] = lines
            }
            let r = start(app, key: key, bridge: bridge, offline: false)
            r.previewBuild = build.build
            watch(r, appId: app.id, session: session)
            log("opened preview of \(app.slug) (build \(build.build))")
        } catch is CancellationError {
        } catch {
            openError = error.localizedDescription
        }
    }

    /// While a preview is on screen, check for a newer build every 1.5 s and reload when there is one.
    private func watch(_ r: RunningApp, appId: String, session: Session) {
        watchers[r.id]?.cancel()
        watchers[r.id] = Task { [weak self, weak r] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(1500))
                guard let self, let r else { return }
                if let lines = self.consoleBuffers.removeValue(forKey: appId), !lines.isEmpty {
                    try? await session.api.sendConsole(appId: appId, lines: lines)
                }
                guard self.presented?.id == r.id, let current = r.previewBuild,
                      let status = try? await session.api.devBuildStatus(appId: appId), status.build > current,
                      let build = try? await session.api.devBuild(appId: appId),
                      (try? self.cache.installDev(appId: appId, build: build, apiUrl: session.serverURL)) != nil else { continue }
                r.previewBuild = build.build
                r.bridge?.deploymentNumber = build.build
                r.started = false
                r.lastError = nil
                r.webView.reload()
                log("preview of \(r.summary.slug) reloaded (build \(build.build))")
            }
        }
    }
#endif

    /// Accepts an invite (a link like …/invite/<token> or lineform://invite/<token>) and opens the app.
    func join(link: String, session: Session) async {
        guard let token = link.split(separator: "/").last.map(String.init), token.contains("_inv_") else {
            openError = "That isn't an invite link."
            return
        }
        do {
            // In a "connections" app the link also has you share with whoever sent it: say so, and let them turn it down.
            var connectUs = true
            let invite = try await session.api.invite(token: token)
            // A link alone doesn't put them in. Someone too young gets the server's answer instead.
            if invite.blocked == nil, invite.alreadyIn == nil, invite.usable {
                guard await Ask.join(invite) else { return }
            }
            if invite.connectUs == true, invite.usable, invite.blocked == nil {
                guard let choice = await NativeUI.askToConnect(with: invite.invitedBy, app: invite.app.name, alreadyIn: invite.alreadyIn != nil) else { return }
                connectUs = choice
            }
            let (appId, pending) = try await session.api.acceptInvite(token: token, connectUs: connectUs)
            if pending {
                openError = "You've asked to join. The app shows up in your library once someone lets you in."
                return
            }
            let list = try await session.api.apps()
            if let app = (list.owned + list.shared).first(where: { $0.id == appId }) {
                log("joined \(app.slug) from an invite")
                await open(app, session: session)
            }
        } catch {
            openError = error.localizedDescription
        }
    }

    /// Coming back to the hub with an app open: note a newer version instead of swapping it mid-use.
    func checkForUpdate(_ app: RunningApp, session: Session) async {
        guard !app.offline, let latest = try? await session.api.app(id: app.id, timeout: 3),
              let live = latest.liveDeploymentNumber, live > app.deploymentNumber else { return }
        app.updateAvailable = live
        log("version \(live) of \(app.summary.slug) is available")
    }

    func reload(_ app: RunningApp, session: Session) async {
        #if LIVE_PREVIEWS
        let preview = app.previewBuild != nil
        close(app)
        if preview { return await openPreview(app.summary, session: session) }
        #else
        close(app)
        #endif
        await open(app.summary, session: session)
    }

    /// Stops an app (frees its web view).
    func close(_ app: RunningApp) {
        #if LIVE_PREVIEWS
        watchers.removeValue(forKey: app.id)?.cancel()
        #endif
        app.webView.configuration.userContentController.removeScriptMessageHandler(forName: "lineform")
        running[app.id] = nil
        if presented?.id == app.id { presented = nil }
    }

    func closeAll() {
        running.values.forEach(close)
    }

    /// Removes what this phone kept for these apps: reminders, pictures and what they stored. For a deleted account.
    func forget(_ apps: [AppSummary]) async {
        closeAll()
        cache.saveLibrary([])
        for a in apps {
            await Reminders.shared.removeAll(appId: a.id)
            snapshots.remove(a.id)
        }
        await WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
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
    print("LINEFORM: \(message)")
    fflush(stdout)
}
