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
                Text("Euclid").font(.largeTitle.bold())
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
            Text("Development sign-in, for a local server.").font(.caption).foregroundStyle(.tertiary)
            } else {
                TextField("Server", text: $server)
                    .textFieldStyle(.roundedBorder).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            if let error { Text(error).font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center) }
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

// MARK: - Library

struct LibraryView: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @State private var apps: AppsResponse?
    @State private var error: String?
    @State private var offline = false
    @State private var about: AppSummary?
    @State private var deleting: AppSummary?
    @Environment(\.scenePhase) private var scenePhase

    private let columns = [GridItem(.adaptive(minimum: 76, maximum: 96), spacing: 18)]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    if offline {
                        Text("You're offline. Apps open from the versions saved on this phone.").font(.footnote).padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.orange.opacity(0.15), in: RoundedRectangle(cornerRadius: 12))
                    }
                    if let message = host.openError ?? error {
                        Text(message).font(.footnote).padding(12).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.red.opacity(0.1), in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(.red)
                    }
                    if let apps {
                        let previews = (apps.owned + apps.shared).filter { Self.recentPreview($0.devBuild) }
                        if !previews.isEmpty { previewSection(previews) }
                        section("Your apps", apps.owned, empty: "No apps yet. Make one with the desktop app, the web, or `euclid create`.")
                        if !apps.shared.isEmpty { section("Shared with you", apps.shared, empty: nil) }
                    } else if error == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(20)
            }
            .navigationTitle("Euclid")
            .refreshable { await load() }
            .task { await load() }
            // Stay current without pulling down: when you come back from an app, and when the hub comes back.
            .onChange(of: host.presented?.id) { _, id in if id == nil { Task { await load() } } }
            .onChange(of: scenePhase) { _, phase in if phase == .active && host.presented == nil { Task { await load() } } }
            .alert("Delete \(deleting?.name ?? "")?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { app in
                Button("Delete", role: .destructive) {
                    Task {
                        if let running = host.running[app.id] { host.close(running) }
                        await Reminders.shared.removeAll(appId: app.id)
                        try? await session.api.deleteApp(id: app.id)
                        await load()
                    }
                }
                Button("Cancel", role: .cancel) {}
            } message: { _ in
                Text("This deletes the app, every version and all of its data, for everyone. It can't be undone.")
            }
            .sheet(item: $about) { app in
                AboutView(app: app, names: Dictionary(((apps?.owned ?? []) + (apps?.shared ?? [])).map { ($0.id, $0.name) }, uniquingKeysWith: { a, _ in a }))
                    .presentationDetents([.medium])
            }
        }
    }

    /// A preview build sent in the last hour (Show on iPhone in the desktop app or web editor).
    static func recentPreview(_ info: DevBuildInfo?) -> Bool {
        guard let info else { return false }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = iso.date(from: info.updatedAt) else { return false }
        return date.timeIntervalSinceNow > -3600
    }

    private func previewSection(_ list: [AppSummary]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Live preview").font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
            ForEach(list) { app in
                Button { Task { await host.openPreview(app, session: session) } } label: {
                    HStack(spacing: 12) {
                        AppIcon(app: app, size: 40)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(app.name).font(.body.weight(.medium))
                            Text("Build \(app.devBuild?.build ?? 0) from your editor · test data").font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if host.opening == app.id { ProgressView() } else { Image(systemName: "play.circle.fill").font(.title2).foregroundStyle(.tint) }
                    }
                    .padding(12)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Open the live preview of \(app.name)")
            }
        }
    }

    @ViewBuilder
    private func section(_ title: String, _ list: [AppSummary], empty: String?) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title).font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
            if list.isEmpty, let empty {
                Text(empty).font(.footnote).foregroundStyle(.secondary)
            } else {
                LazyVGrid(columns: columns, spacing: 22) {
                    ForEach(list) { app in
                        Button { Task { await host.open(app, session: session) } } label: { AppTile(app: app) }
                            .buttonStyle(.plain)
                            .disabled(app.liveDeploymentId == nil || host.opening != nil)
                            .accessibilityLabel(app.name)
                            .contextMenu {
                                Button { about = app } label: { Label("About \(app.name)", systemImage: "info.circle") }
                                if let running = host.running[app.id] {
                                    Button { host.close(running) } label: { Label("Restart", systemImage: "arrow.clockwise") }
                                }
                                if app.role != "member", let url = URL(string: "\(session.serverURL)/apps/\(app.id)/manage") {
                                    Link(destination: url) { Label("App page", systemImage: "slider.horizontal.3") }
                                }
                                if app.role == "owner" {
                                    Button(role: .destructive) { deleting = app } label: { Label("Delete…", systemImage: "trash") }
                                }
                            }
                    }
                }
            }
        }
    }

    private func load() async {
        do {
            let fresh = try await session.api.apps()
            apps = fresh
            host.cache.saveLibrary(fresh.owned + fresh.shared)
            error = nil
            offline = false
        } catch let e as APIError where e.isOffline {
            // Offline: show what was saved, limited to apps that have a copy on this phone.
            let saved = host.cache.savedLibrary().filter { host.cache.cached(appId: $0.id) != nil }
            apps = AppsResponse(owned: saved.filter { $0.role == "owner" }, shared: saved.filter { $0.role != "owner" })
            offline = true
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// What an app connects to. There are no permission prompts for these (ADR-025); this is how people know.
struct AboutView: View {
    let app: AppSummary
    let names: [String: String]

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 14) {
                        AppIcon(app: app, size: 48)
                        VStack(alignment: .leading) {
                            Text(app.name).font(.headline)
                            Text(app.role == "owner" ? "Yours" : "Shared with you").font(.subheadline).foregroundStyle(.secondary)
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
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(values.joined(separator: ", "))
        }
    }
}

struct AppTile: View {
    @EnvironmentObject private var host: AppHost
    let app: AppSummary

    var body: some View {
        VStack(spacing: 6) {
            ZStack {
                AppIcon(app: app, size: 64)
                if host.opening == app.id { ProgressView().tint(.white) }
            }
            Text(app.name).font(.caption).lineLimit(1)
            Text(app.liveDeploymentId == nil ? "Not live yet" : host.running[app.id] != nil ? "Open" : " ")
                .font(.caption2).foregroundStyle(.secondary)
        }
        .opacity(app.liveDeploymentId == nil ? 0.5 : 1)
    }
}

struct AppIcon: View {
    let app: AppSummary
    let size: CGFloat

    var body: some View {
        let emoji = app.icon.flatMap { $0.unicodeScalars.contains(where: { $0.properties.isEmojiPresentation }) ? $0 : nil }
        RoundedRectangle(cornerRadius: size * 0.22, style: .continuous)
            .fill(Color(hex: app.color) ?? Color(.systemGray))
            .frame(width: size, height: size)
            .overlay {
                Text(emoji ?? String(app.name.prefix(1)).uppercased())
                    .font(.system(size: size * (emoji == nil ? 0.42 : 0.5), weight: .semibold))
                    .foregroundStyle(.white)
            }
            .shadow(color: .black.opacity(0.08), radius: 2, y: 1)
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
    @State private var keyboardUp = false

    var body: some View {
        ZStack(alignment: .bottom) {
            // Full screen, except that the keyboard pushes the bottom up, like a native screen: the app shrinks to the
            // space above the keyboard, so its footers and focused fields stay visible.
            WebViewContainer(webView: app.webView).ignoresSafeArea(.container)

            if !app.started && !app.didntStart {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(.systemBackground))
            }
            if app.didntStart && !app.started {
                notice(title: "This app didn't start.", detail: app.lastError ?? "It may have a bug in this version.")
            }
            VStack(spacing: 8) {
                if app.offline {
                    banner("You're offline. Showing the version saved on this phone; changes won't save.", tint: .orange)
                }
                if let build = app.previewBuild {
                    Text("Live preview · build \(build) · test data").font(.caption2.weight(.medium)).padding(.horizontal, 10).padding(.vertical, 5)
                        .background(.ultraThinMaterial, in: Capsule())
                }
                if let version = app.updateAvailable {
                    Button { Task { await host.reload(app, session: session) } } label: {
                        HStack {
                            Image(systemName: "arrow.clockwise")
                            Text("Version \(version) is ready. Tap to update.")
                        }
                        .font(.footnote.weight(.medium)).padding(12).frame(maxWidth: .infinity)
                        .background(Color.accentColor, in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(.white)
                    }
                    .buttonStyle(.plain)
                }
                if let error = app.lastError, app.started {
                    errorToast(error)
                }
                // Back to the library: a small handle above the home indicator (docs/ios.md). Hidden while typing.
                if !keyboardUp {
                    Button { host.presented = nil } label: {
                        Capsule().fill(Color(.tertiaryLabel)).frame(width: 110, height: 5).frame(width: 160, height: 28).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Back to library")
                }
            }
            .padding(.horizontal, 16)
        }
        .statusBarHidden(false)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            keyboardUp = true
            (app.webView as? AppWebView)?.extraBottom = 0 // the handle hides while typing
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            keyboardUp = false
            (app.webView as? AppWebView)?.extraBottom = AppHost.handleHeight
        }
    }

    private func notice(title: String, detail: String) -> some View {
        VStack(spacing: 12) {
            Text(title).font(.headline)
            Text(detail).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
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
                Text("Something went wrong in this app.").font(.footnote.weight(.medium))
                Text(message).font(.caption2).foregroundStyle(.white.opacity(0.7)).lineLimit(2)
                Button("Reload") { Task { await host.reload(app, session: session) } }.font(.footnote.weight(.semibold))
            }
            Spacer()
            Button { app.lastError = nil } label: { Image(systemName: "xmark") }.accessibilityLabel("Dismiss")
        }
        .foregroundStyle(.white)
        .padding(12)
        .background(Color.black.opacity(0.85), in: RoundedRectangle(cornerRadius: 16))
    }

    private func banner(_ text: String, tint: Color) -> some View {
        Text(text).font(.caption).padding(10).frame(maxWidth: .infinity)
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
    @State private var inviteLink = ""

    var body: some View {
        NavigationStack {
            List {
                Section("Signed in as") {
                    Text(session.me?.email ?? "…")
                    LabeledContent("Server", value: session.serverURL)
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
                    Text("Make and change apps with the Euclid desktop app, the web editor, or the CLI.").font(.footnote).foregroundStyle(.secondary)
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
