import AuthenticationServices
import CryptoKit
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
    @State private var nonce = ""
    @State private var reviewing = false
    @State private var username = ""
    @State private var password = ""
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            VStack(spacing: 6) {
                LogoDrawing().frame(width: 104, height: 104).padding(.bottom, 18)
                Text(Brand.name).font(.hub(size: 38, weight: .heavy)).kerning(-1.2)
                Text("Your apps, without the infrastructure.").foregroundStyle(.secondary)
            }
            VStack(spacing: 12) {
                if offersApple {
                    SignInWithAppleButton(.continue) { request in
                        nonce = UUID().uuidString + UUID().uuidString
                        request.requestedScopes = [.fullName, .email]
                        request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
                    } onCompletion: { result in
                        attempt { try await session.signInWithApple(result.get(), nonce: nonce, server: server) }
                    }
                    .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
                    .id(scheme) // the button keeps its first style otherwise
                    .frame(height: 52)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .disabled(busy)
                }
                if offersGoogle {
                    Button { attempt { try await session.signInWithGoogle(server: server) } } label: { Text("Continue with Google") }
                        .buttonStyle(BrandButton())
                        .disabled(busy)
                }
            }
            if methods?.review == true { reviewSignIn }
            #if DEBUG
            if methods?.dev != false {
            VStack(spacing: 12) {
                TextField("Email", text: $email)
                    .textContentType(.emailAddress).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Server", text: $server)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            .textFieldStyle(SignInFieldStyle())
            Button {
                attempt { try await session.signIn(email: email, server: server) }
            } label: {
                Text(busy ? "Signing in…" : "Sign in")
            }
            .buttonStyle(BrandButton())
            .disabled(busy || email.isEmpty)
            Text("Development sign-in, for a local server.").font(.hub(.caption)).foregroundStyle(.tertiary)
            } else {
                TextField("Server", text: $server)
                    .textFieldStyle(SignInFieldStyle()).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            #endif
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red).multilineTextAlignment(.center) }
            Spacer()
        }
        .padding(28)
        .background(Color.library.ignoresSafeArea())
        .onAppear { server = session.serverURL }
        // Which ways in to show depends on the server: dev sign-in locally, and App Review's while there's a review.
        .task(id: server) {
            try? await Task.sleep(for: .milliseconds(400))
            methods = try? await (URL(string: server).map { API(baseURL: $0, token: nil) })?.methods()
        }
    }

    /// For the people at Apple who review the app: an account of their own, with a password (ADR-048).
    @ViewBuilder private var reviewSignIn: some View {
        if reviewing {
            VStack(spacing: 12) {
                TextField("Username", text: $username)
                    .textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Password", text: $password).textContentType(.password)
            }
            .textFieldStyle(SignInFieldStyle())
            Button { attempt { try await session.signInAsReviewer(username: username, password: password, server: server) } } label: { Text("Sign in") }
                .buttonStyle(BrandButton())
                .disabled(busy || username.isEmpty || password.isEmpty)
        } else {
            Button("App Review sign-in") { reviewing = true }.font(.hub(.footnote)).foregroundStyle(.secondary)
        }
    }

    /// Runs a sign-in, and says what went wrong unless they closed it themselves.
    private func attempt(_ signIn: @escaping () async throws -> Void) {
        Task {
            busy = true
            defer { busy = false }
            error = nil
            do { try await signIn() } catch is CancellationError {
            } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
            } catch let e as ASAuthorizationError where e.code == .canceled {
            } catch { self.error = error.localizedDescription }
        }
    }

    /// Not on a phone with a development build: free Apple teams can't sign for it.
    private var offersApple: Bool {
        #if DEBUG && !targetEnvironment(simulator)
        false
        #elseif DEBUG
        methods?.apple == true
        #else
        true
        #endif
    }

    private var offersGoogle: Bool {
        #if DEBUG
        methods?.google == true
        #else
        true
        #endif
    }
}

/// Asked once, of anyone without a name: otherwise people would see part of their email address.
struct YourNameView: View {
    @EnvironmentObject private var session: Session
    @State private var name = ""
    @State private var error: String?
    @State private var busy = false
    @FocusState private var typing: Bool
    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 20) {
            Spacer()
            LogoDrawing().frame(width: 72, height: 72)
            Text("What should people call you?").font(.hub(size: 24, weight: .heavy)).kerning(-0.5).multilineTextAlignment(.center)
            TextField("Your name", text: $name)
                .textFieldStyle(SignInFieldStyle()).textContentType(.name).textInputAutocapitalization(.words).autocorrectionDisabled()
                .focused($typing).submitLabel(.done).onSubmit(save)
                .onChange(of: name) { _, t in if t.count > 80 { name = String(t.prefix(80)) } }
            Button(action: save) { Text("Continue") }
                .buttonStyle(BrandButton())
                .disabled(busy || trimmed.isEmpty)
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red).multilineTextAlignment(.center) }
            Spacer()
        }
        .padding(28)
        .frame(maxWidth: .infinity)
        .background(Color.library.ignoresSafeArea())
        .onAppear { typing = true }
    }

    private func save() {
        guard !busy, !trimmed.isEmpty else { return }
        busy = true
        Task {
            do { session.set(try await session.api.updateMe(["displayName": trimmed])) } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Deleting takes your apps with it, for everyone in them, so it offers a copy and asks for your email.
struct DeleteAccountPage: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @Environment(\.dismiss) private var dismiss
    @State private var mine: [AppSummary]?
    @State private var all: [AppSummary] = []
    @State private var typed = ""
    @State private var busy = false
    @State private var saved = false
    @State private var error: String?

    private var email: String { session.me?.email ?? "" }
    private var confirmed: Bool { !email.isEmpty && typed.trimmingCharacters(in: .whitespaces).lowercased() == email.lowercased() }

    var body: some View {
        VStack(spacing: 0) {
            PageBar { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("Delete your account?").font(.hub(size: 26, weight: .heavy)).kerning(-0.5)
                    if let mine {
                        if !mine.isEmpty {
                            Text("Your apps are deleted for everyone who uses them, with all their data.").font(.hub(size: 16))
                            SettingsGroup("Your apps") {
                                ForEach(Array(mine.enumerated()), id: \.element.id) { i, a in
                                    if i > 0 { Divider() }
                                    HStack(spacing: 12) {
                                        IconView(design: a.design, size: 34, depth: false)
                                        Text(a.name).font(.hub(size: 16, weight: .semibold))
                                        Spacer(minLength: 0)
                                    }
                                    .frame(height: 54)
                                }
                            }
                            Text("Save a copy first if you might want them again. We don't keep one.").font(.hub(size: 16))
                            Button { save(mine) } label: { Text(busy ? "One moment…" : saved ? "Saved" : "Save my apps and data") }
                                .buttonStyle(BrandButton()).disabled(busy)
                        }
                        Text("Your profile, friends, and what you added in other people's apps are deleted too. This can't be undone.").font(.hub(size: 16))
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Type \(email) to confirm").font(.hub(size: 14)).foregroundStyle(.secondary)
                            TextField("Your email", text: $typed)
                                .textFieldStyle(SignInFieldStyle()).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                        }
                        Button(action: delete) {
                            Text("Delete account").font(.hub(size: 17, weight: .semibold)).foregroundStyle(.white)
                                .frame(maxWidth: .infinity).frame(height: 50)
                                .background(Color.red, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        }
                        .buttonStyle(.plain).disabled(!confirmed || busy).opacity(confirmed && !busy ? 1 : 0.35)
                    } else if error == nil {
                        LogoDrawing(loops: true).frame(width: 64, height: 64).frame(maxWidth: .infinity).padding(.top, 90)
                    }
                    if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20).padding(.bottom, 30)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        // From the server, not the saved library: this has to be the whole list.
        .task { do { let r = try await session.api.apps(); all = r.owned + r.shared; mine = r.owned } catch { self.error = error.localizedDescription } }
    }

    private func save(_ apps: [AppSummary]) {
        busy = true
        error = nil
        Task {
            do {
                var files: [URL] = []
                for a in apps { files.append(try await session.api.exportApp(a)) }
                NativeUI.share(files: files) { if $0 { saved = true } }
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }

    private func delete() {
        busy = true
        error = nil
        Task {
            do {
                try await session.api.deleteAccount(email: typed)
                await host.forget(all)
                session.forget()
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// A text field on the sign-in screen.
private struct SignInFieldStyle: TextFieldStyle {
    func _body(configuration: TextField<Self._Label>) -> some View {
        configuration.font(.hub(size: 16)).padding(.horizontal, 16).frame(height: 50)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Color.primary.opacity(0.1)))
    }
}

// MARK: - About an app (the library is in Library.swift)

/// What an app gets about you, with switches (ADR-046), and what it connects to, which nobody is asked about (ADR-025).
struct AboutView: View {
    let app: AppSummary
    let names: [String: String]
    @Environment(\.dismiss) private var dismiss
    @State private var reporting = false

    var body: some View {
        VStack(spacing: 0) {
            PageBar(title: "About") { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HStack(spacing: 14) {
                        IconView(design: app.design, size: 56, depth: false)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(app.name).font(.hub(size: 22, weight: .heavy))
                            Text(app.role == "owner" ? "Yours" : "Shared with you").font(.hub(size: 14)).foregroundStyle(.secondary)
                        }
                    }
                    PermissionsSection(app: app)
                    PrivacySection(app: app)
                    AgeSection(app: app)
                    SettingsGroup("Connections") { ConnectionRows(app: app, names: names) }
                    if app.role != "owner" || app.copy != nil {
                        SettingsGroup("More") { MenuRow(glyph: "flag", label: "Report \(app.name)", first: true) { reporting = true } }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 30)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        .sheet(isPresented: $reporting) { ReportAppForm(app: app) }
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
                        .background(Color.brand, in: RoundedRectangle(cornerRadius: 12)).foregroundStyle(.white)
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
            // For automated runs (sim screenshots): LineformAppScreen = panel | dial.
            guard let screen = testArgument("LineformAppScreen") else { return }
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
    @ObservedObject private var brand = BrandColor.shared
    @Environment(\.dismiss) private var dismiss
    @State private var inviteLink = ""
    @State private var hexField = ""
    @State private var deleting = testArgument("LineformScreen") == "account:delete"
    @State private var website = testArgument("LineformScreen") == "account:website"

    var body: some View {
        VStack(spacing: 0) {
            PageBar(title: "Account") { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    ProfileSettings()
                    SettingsGroup("Signed in as") {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(session.me?.email ?? "…").font(.hub(size: 16, weight: .medium))
                            #if DEBUG
                            Text(session.serverURL).font(.hub(size: 12)).foregroundStyle(.secondary).lineLimit(1)
                            #endif
                        }
                        .frame(maxWidth: .infinity, minHeight: 58, alignment: .leading)
                    }

                    SettingsGroup("Brand color") { brandEditor }

                    SettingsGroup("Opening") {
                        HStack {
                            Text("Open the last app when \(Brand.name) starts").font(.hub(size: 16, weight: .medium))
                            Spacer()
                            HubToggle(isOn: $state.reopenLast)
                        }
                        .frame(height: 54)
                    }

                    SettingsGroup("Join an app") {
                        HStack(spacing: 10) {
                            TextField("Paste an invite link", text: $inviteLink)
                                .font(.hub(size: 16)).textInputAutocapitalization(.never).autocorrectionDisabled()
                            Button {
                                let link = inviteLink
                                inviteLink = ""
                                Task { await host.join(link: link, session: session) }
                            } label: {
                                Text("Join").font(.hub(size: 14, weight: .bold)).foregroundStyle(.white)
                                    .padding(.horizontal, 14).frame(height: 32)
                                    .background(Color.brand, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            }
                            .buttonStyle(.plain)
                            .disabled(!inviteLink.contains("_inv_"))
                            .opacity(inviteLink.contains("_inv_") ? 1 : 0.4)
                        }
                        .frame(height: 54)
                    }

                    SettingsGroup("The website") {
                        Button { website = true } label: {
                            HStack(spacing: 10) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Where apps are made").font(.hub(size: 16, weight: .medium)).foregroundStyle(Color.primary)
                                    Text(session.serverURL.replacingOccurrences(of: "https://", with: "")).font(.hub(size: 13)).foregroundStyle(.secondary).lineLimit(1)
                                }
                                Spacer(minLength: 0)
                                GlyphView(name: "share", size: 18, color: .secondary)
                            }
                            .frame(height: 62).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("The website, where apps are made. Send or open it")
                    }

                    Button {
                        host.closeAll()
                        Task { await session.signOut() }
                    } label: {
                        Text("Sign out").font(.hub(size: 16, weight: .semibold)).foregroundStyle(.red)
                            .frame(maxWidth: .infinity).frame(height: 48)
                    }

                    Button { deleting = true } label: {
                        Text("Delete account").font(.hub(size: 15, weight: .medium)).foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity).frame(height: 40)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        if let url = URL(string: session.serverURL + "/third-party-notices.txt") {
                            Link("Open-source notices", destination: url).foregroundStyle(Color.brandText)
                        }
                    }
                    .font(.hub(size: 13)).foregroundStyle(.secondary)
                    .padding(.horizontal, 4)
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 30)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        .onAppear { hexField = brand.hex }
        .fullScreenCover(isPresented: $deleting) { DeleteAccountPage() }
        .sheet(isPresented: $website) { WebsiteSheet(page: WebPage(title: "Make an app", path: "/start")) }
    }

    /// Try a brand color: paste a hex code or pick one; star the ones you like to come back to them.
    @ViewBuilder private var brandEditor: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                // A sample of the library's header in the color.
                LogoMark(paint: .solid(.white), line: 30).frame(width: 24, height: 24)
                    .frame(width: 72, height: 44)
                    .background(LinearGradient(colors: [.brand, .brandWarm], startPoint: .bottomLeading, endPoint: .topTrailing), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                TextField(BrandColor.defaultHex, text: $hexField)
                    .font(.hub(size: 17, weight: .medium)).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .onChange(of: hexField) { _, text in if let h = BrandColor.normalize(text), h != brand.hex { brand.hex = h } }
                ColorPicker("Pick a color", selection: Binding(get: { Color(hex: brand.hex) ?? .orange }, set: { c in
                    brand.hex = c.hexString
                    hexField = c.hexString
                }), supportsOpacity: false)
                .labelsHidden()
                Button {
                    brand.toggleSaved(brand.hex)
                    UISelectionFeedbackGenerator().selectionChanged()
                } label: {
                    GlyphView(name: "star", size: 18, color: brand.isSaved(brand.hex) ? .white : .brandText)
                        .frame(width: 36, height: 36)
                        .background(brand.isSaved(brand.hex) ? Color.brand : Color.brand.opacity(0.1), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(brand.isSaved(brand.hex) ? "Remove from saved colors" : "Save this color")
            }
            if !brand.saved.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Saved: tap to use, hold to remove").font(.hub(size: 12)).foregroundStyle(.secondary)
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 6), spacing: 10) {
                        ForEach(brand.saved, id: \.self) { hex in
                            RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color(hex: hex) ?? .gray)
                                .frame(height: 40)
                                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Color.primary, lineWidth: hex == brand.hex ? 2 : 0).padding(-3))
                                .onTapGesture { brand.hex = hex; hexField = hex }
                                .onLongPressGesture { withAnimation { brand.remove(hex) } }
                                .accessibilityLabel(hex)
                        }
                    }
                }
            }
            if brand.hex != BrandColor.defaultHex {
                Button("Back to \(BrandColor.defaultHex)") { brand.hex = BrandColor.defaultHex; hexField = BrandColor.defaultHex }
                    .font(.hub(size: 14, weight: .medium)).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 14)
    }
}
