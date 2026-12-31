import BackgroundTasks
import SwiftUI
import UserNotifications

@main
struct LineformApp: App {
    @StateObject private var session = Session()
    @StateObject private var host = AppHost()
    @StateObject private var reminders = Reminders.shared

    init() {
        // Set before launch finishes, so taps on notifications that launched the hub are delivered.
        UNUserNotificationCenter.current().delegate = Reminders.shared
        // Pull to refresh shows the header's logo drawing itself instead of the system's spinner (HubHeader).
        UIRefreshControl.appearance().tintColor = .clear
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTask, using: nil) { task in
            Task { @MainActor in
                await Reminders.shared.refresh()
                Self.scheduleRefresh()
                task.setTaskCompleted(success: true)
            }
        }
    }

    static let refreshTask = "lineform.reminders.refresh"

    /// Asks iOS for a background wake-up in a few hours to keep the week of reminders topped up.
    static func scheduleRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 3600)
        try? BGTaskScheduler.shared.submit(request)
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .font(.hub(.body))
                .tint(.brandText)
                .environmentObject(session)
                .environmentObject(host)
                .environmentObject(reminders)
                .environmentObject(host.cards)
                .environmentObject(host.snapshots)
                .environmentObject(host.state)
                .environment(\.serverURL, session.serverURL)
                .task {
                    Reminders.shared.session = session
                    await session.restore()
                }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @Environment(\.scenePhase) private var scenePhase
    @Namespace private var zoom

    @State private var pendingFriend: URL?

    var body: some View {
        Group {
            switch session.state {
            case .loading:
                if let app = host.reopening { LaunchSplash(design: app.design) } else { HubLoading() }
            case .signedOut:
                SignInView()
            case .signedIn where session.me?.needsName == true:
                YourNameView()
            case .signedIn where session.me?.needsAge == true:
                YourAgeView()
            case .signedIn:
                LibraryView()
                    .environment(\.zoomNamespace, zoom)
                    .onAppear { host.prewarm() }
                    // Opening the last app at launch: its splash covers the library until the app is up.
                    .overlay { if let app = host.reopening { LaunchSplash(design: app.design).transition(.identity) } }
                    .task {
                        guard let app = host.reopening else { return }
                        await host.open(app, session: session, animated: false)
                        try? await Task.sleep(for: .milliseconds(400))
                        host.objectWillChange.send()
                        host.reopening = nil
                    }
            }
        }
        // Opening an app grows its icon into the app (and swiping down shrinks it back), iOS 18+. The cover stays up
        // while switching apps with the dial, so one app turns into the next instead of closing and reopening.
        .fullScreenCover(isPresented: Binding(get: { host.presented != nil || host.launching != nil }, set: { if !$0 { host.presented = nil; host.launching = nil } })) {
            AppStage().modifier(ZoomDestination(id: host.zoomSource ?? "", ns: zoom))
                .interactiveDismissDisabled() // no swiping an app away by accident; the panel has the way back
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await Reminders.shared.refresh() } }
            if phase == .background {
                LineformApp.scheduleRefresh()
                if let app = host.presented { host.snapshots.capture(app) }
            }
            guard phase == .active, let app = host.presented else { return }
            Task { await host.checkForUpdate(app, session: session) }
            app.bridge?.checkIntroductions()
        }
        .onChange(of: session.state) { _, state in
            if state == .signedIn { Task { await Reminders.shared.refresh() }; openFriendLink() }
        }
        .onOpenURL { url in
            guard url.scheme == "lineform" else { return }
            if url.host == "friend" { pendingFriend = url; openFriendLink() }
            guard url.host == "invite" else { return }
            Task { await host.join(link: url.absoluteString, session: session) }
        }
        // Tapping a reminder opens its app.
        .onReceive(Reminders.shared.$openRequest.compactMap { $0 }) { appId in
            Reminders.shared.openRequest = nil
            Task {
                let list = (try? await session.api.apps()).map { $0.owned + $0.shared } ?? host.cache.savedLibrary()
                if let app = list.first(where: { $0.id == appId }) { await host.open(app, session: session) }
            }
        }
        .task {
            // Not tied to the view's task: SwiftUI would cancel it when the sign-in state changes mid-way.
            ProfilePage.context = (session, host)
            #if DEBUG
            guard !Self.autopilotStarted else { return }
            Self.autopilotStarted = true
            Task { await autopilot() }
            #endif
        }
    }

    /// Once signed in: a link can open the app before that.
    private func openFriendLink() {
        guard session.state == .signedIn, let url = pendingFriend else { return }
        pendingFriend = nil
        Task { try? await Task.sleep(for: .milliseconds(300)); FriendLinkPage.open(url, session: session) }
    }

    #if DEBUG
    private static var autopilotStarted = false
    #endif

#if DEBUG
    /// For automated runs (run.sh): sign in and open an app from launch arguments. Does nothing otherwise.
    private func autopilot() async {
        let defaults = UserDefaults.standard
        guard ["LineformDevEmail", "LineformOpenApp", "LineformOpenPreview", "LineformJoinLink"].contains(where: { defaults.string(forKey: $0) != nil }) else { return }
        while session.state == .loading { try? await Task.sleep(for: .milliseconds(100)) }
        if session.state == .signedOut, let email = defaults.string(forKey: "LineformDevEmail") {
            do {
                try await session.signIn(email: email, server: session.serverURL)
                log("signed in as \(email)")
            } catch {
                log("sign-in failed: \(error.localizedDescription)")
            }
        }
        guard session.state == .signedIn else { return }
        if let link = defaults.string(forKey: "LineformJoinLink") {
            if link.hasPrefix("lineform://friend/"), let url = URL(string: link) { pendingFriend = url; return openFriendLink() }
            await host.join(link: link, session: session) // what opening lineform://invite/<token> does
            return
        }
        #if LIVE_PREVIEWS
        if let slug = defaults.string(forKey: "LineformOpenPreview") {
            guard let app = (try? await session.api.apps()).flatMap({ ($0.owned + $0.shared).first { $0.slug == slug } }) else { return }
            await host.openPreview(app, session: session)
            return
        }
        #endif
        guard let slug = defaults.string(forKey: "LineformOpenApp") else { return }
        let list = (try? await session.api.apps()).map { $0.owned + $0.shared } ?? host.cache.savedLibrary()
        guard let app = list.first(where: { $0.slug == slug }) else { return }
        await host.open(app, session: session)

        // Optionally use the app like a finger would (type into its form and tap its button), then go home.
        guard let running = host.running[app.id] else { return }
        for _ in 0..<50 where !running.started { try? await Task.sleep(for: .milliseconds(200)) }
        log(running.started ? "app started" : "app didn't start")
        if let text = defaults.string(forKey: "LineformAutoAdd") {
            try? await Task.sleep(for: .seconds(1))
            let literal = (try? JSONSerialization.data(withJSONObject: text, options: .fragmentsAllowed)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
            let js = """
            (() => {
              const input = document.querySelector('input');
              const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              set.call(input, \(literal));
              input.dispatchEvent(new Event('input', { bubbles: true }));
              [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add').click();
            })()
            """
            _ = try? await running.webView.evaluateJavaScript(js)
            try? await Task.sleep(for: .seconds(2))
            log("added \(text)")
        }
        if let label = defaults.string(forKey: "LineformAutoTap") {
            try? await Task.sleep(for: .seconds(1))
            let literal = (try? JSONSerialization.data(withJSONObject: label, options: .fragmentsAllowed)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
            _ = try? await running.webView.evaluateJavaScript("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === \(literal))?.click()")
            log("tapped \(label)")
        }
        if let label = defaults.string(forKey: "LineformAutoTap2") {
            try? await Task.sleep(for: .seconds(1.5))
            let literal = (try? JSONSerialization.data(withJSONObject: label, options: .fragmentsAllowed)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
            _ = try? await running.webView.evaluateJavaScript("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === \(literal))?.click()")
            log("tapped \(label)")
        }
        if defaults.bool(forKey: "LineformLogSafeArea") {
            try? await Task.sleep(for: .seconds(1))
            let js = "(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;padding-bottom:env(safe-area-inset-bottom)'; document.body.append(d); const v = getComputedStyle(d).paddingBottom; d.remove(); return v; })()"
            let css = (try? await running.webView.evaluateJavaScript(js)) as? String ?? "?"
            log("safe area bottom: page sees \(css), web view reports \(running.webView.safeAreaInsets.bottom)")
        }
        if defaults.bool(forKey: "LineformTestReminderDone") {
            // Press "Taken" on today's reminder, as if from the lock screen, after the app has set it up.
            try? await Task.sleep(for: .seconds(4))
            log("reminders pending before: \(await Reminders.shared.pendingCount())")
            await Reminders.shared.handleDone(appId: app.id, ruleId: "daily-dose", day: Reminders.day())
            log("reminders pending after: \(await Reminders.shared.pendingCount())")
        }
        if defaults.bool(forKey: "LineformAutoHome") {
            host.presented = nil
            log("back to library")
            let wait = defaults.integer(forKey: "LineformAutoReopenAfter")
            if wait > 0 {
                try? await Task.sleep(for: .seconds(wait))
                await host.open(app, session: session)
                log("reopened \(app.slug) (version \(host.presented?.deploymentNumber ?? 0))")
            }
        }
    }
#endif
}

/// The open app. Switching with the dial swaps it underneath a bloom (AppHost.switchTo) instead of closing the
/// screen, so one app becomes the next without a trip through the library.
struct AppStage: View {
    @EnvironmentObject private var host: AppHost
    @State private var last: RunningApp?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let app = host.presented {
                RunnerView(app: app).id(app.id)
            } else if let app = host.launching {
                LaunchSplash(design: app.design)
            } else if let app = last {
                RunnerView(app: app).id(app.id) // while the screen closes
            }
        }
        .overlay {
            if let bloom = host.bloom { BloomView(bloom: bloom).id(bloom.id).allowsHitTesting(false) }
        }
        .onChange(of: host.presented?.id, initial: true) { _, _ in if let p = host.presented { last = p } }
        .task(id: host.presented?.id) {
            // Once the opening animation is over.
            guard host.presented != nil, (try? await Task.sleep(for: .seconds(1))) != nil else { return }
            host.presented?.bridge?.checkIntroductions()
        }
    }
}

/// An app's splash while it loads: its icon's background filling the screen, with its mark. Opening zooms from the
/// library icon into this, switching blooms into it, and the app dissolves in over it once it has drawn.
struct LaunchSplash: View {
    let design: IconDesign
    var body: some View {
        GeometryReader { g in
            ZStack {
                IconFillView(design: design, size: max(g.size.width, g.size.height))
                SymbolView(design: design, box: 170 * design.size)
            }
            .frame(width: g.size.width, height: g.size.height)
        }
        .ignoresSafeArea()
    }
}

/// The chosen app's icon growing from its spot on the dial to fill the screen, then dissolving into the app.
private struct BloomView: View {
    let bloom: AppHost.Bloom
    @State private var grown = false
    private let start: CGFloat = 62

    var body: some View {
        GeometryReader { g in
            let w = grown ? g.size.width : start, h = grown ? g.size.height : start
            ZStack {
                IconFillView(design: bloom.design, size: max(w, h))
                SymbolView(design: bloom.design, box: (grown ? 170 : start) * bloom.design.size)
                    .scaleEffect(bloom.ready ? 1.25 : 1)
            }
            .frame(width: w, height: h)
            .clipShape(RoundedRectangle(cornerRadius: grown ? 56 : start * 0.27, style: .continuous))
            .position(grown ? CGPoint(x: g.size.width / 2, y: g.size.height / 2) : bloom.from)
            .opacity(bloom.ready ? 0 : 1)
        }
        .ignoresSafeArea()
        .animation(.easeOut(duration: 0.32), value: bloom.ready)
        .onAppear { withAnimation(.spring(response: 0.42, dampingFraction: 0.84)) { grown = true } }
    }
}
