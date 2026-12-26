import SwiftUI

/// The hub's control while an app is open: the app's own icon, small, in the top-right corner. You opened the app from
/// that icon and closing shrinks the app back into it. Tap it for the app's panel (in the hub's style, not an iOS
/// menu); hold it for the dial (Switcher.swift). Apps keep the corner clear with --lineform-capsule-width/-height.
struct AppCapsule: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @ObservedObject var app: RunningApp
    @ObservedObject var wheel: WheelModel
    @Binding var panelOpen: Bool
    @State private var frame: CGRect = .zero
    @State private var pressed = false

    static let size = CGSize(width: 40, height: 40)
    /// What apps reserve on the right of their top row: the handle plus its margins.
    static let reservedWidth: CGFloat = 64
    /// The top row (below the status bar) the handle sits in.
    static let rowHeight: CGFloat = 48

    var body: some View {
        IconView(design: app.summary.design, size: Self.size.width - 4)
            .padding(2)
            .background(Circle().fill(.white.opacity(0.0)))
            .overlay(LineformTile().strokeBorder(.white.opacity(0.9), lineWidth: 2.5).padding(-1))
            .scaleEffect(pressed || wheel.showing ? 0.88 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.6), value: pressed || wheel.showing)
            .contentShape(Rectangle().inset(by: -8))
            .background(GeometryReader { g in Color.clear.onAppear { frame = g.frame(in: .global) }.onChange(of: g.frame(in: .global)) { _, f in frame = f } })
            .onTapGesture {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                withAnimation(.spring(response: 0.32, dampingFraction: 0.8)) { panelOpen.toggle() }
            }
            // Hold for the dial, then slide along it.
            .gesture(
                LongPressGesture(minimumDuration: 0.3)
                    .onChanged { _ in pressed = true }
                    .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))
                    .onChanged { value in
                        guard case .second(true, let drag) = value else { return }
                        if !wheel.showing {
                            panelOpen = false
                            wheel.begin(items: wheelApps, pivot: CGPoint(x: frame.midX, y: frame.midY))
                        }
                        if let drag { wheel.move(to: drag.location) }
                    }
                    .onEnded { _ in
                        pressed = false
                        guard wheel.showing else { return }
                        let from = wheel.selected.map { wheel.position($0) } ?? frame.origin
                        if let target = wheel.end() { Task { await host.switchTo(target, from: from, session: session) } }
                    }
            )
            .accessibilityLabel("\(app.summary.name) menu")
            .accessibilityHint("Hold to switch apps")
            .accessibilityAddTraits(.isButton)
    }

    /// The dial: your favorites (Add to the wheel in the library), else recent apps.
    private var wheelApps: [AppSummary] {
        let library = host.cache.savedLibrary()
        let favorites = host.state.favorites.compactMap { id in library.first { $0.id == id } }.filter { $0.id != app.summary.id && $0.liveDeploymentId != nil }
        if !favorites.isEmpty { return favorites }
        let running = host.running.values.filter { $0.id != app.id && $0.previewBuild == nil }.sorted { $0.lastUsed > $1.lastUsed }.map(\.summary)
        let recent = library.filter { a in a.id != app.summary.id && a.liveDeploymentId != nil && !running.contains { $0.id == a.id } }
            .sorted { (host.state.lastOpened[$0.id] ?? .distantPast) > (host.state.lastOpened[$1.id] ?? .distantPast) }
        return Array((running + recent).prefix(HubState.maxFavorites))
    }
}

/// The app's panel: grows out of the handle, which sits in a notch at its top-right corner. On top, an orange band
/// like the library's header with the way back (a Library button) and your recent apps; then the app and a few actions.
/// Hub colors throughout (never the app's), so it reads the same over any app.
struct AppPanel: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @ObservedObject var app: RunningApp
    @Binding var open: Bool
    @State private var about = false
    @State private var sharing = false

    static let width: CGFloat = 316
    /// The handle plus a margin around it.
    private static let notch = AppCapsule.size.width + 10

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.opacity(open ? 0.2 : 0).ignoresSafeArea()
                .onTapGesture { close() }
                .allowsHitTesting(open)
            if open {
                VStack(alignment: .leading, spacing: 0) {
                    band
                    HStack(spacing: 10) {
                        IconView(design: app.summary.design, size: 34, depth: false)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(app.summary.name).font(.hub(size: 16, weight: .bold))
                            Text(subtitle).font(.hub(size: 12.5)).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.top, 14).padding(.bottom, 4)
                    if app.summary.role != "member" {
                        MenuRow(glyph: "user-plus", label: sharing ? "Making a link…" : "Share \(app.summary.name)", first: true) { Task { await share() } }
                            .disabled(sharing)
                    }
                    MenuRow(glyph: "info", label: "About \(app.summary.name)", first: app.summary.role == "member") { about = true }
                    if app.previewBuild == nil {
                        MenuRow(glyph: "users", label: "People") {
                            close()
                            PeopleSheets.present(.manage(SheetText(nil)), api: session.api, appId: app.summary.id, appName: app.summary.name, space: app.bridge?.space, accent: app.summary.color) { _ in }
                        }
                    }
                    MenuRow(glyph: "rotate-cw", label: "Reload") { close(); Task { await host.reload(app, session: session) } }
                    if app.summary.role != "member", let url = URL(string: "\(session.serverURL)/apps/\(app.summary.id)/manage") {
                        MenuRow(glyph: "sliders-horizontal", label: "App page") { close(); UIApplication.shared.open(url) }
                    }
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 6)
                .frame(width: Self.width, alignment: .leading)
                .background(Color.menu)
                .clipShape(NotchedCard(radius: 24, notch: Self.notch, inner: 12).scale(x: 1, y: -1))
                // Flattened before the shadows, so they're drawn once rather than for every view, every frame. A soft,
                // wide one for lift and a close, crisp one for the edge.
                .compositingGroup()
                .shadow(color: .black.opacity(0.18), radius: 24, y: 14)
                .shadow(color: .black.opacity(0.08), radius: 2, y: 1)
                // The handle's top-right corner, less the margin: it sits in the notch.
                .padding(.top, (AppCapsule.rowHeight - AppCapsule.size.height) / 2 - 5)
                .padding(.trailing, 7)
                .transition(.scale(scale: 0.92, anchor: .topTrailing).combined(with: .opacity))
            }
        }
        .fullScreenCover(isPresented: $about) { AboutView(app: app.summary, names: [:]) }
    }

    /// A wash of the library's color, with the way back and your recent apps.
    private var band: some View {
        HStack(spacing: 8) {
            Button {
                close()
                host.presented = nil
            } label: {
                HStack(spacing: 3) {
                    LogoMark(paint: .solid(.white), line: 32).frame(width: 18, height: 18).padding(.trailing, 3)
                    Text("Library").font(.hub(size: 15, weight: .bold)).foregroundStyle(.white)
                }
                .padding(.leading, 11).padding(.trailing, 13)
                .frame(height: 36)
                .background(Color.brand, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                .shadow(color: Color.brand.opacity(0.35), radius: 6, y: 3)
            }
            .buttonStyle(TilePress())
            .accessibilityLabel("Back to the library")
            ForEach(recents) { other in
                IconView(design: other.design, size: 30, depth: false)
                    .contentShape(Rectangle())
                    .onTapGesture(coordinateSpace: .global) { at in
                        close()
                        Task { await host.switchTo(other, from: at, session: session) }
                    }
                    .accessibilityLabel("Switch to \(other.name)")
                    .accessibilityAddTraits(.isButton)
            }
            Spacer(minLength: 0)
        }
        .padding(.leading, 13)
        .padding(.trailing, Self.notch + 8)
        .frame(height: 60)
        .frame(maxWidth: .infinity, alignment: .leading)
        // A faded wash of the brand color with a fine edge under it; the Library button is the one solid thing.
        .background(Color.brand.opacity(0.09))
        .overlay(alignment: .bottom) { Rectangle().fill(Color.brand.opacity(0.18)).frame(height: 1) }
        .padding(.horizontal, -18)
    }

    /// Up to three other apps: the ones running, then the ones opened most recently.
    private var recents: [AppSummary] {
        let library = host.cache.savedLibrary()
        let running = host.running.values.filter { $0.id != app.id && $0.previewBuild == nil }.sorted { $0.lastUsed > $1.lastUsed }.map(\.summary)
        let rest = library.filter { a in a.id != app.summary.id && a.liveDeploymentId != nil && !running.contains { $0.id == a.id } }
            .sorted { (host.state.lastOpened[$0.id] ?? .distantPast) > (host.state.lastOpened[$1.id] ?? .distantPast) }
        return Array((running + rest).prefix(3))
    }

    private var subtitle: String {
        let version = app.previewBuild.map { "Preview build \($0)" } ?? "Version \(app.deploymentNumber)"
        return app.summary.role == "owner" ? version : "\(version), shared with you"
    }

    private func close() { withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { open = false } }

    /// Share = invite: a fresh invite link (as a member) in the share sheet. Roles are changed on the app page.
    private func share() async {
        sharing = true
        defer { sharing = false }
        do {
            // A "connections" app has a choice to make first ("Share with each other"), so it gets the whole screen.
            if (try? await session.api.appPeople(appId: app.summary.id))?.connectUs == true {
                close()
                return PeopleSheets.present(.invite(SheetText(nil)), api: session.api, appId: app.summary.id, appName: app.summary.name, space: nil, accent: app.summary.color) { _ in }
            }
            let link = try await session.api.createInvite(appId: app.summary.id)
            close()
            NativeUI.share(text: "Join \(app.summary.name) on \(Brand.name)", url: link) { _ in }
        } catch {
            app.lastError = error.localizedDescription
        }
    }
}

/// A row in the hub's menus: the label on the left, a quiet glyph on the right, a hairline between rows.
struct MenuRow: View {
    let glyph: String
    let label: String
    var destructive = false
    var first = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Text(label).font(.hub(size: 15.5, weight: .medium)).foregroundStyle(destructive ? Color.red : .primary)
                Spacer(minLength: 0)
                GlyphView(name: glyph, size: 17, color: destructive ? .red : .secondary.opacity(0.8))
            }
            .frame(height: 46)
            .contentShape(Rectangle())
            .overlay(alignment: .top) { if !first { Rectangle().fill(Color.primary.opacity(0.06)).frame(height: 1) } }
        }
        .buttonStyle(RowPress())
    }
}


/// A Lucide glyph, stroked, from the bundled path data: the hub's own icons instead of SF Symbols.
struct GlyphView: View {
    let name: String
    var size: CGFloat = 20
    var color: Color = .primary
    var body: some View {
        (Glyphs.shared.path(name) ?? Path())
            .applying(CGAffineTransform(scaleX: size / 24, y: size / 24))
            .stroke(color, style: StrokeStyle(lineWidth: max(1.5, size / 12), lineCap: .round, lineJoin: .round))
            .frame(width: size, height: size)
    }
}

/// A row's press: a soft highlight behind it, a little wider than the row.
struct RowPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(Color.primary.opacity(configuration.isPressed ? 0.06 : 0))
                    .padding(.horizontal, -8)
            )
            .animation(.easeOut(duration: configuration.isPressed ? 0.05 : 0.2), value: configuration.isPressed)
    }
}

extension Color {
    /// This color, darkened by `amount` (0–1).
    func mix(darker amount: Double) -> Color {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a)
        let k = 1 - amount
        return Color(red: r * k, green: g * k, blue: b * k, opacity: a)
    }
}
