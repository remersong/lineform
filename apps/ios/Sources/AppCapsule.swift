import SwiftUI

/// The hub's control while an app is open: the app's own icon, small, in the top-right corner. You opened the app from
/// that icon and closing shrinks the app back into it. Tap it for the app's panel (in the hub's style, not an iOS
/// menu); hold it for the dial (Switcher.swift). Apps keep the corner clear with --euclid-capsule-width/-height.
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
            .overlay(EuclidTile().strokeBorder(.white.opacity(0.9), lineWidth: 2.5).padding(-1))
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

/// The app's panel: drops out below the handle. Who it is, a few actions, and the way back.
struct AppPanel: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @ObservedObject var app: RunningApp
    @Binding var open: Bool
    @State private var about = false
    @State private var sharing = false

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.opacity(open ? 0.28 : 0).ignoresSafeArea()
                .onTapGesture { withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { open = false } }
                .allowsHitTesting(open)
            if open {
                VStack(alignment: .leading, spacing: 0) {
                    // The way back comes first and biggest: it's what people open this for most.
                    Button {
                        close()
                        host.presented = nil
                    } label: {
                        HStack(spacing: 12) {
                            GlyphView(name: "layout-grid", size: 22, color: app.summary.design.markColor)
                            Text("Back to library").font(.system(size: 18, weight: .bold))
                            Spacer()
                            GlyphView(name: "arrow-up-left", size: 18, color: app.summary.design.markColor.opacity(0.7))
                        }
                        .foregroundStyle(app.summary.design.markColor)
                        .padding(.horizontal, 18)
                        .frame(maxWidth: .infinity).frame(height: 60)
                        .background(app.summary.design.baseColor, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    }
                    .buttonStyle(TilePress())
                    .padding(.bottom, 14)

                    HStack(spacing: 10) {
                        IconView(design: app.summary.design, size: 34, depth: false)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(app.summary.name).font(.system(size: 16, weight: .heavy))
                            Text(subtitle).font(.system(size: 12)).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.bottom, 8)
                    if app.summary.role != "member" {
                        row("user-plus", sharing ? "Making a link…" : "Share with someone") { Task { await share() } }
                    }
                    row("info", "About \(app.summary.name)") { about = true }
                    row("rotate-cw", "Reload") { close(); Task { await host.reload(app, session: session) } }
                    if app.summary.role != "member", let url = URL(string: "\(session.serverURL)/apps/\(app.summary.id)/manage") {
                        row("sliders-horizontal", "App page") { close(); UIApplication.shared.open(url) }
                    }
                }
                .padding(16)
                .frame(width: 300)
                .background(Color.tile, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
                .shadow(color: .black.opacity(0.28), radius: 30, y: 18)
                .padding(.top, AppCapsule.rowHeight + 4)
                .padding(.trailing, 12)
                .transition(.scale(scale: 0.4, anchor: .topTrailing).combined(with: .opacity))
            }
        }
        .sheet(isPresented: $about) { AboutView(app: app.summary, names: [:]).presentationDetents([.medium]) }
    }

    private var subtitle: String {
        let version = app.previewBuild.map { "Preview build \($0)" } ?? "Version \(app.deploymentNumber)"
        return app.summary.role == "owner" ? version : "\(version), shared with you"
    }

    private func close() { withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { open = false } }

    private func row(_ glyph: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                GlyphView(name: glyph, size: 21, color: .primary.opacity(0.8))
                Text(label).font(.system(size: 16, weight: .semibold))
                Spacer()
            }
            .padding(.vertical, 13).padding(.horizontal, 4)
            .contentShape(Rectangle())
            .overlay(alignment: .top) { Rectangle().fill(Color.primary.opacity(0.07)).frame(height: 1) }
        }
        .buttonStyle(.plain)
        .disabled(sharing)
    }

    /// Share = invite: a fresh invite link (as a member) in the share sheet. Roles are changed on the app page.
    private func share() async {
        sharing = true
        defer { sharing = false }
        do {
            let link = try await session.api.createInvite(appId: app.summary.id)
            close()
            NativeUI.share(text: "Join \(app.summary.name) on Euclid", url: link) { _ in }
        } catch {
            app.lastError = error.localizedDescription
        }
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
