import SwiftUI

/// The hub's control while an app is open: a small pill in the top-right corner (like WeChat Mini Programs), clearly
/// Euclid's and never mistaken for iOS's own home bar. ••• opens a native menu (jump to another app, About, Share,
/// Reload, App page); ◎ goes back to the library. Apps keep the corner clear using --euclid-capsule-width.
struct AppCapsule: View {
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @ObservedObject var app: RunningApp
    @State private var about = false

    static let size = CGSize(width: 87, height: 32)
    /// What apps reserve on the right of their top row: the capsule plus its margins.
    static let reservedWidth: CGFloat = 108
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
                    Button { about = true } label: { Label("About \(app.summary.name)", systemImage: "info.circle") }
                    if let url = URL(string: "\(session.serverURL)/apps/\(app.summary.id)") {
                        ShareLink(item: url, subject: Text(app.summary.name)) { Label("Share link", systemImage: "square.and.arrow.up") }
                    }
                    Button { Task { await host.reload(app, session: session) } } label: { Label("Reload", systemImage: "arrow.clockwise") }
                    if app.summary.role != "member", let url = URL(string: "\(session.serverURL)/apps/\(app.summary.id)/manage") {
                        Link(destination: url) { Label("App page", systemImage: "slider.horizontal.3") }
                    }
                }
            } label: {
                Image(systemName: "ellipsis").font(.system(size: 16, weight: .bold)).frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
            }
            .accessibilityLabel("App menu")

            Rectangle().fill(.primary.opacity(0.15)).frame(width: 0.5, height: 18)

            Button { host.presented = nil } label: {
                Image(systemName: "smallcircle.circle").font(.system(size: 17, weight: .semibold)).frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
            }
            .accessibilityLabel("Back to library")
        }
        .foregroundStyle(.primary)
        .frame(width: Self.size.width, height: Self.size.height)
        .background(.ultraThinMaterial, in: Capsule())
        .overlay(Capsule().strokeBorder(.primary.opacity(0.12), lineWidth: 0.5))
        .sheet(isPresented: $about) {
            AboutView(app: app.summary, names: [:]).presentationDetents([.medium])
        }
    }

    /// Other apps to jump to: the ones still running first (instant), then recent ones from the library.
    private var switchTargets: [AppSummary] {
        let running = host.running.values.filter { $0.id != app.id && $0.previewBuild == nil }.sorted { $0.lastUsed > $1.lastUsed }.map(\.summary)
        let library = host.cache.savedLibrary().filter { a in a.id != app.summary.id && a.liveDeploymentId != nil && !running.contains { $0.id == a.id } }
        return Array((running + library).prefix(6))
    }
}
