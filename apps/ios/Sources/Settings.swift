import SwiftUI

// The hub's own pages for an app's settings and for choosing your favorites: brand-tinted surfaces, Onest, grouped
// rows, an orange Done. Opened from the library (tap an app's corner icon, or hold its card).

/// A full-screen hub page: the status bar reads on its light background while it's up, and goes back to what it was.
private struct HubPage: ViewModifier {
    @State private var before: UIStatusBarStyle?
    func body(content: Content) -> some View {
        content
            .onAppear {
                before = UIApplication.shared.statusBarStyle
                StatusBar.set(.default)
            }
            .onDisappear { if let before { StatusBar.set(before) } }
    }
}

extension View {
    func hubPage() -> some View { modifier(HubPage()) }
}

/// A titled group of rows on a card.
struct SettingsGroup<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content
    init(_ title: String, @ViewBuilder content: () -> Content) { self.title = title; self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.hub(size: 13, weight: .semibold)).foregroundStyle(.secondary).padding(.horizontal, 4)
            VStack(spacing: 0) { content }
                .padding(.horizontal, 16)
                .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
        }
    }
}

/// A page's top bar: a title on the left (optional) and Done in the brand color.
struct PageBar: View {
    var title: String?
    let done: () -> Void
    var body: some View {
        HStack {
            if let title { Text(title).font(.hub(size: 17, weight: .bold)) }
            Spacer()
            Button("Done", action: done).font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.brandText)
        }
        .padding(.horizontal, 20)
        .frame(height: 52)
    }
}

/// One app's settings: its icon, Favorites, sharing, details, and the rarer things (the web app page, restarting it,
/// deleting it).
struct AppSettingsView: View {
    let app: AppSummary
    let onEditIcon: () -> Void
    let onDelete: () -> Void
    let onLeave: () -> Void
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @EnvironmentObject private var state: HubState
    @Environment(\.dismiss) private var dismiss
    @State private var sharing = false
    @State private var reporting = false
    @State private var changing = testArgument("LineformScreen")?.hasPrefix("settings:") == true && testArgument("LineformOpen") != nil
    @State private var error: String?
    /// Whether it's on your profile, and allowed on anyone's. Nil until known.
    @State private var profile: ProfileApp?

    private var canEdit: Bool { app.role != "member" }

    var body: some View {
        VStack(spacing: 0) {
            PageBar { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HStack(spacing: 16) {
                        Button(action: onEditIcon) {
                            IconView(design: app.design, size: 72, depth: false)
                                .overlay(alignment: .bottomTrailing) {
                                    if canEdit {
                                        GlyphView(name: "pencil", size: 13, color: .primary)
                                            .frame(width: 26, height: 26)
                                            .background(Color.tile, in: Circle())
                                            .shadow(color: .black.opacity(0.2), radius: 3, y: 1)
                                            .offset(x: 6, y: 6)
                                    }
                                }
                        }
                        .buttonStyle(TilePress())
                        .disabled(!canEdit)
                        .accessibilityLabel("Edit icon")
                        VStack(alignment: .leading, spacing: 2) {
                            Text(app.name).font(.hub(size: 26, weight: .heavy)).kerning(-0.5)
                            Text(subtitle).font(.hub(size: 14)).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.top, 4)

                    SettingsGroup("Favorites") {
                        HStack {
                            Text("In Favorites").font(.hub(size: 16, weight: .medium))
                            Spacer()
                            HubToggle(isOn: Binding(get: { state.isFavorite(app.id) }, set: { _ in state.toggleFavorite(app.id) }))
                        }
                        .frame(height: 50)
                        .disabled(!state.isFavorite(app.id) && state.favorites.count >= HubState.maxFavorites)
                    }

                    if let profile {
                        SettingsGroup("Profiles") {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Show on my profile").font(.hub(size: 16, weight: .medium))
                                    if profile.allowed == false { Text(canEdit ? "Off for everyone" : "Its owner keeps it off profiles").font(.hub(size: 13)).foregroundStyle(.secondary) }
                                }
                                Spacer()
                                HubToggle(isOn: Binding(get: { profile.shown == true && profile.allowed != false }, set: { on in setProfile { $0.shown = on } save: { try await session.api.showOnProfile(app.id, on) } }))
                                    .disabled(profile.allowed == false)
                            }
                            .frame(height: 54)
                            if canEdit {
                                Divider()
                                HStack {
                                    Text("Allow on people's profiles").font(.hub(size: 16, weight: .medium))
                                    Spacer()
                                    HubToggle(isOn: Binding(get: { profile.allowed != false }, set: { on in setProfile { $0.allowed = on } save: { try await session.api.allowOnProfiles(app.id, on) } }))
                                }
                                .frame(height: 54)
                            }
                        }
                    }

                    if canEdit {
                        SettingsGroup("Sharing") {
                            MenuRow(glyph: "user-plus", label: sharing ? "Making a link…" : "Share \(app.name)", first: true) { Task { await share() } }
                                .disabled(sharing)
                        }
                    }

                    PermissionsSection(app: app)
                    PrivacySection(app: app)
                    AgeSection(app: app)

                    SettingsGroup("Connections") { ConnectionRows(app: app, names: [:]) }

                    if app.role != "owner" || app.copy != nil {
                        SettingsGroup("Safety") { MenuRow(glyph: "flag", label: "Report \(app.name)", first: true) { reporting = true } }
                    }

                    if canEdit || host.running[app.id] != nil {
                        SettingsGroup("More") {
                            if canEdit, let url = URL(string: "\(session.serverURL)/apps/\(app.id)/manage") {
                                MenuRow(glyph: "pencil", label: "Change \(app.name)", first: true) { changing = true }
                                MenuRow(glyph: "external-link", label: "App page on the web") { UIApplication.shared.open(url) }
                            }
                            if let running = host.running[app.id] {
                                MenuRow(glyph: "rotate-cw", label: "Restart app", first: !canEdit) {
                                    host.close(running)
                                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                                }
                            }
                        }
                    }

                    if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }

                    Button(action: app.role == "owner" ? onDelete : onLeave) {
                        Text(app.role == "owner" ? "Delete \(app.name)" : "Remove from my apps").font(.hub(size: 16, weight: .semibold)).foregroundStyle(.red)
                            .frame(maxWidth: .infinity).frame(height: 48)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 30)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        .sheet(isPresented: $reporting) { ReportAppForm(app: app) }
        .fullScreenCover(isPresented: $changing) { ChangeAppView(app: app) }
        .task { profile = try? await session.api.profileApps().first { $0.id == app.id } }
    }

    private func setProfile(_ change: (inout ProfileApp) -> Void, save: @escaping () async throws -> Void) {
        let before = profile
        if var p = profile { change(&p); profile = p }
        Task { do { try await save(); error = nil } catch { profile = before; self.error = error.localizedDescription } }
    }

    private var subtitle: String {
        let version = app.liveDeploymentNumber.map { "Version \($0)" } ?? "Not live yet"
        return app.role == "owner" ? version : "\(version), shared with you"
    }

    private func share() async {
        sharing = true
        defer { sharing = false }
        do {
            let link = try await session.api.createInvite(appId: app.id)
            NativeUI.share(text: "Join \(app.name) on \(Brand.name)", url: link) { _ in }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Choosing your favorites: the apps you switch between by holding an app's corner icon. The dial on top is the real
/// arrangement: drag an icon along it to reorder, or off it to remove; add apps from the list.
struct FavoritesView: View {
    let apps: [AppSummary]
    @EnvironmentObject private var state: HubState
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let favorites = state.favorites.compactMap { id in apps.first { $0.id == id } }
        VStack(spacing: 0) {
            PageBar(title: "Favorites") { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    FavoritesDial(apps: favorites)
                    SettingsGroup("Your apps") {
                        ForEach(Array(apps.enumerated()), id: \.element.id) { i, app in row(app, first: i == 0) }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 30)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
    }

    private func row(_ app: AppSummary, first: Bool) -> some View {
        let on = state.isFavorite(app.id)
        let full = !on && state.favorites.count >= HubState.maxFavorites
        return HStack(spacing: 12) {
            IconView(design: app.design, size: 34, depth: false)
            Text(app.name).font(.hub(size: 16, weight: .medium))
            Spacer()
            Button {
                withAnimation(.spring(response: 0.35, dampingFraction: 0.8)) { state.toggleFavorite(app.id) }
                UISelectionFeedbackGenerator().selectionChanged()
            } label: {
                HStack(spacing: 5) {
                    GlyphView(name: on ? "star" : "plus", size: 14, color: on ? .white : .brandText)
                    Text(on ? "Added" : "Add").font(.hub(size: 14, weight: .semibold))
                }
                .foregroundStyle(on ? Color.white : Color.brandText)
                .padding(.horizontal, 12).frame(height: 32)
                .background(on ? Color.brand : Color.brand.opacity(0.1), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            .buttonStyle(.plain)
            .disabled(full)
            .opacity(full ? 0.4 : 1)
            .accessibilityLabel(on ? "Remove \(app.name) from Favorites" : "Add \(app.name) to Favorites")
        }
        .frame(height: 56)
        .overlay(alignment: .top) { if !first { Rectangle().fill(Color.primary.opacity(0.08)).frame(height: 1) } }
    }
}

/// The switcher you get by holding an app's corner icon, drawn as it will appear: a dark quarter-dial with your
/// favorites in their slots. Pick one up and drag it: the others make room where it would land; let go to place it,
/// or drag it off the dial to take it out of your favorites.
private struct FavoritesDial: View {
    let apps: [AppSummary]
    @EnvironmentObject private var state: HubState
    @State private var dragging: String?
    @State private var point: CGPoint = .zero
    @State private var target: Int?

    private static let track: CGFloat = 170
    private var count: Int { HubState.maxFavorites }

    var body: some View {
        GeometryReader { g in
            let pivot = CGPoint(x: g.size.width - 24, y: 26)
            let order = previewOrder
            ZStack(alignment: .topLeading) {
                Color(red: 0.11, green: 0.1, blue: 0.1)
                Circle()
                    .fill(RadialGradient(colors: [Color(white: 0.21), Color(white: 0.1)], center: UnitPoint(x: 0.25, y: 0.75), startRadius: 0, endRadius: 280))
                    .frame(width: 472, height: 472)
                    .position(pivot)
                ForEach(0..<count, id: \.self) { i in
                    LineformTile().strokeBorder(.white.opacity(i == target ? 0.7 : 0.28), style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
                        .frame(width: 44, height: 44)
                        .position(spot(i, pivot: pivot))
                }
                ForEach(apps) { app in
                    let lifted = dragging == app.id
                    let removing = lifted && target == nil
                    IconView(design: app.design, size: 44)
                        // Off the dial: letting go takes it out of your favorites.
                        .overlay {
                            if removing {
                                LineformTile().fill(.black.opacity(0.5))
                                    .overlay(GlyphView(name: "minus", size: 20, color: .white))
                                    .transition(.opacity)
                            }
                        }
                        .animation(.spring(response: 0.25, dampingFraction: 0.7), value: removing)
                        .scaleEffect(lifted ? 1.25 : 1)
                        .shadow(color: .black.opacity(lifted ? 0.5 : 0), radius: 12, y: 8)
                        .opacity(removing ? 0.9 : 1)
                        .position(lifted ? point : spot(order.firstIndex(of: app.id) ?? 0, pivot: pivot))
                        .zIndex(lifted ? 1 : 0)
                        .highPriorityGesture(drag(app.id, pivot: pivot)) // over the page's scrolling
                        .animation(lifted ? nil : .spring(response: 0.32, dampingFraction: 0.78), value: order)
                }
                Text(hint)
                    .font(.hub(size: 13)).foregroundStyle(.white.opacity(0.72))
                    .frame(width: 170, alignment: .leading)
                    .padding(18)
                    .frame(maxHeight: .infinity, alignment: .bottomLeading)
                    .allowsHitTesting(false)
            }
            .coordinateSpace(name: "dial")
        }
        .frame(height: 240)
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    private var hint: String {
        if dragging != nil { return "" } // the lifted icon and the lit slot say it all
        if apps.isEmpty { return "Add apps below. Then, in any app, hold its icon in the corner and slide to one to switch." }
        return "In any app, hold its icon in the corner and slide to one of these to switch. Drag to rearrange."
    }

    /// The favorites in order, with the one being dragged moved to where it would land.
    private var previewOrder: [String] {
        var ids = apps.map(\.id)
        guard let dragging, let from = ids.firstIndex(of: dragging) else { return ids }
        ids.remove(at: from)
        if let target { ids.insert(dragging, at: min(target, ids.count)) } else { ids.append(dragging) }
        return ids
    }

    private func spot(_ i: Int, pivot: CGPoint) -> CGPoint {
        let degrees = 173 - 76 * Double(i) / Double(count - 1) // first at the top, like the real dial
        let a = degrees * .pi / 180
        return CGPoint(x: pivot.x + Self.track * CGFloat(Foundation.cos(a)), y: pivot.y + Self.track * CGFloat(Foundation.sin(a)))
    }

    private func drag(_ id: String, pivot: CGPoint) -> some Gesture {
        DragGesture(minimumDistance: 0, coordinateSpace: .named("dial"))
            .onChanged { v in
                if dragging == nil {
                    dragging = id
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                }
                point = v.location
                let dx = v.location.x - pivot.x, dy = v.location.y - pivot.y
                let distance = hypot(dx, dy)
                var next: Int?
                if distance > Self.track - 70, distance < Self.track + 70 {
                    let degrees = atan2(dy, dx) * 180 / .pi
                    let slot = Int(((173 - degrees) / (76 / Double(count - 1))).rounded())
                    next = min(max(0, slot), apps.count - 1)
                }
                if next != target {
                    withAnimation(.spring(response: 0.32, dampingFraction: 0.78)) { target = next }
                    UISelectionFeedbackGenerator().selectionChanged()
                }
            }
            .onEnded { _ in
                let order = previewOrder
                withAnimation(.spring(response: 0.35, dampingFraction: 0.8)) {
                    if target == nil { state.setFavorites(order.filter { $0 != id }) } else { state.setFavorites(order) }
                    dragging = nil
                    target = nil
                }
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
    }
}

/// The hub's on/off switch: a softly squared track and knob, in the brand color when on.
struct HubToggle: View {
    @Binding var isOn: Bool
    @Environment(\.isEnabled) private var enabled
    var body: some View {
        Button {
            withAnimation(.spring(response: 0.28, dampingFraction: 0.75)) { isOn.toggle() }
            UISelectionFeedbackGenerator().selectionChanged()
        } label: {
            ZStack(alignment: isOn ? .trailing : .leading) {
                RoundedRectangle(cornerRadius: 10, style: .continuous).fill(isOn ? Color.brand : Color.primary.opacity(0.14))
                RoundedRectangle(cornerRadius: 7, style: .continuous).fill(.white).frame(width: 22, height: 22).padding(3)
                    .shadow(color: .black.opacity(0.18), radius: 2, y: 1)
            }
            .frame(width: 48, height: 28)
            .opacity(enabled ? 1 : 0.4)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isButton)
        .accessibilityValue(isOn ? "On" : "Off")
    }
}

/// What an app connects to, as rows (no permission prompts for these, ADR-025; this is how people know).
struct ConnectionRows: View {
    let app: AppSummary
    let names: [String: String]
    var body: some View {
        let c = app.capabilities ?? Capabilities(connects: [], services: [], reads: [], device: [])
        let rows: [(String, String)] = [
            c.connects.isEmpty ? nil : ("Connects to", c.connects.map { $0.replacingOccurrences(of: "*.", with: "") }.joined(separator: ", ")),
            c.services.isEmpty ? nil : ("Through \(Brand.name)", c.services.joined(separator: ", ")),
            c.reads.isEmpty ? nil : ("Reads data from", c.reads.map { names[$0] ?? "another app" }.joined(separator: ", ")),
            c.device.contains("location") ? ("Uses", "your location") : nil,
        ].compactMap { $0 }
        if rows.isEmpty {
            Text("Doesn't connect to anything outside \(Brand.name).").font(.hub(size: 15)).foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, minHeight: 50, alignment: .leading)
        } else {
            ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.0).font(.hub(size: 12, weight: .medium)).foregroundStyle(.secondary)
                    Text(row.1).font(.hub(size: 15))
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 11)
                .overlay(alignment: .top) { if i > 0 { Rectangle().fill(Color.primary.opacity(0.08)).frame(height: 1) } }
            }
        }
    }
}
