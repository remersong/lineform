import SwiftUI
import UIKit

// People (ADR-033): your connections on the hub's People page, and the screens apps open over the bridge
// (`people.pick`, `people.invite`, `people.connect`). Apps never see connections: they get only what the person chose here.

struct Connection: Decodable, Identifiable {
    struct SharedApp: Decodable { let id: String; let name: String }
    let id: String
    let name: String
    let since: String
    let via: String?
    let apps: [SharedApp]
}

struct ConnectionRequest: Decodable, Identifiable { let id: String; let name: String; let app: String?; let at: String }

/** Someone asking to join an app (or space) you can let people into. */
struct JoinRequest: Decodable, Identifiable { let id: String; let appId: String; let app: String; let space: String?; let name: String; let at: String }

/// Someone in an app, with how you stand with them: "you", "connected", "requested", "incoming" or "none".
struct AppPerson: Decodable, Identifiable { let id: String; let name: String; let role: String; let isYou: Bool; let connection: String }

extension API {
    func connections() async throws -> [Connection] {
        struct R: Decodable { let connections: [Connection] }
        let r: R = try await send("GET", "/v1/connections")
        return r.connections
    }
    func connectionRequests() async throws -> (incoming: [ConnectionRequest], outgoing: [ConnectionRequest]) {
        struct R: Decodable { let incoming: [ConnectionRequest]; let outgoing: [ConnectionRequest] }
        let r: R = try await send("GET", "/v1/connections/requests")
        return (r.incoming, r.outgoing)
    }
    func acceptConnection(from: String) async throws { let _: AnyCodable = try await send("POST", "/v1/connections/requests/\(from)/accept", body: [:]) }
    func dropConnectionRequest(_ other: String) async throws { try await sendNoContent("DELETE", "/v1/connections/requests/\(other)") }
    func removeConnection(_ id: String) async throws { try await sendNoContent("DELETE", "/v1/connections/\(id)") }
    /// Stop being connected in one app; the Lineform connection stays.
    func disconnect(_ id: String, inApp appId: String) async throws { try await sendNoContent("DELETE", "/v1/connections/\(id)/apps/\(appId)") }
    /// Shares an app with one of your connections, as a member.
    /// In "spaces" apps, `spaceId` shares that space (and the app, if they aren't in it).
    func addToApp(appId: String, accountId: String, spaceId: String? = nil) async throws {
        var body: [String: Any] = ["accountId": accountId, "role": "member"]
        if let spaceId { body["spaceId"] = spaceId }
        let _: AnyCodable = try await send("POST", "/v1/apps/\(appId)/members", body: body)
    }
    func appPeople(appId: String, spaceId: String? = nil) async throws -> (people: [AppPerson], canInvite: Bool) {
        struct R: Decodable { let people: [AppPerson]; let canInvite: Bool }
        let r: R = try await send("GET", "/v1/apps/\(appId)/people" + (spaceId.map { "?space=\($0)" } ?? ""))
        return (r.people, r.canInvite)
    }
    /// An invite link into a space ("spaces" apps), or with `ownSpace` the app with a space of their own.
    func createInvite(appId: String, spaceId: String?, ownSpace: Bool) async throws -> URL {
        struct Created: Decodable { let url: String }
        var body: [String: Any] = ["role": "member"]
        if ownSpace { body["ownSpace"] = true } else if let spaceId { body["spaceId"] = spaceId }
        let r: Created = try await send("POST", "/v1/apps/\(appId)/invites", body: body)
        guard let url = URL(string: r.url) else { throw APIError(status: 500, code: "invalid", message: "The server sent a bad invite link") }
        return url
    }
    func joinRequests() async throws -> [JoinRequest] {
        struct R: Decodable { let requests: [JoinRequest] }
        let r: R = try await send("GET", "/v1/join-requests")
        return r.requests
    }
    func answerJoinRequest(_ r: JoinRequest, approve: Bool) async throws {
        let _: AnyCodable = try await send("POST", "/v1/apps/\(r.appId)/join-requests/\(r.id)", body: ["approve": approve])
    }
    /// Joins with a typed code. → the app's name, and whether it only asked to join (the invite needs approval).
    func joinWithCode(_ code: String) async throws -> (app: String, pending: Bool) {
        struct View: Decodable { struct App: Decodable { let name: String }; let app: App }
        struct Accepted: Decodable { let pending: Bool? }
        let clean = code.uppercased().filter { $0.isLetter || $0.isNumber }
        let view: View = try await send("GET", "/v1/invites/code/\(clean)")
        let r: Accepted = try await send("POST", "/v1/invites/code/\(clean)/accept", body: [:])
        return (view.app.name, r.pending ?? false)
    }
    func requestConnection(to: String, appId: String) async throws -> String {
        struct R: Decodable { let status: String }
        let r: R = try await send("POST", "/v1/connections/requests", body: ["to": to, "appId": appId])
        return r.status
    }
}

/// A person's initial on a color of their own.
struct PersonAvatar: View {
    let id: String
    let name: String
    var size: CGFloat = 40
    var body: some View {
        let hue = Double(id.unicodeScalars.reduce(7) { ($0 * 31 + Int($1.value)) % 360 }) / 360
        Text(name.prefix(1).uppercased())
            .font(.hub(size: size * 0.38, weight: .bold)).foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Color(hue: hue, saturation: 0.55, brightness: 0.72), in: Circle())
            .accessibilityHidden(true)
    }
}

private func pill(_ label: String, strong: Bool, color: Color = .brand, _ act: @escaping () -> Void) -> some View {
    Button(action: act) {
        Text(label).font(.hub(size: 14, weight: .semibold)).foregroundStyle(strong ? Color.white : Color.primary)
            .padding(.horizontal, 14).frame(height: 34)
            .background(strong ? color : Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
    .buttonStyle(.plain)
}

// MARK: - The hub's People page

struct PeoplePage: View {
    @EnvironmentObject private var session: Session
    let apps: [AppSummary]
    let refresh: Int
    @State private var people: [Connection]?
    @State private var incoming: [ConnectionRequest] = []
    @State private var outgoing: [ConnectionRequest] = []
    @State private var error: String?
    @State private var removing: Connection?
    @State private var joins: [JoinRequest] = []
    @State private var code = ""
    @State private var codeResult: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            codeField
            if !joins.isEmpty {
                SettingsGroup("Asking to join") {
                    ForEach(Array(joins.enumerated()), id: \.element.id) { i, r in
                        if i > 0 { Divider() }
                        HStack(alignment: .top, spacing: 12) {
                            PersonAvatar(id: r.id, name: r.name)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(r.name).font(.hub(size: 16, weight: .semibold))
                                Text(r.space.map { "\($0) in \(r.app)" } ?? r.app).font(.hub(size: 13)).foregroundStyle(.secondary)
                                HStack(spacing: 8) {
                                    pill("Let in", strong: true) { letIn(r, approve: true) }
                                    pill("Decline", strong: false) { letIn(r, approve: false) }
                                }
                                .padding(.top, 8)
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.vertical, 12)
                    }
                }
            }
            if !incoming.isEmpty {
                SettingsGroup("Asking to connect") {
                    ForEach(Array(incoming.enumerated()), id: \.element.id) { i, r in
                        if i > 0 { Divider() }
                        HStack(alignment: .top, spacing: 12) {
                            PersonAvatar(id: r.id, name: r.name)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(r.name).font(.hub(size: 16, weight: .semibold))
                                Text(r.app.map { "From \($0)" } ?? "Wants to connect").font(.hub(size: 13)).foregroundStyle(.secondary)
                                HStack(spacing: 8) {
                                    pill("Connect", strong: true) { answer(r, accept: true) }
                                    pill("Decline", strong: false) { answer(r, accept: false) }
                                }
                                .padding(.top, 8)
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.vertical, 12)
                    }
                }
            }
            if let people {
                if people.isEmpty {
                    Quiet("No connections yet. Share an app, and the people who join show up here.")
                } else {
                    VStack(spacing: 0) {
                        ForEach(Array(people.enumerated()), id: \.element.id) { i, p in
                            if i > 0 { Divider() }
                            row(p)
                        }
                    }
                    .hubCard()
                }
                if !outgoing.isEmpty {
                    Quiet("Waiting on \(outgoing.map(\.name).joined(separator: ", ")).")
                }
            } else if error == nil {
                LogoDrawing(loops: true).frame(width: 64, height: 64).frame(maxWidth: .infinity).padding(.top, 60)
                    .accessibilityElement().accessibilityLabel("Loading your people")
            }
        }
        .task(id: refresh) { await load() }
        .alert("Remove \(removing?.name ?? "")?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), presenting: removing) { p in
            Button("Remove", role: .destructive) {
                withAnimation { people?.removeAll { $0.id == p.id } }
                Task { await run { try await session.api.removeConnection(p.id) } }
            }
        } message: { _ in Text("They stay in any apps you share.") }
    }

    private func row(_ p: Connection) -> some View {
        let shared = Set(p.apps.map(\.id))
        let canShare = apps.filter { $0.role != "member" && !shared.contains($0.id) }
        return HStack(spacing: 12) {
            PersonAvatar(id: p.id, name: p.name)
            VStack(alignment: .leading, spacing: 3) {
                Text(p.name).font(.hub(size: 16, weight: .semibold))
                Text(p.via.map { "Connected through \($0)" } ?? "Connected").font(.hub(size: 13)).foregroundStyle(.secondary)
                HStack(spacing: -5) {
                    ForEach(p.apps.prefix(6), id: \.id) { a in
                        if let app = apps.first(where: { $0.id == a.id }) { IconView(design: app.design, size: 22, depth: false) }
                    }
                }
                .padding(.top, 2)
            }
            Spacer(minLength: 0)
            Menu {
                if !canShare.isEmpty {
                    Section("Share an app") {
                        ForEach(canShare) { app in
                            Button(app.name) { Task { await run { try await session.api.addToApp(appId: app.id, accountId: p.id) } } }
                        }
                    }
                }
                Button("Remove", role: .destructive) { removing = p }
            } label: {
                GlyphView(name: "ellipsis", size: 19, color: .secondary).frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .padding(.trailing, -10)
            .accessibilityLabel("Options for \(p.name)")
        }
        .padding(.vertical, 12)
    }

    private var codeField: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                TextField("Have a code? ABCD-2345", text: $code)
                    .font(.hub(size: 16)).textInputAutocapitalization(.characters).autocorrectionDisabled()
                    .submitLabel(.join).onSubmit(joinCode)
                if !code.isEmpty { pill("Join", strong: true, joinCode) }
            }
            .padding(.horizontal, 16).frame(minHeight: 52)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
            if let codeResult { Text(codeResult).font(.hub(size: 13)).foregroundStyle(.secondary).padding(.horizontal, 4) }
        }
    }

    private func joinCode() {
        let typed = code
        Task {
            do {
                let r = try await session.api.joinWithCode(typed)
                code = ""
                codeResult = r.pending ? "You've asked to join \(r.app). It shows up in your library once someone lets you in." : "You joined \(r.app). It's in your library."
                NativeUI.notification("success", in: nil)
                error = nil
            } catch { self.error = error.localizedDescription }
        }
    }

    private func letIn(_ r: JoinRequest, approve: Bool) {
        withAnimation { joins.removeAll { $0.id == r.id } }
        Task { await run { try await session.api.answerJoinRequest(r, approve: approve) } }
    }

    private func answer(_ r: ConnectionRequest, accept: Bool) {
        withAnimation { incoming.removeAll { $0.id == r.id } }
        Task { await run { accept ? try await session.api.acceptConnection(from: r.id) : try await session.api.dropConnectionRequest(r.id) } }
    }

    private func load() async {
        do {
            async let list = session.api.connections()
            async let requests = session.api.connectionRequests()
            async let waiting = session.api.joinRequests()
            let (l, r, w) = try await (list, requests, waiting)
            people = l
            joins = w
            incoming = r.incoming
            outgoing = r.outgoing
            error = nil
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }

    private func run(_ work: () async throws -> Void) async {
        do { try await work(); error = nil } catch { self.error = error.localizedDescription }
        await load()
    }
}

// MARK: - Screens apps open

/// An app's own wording for a sheet (the app's color is used too).
struct SheetText { var title: String?; var message: String?
    init(_ payload: [String: Any]?) {
        title = (payload?["title"] as? String).map { String($0.prefix(80)) }
        message = (payload?["message"] as? String).map { String($0.prefix(300)) }
    }
}

enum PeopleRequest {
    case pick(title: String?, multiple: Bool, connections: Bool)
    case invite(SheetText)
    case connect(id: String, SheetText)
    /// The drop-in people screen (euclid.people.open).
    case manage(SheetText)

    /// What the app hears if the person closes the sheet without choosing.
    var cancelled: [String: Any] {
        switch self {
        case .pick: ["people": [Any]()]
        case .invite: ["added": 0]
        case .connect: ["status": "cancelled"]
        case .manage: ["changed": false]
        }
    }
    var text: SheetText? {
        switch self {
        case .invite(let t), .connect(_, let t), .manage(let t): t
        case .pick: nil
        }
    }
}

extension NativeUI {
    /// A short message at the bottom of the screen ("Connected with Sam"), over whatever is showing.
    static func notice(_ text: String) {
        guard let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first else { return }
        let label = PaddedLabel()
        label.text = text
        label.font = .systemFont(ofSize: 15, weight: .semibold)
        label.textColor = .systemBackground
        label.backgroundColor = .label
        label.layer.cornerRadius = 20
        label.clipsToBounds = true
        label.numberOfLines = 2
        label.textAlignment = .center
        label.alpha = 0
        label.translatesAutoresizingMaskIntoConstraints = false
        window.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: window.centerXAnchor),
            label.bottomAnchor.constraint(equalTo: window.safeAreaLayoutGuide.bottomAnchor, constant: -16),
            label.widthAnchor.constraint(lessThanOrEqualTo: window.widthAnchor, constant: -40),
        ])
        UIAccessibility.post(notification: .announcement, argument: text)
        UIView.animate(withDuration: 0.2) { label.alpha = 1 }
        UIView.animate(withDuration: 0.3, delay: 2.4, options: []) { label.alpha = 0 } completion: { _ in label.removeFromSuperview() }
    }
}

private final class PaddedLabel: UILabel {
    override func drawText(in rect: CGRect) { super.drawText(in: rect.insetBy(dx: 16, dy: 10)) }
    override var intrinsicContentSize: CGSize {
        let s = super.intrinsicContentSize
        return CGSize(width: s.width + 32, height: s.height + 20)
    }
}

/// Apps' own people screens: do it now, with a notice (euclid.people.request/accept/decline/disconnect).
enum PeopleActions {
    @MainActor
    static func run(_ kind: String, id: String, api: API, appId: String, appName: String) async throws -> [String: Any] {
        let name = ((try? await api.appPeople(appId: appId))?.people.first { $0.id == id }?.name) ?? "them"
        switch kind {
        case "request":
            let status = try await api.requestConnection(to: id, appId: appId)
            NativeUI.notice(status == "connected" ? "Connected with \(name)" : "Asked \(name) to connect")
            return ["status": status]
        case "accept":
            try await api.acceptConnection(from: id)
            NativeUI.notice("Connected with \(name)")
            return ["status": "connected"]
        case "decline":
            try await api.dropConnectionRequest(id)
            NativeUI.notice("Declined \(name)")
            return ["ok": true]
        default:
            try await api.disconnect(id, inApp: appId)
            NativeUI.notice("No longer connected with \(name) in \(appName)")
            return ["ok": true]
        }
    }
}

/// Holds the reply until the sheet goes away, however it goes away (a button, or a swipe down).
@MainActor
private final class PeopleSheetController: UIHostingController<AnyView> {
    var reply: [String: Any]
    private let done: ([String: Any]) -> Void
    private var replied = false
    init(reply: [String: Any], done: @escaping ([String: Any]) -> Void) {
        self.reply = reply
        self.done = done
        super.init(rootView: AnyView(EmptyView()))
    }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        guard !replied, presentingViewController == nil else { return }
        replied = true
        done(reply)
    }
}

enum PeopleSheets {
    /// Shows the sheet for an app's request over whatever is on screen; `done` gets the reply for the app.
    @MainActor
    static func present(_ request: PeopleRequest, api: API, appId: String, appName: String, space: SpaceRef?, accent: String?, done: @escaping ([String: Any]) -> Void) {
        guard let presenter = NativeUI.topViewController() else { return done(request.cancelled) }
        let controller = PeopleSheetController(reply: request.cancelled, done: done)
        let finish: ([String: Any]?) -> Void = { [weak controller] reply in
            if let reply { controller?.reply = reply }
            controller?.dismiss(animated: true)
        }
        let setReply: ([String: Any]) -> Void = { [weak controller] reply in controller?.reply = reply }
        controller.rootView = AnyView(
            PeopleSheetView(request: request, api: api, appId: appId, appName: appName, space: space, accent: accent.flatMap { Color(hex: $0) } ?? .brand, setReply: setReply, finish: finish)
                .environment(\.font, .hub(size: 16))
        )
        if let sheet = controller.sheetPresentationController {
            sheet.detents = { if case .connect = request { [.medium()] } else { [.medium(), .large()] } }()
            sheet.prefersGrabberVisible = true
            sheet.preferredCornerRadius = 26
        }
        presenter.present(controller, animated: true)
    }
}

private struct PeopleSheetView: View {
    let request: PeopleRequest
    let api: API
    let appId: String
    let appName: String
    let space: SpaceRef?
    /// The app's color, so the sheet feels like part of it.
    let accent: Color
    let setReply: ([String: Any]) -> Void
    let finish: ([String: Any]?) -> Void

    @State private var people: [AppPerson]?
    @State private var outside: [Connection] = []
    @State private var canInvite = false
    @State private var chosen: [String] = []
    @State private var added: Set<String> = []
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(title).font(.hub(size: 19, weight: .bold))
                Spacer()
                Button(doneLabel) { finishTapped() }.font(.hub(size: 16, weight: .semibold)).foregroundStyle(accent)
            }
            .padding(.horizontal, 20).padding(.top, 22).padding(.bottom, request.text?.message == nil ? 10 : 4)
            if let message = request.text?.message {
                Text(message).font(.hub(size: 14)).foregroundStyle(.secondary).padding(.horizontal, 20).padding(.bottom, 10)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                    content
                }
                .padding(.horizontal, 16).padding(.bottom, 30)
            }
        }
        .background(Color.library)
        .disabled(busy)
        .task { await load() }
    }

    private var title: String {
        if let custom = request.text?.title { return custom }
        return switch request {
        case .pick(let title, _, _): title ?? "Choose someone"
        case .invite: "Add people to \(space?.name ?? appName)"
        case .manage: "People in \(space?.name ?? appName)"
        case .connect(let id, _): person(id).map { $0.connection == "connected" ? "You're connected with \($0.name)" : "Connect with \($0.name)?" } ?? "Connect"
        }
    }
    private var doneLabel: String {
        if case .pick(_, true, _) = request, !chosen.isEmpty { return "Choose \(chosen.count)" }
        if case .invite = request { return "Done" }
        if case .manage = request { return "Done" }
        return "Cancel"
    }
    private func person(_ id: String) -> AppPerson? { people?.first { $0.id == id } }

    @ViewBuilder private var content: some View {
        switch request {
        case .pick(_, let multiple, let connections): pickList(multiple: multiple, connections: connections)
        case .invite: inviteList
        case .connect(let id, _): connectView(id)
        case .manage: manageList
        }
    }

    // Pick: people in the app, then (if asked for and allowed) your connections, who join when picked.
    @ViewBuilder private func pickList(multiple: Bool, connections: Bool) -> some View {
        if let people {
            let others = people.filter { !$0.isYou }
            SettingsGroup("In \(appName)") {
                if others.isEmpty { Text("Nobody else yet.").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 50, alignment: .leading) }
                ForEach(Array(others.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Divider() }
                    pickRow(id: p.id, name: p.name, note: nil, multiple: multiple)
                }
            }
            if connections && canInvite && !outside.isEmpty {
                SettingsGroup("Your connections") {
                    ForEach(Array(outside.enumerated()), id: \.element.id) { i, c in
                        if i > 0 { Divider() }
                        pickRow(id: c.id, name: c.name, note: "Joins \(appName) when picked", multiple: multiple)
                    }
                }
            }
        } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
    }

    private func pickRow(id: String, name: String, note: String?, multiple: Bool) -> some View {
        let on = chosen.contains(id)
        return Button {
            if multiple {
                NativeUI.selection(in: nil)
                if on { chosen.removeAll { $0 == id } } else { chosen.append(id) }
            } else {
                Task { await pick([id]) }
            }
        } label: {
            HStack(spacing: 12) {
                PersonAvatar(id: id, name: name, size: 36)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary)
                    if let note { Text(note).font(.hub(size: 13)).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 0)
                if multiple {
                    Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.system(size: 22)).foregroundStyle(on ? accent : Color.primary.opacity(0.25))
                }
            }
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    // Invite: connections not in the app, one tap each; anyone else gets a link through the share sheet.
    @ViewBuilder private var inviteList: some View {
        if people == nil {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
        } else if !canInvite {
            Quiet("Only the people who make \(appName) can add people. Ask them.")
        } else {
            if !outside.isEmpty {
                SettingsGroup("Your connections") {
                    ForEach(Array(outside.enumerated()), id: \.element.id) { i, c in
                        if i > 0 { Divider() }
                        HStack(spacing: 12) {
                            PersonAvatar(id: c.id, name: c.name, size: 36)
                            Text(c.name).font(.hub(size: 16, weight: .semibold))
                            Spacer(minLength: 0)
                            if added.contains(c.id) {
                                Text("Added").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
                            } else {
                                pill("Add", strong: true, color: accent) { Task { await add(c) } }
                            }
                        }
                        .padding(.vertical, 10)
                    }
                }
            }
            Button { Task { await shareLink() } } label: {
                HStack(spacing: 10) {
                    GlyphView(name: "link", size: 18, color: .primary)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Send an invite link").font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary)
                        Text("For anyone else. Works for 7 days; they join as a member.").font(.hub(size: 13)).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                }
                .padding(16)
                .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
            }
            .buttonStyle(.plain)
            if let space {
                Button { Task { await shareLink(ownSpace: true) } } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Share \(appName) itself").font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary)
                        Text("They get their own space to use with their people, and won't see \(space.name).").font(.hub(size: 13)).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(16)
                    .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
                }
                .buttonStyle(.plain)
            }
        }
    }

    // The drop-in people screen: requests, everyone with Connect, Add people.
    @ViewBuilder private var manageList: some View {
        if let people {
            let others = people.filter { !$0.isYou }
            let incoming = others.filter { $0.connection == "incoming" }
            if !incoming.isEmpty {
                SettingsGroup("Asking to connect") {
                    ForEach(Array(incoming.enumerated()), id: \.element.id) { i, p in
                        if i > 0 { Divider() }
                        HStack(spacing: 12) {
                            PersonAvatar(id: p.id, name: p.name, size: 36)
                            Text(p.name).font(.hub(size: 16, weight: .semibold))
                            Spacer(minLength: 0)
                            pill("Connect", strong: true, color: accent) { Task { await manage("accept", p) } }
                            pill("Decline", strong: false, color: accent) { Task { await manage("decline", p) } }
                        }
                        .padding(.vertical, 10)
                    }
                }
            }
            SettingsGroup("In \(space?.name ?? appName)") {
                let rest = others.filter { $0.connection != "incoming" }
                if rest.isEmpty { Text("Nobody else yet.").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 50, alignment: .leading) }
                ForEach(Array(rest.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Divider() }
                    HStack(spacing: 12) {
                        PersonAvatar(id: p.id, name: p.name, size: 36)
                        Text(p.name).font(.hub(size: 16, weight: .semibold))
                        Spacer(minLength: 0)
                        switch p.connection {
                        case "connected": Text("Connected").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
                        case "requested": Text("Asked").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
                        default: pill("Connect", strong: true, color: accent) { Task { await manage("request", p) } }
                        }
                    }
                    .padding(.vertical, 10)
                }
            }
            if canInvite {
                Button { Task { await shareLink() } } label: {
                    Label("Add people", systemImage: "person.badge.plus").font(.hub(size: 17, weight: .semibold)).foregroundStyle(.white)
                        .frame(maxWidth: .infinity).frame(height: 50)
                        .background(accent, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .buttonStyle(.plain)
            }
        } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
    }

    private func manage(_ kind: String, _ p: AppPerson) async {
        do {
            _ = try await PeopleActions.run(kind, id: p.id, api: api, appId: appId, appName: appName)
            setReply(["changed": true])
            await load()
        } catch { self.error = error.localizedDescription }
    }

    // Connect: confirm, then ask.
    @ViewBuilder private func connectView(_ id: String) -> some View {
        if let p = person(id) {
            VStack(spacing: 14) {
                PersonAvatar(id: p.id, name: p.name, size: 64)
                Text(p.connection == "connected" ? "You already see each other in People."
                     : p.connection == "incoming" ? "\(p.name) asked to connect with you. Connecting shows you to each other in People, so you can share apps directly."
                     : "\(p.name) gets a request. Once they accept, you'll see each other in People and can share apps directly.")
                    .font(.hub(size: 15)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                if p.connection != "connected" {
                    Button { Task { await connect(p) } } label: {
                        Text(p.connection == "incoming" ? "Connect" : p.connection == "requested" ? "Ask again" : "Send request")
                            .font(.hub(size: 17, weight: .semibold)).foregroundStyle(.white)
                            .frame(maxWidth: .infinity).frame(height: 50)
                            .background(accent, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(maxWidth: .infinity).padding(.top, 8)
        } else if people != nil {
            Quiet("They're not in \(appName).")
        } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
    }

    // MARK: Actions

    private func finishTapped() {
        if case .pick(_, true, _) = request, !chosen.isEmpty { Task { await pick(chosen) } } else { finish(nil) }
    }

    private func load() async {
        do {
            let r = try await api.appPeople(appId: appId, spaceId: space?.id)
            if case .connect = request {} else if case .manage = request {} else {
                let inApp = Set(r.people.map(\.id))
                outside = ((try? await api.connections()) ?? []).filter { !inApp.contains($0.id) }
            }
            canInvite = r.canInvite
            people = r.people
        } catch { self.error = error.localizedDescription }
    }

    private func pick(_ ids: [String]) async {
        busy = true
        defer { busy = false }
        do {
            var picked: [[String: String]] = []
            for id in ids {
                if let p = person(id) { picked.append(["id": p.id, "name": p.name]) }
                else if let c = outside.first(where: { $0.id == id }) {
                    try await api.addToApp(appId: appId, accountId: c.id, spaceId: space?.id)
                    picked.append(["id": c.id, "name": c.name])
                }
            }
            NativeUI.notification("success", in: nil)
            finish(["people": picked])
        } catch { self.error = error.localizedDescription }
    }

    private func add(_ c: Connection) async {
        do {
            try await api.addToApp(appId: appId, accountId: c.id, spaceId: space?.id)
            withAnimation { _ = added.insert(c.id) }
            NativeUI.notification("success", in: nil)
            setReply(["added": added.count])
        } catch { self.error = error.localizedDescription }
    }

    private func shareLink(ownSpace: Bool = false) async {
        do {
            let url = try await api.createInvite(appId: appId, spaceId: space?.id, ownSpace: ownSpace)
            NativeUI.share(text: ownSpace ? "Try \(appName)" : "Join me in \(space?.name ?? appName)", url: url) { _ in }
        } catch { self.error = error.localizedDescription }
    }

    private func connect(_ p: AppPerson) async {
        busy = true
        defer { busy = false }
        do {
            let status = try await api.requestConnection(to: p.id, appId: appId)
            NativeUI.notification("success", in: nil)
            finish(["status": status])
        } catch { self.error = error.localizedDescription }
    }
}
