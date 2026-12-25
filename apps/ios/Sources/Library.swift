import SwiftUI

// The library (ADR-029): a gallery of the apps themselves. The one used last is big; the rest sit two to a row. Each
// shows its card (src/card.tsx), else a snapshot of where you left it, else a poster made from its icon. Apps shared
// with you arrive wrapped until you unwrap them.

extension Color {
    static let library = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.07, green: 0.07, blue: 0.08, alpha: 1) : UIColor(red: 0.925, green: 0.925, blue: 0.933, alpha: 1) })
    /// The hub's brand color (for now): the library's header.
    static let brand = Color(red: 0xbd / 255, green: 0x4e / 255, blue: 0x0d / 255)
    static let tile = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.13, green: 0.13, blue: 0.15, alpha: 1) : .white })
}

/// The namespace the library's icons and the app screen share, for the zoom between them (iOS 18+).
private struct ZoomNamespaceKey: EnvironmentKey { static let defaultValue: Namespace.ID? = nil }
extension EnvironmentValues {
    var zoomNamespace: Namespace.ID? {
        get { self[ZoomNamespaceKey.self] }
        set { self[ZoomNamespaceKey.self] = newValue }
    }
}

struct ZoomSource: ViewModifier {
    let id: String
    @Environment(\.zoomNamespace) private var ns
    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), let ns { content.matchedTransitionSource(id: id, in: ns) } else { content }
    }
}

struct ZoomDestination: ViewModifier {
    let id: String
    let ns: Namespace.ID
    func body(content: Content) -> some View {
        if #available(iOS 18.0, *) { content.navigationTransition(.zoom(sourceID: id, in: ns)) } else { content }
    }
}

struct LibraryView: View {
    /// Where the library sheet's top is on screen: it slides up over the header and, at the top, fills the screen.
    @State private var sheetTop: CGFloat = 200
    /// How far the list has scrolled, to hold the header in place under the sheet.
    @State private var scrolled: CGFloat = 0
    /// 0 while the header shows, 1 once the sheet fills the screen: over the last stretch the brand color blends into the
    /// library's, with the scroll, so nothing switches at once.
    private var docking: Double { min(1, max(0, (StatusBar.height + 48 - sheetTop) / 48)) }
    private var headerGone: Bool { docking > 0.5 }
    /// After docking, the faded edge under the clock fills in as you keep scrolling (0 → 1 over 150 points).
    private var settled: Double { min(1, max(0, (StatusBar.height - sheetTop) / 150)) }
    /// How hidden content is right under the clock: faint at first, solid once you've scrolled on.
    private var edgeHidden: Double { min(1, 0.6 * docking + 0.4 * settled) }
    /// The brand color, blended toward the library's as the sheet docks.
    private var topColor: some View { ZStack { Color.brand; Color.library.opacity(docking) } }
    @Environment(\.colorScheme) private var colorScheme
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @EnvironmentObject private var cards: CardStore
    @EnvironmentObject private var snapshots: SnapshotStore
    @EnvironmentObject private var state: HubState
    @State private var apps: AppsResponse?
    @State private var error: String?
    @State private var offline = false
    @State private var about: AppSummary?
    @State private var deleting: AppSummary?
    @State private var editingIcon: AppSummary?
    @State private var unwrapping: AppSummary?
    @State private var showAccount = false
    @State private var scrollToBottom = false
    @Environment(\.scenePhase) private var scenePhase
    private static var reopened = false

    private var all: [AppSummary] { (apps?.owned ?? []) + (apps?.shared ?? []) }
    /// Most recently opened first; never-opened apps after, those with a card first, then by name.
    private func recent(_ list: [AppSummary]) -> [AppSummary] {
        list.sorted { a, b in
            let da = state.lastOpened[a.id] ?? .distantPast, db = state.lastOpened[b.id] ?? .distantPast
            if da != db { return da > db }
            let ca = a.hasCard == true, cb = b.hasCard == true
            if ca != cb { return ca }
            return a.name.localizedCaseInsensitiveCompare(b.name) == .orderedAscending
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                // The header stays where it is while the sheet slides up over it.
                header
                    .opacity(1 - docking)
                    .offset(y: max(0, scrolled))
                    .background(GeometryReader { g in
                        Color.clear.onChange(of: g.frame(in: .global).minY, initial: true) { _, y in scrolled = StatusBar.height - y }
                    })
                    .zIndex(0)
                VStack(alignment: .leading, spacing: 0) {
                    notices
                    if let apps {
                        let previews = all.filter { Self.recentPreview($0.devBuild) }
                        if !previews.isEmpty { previewStrip(previews) }
                        gallery(apps)
                    } else if error == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 22)
                .padding(.bottom, 40)
                .frame(maxWidth: .infinity, minHeight: 700, alignment: .top)
                // Square corners once it reaches the top of the screen.
                .background(Color.library, in: UnevenRoundedRectangle(topLeadingRadius: min(28, max(0, sheetTop)), topTrailingRadius: min(28, max(0, sheetTop)), style: .continuous))
                .background(GeometryReader { g in
                    Color.clear.onChange(of: g.frame(in: .global).minY, initial: true) { _, y in sheetTop = y }
                })
                .zIndex(1)
            }
            Color.clear.frame(height: 1).id("bottom")
        }
        .onChange(of: scrollToBottom) { _, go in if go { withAnimation { proxy.scrollTo("bottom") } } }
        // Once the sheet fills the screen, content dissolves as it scrolls up toward the clock instead of being cut off
        // by a bar. The fade comes in with the docking, so the header isn't touched.
        .mask {
            VStack(spacing: 0) {
                LinearGradient(stops: [
                    .init(color: .black.opacity(1 - edgeHidden), location: 0),
                    .init(color: .black.opacity(1 - edgeHidden), location: 0.5),
                    .init(color: .black, location: 1),
                ], startPoint: .top, endPoint: .bottom)
                .frame(height: StatusBar.height + 24)
                Color.black
            }
            .ignoresSafeArea()
        }
        .modifier(TestScroll(y: UserDefaults.standard.string(forKey: "EuclidScreen").flatMap { $0.hasPrefix("scroll:") ? Double($0.dropFirst(7)) : nil }))
        }
        // The brand color behind the header (and when pulling down to refresh), the library's color below.
        .background(VStack(spacing: 0) { topColor; Color.library }.ignoresSafeArea())
        .onAppear { StatusBar.set(statusStyle) }
        .onChange(of: headerGone) { _, _ in if host.presented == nil { StatusBar.set(statusStyle) } }
        .onChange(of: colorScheme) { _, _ in if host.presented == nil { StatusBar.set(statusStyle) } }
        .onChange(of: host.presented == nil) { _, inLibrary in StatusBar.set(inLibrary ? statusStyle : .default) }
        .refreshable { await load() }
        .task { await load() }
        .onChange(of: host.presented?.id) { _, id in if id == nil { Task { await load() } } }
        .onChange(of: scenePhase) { _, phase in if phase == .active && host.presented == nil { Task { await load() } } }
        .sheet(isPresented: $showAccount) { AccountView() }
        .sheet(item: $about) { app in
            AboutView(app: app, names: Dictionary(all.map { ($0.id, $0.name) }, uniquingKeysWith: { a, _ in a })).presentationDetents([.medium])
        }
        .sheet(item: $editingIcon) { app in
            IconMakerView(app: app) { updated in replace(updated) }
        }
        .fullScreenCover(item: $unwrapping) { app in
            UnwrapView(app: app) {
                state.unwrap(app.id)
                unwrapping = nil
                Task { try? await Task.sleep(for: .milliseconds(350)); await host.open(app, session: session) }
            } onLater: { unwrapping = nil }
        }
        .alert("Delete \(deleting?.name ?? "")?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { app in
            Button("Delete", role: .destructive) {
                Task {
                    if let running = host.running[app.id] { host.close(running) }
                    await Reminders.shared.removeAll(appId: app.id)
                    try? await session.api.deleteApp(id: app.id)
                    snapshots.remove(app.id)
                    await load()
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("This deletes the app, every version and all of its data, for everyone. It can't be undone.")
        }
    }

    // MARK: Pieces

    /// The brand header: short, the title and your account. More navigation comes here later.
    private var header: some View {
        HStack {
            Text("Library").font(.hub(size: 30, weight: .heavy)).kerning(-0.8).foregroundStyle(.white)
            Spacer()
            Button { showAccount = true } label: {
                Text(String((session.me?.displayName ?? session.me?.email ?? "?").prefix(1)).uppercased())
                    .font(.hub(size: 15, weight: .bold))
                    .foregroundStyle(Color.brand)
                    .frame(width: 36, height: 36)
                    .background(.white, in: Circle())
            }
            .accessibilityLabel("Account")
        }
        .padding(.horizontal, 20)
        .padding(.top, 4)
        .padding(.bottom, 16)
    }

    private var statusStyle: UIStatusBarStyle { headerGone ? (colorScheme == .dark ? .lightContent : .darkContent) : .lightContent }

    @ViewBuilder private var notices: some View {
        if offline {
            notice("You're offline. Apps open from the versions saved on this phone.", tint: .orange)
        }
        if let message = host.openError ?? error {
            notice(message, tint: .red)
        }
    }

    private func notice(_ text: String, tint: Color) -> some View {
        Text(text).font(.hub(.footnote)).padding(12).frame(maxWidth: .infinity, alignment: .leading)
            .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .foregroundStyle(tint == .red ? .red : .primary)
            .padding(.bottom, 16)
    }

    @ViewBuilder private func gallery(_ apps: AppsResponse) -> some View {
        let unwrappedApps = recent(all.filter { !state.isWrapped($0) && $0.liveDeploymentId != nil })
        let hero = unwrappedApps.first
        let own = recent(apps.owned).filter { $0.id != hero?.id }
        let shared = recent(apps.shared).filter { $0.id != hero?.id }

        if all.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("No apps yet").font(.hub(.title3).bold())
                Text("Make one with the desktop app, the web editor, or `euclid create`. Apps people share with you show up here too.")
                    .font(.hub(.subheadline)).foregroundStyle(.secondary)
            }
            .padding(20).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        }
        if let hero {
            tile(hero, size: .wide).padding(.bottom, 26)
        }
        if !own.isEmpty { grid(own) }
        if !shared.isEmpty {
            Text("From others").font(.hub(.subheadline).weight(.semibold)).foregroundStyle(.secondary).padding(.top, 8).padding(.bottom, 12)
            grid(shared)
        }
    }

    private func grid(_ list: [AppSummary]) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 16), GridItem(.flexible(), spacing: 16)], alignment: .leading, spacing: 24) {
            ForEach(list) { app in tile(app, size: .small) }
        }
        .padding(.bottom, 26)
    }

    private func tile(_ app: AppSummary, size: CardStore.Size) -> some View {
        AppTileView(app: app, size: size, wrapped: state.isWrapped(app), opening: host.opening == app.id) {
            if state.isWrapped(app) { unwrapping = app } else { Task { await host.open(app, session: session) } }
        }
        .disabled(app.liveDeploymentId == nil || host.opening != nil)
        .contextMenu { menu(app) }
    }

    @ViewBuilder private func menu(_ app: AppSummary) -> some View {
        Button { about = app } label: { Label("About \(app.name)", systemImage: "info.circle") }
        Button { state.toggleFavorite(app.id) } label: {
            state.isFavorite(app.id) ? Label("Remove from the wheel", systemImage: "circle.dashed") : Label("Add to the wheel", systemImage: "circle.circle")
        }
        .disabled(!state.isFavorite(app.id) && state.favorites.count >= HubState.maxFavorites)
        if app.role != "member" {
            Button { editingIcon = app } label: { Label("Edit icon…", systemImage: "paintbrush.pointed") }
        }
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

    private func previewStrip(_ list: [AppSummary]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(list) { app in
                PreviewCard(app: app)
                Button { Task { await host.openPreview(app, session: session) } } label: {
                    HStack(spacing: 12) {
                        IconView(design: app.design, size: 38, depth: false)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(app.name), live from your editor").font(.hub(.subheadline).weight(.semibold))
                            Text("Build \(app.devBuild?.build ?? 0) with test data").font(.hub(.caption)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if host.opening == app.id { ProgressView() } else {
                            Text("Try it").font(.hub(.footnote).weight(.bold)).padding(.horizontal, 14).padding(.vertical, 8)
                                .background(Color.primary, in: Capsule()).foregroundStyle(Color.library)
                        }
                    }
                    .padding(12)
                    .background(Color.tile, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Open the live preview of \(app.name)")
            }
        }
        .padding(.bottom, 22)
    }

    /// A preview build sent in the last hour (Show on iPhone in the desktop app or web editor).
    static func recentPreview(_ info: DevBuildInfo?) -> Bool {
        guard let info else { return false }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = iso.date(from: info.updatedAt) else { return false }
        return date.timeIntervalSinceNow > -3600
    }

    // MARK: Loading

    private func replace(_ updated: AppSummary) {
        guard let current = apps else { return }
        let swap = { (list: [AppSummary]) in list.map { $0.id == updated.id ? updated : $0 } }
        apps = AppsResponse(owned: swap(current.owned), shared: swap(current.shared))
        host.cache.saveLibrary(swap(current.owned) + swap(current.shared))
    }

    private func load() async {
        do {
            let fresh = try await session.api.apps()
            apps = fresh
            host.cache.saveLibrary(fresh.owned + fresh.shared)
            error = nil
            offline = false
            let withCards = Set((fresh.owned + fresh.shared).filter { $0.hasCard == true }.map(\.id))
            await cards.refresh(api: session.api, me: session.me?.id ?? "", appIds: withCards)
        } catch let e as APIError where e.isOffline {
            // Offline: show what was saved, limited to apps that have a copy on this phone.
            let saved = host.cache.savedLibrary().filter { host.cache.cached(appId: $0.id) != nil }
            apps = AppsResponse(owned: saved.filter { $0.role == "owner" }, shared: saved.filter { $0.role != "owner" })
            offline = true
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
        // For automated runs (run.sh SCREEN=…): unwrap:<slug>, icon:<slug>[:mark|background|pattern], bottom or scroll:<points> (scroll down).
        if let screen = UserDefaults.standard.string(forKey: "EuclidScreen"), !Self.reopened {
            let parts = screen.split(separator: ":").map(String.init)
            let app = parts.count > 1 ? all.first { $0.slug == parts[1] } : nil
            if parts[0] == "unwrap", let app { unwrapping = app }
            if parts[0] == "icon", let app { editingIcon = app }
            if parts[0] == "bottom" { scrollToBottom = true }
        }
        // Optionally go straight back into the last app, once per launch (Account → Open the last app).
        if state.reopenLast, !Self.reopened, host.presented == nil, let id = state.lastAppId, let app = all.first(where: { $0.id == id && $0.liveDeploymentId != nil }) {
            Self.reopened = true
            await host.open(app, session: session)
        }
        Self.reopened = true
    }
}

/// The status bar's style for the whole hub (see UIViewControllerBasedStatusBarAppearance in project.yml).
enum StatusBar {
    static func set(_ style: UIStatusBarStyle) { UIApplication.shared.setStatusBarStyle(style, animated: true) }
    static var height: CGFloat {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.safeAreaInsets.top ?? 50
    }
}

/// A card with a rounded bite out of its bottom-right corner, where the app's icon sits (ADR-029: the notch).
struct NotchedCard: Shape {
    var radius: CGFloat
    var notch: CGFloat
    var inner: CGFloat = 11
    func path(in r: CGRect) -> Path {
        let w = r.width, h = r.height, n = notch, q = inner
        var p = Path()
        p.move(to: CGPoint(x: radius, y: 0))
        p.addLine(to: CGPoint(x: w - radius, y: 0))
        p.addArc(tangent1End: CGPoint(x: w, y: 0), tangent2End: CGPoint(x: w, y: radius), radius: radius)
        p.addLine(to: CGPoint(x: w, y: h - n - q))
        p.addArc(tangent1End: CGPoint(x: w, y: h - n), tangent2End: CGPoint(x: w - q, y: h - n), radius: q)
        p.addLine(to: CGPoint(x: w - n + q, y: h - n))
        p.addArc(tangent1End: CGPoint(x: w - n, y: h - n), tangent2End: CGPoint(x: w - n, y: h - n + q), radius: q)
        p.addLine(to: CGPoint(x: w - n, y: h - q))
        p.addArc(tangent1End: CGPoint(x: w - n, y: h), tangent2End: CGPoint(x: w - n - q, y: h), radius: q)
        p.addLine(to: CGPoint(x: radius, y: h))
        p.addArc(tangent1End: CGPoint(x: 0, y: h), tangent2End: CGPoint(x: 0, y: h - radius), radius: radius)
        p.addLine(to: CGPoint(x: 0, y: radius))
        p.addArc(tangent1End: CGPoint(x: 0, y: 0), tangent2End: CGPoint(x: radius, y: 0), radius: radius)
        p.closeSubpath()
        return p
    }
}

/// One app in the library.
struct AppTileView: View {
    let app: AppSummary
    let size: CardStore.Size
    let wrapped: Bool
    let opening: Bool
    let action: () -> Void
    @EnvironmentObject private var cards: CardStore
    @EnvironmentObject private var snapshots: SnapshotStore
    @EnvironmentObject private var state: HubState

    private var height: CGFloat { size == .wide ? 236 : 196 }
    /// The notch: the icon plus a 7-point gap (CARD_NOTCH in packages/contracts/src/card.ts).
    private var notch: CGFloat { size == .wide ? 52 : 42 }
    private var shape: NotchedCard { NotchedCard(radius: size == .wide ? 28 : 24, notch: notch) }

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 0) {
                ZStack(alignment: .bottomTrailing) {
                    preview
                        .frame(maxWidth: .infinity)
                        .frame(height: height)
                        .clipShape(shape)
                        .overlay(shape.stroke(Color.primary.opacity(0.06), lineWidth: 1))
                    // The icon sits in the card's cut corner, so card and icon read as one thing.
                    ZStack {
                        if wrapped {
                            WrappedIcon(design: app.design, size: notch - 7)
                        } else {
                            IconView(design: app.design, size: notch - 7, depth: false).modifier(ZoomSource(id: app.id))
                        }
                        if opening { ProgressView().tint(.white) }
                    }
                }
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(app.name).font(.hub(size: size == .wide ? 18 : 15, weight: .bold)).lineLimit(1)
                    if let meta { Text(meta).font(.hub(size: 12, weight: wrapped ? .semibold : .regular)).foregroundStyle(wrapped ? Color(hex: app.color) ?? .accentColor : .secondary).lineLimit(1) }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 2)
                .padding(.top, 9)
            }
        }
        .buttonStyle(TilePress())
        .opacity(app.liveDeploymentId == nil ? 0.5 : 1)
        .accessibilityLabel(wrapped ? "\(app.name), shared with you. Unwrap" : app.name)
    }

    private var meta: String? {
        if app.liveDeploymentId == nil { return "Not live yet" }
        if wrapped { return "New" }
        if let date = state.lastOpened[app.id], size == .wide { return date.formatted(.relative(presentation: .named)) }
        return app.role == "owner" ? nil : "Shared"
    }

    @ViewBuilder private var preview: some View {
        let _ = (snapshots.version[app.id], cards.version[app.id]) // redraw when a new picture arrives
        if wrapped {
            GiftWrap(design: app.design)
        } else if let card = cards.card(app.id, size) {
            Image(uiImage: card).resizable().scaledToFill()
        } else if let image = snapshots.image(app.id) {
            Color.tile.overlay(alignment: .top) {
                Image(uiImage: image).resizable().scaledToFill().frame(maxWidth: .infinity, alignment: .top)
            }
        } else {
            Poster(design: app.design, size: size)
        }
    }
}

/// For apps with neither a card nor a snapshot: the icon's mark, big, on a wash of its own colors.
private struct Poster: View {
    let design: IconDesign
    let size: CardStore.Size
    var body: some View {
        ZStack {
            Color.tile
            LinearGradient(colors: [design.baseColor.opacity(0.28), design.baseColor.opacity(0.08)], startPoint: .topLeading, endPoint: .bottomTrailing)
            // Just the mark, in the app's color: the icon itself sits in the card's corner.
            SymbolView(design: { var d = design; d.markColorHex = d.fill.main; d.layout = .center; return d }(), box: size == .wide ? 84 : 64).opacity(0.85)
        }
    }
}

/// Presses like a physical thing: a small dip and a light tap.
struct TilePress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: configuration.isPressed)
            .onChange(of: configuration.isPressed) { _, pressed in if pressed { UIImpactFeedbackGenerator(style: .light).impactOccurred() } }
    }
}

/// While you preview an app from the desktop app or web editor, its work-in-progress card (from that build, with test
/// data), so you see it in the library as you write it.
private struct PreviewCard: View {
    let app: AppSummary
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var cards: CardStore
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
                    .frame(width: 167, height: 196)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                    .overlay(alignment: .topTrailing) {
                        Text("Preview").font(.hub(size: 10, weight: .bold)).padding(.horizontal, 7).padding(.vertical, 3)
                            .background(Color.orange.opacity(0.9), in: Capsule()).foregroundStyle(.white).padding(8)
                    }
                    .shadow(color: .black.opacity(0.12), radius: 12, y: 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .task(id: app.devBuild?.build) {
            guard let build = try? await session.api.devBuild(appId: app.id),
                  let file = build.files.first(where: { $0.path == "card.html" }),
                  let bytes = Data(base64Encoded: file.base64), let html = String(data: bytes, encoding: .utf8),
                  let data = try? await session.api.cardData(appToken: build.appToken, date: CardStore.localDate()) else { image = nil; return }
            image = await cards.render(html: html, data: data, me: session.me?.id ?? "", size: .small)
        }
    }
}

/// For automated runs: scroll the library to an offset (SCREEN=scroll:<points>), to check how scrolling looks.
private struct TestScroll: ViewModifier {
    let y: Double?
    func body(content: Content) -> some View {
        if #available(iOS 18, *), let y { content.modifier(TestScrollTo(y: y)) } else { content }
    }
}

@available(iOS 18, *)
private struct TestScrollTo: ViewModifier {
    let y: Double
    @State private var position = ScrollPosition(edge: .top)
    func body(content: Content) -> some View {
        content.scrollPosition($position).task {
            try? await Task.sleep(for: .seconds(4))
            position.scrollTo(y: y)
        }
    }
}
