import SwiftUI

/// The hub's control while an app is open: a small glass capsule in the top-right corner (like WeChat Mini Programs),
/// clearly Euclid's and never mistaken for iOS's own home bar. ••• opens a native menu (switch to another app, Share =
/// invite, About, Reload, App page); ✕ goes back to the library. Apps keep the corner clear with --euclid-capsule-width.
struct AppCapsule: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @ObservedObject var app: RunningApp
    @ObservedObject var wheel: WheelModel
    @State private var about = false
    @State private var sharing = false
    @State private var capsuleFrame: CGRect = .zero

    static let size = CGSize(width: 80, height: 32)
    /// What apps reserve on the right of their top row: the capsule plus its margins.
    static let reservedWidth: CGFloat = 104
    /// The top row (below the status bar) the capsule sits in the middle of.
    static let rowHeight: CGFloat = 44

    var body: some View {
        HStack(spacing: 0) {
            Menu {
                let others = switchTargets
                if !others.isEmpty {
                    Section("Switch to") {
                        ForEach(others) { other in
                            Button { Task { await host.open(other, session: session) } } label: {
                                Label(other.name, systemImage: host.running[other.id] != nil ? "app.fill" : "app")
                            }
                        }
                    }
                }
                Section {
                    if app.summary.role != "member" {
                        Button { Task { await share() } } label: { Label("Share…", systemImage: "person.crop.circle.badge.plus") }
                    }
                    Button { about = true } label: { Label("About \(app.summary.name)", systemImage: "info.circle") }
                    Button { Task { await host.reload(app, session: session) } } label: { Label("Reload", systemImage: "arrow.clockwise") }
                    if app.summary.role != "member", let url = URL(string: "\(session.serverURL)/apps/\(app.summary.id)/manage") {
                        Link(destination: url) { Label("App page", systemImage: "slider.horizontal.3") }
                    }
                }
            } label: {
                Image(systemName: "ellipsis").font(.system(size: 15, weight: .semibold)).frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
            }
            .accessibilityLabel("App menu")

            Button { host.presented = nil } label: {
                Image(systemName: "xmark").font(.system(size: 14, weight: .semibold)).frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
            }
            .accessibilityLabel("Close and go back to the library")
        }
        .foregroundStyle(.primary)
        .frame(width: Self.size.width, height: Self.size.height)
        .modifier(Glass())
        .disabled(sharing)
        // Hold for the switcher wheel, then slide to an app.
        .background(GeometryReader { g in Color.clear.onAppear { capsuleFrame = g.frame(in: .global) }.onChange(of: g.frame(in: .global)) { _, f in capsuleFrame = f } })
        .simultaneousGesture(
            LongPressGesture(minimumDuration: 0.35)
                .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))
                .onChanged { value in
                    switch value {
                    case .second(true, let drag):
                        if !wheel.showing { wheel.begin(items: wheelApps, pivot: CGPoint(x: capsuleFrame.midX, y: capsuleFrame.midY)) }
                        if let drag { wheel.move(to: drag.location) }
                    default: break
                    }
                }
                .onEnded { _ in
                    guard wheel.showing, let target = wheel.end() else { return }
                    Task { await host.open(target, session: session) }
                }
        )
        .sheet(isPresented: $about) {
            AboutView(app: app.summary, names: [:]).presentationDetents([.medium])
        }
    }

    /// Share = invite: a fresh invite link (as a member) in the share sheet. Roles are changed on the app page.
    private func share() async {
        sharing = true
        defer { sharing = false }
        do {
            let link = try await session.api.createInvite(appId: app.summary.id)
            NativeUI.share(text: "Join \(app.summary.name) on Euclid", url: link) { _ in }
        } catch {
            app.lastError = error.localizedDescription
        }
    }

    /// The wheel: your favorites (Add to the wheel in the library), else the same recent apps as the menu.
    private var wheelApps: [AppSummary] {
        let library = host.cache.savedLibrary()
        let favorites = host.state.favorites.compactMap { id in library.first { $0.id == id } }.filter { $0.id != app.summary.id && $0.liveDeploymentId != nil }
        return favorites.isEmpty ? switchTargets : favorites
    }

    /// Other apps to jump to: the ones still running first (instant), then recent ones from the library.
    private var switchTargets: [AppSummary] {
        let running = host.running.values.filter { $0.id != app.id && $0.previewBuild == nil }.sorted { $0.lastUsed > $1.lastUsed }.map(\.summary)
        let library = host.cache.savedLibrary().filter { a in a.id != app.summary.id && a.liveDeploymentId != nil && !running.contains { $0.id == a.id } }
        return Array((running + library).prefix(6))
    }
}

/// iOS 26's Liquid Glass, like the system's own buttons; a blurred capsule on older iOS.
private struct Glass: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular.interactive(), in: .capsule)
        } else {
            content.background(.ultraThinMaterial, in: Capsule())
        }
    }
}
