import AuthenticationServices
import SwiftUI
import WebKit

// MARK: - Sign in

struct SignInView: View {
    @EnvironmentObject private var session: Session
    @State private var email = ""
    @State private var server = ""
    @State private var error: String?
    @State private var busy = false
    @State private var methods: API.Methods?

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            VStack(spacing: 6) {
                Text("Euclid").font(.hub(.largeTitle).bold())
                Text("Your apps, without the infrastructure.").foregroundStyle(.secondary)
            }
            if methods?.google == true {
                Button {
                    Task {
                        busy = true
                        defer { busy = false }
                        do { try await session.signInWithGoogle(server: server) } catch is CancellationError {} catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {} catch { self.error = error.localizedDescription }
                    }
                } label: {
                    Text("Continue with Google").frame(maxWidth: .infinity).padding(.vertical, 4)
                }
                .buttonStyle(.borderedProminent)
                .disabled(busy)
            }
            if methods?.dev != false {
            VStack(spacing: 12) {
                TextField("Email", text: $email)
                    .textContentType(.emailAddress).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Server", text: $server)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            .textFieldStyle(.roundedBorder)
            Button {
                Task {
                    busy = true
                    defer { busy = false }
                    do { try await session.signIn(email: email, server: server) } catch { self.error = error.localizedDescription }
                }
            } label: {
                Text(busy ? "Signing in…" : "Sign in").frame(maxWidth: .infinity).padding(.vertical, 4)
            }
            .buttonStyle(.borderedProminent)
            .disabled(busy || email.isEmpty)
            Text("Development sign-in, for a local server.").font(.hub(.caption)).foregroundStyle(.tertiary)
            } else {
                TextField("Server", text: $server)
                    .textFieldStyle(.roundedBorder).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red).multilineTextAlignment(.center) }
            Spacer()
        }
        .padding(28)
        .onAppear { server = session.serverURL }
        // Which buttons to show depends on the server (Google in production, dev sign-in locally).
        .task(id: server) {
            try? await Task.sleep(for: .milliseconds(400))
            methods = try? await (URL(string: server).map { API(baseURL: $0, token: nil) })?.methods()
        }
    }
}

// MARK: - About an app (the library is in Library.swift)

/// What an app connects to. There are no permission prompts for these (ADR-025); this is how people know.
struct AboutView: View {
    let app: AppSummary
    let names: [String: String]

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 14) {
                        IconView(design: app.design, size: 48)
                        VStack(alignment: .leading) {
                            Text(app.name).font(.hub(.headline))
                            Text(app.role == "owner" ? "Yours" : "Shared with you").font(.hub(.subheadline)).foregroundStyle(.secondary)
                        }
                    }
                }
                let c = app.capabilities ?? Capabilities(connects: [], services: [], reads: [], device: [])
                Section("Connections") {
                    if c.connects.isEmpty && c.services.isEmpty && c.reads.isEmpty && c.device.isEmpty {
                        Text("Doesn't connect to anything outside Euclid.").foregroundStyle(.secondary)
                    }
                    if !c.connects.isEmpty { row("Connects to", c.connects.map { $0.replacingOccurrences(of: "*.", with: "") }) }
                    if !c.services.isEmpty { row("Through Euclid", c.services) }
                    if !c.reads.isEmpty { row("Reads data from", c.reads.map { names[$0] ?? "another app" }) }
                    if c.device.contains("location") { row("Uses", ["your location"]) }
                }
            }
            .navigationTitle("About").navigationBarTitleDisplayMode(.inline)
        }
    }

    private func row(_ label: String, _ values: [String]) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.hub(.caption)).foregroundStyle(.secondary)
            Text(values.joined(separator: ", "))
        }
    }
}

extension Color {
    init?(hex: String?) {
        guard let hex, hex.hasPrefix("#"), hex.count == 7, let v = Int(hex.dropFirst(), radix: 16) else { return nil }
        self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }
}

// MARK: - Running an app

struct RunnerView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @ObservedObject var app: RunningApp
    @StateObject private var wheel = WheelModel()
    @State private var panelOpen = false

    var body: some View {
        ZStack(alignment: .bottom) {
            // Full screen, except that the keyboard pushes the bottom up, like a native screen: the app shrinks to the
            // space above the keyboard, so its footers and focused fields stay visible.
            WebViewContainer(webView: app.webView).ignoresSafeArea(.container)

            // The splash the app opened into, dissolving once the app has drawn.
            LaunchSplash(design: app.summary.design)
                .opacity(app.started || app.didntStart ? 0 : 1)
                .animation(.easeOut(duration: 0.35), value: app.started)
                .allowsHitTesting(false)
            if app.didntStart && !app.started {
                notice(title: "This app didn't start.", detail: app.lastError ?? "It may have a bug in this version.")
            }
            VStack(spacing: 8) {
                if app.offline {
                    banner("You're offline. Showing the version saved on this phone; changes won't save.", tint: .orange)
                }
                if let build = app.previewBuild {
                    Text("Live preview · build \(build) · test data").font(.hub(.caption2).weight(.medium)).padding(.horizontal, 10).padding(.vertical, 5)
                        .background(.ultraThinMaterial, in: Capsule())
                }
                if let version = app.updateAvailable {
                    Button { Task { await host.reload(app, session: session) } } label: {
                        HStack {
                            Image(systemName: "arrow.clockwise")
                            Text("Version \(version) is ready. Tap to update.")
                        }
                        .font(.hub(.footnote).weight(.medium)).padding(12).frame(maxWidth: .infinity)
                        .background(Color.accentColor, in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(.white)
                    }
                    .buttonStyle(.plain)
                }
                if let error = app.lastError, app.started {
                    errorToast(error)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 8)
        }
        // The hub's control: top-right, centered in the row under the status bar (docs/ios.md).
        .overlay { AppPanel(app: app, open: $panelOpen) }
        .task {
            // For automated runs (sim screenshots): EuclidAppScreen = panel | dial.
            guard let screen = UserDefaults.standard.string(forKey: "EuclidAppScreen") else { return }
            try? await Task.sleep(for: .seconds(3))
            if screen == "panel" { withAnimation { panelOpen = true } }
            if screen.hasPrefix("switch:"), let target = host.cache.savedLibrary().first(where: { $0.slug == String(screen.dropFirst(7)) }) {
                log("switching to \(target.slug)")
                await host.switchTo(target, from: CGPoint(x: 170, y: 330), session: session)
            }
            if screen == "dial" {
                let w = UIScreen.main.bounds.width
                let top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows.first?.safeAreaInsets.top }.first ?? 59
                let apps = host.cache.savedLibrary().filter { $0.id != app.summary.id && $0.liveDeploymentId != nil }
                wheel.begin(items: Array(apps.prefix(5)), pivot: CGPoint(x: w - 12 - AppCapsule.size.width / 2, y: top + AppCapsule.rowHeight / 2))
                let p = wheel.position(min(2, max(0, apps.count - 1)))
                wheel.move(to: CGPoint(x: wheel.pivot.x + (p.x - wheel.pivot.x) * 1.1, y: wheel.pivot.y + (p.y - wheel.pivot.y) * 1.1))
            }
        }
        .overlay { WheelOverlay(model: wheel) }
        // The hub's control: the app's own icon, top-right in the row under the status bar (docs/ios.md).
        .overlay(alignment: .topTrailing) {
            AppCapsule(app: app, wheel: wheel, panelOpen: $panelOpen)
                .padding(.top, (AppCapsule.rowHeight - AppCapsule.size.height) / 2)
                .padding(.trailing, 12)
        }
        .statusBarHidden(false)
    }

    private func notice(title: String, detail: String) -> some View {
        VStack(spacing: 12) {
            Text(title).font(.hub(.headline))
            Text(detail).font(.hub(.footnote)).foregroundStyle(.secondary).multilineTextAlignment(.center)
            HStack {
                Button("Reload") { Task { await host.reload(app, session: session) } }.buttonStyle(.borderedProminent)
                Button("Library") { host.presented = nil }.buttonStyle(.bordered)
            }
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemBackground))
    }

    private func errorToast(_ message: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.yellow)
            VStack(alignment: .leading, spacing: 6) {
                Text("Something went wrong in this app.").font(.hub(.footnote).weight(.medium))
                Text(message).font(.hub(.caption2)).foregroundStyle(.white.opacity(0.7)).lineLimit(2)
                Button("Reload") { Task { await host.reload(app, session: session) } }.font(.hub(.footnote).weight(.semibold))
            }
            Spacer()
            Button { app.lastError = nil } label: { Image(systemName: "xmark") }.accessibilityLabel("Dismiss")
        }
        .foregroundStyle(.white)
        .padding(12)
        .background(Color.black.opacity(0.85), in: RoundedRectangle(cornerRadius: 16))
    }

    private func banner(_ text: String, tint: Color) -> some View {
        Text(text).font(.hub(.caption)).padding(10).frame(maxWidth: .infinity)
            .background(tint.opacity(0.9), in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(.white)
    }
}

/// Hosts a running app's existing web view (it outlives this view, so its state survives going back to the library).
struct WebViewContainer: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> UIView {
        let container = UIView()
        container.backgroundColor = .systemBackground
        return container
    }

    func updateUIView(_ container: UIView, context: Context) {
        guard webView.superview !== container else { return }
        webView.removeFromSuperview()
        webView.frame = container.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(webView)
    }
}

// MARK: - Account

struct AccountView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @EnvironmentObject private var state: HubState
    @State private var inviteLink = ""

    var body: some View {
        NavigationStack {
            List {
                Section("Signed in as") {
                    Text(session.me?.email ?? "…")
                    LabeledContent("Server", value: session.serverURL)
                }
                Section {
                    Toggle("Open the last app when Euclid starts", isOn: $state.reopenLast)
                } footer: {
                    Text("Hold the ••• ✕ capsule in any app to switch with the wheel. Add apps to it from the library (touch and hold an app).")
                }
                Section {
                    TextField("Paste an invite link", text: $inviteLink).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Join") {
                        let link = inviteLink
                        inviteLink = ""
                        Task { await host.join(link: link, session: session) }
                    }
                    .disabled(!inviteLink.contains("eu_inv_"))
                } header: {
                    Text("Join an app")
                } footer: {
                    Text("Someone can share an app with you by sending an invite link.")
                }
                Section {
                    Button("Sign out", role: .destructive) {
                        host.closeAll()
                        Task { await session.signOut() }
                    }
                }
                Section {
                    Text("Make and change apps with the Euclid desktop app, the web editor, or the CLI.").font(.hub(.footnote)).foregroundStyle(.secondary)
                }
                Section {
                    if let url = URL(string: session.serverURL + "/third-party-notices.txt") {
                        Link("Open-source notices", destination: url)
                    }
                }
            }
            .navigationTitle("Account")
        }
    }
}
