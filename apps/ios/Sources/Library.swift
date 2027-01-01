import SwiftUI

// The library (ADR-029): a gallery of the apps themselves. The one used last is big; the rest sit two to a row. Each
// shows its card (src/card.tsx), else a snapshot of where you left it, else a poster made from its icon. Apps shared
// with you arrive wrapped until you unwrap them.

extension Color {
    /// The hub's brand color: the logo's vermilion unless you're trying another in Account (BrandColor).
    static var brand: Color { Color(hex: BrandColor.current) ?? Color(red: 0xd4 / 255, green: 0x43 / 255, blue: 0x1b / 255) }
    /// The brand color turned toward yellow and brighter, as the logo's gradient does: the light in the header.
    static var brandWarm: Color { Color(uiColor: warm(UIColor(brand), 1)) }
    /// The brand color for words on the hub's surfaces: warmer and lighter in dark mode, where the plain one is too dark.
    static var brandText: Color {
        let base = UIColor(brand)
        return Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? readableOnDark(warm(base, 0.45)) : base })
    }
    /// Lightened just until it reads on the near-black surfaces (about 5:1), whatever color is being tried.
    private static func readableOnDark(_ c: UIColor) -> UIColor {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        c.getRed(&r, green: &g, blue: &b, alpha: &a)
        func linear(_ v: CGFloat) -> CGFloat { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        for _ in 0..<20 where 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) < 0.25 {
            r += (1 - r) * 0.06; g += (1 - g) * 0.06; b += (1 - b) * 0.06
        }
        return UIColor(red: r, green: g, blue: b, alpha: a)
    }
    private static func warm(_ c: UIColor, _ amount: CGFloat) -> UIColor {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        c.getHue(&h, saturation: &s, brightness: &b, alpha: &a)
        return UIColor(hue: (h + 0.065 * amount).truncatingRemainder(dividingBy: 1), saturation: s, brightness: min(1, b + 0.2 * amount), alpha: a)
    }
    // The hub's surfaces are never plain white or gray: each is a little of the brand color, on its warm side so it
    // reads as cream and not pink, mixed into white (light mode) or near-black (dark mode).
    /// The main background (the library sheet, settings pages).
    static var library: Color { brandTint(light: 0.07, dark: 0.06) }
    /// Cards and grouped rows on that background.
    static var tile: Color { brandTint(light: 0.015, dark: 0.10) }
    /// Menus and panels over an app.
    static var menu: Color { brandTint(light: 0.025, dark: 0.09) }

    private static func brandTint(light: Double, dark: Double) -> Color {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        warm(UIColor(brand), 0.7).getRed(&r, green: &g, blue: &b, alpha: &a)
        let tint = (r: Double(r * 255), g: Double(g * 255), b: Double(b * 255))
        return Color(uiColor: UIColor { t in
            let (base, k) = t.userInterfaceStyle == .dark ? (17.0, dark) : (255.0, light)
            func mix(_ c: Double) -> CGFloat { CGFloat((base * (1 - k) + c * k) / 255) }
            return UIColor(red: mix(tint.r), green: mix(tint.g), blue: mix(tint.b), alpha: 1)
        })
    }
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
    private var topColor: some View { ZStack { BrandField(); Color.library.opacity(docking) } }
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
    /// Unwrapped, and opened once the wrapping is off the screen.
    @State private var unwrapped: AppSummary?
    @State private var showAccount = false
    /// An idea picked on the Ideas page, along for the ride on Make an app.
    @State private var making: String?
    /// The tile being held, with the hub's menu open beside it.
    @State private var held: Held?
    @State private var settingsFor: AppSummary?
    @ObservedObject private var brand = BrandColor.shared // redraw in a new brand color
    @State private var showFavorites = false
    @State private var page = HubPageID.library
    @State private var pagesOpen = false
    @State private var requests: [AppRequest]?
    @State private var fromPeople = 0
    /// Apps people have invited you to.
    @State private var invitations: [AppInvitation] = []
    @State private var leaving: AppSummary?
    @State private var refreshing = false
    @State private var refreshes = 0
    struct Held { let app: AppSummary; let size: CardStore.Size; let frame: CGRect }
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
                    switch page {
                    case .requests: RequestsPage(apps: all, requests: requests, reload: loadRequests)
                    case .people: PeoplePage(apps: all, refresh: refreshes, waiting: $fromPeople, invitations: invitations, answered: { await load() })
                    case .ideas: IdeasPage(refresh: refreshes) { idea in making = idea.text; page = .make }
                    case .make: MakeAppPage(idea: $making)
                    case .library: if let apps {
                        InvitationList(invitations: invitations) { await load() }.padding(.bottom, invitations.isEmpty ? 0 : 26)
                        let previews = all.filter { Self.recentPreview($0.devBuild) }
                        if !previews.isEmpty { previewStrip(previews) }
                        gallery(apps)
                    } else if error == nil {
                        LogoDrawing(loops: true).frame(width: 64, height: 64).frame(maxWidth: .infinity).padding(.top, 90)
                            .accessibilityElement().accessibilityLabel("Loading your apps")
                    }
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
                // While the list of pages is down, a tap anywhere on the page puts it away.
                .overlay {
                    if pagesOpen {
                        Color.black.opacity(0.001).onTapGesture { withAnimation(HubHeader.spring) { pagesOpen = false } }
                            .accessibilityHidden(true)
                    }
                }
                .zIndex(1)
            }
            .id("top")
            Color.clear.frame(height: 1).id("bottom")
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: page) { _, now in
            proxy.scrollTo("top", anchor: .top)
            if now != .make { making = nil }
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
        .modifier(TestScroll(y: testArgument("LineformScroll").flatMap(Double.init) ?? testArgument("LineformScreen").flatMap { $0.hasPrefix("scroll:") ? Double($0.dropFirst(7)) : nil }))
        }
        // The brand color behind the header (and when pulling down to refresh), the library's color below.
        .background(VStack(spacing: 0) { topColor; Color.library }.ignoresSafeArea())
        .onAppear { StatusBar.set(statusStyle) }
        .onChange(of: headerGone) { _, _ in if host.presented == nil { StatusBar.set(statusStyle) } }
        .onChange(of: colorScheme) { _, _ in if host.presented == nil { StatusBar.set(statusStyle) } }
        .onChange(of: host.presented == nil) { _, inLibrary in StatusBar.set(inLibrary ? statusStyle : .default) }
        .refreshable {
            // Its own task: the page redraws while refreshing, which would cancel this one. Long enough to see the logo draw.
            refreshing = true
            await Task {
                async let shown: ()? = try? Task.sleep(for: .milliseconds(900))
                await load()
                _ = await shown
            }.value
            refreshes += 1
            refreshing = false
        }
        .task { await load() }
        .onChange(of: host.presented?.id) { _, id in
            // The way back from an app says Library, so that's where it goes.
            if id == nil { Task { await load() } } else { page = .library; pagesOpen = false }
        }
        .onChange(of: scenePhase) { _, phase in if phase == .active && host.presented == nil { Task { await load() } } }
        // The website is where apps are made, so on this page the way there is always in reach.
        .overlay(alignment: .bottom) {
            if page == .make { WebsiteBar(page: makePage).modifier(OffersWebPage(url: makePage.url(session.serverURL))).transition(.move(edge: .bottom).combined(with: .opacity)) }
        }
        .animation(.easeOut(duration: 0.25), value: page == .make)
        .overlay {
            if let held {
                TileMenu(held: held, wrapped: state.isWrapped(held.app), items: menuItems(held.app)) {
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { self.held = nil }
                }
            }
        }
        .fullScreenCover(isPresented: $showAccount) { AccountView() }
        .fullScreenCover(item: $settingsFor) { app in
            AppSettingsView(app: app) {
                settingsFor = nil
                Task { try? await Task.sleep(for: .milliseconds(450)); editingIcon = app }
            } onDelete: {
                settingsFor = nil
                Task { try? await Task.sleep(for: .milliseconds(450)); deleting = app }
            } onLeave: {
                settingsFor = nil
                Task { try? await Task.sleep(for: .milliseconds(450)); leaving = app }
            }
        }
        .fullScreenCover(isPresented: $showFavorites) { FavoritesView(apps: all.filter { $0.liveDeploymentId != nil }) }
        .fullScreenCover(item: $about) { app in
            AboutView(app: app, names: Dictionary(all.map { ($0.id, $0.name) }, uniquingKeysWith: { a, _ in a }))
        }
        .fullScreenCover(item: $editingIcon) { app in
            IconMakerView(app: app) { updated in replace(updated) }
        }
        .fullScreenCover(item: $unwrapping, onDismiss: {
            guard let app = unwrapped else { return }
            unwrapped = nil
            Task { await host.open(app, session: session) }
        }) { app in
            UnwrapView(app: app) {
                state.unwrap(app.id)
                unwrapped = app
                unwrapping = nil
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
        .alert("Remove \(leaving?.name ?? "") from your apps?", isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }), presenting: leaving) { app in
            Button("Remove", role: .destructive) {
                Task {
                    do {
                        try await session.api.leaveApp(app.id)
                        if let running = host.running[app.id] { host.close(running) }
                        await Reminders.shared.removeAll(appId: app.id)
                        snapshots.remove(app.id)
                        await load()
                    } catch { self.error = error.localizedDescription }
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("What you added stays in it. Someone in it can invite you again.")
        }
    }

    private var makePage: WebPage { WebPage(title: "Make an app", path: making == nil ? "/start" : "/start/compare", idea: making) }

    // MARK: Pieces

    private var header: some View {
        let library = all
        return HubHeader(
            page: $page, open: $pagesOpen, waiting: waiting, fromPeople: fromPeople + invitations.count, me: session.me,
            favorites: state.favorites.compactMap { id in library.first { $0.id == id } },
            pull: max(0, -scrolled), refreshing: refreshing,
            onOpenApp: { app in Task { await host.open(app, session: session) } },
            onEditFavorites: { showFavorites = true }, onAccount: { showAccount = true })
    }

    /// Open requests someone else made in apps you help make: the ones waiting on you.
    private var waiting: Int {
        let mine = Set(all.filter { $0.role != "member" }.map(\.id))
        return (requests ?? []).filter { mine.contains($0.appId) && !$0.author.isYou }.count
    }

    private func loadRequests() async {
        if let mine = try? await session.api.invitations() { withAnimation { invitations = mine.incoming } }
        if let fresh = try? await session.api.requests() { requests = fresh }
        if page != .people, let people = try? await session.api.friends() { fromPeople = people.waiting }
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

        if all.isEmpty && invitations.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                LogoDrawing().frame(width: 72, height: 72).padding(.bottom, 10)
                Text("No apps yet").font(.hub(.title3).bold())
                Text("You can make your own, without writing code. Apps people share with you show up here too.")
                    .font(.hub(.subheadline)).foregroundStyle(.secondary)
                Button("How to make an app") { page = .make }.buttonStyle(BrandButton()).padding(.top, 10)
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
        if !all.isEmpty { MakeAppRow { page = .make } }
    }

    private func grid(_ list: [AppSummary]) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 16), GridItem(.flexible(), spacing: 16)], alignment: .leading, spacing: 24) {
            ForEach(list) { app in tile(app, size: .small) }
        }
        .padding(.bottom, 26)
    }

    private func tile(_ app: AppSummary, size: CardStore.Size) -> some View {
        AppTileView(app: app, size: size, wrapped: state.isWrapped(app), opening: host.opening == app.id, onHold: { frame in
            withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) { held = Held(app: app, size: size, frame: frame) }
        }, onSettings: { settingsFor = app }) {
            guard app.liveDeploymentId != nil, host.opening == nil else { return }
            if state.isWrapped(app) { unwrapping = app } else { Task { await host.open(app, session: session) } }
        }
        .opacity(held?.app.id == app.id ? 0 : 1) // lifted into the menu while held
    }

    /// What holding a tile offers, in the hub's own menu (TileMenu): a few shortcuts; the rest is in the app's settings.
    private func menuItems(_ app: AppSummary) -> [TileMenu.Item] {
        var items: [TileMenu.Item] = []
        let favorite = state.isFavorite(app.id)
        if favorite || state.favorites.count < HubState.maxFavorites {
            items.append(.init(glyph: "star", label: favorite ? "Remove from Favorites" : "Add to Favorites") { state.toggleFavorite(app.id) })
        }
        if app.role != "member" { items.append(.init(glyph: "pencil", label: "Edit icon") { editingIcon = app }) }
        items.append(.init(glyph: "settings", label: "\(app.name) settings") { settingsFor = app })
        return items
    }

    /// The App Store build doesn't run unfinished apps (guideline 2.5.2): the website does, in Safari. Development and team
    /// builds run them here (docs/app-store.md).
    #if LIVE_PREVIEWS
    private static let previewsHere = true
    private func openPreview(_ app: AppSummary) { Task { await host.openPreview(app, session: session) } }
    #else
    private static let previewsHere = false
    private func openPreview(_ app: AppSummary) {
        if let url = URL(string: "\(session.serverURL)/apps/\(app.id)/live") { UIApplication.shared.open(url) }
    }
    #endif

    private func previewStrip(_ list: [AppSummary]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(list) { app in
                #if LIVE_PREVIEWS
                PreviewCard(app: app)
                #endif
                Button { openPreview(app) } label: {
                    HStack(spacing: 12) {
                        IconView(design: app.design, size: 38, depth: false)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(app.name), live from your editor").font(.hub(.subheadline).weight(.semibold))
                            Text("Build \(app.devBuild?.build ?? 0) with test data").font(.hub(.caption)).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if host.opening == app.id { ProgressView() } else {
                            Text(Self.previewsHere ? "Try it" : "Open in Safari").font(.hub(.footnote).weight(.bold)).padding(.horizontal, 14).padding(.vertical, 8)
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
            async let asked: () = loadRequests()
            await cards.refresh(api: session.api, me: session.me?.id ?? "", appIds: withCards)
            await asked
        } catch let e as APIError where e.isOffline {
            // Offline: show what was saved, limited to apps that have a copy on this phone.
            let saved = host.cache.savedLibrary().filter { host.cache.cached(appId: $0.id) != nil }
            apps = AppsResponse(owned: saved.filter { $0.role == "owner" }, shared: saved.filter { $0.role != "owner" })
            offline = true
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
        // For automated runs (run.sh SCREEN=…): unwrap:<slug>, make[:<an idea>], starter, icon:<slug>[:mark|background|pattern], hold:<slug>, settings:<slug>, favorites[:seed], account, profile:<person id>, pages, page:<name>, bottom or scroll:<points> (scroll down).
        if let screen = testArgument("LineformScreen"), !Self.reopened {
            let parts = screen.split(separator: ":").map(String.init)
            let app = parts.count > 1 ? all.first { $0.slug == parts[1] } : nil
            if parts[0] == "unwrap", let app { unwrapping = app }
            if parts[0] == "icon", let app { editingIcon = app }
            if parts[0] == "bottom" { scrollToBottom = true }
            if parts[0] == "make" || parts[0] == "starter" { page = .make; if parts.count > 1 { making = parts[1] } }
            if parts[0] == "settings", let app { settingsFor = app }
            if parts[0] == "account" { showAccount = true }
            if parts[0] == "pages" { pagesOpen = true }
            if parts[0] == "profile", parts.count > 1 { ProfilePage.open(parts[1]) }
            if parts[0] == "page", parts.count > 1 { page = HubPageID.allCases.first { $0.rawValue.lowercased() == parts[1] } ?? .library }
            if parts[0] == "favorites" {
                if parts.count > 1, parts[1] == "seed" { state.setFavorites(all.filter { $0.liveDeploymentId != nil }.prefix(3).map(\.id)) }
                showFavorites = true
            }
            if parts[0] == "hold", let app {
                try? await Task.sleep(for: .seconds(2))
                let small = app.id != recent(apps?.owned ?? []).first?.id
                held = Held(app: app, size: small ? .small : .wide, frame: CGRect(x: 20, y: small ? 440 : 170, width: small ? 167 : 350, height: small ? 225 : 265))
            }
        }
        // (Opening the last app at launch happens before this, in RootView.)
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

/// A menu card: rounded, with the bottom-right corner cut like the Lineform tile.
struct CutCard: Shape {
    var radius: CGFloat = 22
    var cut: CGFloat = 26
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: radius, y: 0))
        p.addLine(to: CGPoint(x: r.width - radius, y: 0))
        p.addArc(tangent1End: CGPoint(x: r.width, y: 0), tangent2End: CGPoint(x: r.width, y: radius), radius: radius)
        p.addLine(to: CGPoint(x: r.width, y: r.height - cut))
        p.addLine(to: CGPoint(x: r.width - cut, y: r.height))
        p.addLine(to: CGPoint(x: radius, y: r.height))
        p.addArc(tangent1End: CGPoint(x: 0, y: r.height), tangent2End: CGPoint(x: 0, y: r.height - radius), radius: radius)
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
    /// Holding the tile: its frame on screen, for the menu to open beside it.
    var onHold: ((CGRect) -> Void)? = nil
    /// Tapping the icon in the corner: the app's settings.
    var onSettings: (() -> Void)? = nil
    let action: () -> Void
    @State private var pressed = false
    @State private var frame: CGRect = .zero
    @EnvironmentObject private var cards: CardStore
    @EnvironmentObject private var snapshots: SnapshotStore
    @EnvironmentObject private var state: HubState

    private var height: CGFloat { size == .wide ? 236 : 196 }
    /// The notch: the icon plus a 7-point gap (CARD_NOTCH in packages/contracts/src/card.ts).
    private var notch: CGFloat { size == .wide ? 52 : 42 }
    private var shape: NotchedCard { NotchedCard(radius: size == .wide ? 28 : 24, notch: notch) }

    var body: some View {
        content
            .scaleEffect(pressed ? 0.97 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: pressed)
            .contentShape(Rectangle())
            .background(GeometryReader { g in Color.clear.onAppear { frame = g.frame(in: .global) }.onChange(of: g.frame(in: .global)) { _, f in frame = f } })
            .onTapGesture { action() }
            .onLongPressGesture(minimumDuration: 0.4) {
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                onHold?(frame)
            } onPressingChanged: { pressed = $0 }
            .opacity(app.liveDeploymentId == nil || app.blocked != nil ? 0.5 : 1)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel(wrapped ? "\(app.name), shared with you. Unwrap" : app.name)
            .accessibilityAction(named: "Settings") { onSettings?() }
    }

    var content: some View {
            VStack(alignment: .leading, spacing: 0) {
                ZStack(alignment: .bottomTrailing) {
                    preview
                        .frame(maxWidth: .infinity)
                        .frame(height: height)
                        .clipShape(shape)
                        .overlay(shape.stroke(Color.primary.opacity(0.06), lineWidth: 1))
                    // The icon sits in the card's cut corner, so card and icon read as one thing.
                    // Tap it for the app's settings; tap the card to open the app.
                    ZStack {
                        if wrapped {
                            WrappedIcon(design: app.design, size: notch - 7)
                        } else {
                            IconView(design: app.design, size: notch - 7, depth: false).modifier(ZoomSource(id: app.id))
                        }
                        if opening { ProgressView().tint(.white) }
                    }
                    .contentShape(Rectangle().inset(by: -6))
                    .onTapGesture { if let onSettings { UISelectionFeedbackGenerator().selectionChanged(); onSettings() } else { action() } }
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

    private var meta: String? {
        if app.liveDeploymentId == nil { return "Not live yet" }
        if app.blocked != nil { return "\(app.ageRating ?? 18)+" }
        if wrapped { return "New" }
        if let date = state.lastOpened[app.id], size == .wide { return date.formatted(.relative(presentation: .named)) }
        return app.role == "owner" ? nil : "Shared"
    }

    @ViewBuilder private var preview: some View {
        let _ = (snapshots.version[app.id], cards.version[app.id]) // redraw when a new picture arrives
        if wrapped {
            GiftWrap(design: app.design)
        } else if app.blocked != nil {
            Poster(design: app.design, size: size) // not an old picture of what's inside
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

#if LIVE_PREVIEWS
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
#endif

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

/// Holding a library tile: the tile lifts out of a dimmed library and the hub's menu opens beside it (below if there's
/// room, else above), in the same style as the in-app panel.
struct TileMenu: View {
    struct Item: Identifiable {
        let id = UUID()
        let glyph: String
        let label: String
        var destructive = false
        let action: () -> Void
    }
    let held: LibraryView.Held
    let wrapped: Bool
    let items: [Item]
    let dismiss: () -> Void
    @State private var shown = false
    private let width: CGFloat = 256

    var body: some View {
        GeometryReader { g in
            let height = CGFloat(items.count) * 48 + 12
            let below = held.frame.maxY + 12 + height < g.size.height - 30
            let x = min(max(16, held.frame.minX), g.size.width - width - 16)
            let y = below ? held.frame.maxY + 12 : held.frame.minY - 12 - height
            ZStack(alignment: .topLeading) {
                Color.black.opacity(shown ? 0.38 : 0).onTapGesture(perform: dismiss)
                AppTileView(app: held.app, size: held.size, wrapped: wrapped, opening: false) {}
                    .allowsHitTesting(false)
                    .frame(width: held.frame.width, height: held.frame.height)
                    .scaleEffect(shown ? 1.04 : 1)
                    .shadow(color: .black.opacity(shown ? 0.3 : 0), radius: 24, y: 14)
                    .offset(x: held.frame.minX, y: held.frame.minY)
                VStack(spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                        MenuRow(glyph: item.glyph, label: item.label, destructive: item.destructive, first: i == 0) {
                            dismiss()
                            item.action()
                        }
                    }
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 6)
                .frame(width: width)
                .background(Color.menu, in: CutCard())
                .shadow(color: .black.opacity(0.25), radius: 26, y: 14)
                .scaleEffect(shown ? 1 : 0.6, anchor: below ? .topLeading : .bottomLeading)
                .opacity(shown ? 1 : 0)
                .offset(x: x, y: y)
            }
        }
        .ignoresSafeArea()
        .onAppear { withAnimation(.spring(response: 0.32, dampingFraction: 0.8)) { shown = true } }
    }
}
