import BackgroundTasks
import SwiftUI
import UserNotifications

@main
struct EuclidApp: App {
    @StateObject private var session = Session()
    @StateObject private var host = AppHost()
    @StateObject private var reminders = Reminders.shared

    init() {
        // Set before launch finishes, so taps on notifications that launched the hub are delivered.
        UNUserNotificationCenter.current().delegate = Reminders.shared
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTask, using: nil) { task in
            Task { @MainActor in
                await Reminders.shared.refresh()
                Self.scheduleRefresh()
                task.setTaskCompleted(success: true)
            }
        }
    }

    static let refreshTask = "euclid.reminders.refresh"

    /// Asks iOS for a background wake-up in a few hours to keep the week of reminders topped up.
    static func scheduleRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 3600)
        try? BGTaskScheduler.shared.submit(request)
    }

    var body: some Scene {
        WindowGroup {
            RootView()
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

    var body: some View {
        Group {
            switch session.state {
            case .loading:
                ProgressView()
            case .signedOut:
                SignInView()
            case .signedIn:
                LibraryView()
                    .environment(\.zoomNamespace, zoom)
                    .onAppear { host.prewarm() }
            }
        }
        // Opening an app grows its icon into the app (and swiping down shrinks it back), iOS 18+. The cover stays up
        // while switching apps with the dial, so one app turns into the next instead of closing and reopening.
        .fullScreenCover(isPresented: Binding(get: { host.presented != nil }, set: { if !$0 { host.presented = nil } })) {
            AppStage().modifier(ZoomDestination(id: host.zoomSource ?? "", ns: zoom))
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await Reminders.shared.refresh() } }
            if phase == .background {
                EuclidApp.scheduleRefresh()
                if let app = host.presented { host.snapshots.capture(app) }
            }
            guard phase == .active, let app = host.presented else { return }
            Task { await host.checkForUpdate(app, session: session) }
        }
        .onChange(of: session.state) { _, state in
            if state == .signedIn { Task { await Reminders.shared.refresh() } }
        }
        .onOpenURL { url in
            guard url.scheme == "euclid", url.host == "invite" else { return }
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
            guard !Self.autopilotStarted else { return }
            Self.autopilotStarted = true
            Task { await autopilot() }
        }
    }

    private static var autopilotStarted = false

    /// For automated runs (run.sh): sign in and open an app from launch arguments. Does nothing otherwise.
    private func autopilot() async {
        let defaults = UserDefaults.standard
        guard ["EuclidDevEmail", "EuclidOpenApp", "EuclidOpenPreview", "EuclidJoinLink"].contains(where: { defaults.string(forKey: $0) != nil }) else { return }
        while session.state == .loading { try? await Task.sleep(for: .milliseconds(100)) }
        if session.state == .signedOut, let email = defaults.string(forKey: "EuclidDevEmail") {
            do {
                try await session.signIn(email: email, server: session.serverURL)
                log("signed in as \(email)")
            } catch {
                log("sign-in failed: \(error.localizedDescription)")
            }
        }
        guard session.state == .signedIn else { return }
        if let link = defaults.string(forKey: "EuclidJoinLink") {
            await host.join(link: link, session: session) // what opening euclid://invite/<token> does
            return
        }
        if let slug = defaults.string(forKey: "EuclidOpenPreview") {
            guard let app = (try? await session.api.apps()).flatMap({ ($0.owned + $0.shared).first { $0.slug == slug } }) else { return }
            await host.openPreview(app, session: session)
            return
        }
        guard let slug = defaults.string(forKey: "EuclidOpenApp") else { return }
        let list = (try? await session.api.apps()).map { $0.owned + $0.shared } ?? host.cache.savedLibrary()
        guard let app = list.first(where: { $0.slug == slug }) else { return }
        await host.open(app, session: session)

        // Optionally use the app like a finger would (type into its form and tap its button), then go home.
        guard let running = host.running[app.id] else { return }
        for _ in 0..<50 where !running.started { try? await Task.sleep(for: .milliseconds(200)) }
        log(running.started ? "app started" : "app didn't start")
        if let text = defaults.string(forKey: "EuclidAutoAdd") {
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
        if let label = defaults.string(forKey: "EuclidAutoTap") {
            try? await Task.sleep(for: .seconds(1))
            let literal = (try? JSONSerialization.data(withJSONObject: label, options: .fragmentsAllowed)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
            _ = try? await running.webView.evaluateJavaScript("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === \(literal))?.click()")
            log("tapped \(label)")
        }
        if let label = defaults.string(forKey: "EuclidAutoTap2") {
            try? await Task.sleep(for: .seconds(1.5))
            let literal = (try? JSONSerialization.data(withJSONObject: label, options: .fragmentsAllowed)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
            _ = try? await running.webView.evaluateJavaScript("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === \(literal))?.click()")
            log("tapped \(label)")
        }
        if defaults.bool(forKey: "EuclidLogSafeArea") {
            try? await Task.sleep(for: .seconds(1))
            let js = "(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;padding-bottom:env(safe-area-inset-bottom)'; document.body.append(d); const v = getComputedStyle(d).paddingBottom; d.remove(); return v; })()"
            let css = (try? await running.webView.evaluateJavaScript(js)) as? String ?? "?"
            log("safe area bottom: page sees \(css), web view reports \(running.webView.safeAreaInsets.bottom)")
        }
        if defaults.bool(forKey: "EuclidTestReminderDone") {
            // Press "Taken" on today's reminder, as if from the lock screen, after the app has set it up.
            try? await Task.sleep(for: .seconds(4))
            log("reminders pending before: \(await Reminders.shared.pendingCount())")
            await Reminders.shared.handleDone(appId: app.id, ruleId: "daily-dose", day: Reminders.day())
            log("reminders pending after: \(await Reminders.shared.pendingCount())")
        }
        if defaults.bool(forKey: "EuclidAutoHome") {
            host.presented = nil
            log("back to library")
            let wait = defaults.integer(forKey: "EuclidAutoReopenAfter")
            if wait > 0 {
                try? await Task.sleep(for: .seconds(wait))
                await host.open(app, session: session)
                log("reopened \(app.slug) (version \(host.presented?.deploymentNumber ?? 0))")
            }
        }
    }
}

/// The open app, and the turn from one app to the next when switching with the dial: the next app swings in over the
/// current one, around the top-right corner (where the dial is), while the current one sinks back underneath.
struct AppStage: View {
    @EnvironmentObject private var host: AppHost
    @State private var last: RunningApp?
    /// Stacking: the app shown most recently is on top, so the outgoing one stays underneath until it's covered.
    @State private var layer: [String: Double] = [:]

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let app = host.presented ?? last {
                RunnerView(app: app)
                    .id(app.id)
                    .zIndex(layer[app.id] ?? 0)
                    .transition(.dialTurn)
            }
        }
        .animation(.spring(response: 0.5, dampingFraction: 0.88), value: host.presented?.id)
        .onChange(of: host.presented?.id, initial: true) { _, id in
            guard let p = host.presented, let id else { return }
            last = p
            layer[id] = (layer.values.max() ?? 0) + 1
        }
    }
}

private struct SwingIn: ViewModifier {
    let angle: Double
    func body(content: Content) -> some View {
        content
            .rotationEffect(.degrees(angle), anchor: .topTrailing)
            .shadow(color: .black.opacity(angle == 0 ? 0 : 0.45), radius: 40)
    }
}

private struct SinkBack: ViewModifier {
    let amount: Double
    func body(content: Content) -> some View {
        content
            .overlay(Color.black.opacity(amount * 0.5).ignoresSafeArea().allowsHitTesting(false))
            .scaleEffect(1 - amount * 0.08, anchor: .topTrailing)
    }
}

extension AnyTransition {
    /// Like turning a dial: the next app swings in from the side, pivoting on the top-right corner, over the last one.
    static var dialTurn: AnyTransition {
        .asymmetric(
            insertion: .modifier(active: SwingIn(angle: -38), identity: SwingIn(angle: 0)),
            removal: .modifier(active: SinkBack(amount: 1), identity: SinkBack(amount: 0))
        )
    }
}
