import SwiftUI

// The hub's pages besides the library. The header (HubHeader) is the same on every one: the logo, the page's name and
// your favorites.

enum HubPageID: String, CaseIterable, Identifiable {
    case library = "Library", requests = "Requests", people = "People", ideas = "Ideas", make = "Make an app"
    var id: String { rawValue }
}

/// A change someone asked for in an app (docs/api.md, Requests).
struct AppRequest: Decodable, Identifiable {
    struct Author: Decodable { let id: String; let name: String; let isYou: Bool }
    let id: String
    let appId: String
    let appName: String
    let text: String
    let author: Author
    let createdAt: String
}

/// Something you might make one day. Private to you.
struct Idea: Decodable, Identifiable { let id: String; let text: String; let createdAt: String }

extension API {
    func requests() async throws -> [AppRequest] {
        struct R: Decodable { let requests: [AppRequest] }
        let r: R = try await send("GET", "/v1/requests?status=open")
        return r.requests
    }
    func ask(appId: String, text: String) async throws { let _: AnyCodable = try await send("POST", "/v1/apps/\(appId)/requests", body: ["text": text]) }
    func setRequest(_ r: AppRequest, status: String) async throws {
        let _: AnyCodable = try await send("PATCH", "/v1/apps/\(r.appId)/requests/\(r.id)", body: ["status": status])
    }
    func ideas() async throws -> [Idea] {
        struct R: Decodable { let ideas: [Idea] }
        let r: R = try await send("GET", "/v1/ideas")
        return r.ideas
    }
    func addIdea(_ text: String) async throws -> Idea { try await send("POST", "/v1/ideas", body: ["text": text]) }
    func deleteIdea(id: String) async throws { try await sendNoContent("DELETE", "/v1/ideas/\(id)") }
}

// MARK: - Header

/// The top of every hub page: the logo, which opens the list of pages; the page you're on; your account; and your
/// favorites, one tap from anywhere.
struct HubHeader: View {
    @Binding var page: HubPageID
    @Binding var open: Bool
    /// What's waiting on you: requests in your apps, and people.
    let waiting: Int
    let fromPeople: Int
    let me: Me?
    let favorites: [AppSummary]
    /// How far the page is pulled down, in points, and whether it's refreshing: the logo is the progress.
    let pull: CGFloat
    let refreshing: Bool
    let onOpenApp: (AppSummary) -> Void
    let onEditFavorites: () -> Void
    let onAccount: () -> Void
    @State private var drawn = 1.0
    /// From when a refresh starts until the page is back in place. Meanwhile the logo ignores the pull. The scroll view
    /// reports none while it holds the page down, then about 60 points as it lets go, and following that back up would
    /// undraw the logo.
    @State private var settling = false
    @State private var drawing: Task<Void, Never>?
    @Environment(\.accessibilityReduceMotion) private var still

    static let spring = Animation.spring(response: 0.38, dampingFraction: 0.86)

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                HStack {
                    Button(action: toggle) { logo.frame(width: 42, height: 42).contentShape(Rectangle()) }
                        .buttonStyle(TilePress())
                        .accessibilityLabel(open ? "Close the list of pages" : "Pages")
                    Spacer()
                    Button(action: onAccount) {
                        if let me, me.picture != nil {
                            PersonAvatar(id: me.id, name: me.name, picture: me.picture, size: 36).overlay(Circle().strokeBorder(.white, lineWidth: 1.5))
                        } else {
                            Text((me?.name ?? "?").prefix(1).uppercased()).font(.hub(size: 15, weight: .bold)).foregroundStyle(Color.brand)
                                .frame(width: 36, height: 36).background(.white, in: Circle())
                        }
                    }
                    .accessibilityLabel("Account")
                }
                Button(action: toggle) {
                    VStack(spacing: 3) {
                        Text(page.rawValue).font(.hub(size: 21, weight: .bold)).kerning(-0.4)
                        Caret().stroke(.white, style: StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                            .frame(width: 13, height: 6)
                            .rotationEffect(.degrees(open ? 180 : 0))
                            .opacity(0.85)
                    }
                    .foregroundStyle(.white)
                    .padding(.horizontal, 24).frame(height: 46)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(page.rawValue), change page")
                .accessibilityAddTraits(.isHeader)
            }
            .frame(height: 46)

            menu
            favoritesRow.padding(.top, 10)
        }
        .padding(.horizontal, 20)
        .padding(.top, 2)
        .padding(.bottom, 16)
        .onChange(of: page) { _, _ in
            guard !still else { return }
            drawn = 0
            withAnimation(.easeInOut(duration: 0.8)) { drawn = 1 }
        }
        .onChange(of: refreshing) { _, on in on ? startDrawing() : finishDrawing() }
        .onChange(of: pulling) { _, on in if !on && !refreshing { settling = false } }
    }

    private var pulling: Bool { pull > 6 }

    /// Draws the logo and undraws it again until the refresh ends.
    private func startDrawing() {
        settling = true
        drawing?.cancel()
        guard !still else { drawn = 1; return }
        drawn = 0
        drawing = Task { @MainActor in
            var whole = true
            while !Task.isCancelled {
                withAnimation(.easeInOut(duration: 1)) { drawn = whole ? 1 : 0 }
                whole.toggle()
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }

    /// Finishes the drawing from wherever it is, and leaves it whole.
    private func finishDrawing() {
        drawing?.cancel()
        withAnimation(.easeOut(duration: 0.35)) { drawn = 1 }
        // The page sliding back ends it (above). This is for when it was already back.
        drawing = Task { @MainActor in
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { settling = false }
        }
    }

    /// Whole at rest. Pulling down draws it over a faint copy of itself; refreshing keeps drawing it.
    private var logo: some View {
        ZStack {
            LogoMark(paint: .solid(.white), line: 28).opacity(refreshing || (pulling && !settling) ? 0.3 : 0)
                .animation(.easeOut(duration: 0.35), value: refreshing)
            LogoMark(paint: .solid(.white), progress: pulling && !settling ? min(1, Double(pull - 6) / 100) : drawn, line: 28)
        }
    }

    private static let row: CGFloat = 44
    private var menu: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(HubPageID.allCases) { p in
                Button {
                    page = p
                    withAnimation(Self.spring) { open = false }
                } label: {
                    HStack(spacing: 10) {
                        Text(p.rawValue).font(.hub(size: 18, weight: p == page ? .bold : .medium)).kerning(-0.2).opacity(p == page ? 1 : 0.85)
                        let count = p == .requests ? waiting : p == .people ? fromPeople : 0
                        if count > 0 {
                            Text("\(count)").font(.hub(size: 13, weight: .bold)).foregroundStyle(Color.brand)
                                .padding(.horizontal, 7).frame(minWidth: 22, minHeight: 22).background(.white, in: Capsule())
                                .accessibilityLabel("\(count) waiting on you")
                        }
                        Spacer()
                    }
                    .foregroundStyle(.white)
                    .frame(height: Self.row)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(p == page ? .isSelected : [])
            }
        }
        .padding(.top, 10)
        .frame(height: open ? Self.row * CGFloat(HubPageID.allCases.count) + 14 : 0, alignment: .top)
        .clipped()
        .opacity(open ? 1 : 0)
        .accessibilityHidden(!open)
    }

    /// Tap to open; Edit (or a hold) to choose and rearrange.
    private var favoritesRow: some View {
        HStack(spacing: 14) {
            ForEach(favorites) { app in
                IconView(design: app.design, size: 38, depth: false)
                    .overlay(LineformTile().strokeBorder(.white.opacity(0.35), lineWidth: 1.5).padding(-1.5))
                    .contentShape(Rectangle())
                    .onTapGesture { onOpenApp(app) }
                    .onLongPressGesture { UIImpactFeedbackGenerator(style: .medium).impactOccurred(); onEditFavorites() }
                    .accessibilityLabel("Open \(app.name)")
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction(named: "Edit favorites", onEditFavorites)
            }
            Button(action: onEditFavorites) {
                Text(favorites.isEmpty ? "Add favorites" : "Edit").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.white)
                    .padding(.horizontal, 13).frame(height: 38)
                    .background(.black.opacity(0.2), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .contentShape(Rectangle())
            }
            .buttonStyle(TilePress())
            .accessibilityLabel(favorites.isEmpty ? "Add favorites" : "Edit favorites")
        }
        .frame(maxWidth: .infinity)
    }

    private func toggle() {
        UISelectionFeedbackGenerator().selectionChanged()
        withAnimation(Self.spring) { open.toggle() }
    }
}

private struct Caret: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.move(to: CGPoint(x: r.minX, y: r.minY))
            p.addLine(to: CGPoint(x: r.midX, y: r.maxY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        }
    }
}

// MARK: - Requests

/// Changes people asked for, across every app you're in. Whoever makes an app marks a request done or dismisses it; you
/// can withdraw your own.
struct RequestsPage: View {
    @EnvironmentObject private var session: Session
    let apps: [AppSummary]
    let requests: [AppRequest]?
    let reload: () async -> Void
    @State private var target: String?
    @State private var text = ""
    @State private var busy = false
    @State private var error: String?

    private var asking: AppSummary? { apps.first { $0.id == target } ?? apps.first }

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            ReportsSection()
            if let asking {
                VStack(alignment: .leading, spacing: 10) {
                    Menu {
                        ForEach(apps) { app in Button(app.name) { target = app.id } }
                    } label: {
                        HStack(spacing: 8) {
                            IconView(design: asking.design, size: 26, depth: false)
                            Text(asking.name).font(.hub(size: 15, weight: .semibold)).foregroundStyle(Color.primary)
                            GlyphView(name: "chevron-down", size: 14, color: .secondary)
                        }
                    }
                    .accessibilityLabel("App: \(asking.name)")
                    Composer(placeholder: "Ask for a change", action: "Ask", text: $text, limit: 500, busy: busy) {
                        await run { try await session.api.ask(appId: asking.id, text: text); text = "" }
                    }
                }
            }
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            if let requests {
                if requests.isEmpty { Quiet("No open requests.") } else {
                    VStack(spacing: 0) {
                        ForEach(Array(requests.enumerated()), id: \.element.id) { i, r in
                            if i > 0 { Divider() }
                            row(r)
                        }
                    }
                    .hubCard()
                }
            }
        }
        .disabled(busy)
    }

    private func row(_ r: AppRequest) -> some View {
        let app = apps.first { $0.id == r.appId }
        let maker = app.map { $0.role != "member" } ?? false
        return HStack(alignment: .top, spacing: 12) {
            if let app { IconView(design: app.design, size: 36, depth: false) }
            VStack(alignment: .leading, spacing: 3) {
                Text(r.text).font(.hub(size: 16, weight: .medium)).fixedSize(horizontal: false, vertical: true)
                Text([r.appName, r.author.isYou ? "you" : r.author.name, ago(r.createdAt)].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.hub(size: 13)).foregroundStyle(.secondary)
                if maker || r.author.isYou {
                    HStack(spacing: 8) {
                        if maker { pill("Done", strong: true) { await run { try await session.api.setRequest(r, status: "done") } } }
                        pill(maker ? "Dismiss" : "Withdraw", strong: false) { await run { try await session.api.setRequest(r, status: "dismissed") } }
                    }
                    .padding(.top, 6)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 14)
    }

    private func pill(_ label: String, strong: Bool, _ act: @escaping () async -> Void) -> some View {
        Button { Task { await act() } } label: {
            Text(label).font(.hub(size: 14, weight: .semibold)).foregroundStyle(strong ? Color.white : Color.primary)
                .padding(.horizontal, 14).frame(height: 34)
                .background(strong ? Color.brand : Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private func run(_ work: () async throws -> Void) async {
        busy = true
        defer { busy = false }
        do { try await work(); error = nil } catch { self.error = error.localizedDescription }
        await reload()
    }
}

// MARK: - Ideas

/// Your private list of things to make, the same one as on the website.
struct IdeasPage: View {
    @EnvironmentObject private var session: Session
    /// Goes up when the page is pulled to refresh.
    let refresh: Int
    /// Goes to how to make an app, with this idea along.
    let onMake: (Idea) -> Void
    @State private var ideas: [Idea]?
    @State private var text = ""
    @State private var busy = false
    @State private var error: String?
    @State private var deleting: Idea?

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            Composer(placeholder: "Something to make", action: "Save", text: $text, limit: 1000, busy: busy) {
                busy = true
                defer { busy = false }
                do {
                    let idea = try await session.api.addIdea(text)
                    withAnimation { ideas = [idea] + (ideas ?? []) }
                    text = ""
                    error = nil
                } catch { self.error = error.localizedDescription }
            }
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            if let ideas {
                if ideas.isEmpty { Quiet("No ideas yet. They're private to you.") } else {
                    VStack(spacing: 0) {
                        ForEach(Array(ideas.enumerated()), id: \.element.id) { i, idea in
                            if i > 0 { Divider() }
                            HStack(alignment: .top, spacing: 12) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(idea.text).font(.hub(size: 16, weight: .medium)).fixedSize(horizontal: false, vertical: true)
                                    Text(ago(idea.createdAt)).font(.hub(size: 13)).foregroundStyle(.secondary)
                                    Button { onMake(idea) } label: {
                                        Text("Make it").font(.hub(size: 14, weight: .semibold)).padding(.horizontal, 14).frame(height: 34)
                                            .background(Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                                            .contentShape(Rectangle())
                                    }
                                    .buttonStyle(.plain).padding(.top, 6)
                                    .accessibilityLabel("Make \(idea.text)")
                                }
                                Spacer(minLength: 0)
                                Button { deleting = idea } label: {
                                    GlyphView(name: "trash", size: 17, color: .secondary).frame(width: 44, height: 44).contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .padding(.trailing, -12)
                                .accessibilityLabel("Delete \(idea.text)")
                            }
                            .padding(.vertical, 12)
                        }
                    }
                    .hubCard()
                }
            } else if error == nil {
                LogoDrawing(loops: true).frame(width: 64, height: 64).frame(maxWidth: .infinity).padding(.top, 60)
                    .accessibilityElement().accessibilityLabel("Loading your ideas")
            }
        }
        .task(id: refresh) {
            do { ideas = try await session.api.ideas(); error = nil } catch is CancellationError {} catch { self.error = error.localizedDescription }
        }
        .alert("Delete this idea?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { idea in
            Button("Delete", role: .destructive) {
                Task {
                    do {
                        try await session.api.deleteIdea(id: idea.id)
                        withAnimation { ideas?.removeAll { $0.id == idea.id } }
                    } catch { self.error = error.localizedDescription }
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: { Text($0.text) }
    }
}

// MARK: - Shared pieces

/// A growing text box with its button.
private struct Composer: View {
    let placeholder: String
    let action: String
    @Binding var text: String
    let limit: Int
    let busy: Bool
    let send: () async -> Void
    private var empty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField(placeholder, text: $text, axis: .vertical).lineLimit(1...5).font(.hub(size: 16))
                .padding(.vertical, 10)
                .onChange(of: text) { _, t in if t.count > limit { text = String(t.prefix(limit)) } }
            Button { Task { await send() } } label: {
                Text(action).font(.hub(size: 15, weight: .bold)).foregroundStyle(empty || busy ? Color.secondary : .white)
                    .padding(.horizontal, 16).frame(height: 38)
                    .background(empty || busy ? Color.primary.opacity(0.08) : Color.brand, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)
            .disabled(empty || busy)
        }
        .padding(.leading, 16).padding(.trailing, 7).padding(.vertical, 6)
        .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.09)))
    }
}

struct Quiet: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(.hub(size: 15)).foregroundStyle(.secondary).padding(.horizontal, 4) }
}

extension View {
    func hubCard() -> some View {
        padding(.horizontal, 16)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
    }
}

/// "2 hours ago" from the API's timestamps, with or without fractions of a second.
func ago(_ iso: String) -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    var date = f.date(from: iso)
    if date == nil { f.formatOptions = [.withInternetDateTime]; date = f.date(from: iso) }
    guard let date else { return "" }
    if date.timeIntervalSinceNow > -60 { return "just now" }
    return date.formatted(.relative(presentation: .named))
}
