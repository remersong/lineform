import SwiftUI

// The hub's own pages for an app's settings and for choosing your favorites: brand-tinted surfaces, Onest, grouped
// rows, an orange Done. Opened from the library (tap an app's corner icon, or hold its card).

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
private struct PageBar: View {
    var title: String?
    let done: () -> Void
    var body: some View {
        HStack {
            if let title { Text(title).font(.hub(size: 17, weight: .bold)) }
            Spacer()
            Button("Done", action: done).font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.brand)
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
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @EnvironmentObject private var state: HubState
    @Environment(\.dismiss) private var dismiss
    @State private var sharing = false
    @State private var details = false
    @State private var error: String?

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
                        Toggle(isOn: Binding(get: { state.isFavorite(app.id) }, set: { _ in state.toggleFavorite(app.id) })) {
                            Text("In Favorites").font(.hub(size: 16, weight: .medium))
                        }
                        .tint(.brand)
                        .frame(height: 50)
                        .disabled(!state.isFavorite(app.id) && state.favorites.count >= HubState.maxFavorites)
                    }

                    if canEdit {
                        SettingsGroup("Sharing") {
                            MenuRow(glyph: "user-plus", label: sharing ? "Making a link…" : "Share \(app.name)", first: true) { Task { await share() } }
                                .disabled(sharing)
                        }
                    }

                    SettingsGroup("More") {
                        MenuRow(glyph: "info", label: "Details", first: true) { details = true }
                        if canEdit, let url = URL(string: "\(session.serverURL)/apps/\(app.id)/manage") {
                            MenuRow(glyph: "external-link", label: "App page on the web") { UIApplication.shared.open(url) }
                        }
                        if let running = host.running[app.id] {
                            MenuRow(glyph: "rotate-cw", label: "Restart app") {
                                host.close(running)
                                UINotificationFeedbackGenerator().notificationOccurred(.success)
                            }
                        }
                    }

                    if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }

                    if app.role == "owner" {
                        Button(action: onDelete) {
                            Text("Delete \(app.name)").font(.hub(size: 16, weight: .semibold)).foregroundStyle(.red)
                                .frame(maxWidth: .infinity).frame(height: 48)
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 30)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .sheet(isPresented: $details) { AboutView(app: app, names: [:]).presentationDetents([.medium]) }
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
            NativeUI.share(text: "Join \(app.name) on Euclid", url: link) { _ in }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Choosing your favorites: the apps you switch between by holding an app's corner icon. Tap to add or remove, drag
/// to reorder.
struct FavoritesView: View {
    let apps: [AppSummary]
    @EnvironmentObject private var state: HubState
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let favorites = state.favorites.compactMap { id in apps.first { $0.id == id } }
        let others = apps.filter { !state.isFavorite($0.id) }
        VStack(spacing: 0) {
            PageBar(title: "Favorites") { dismiss() }
            List {
                Section {
                    ForEach(favorites) { app in row(app, on: true) }
                        .onMove { state.moveFavorites(from: $0, to: $1) }
                } header: {
                    header("Favorites \(favorites.count) of \(HubState.maxFavorites)")
                } footer: {
                    Text("In any app, hold its icon in the corner and slide to switch to one of these.")
                        .font(.hub(size: 13)).foregroundStyle(.secondary)
                }
                if !others.isEmpty {
                    Section { ForEach(others) { app in row(app, on: false) } } header: { header("Other apps") }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .environment(\.editMode, .constant(.active))
        }
        .background(Color.library.ignoresSafeArea())
    }

    private func header(_ text: String) -> some View {
        Text(text).font(.hub(size: 13, weight: .semibold)).foregroundStyle(.secondary).textCase(nil)
    }

    private func row(_ app: AppSummary, on: Bool) -> some View {
        let full = !on && state.favorites.count >= HubState.maxFavorites
        return Button { state.toggleFavorite(app.id); UISelectionFeedbackGenerator().selectionChanged() } label: {
            HStack(spacing: 12) {
                IconView(design: app.design, size: 34, depth: false)
                Text(app.name).font(.hub(size: 16, weight: .medium)).foregroundStyle(.primary)
                Spacer()
                ZStack {
                    Circle().fill(on ? Color.brand : .clear)
                    Circle().strokeBorder(on ? .clear : Color.primary.opacity(0.22), lineWidth: 1.5)
                    if on { GlyphView(name: "check", size: 14, color: .white) }
                }
                .frame(width: 26, height: 26)
            }
            .opacity(full ? 0.4 : 1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(full)
        .listRowBackground(Color.tile)
    }
}
