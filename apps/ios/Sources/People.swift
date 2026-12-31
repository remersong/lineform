import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit

// People (ADR-034, wording ADR-038): sharing with people in apps, and the people screens apps open over the bridge
// (`people.pick`, `people.invite`, `people.connect`). The People page is in Friends.swift. Apps never see friends: they get only what the person chose here.

struct Connection: Decodable, Identifiable {
    struct SharedApp: Decodable { let id: String; let name: String }
    let id: String
    let name: String
    let since: String
    let via: String?
    let apps: [SharedApp]
}

struct ConnectionRequest: Decodable, Identifiable {
    let personId: String
    let name: String
    let appId: String?
    let app: String?
    let at: String
    /// Someone can ask in several apps.
    var id: String { personId + (appId ?? "") }
    enum CodingKeys: String, CodingKey { case personId = "id", name, appId, app, at }
}

/** Someone asking to join an app (or group) you can let people into. */
struct JoinRequest: Decodable, Identifiable { let id: String; let appId: String; let app: String; let space: String?; let name: String; let at: String }

/// Someone in an app, with how you stand with them: "you", "connected", "requested", "incoming" or "none".
struct AppPerson: Decodable, Identifiable { let id: String; let name: String; let role: String; let isYou: Bool; let connection: String
    /// Someone suggested: how many people in the app you have in common.
    let mutual: Int?
    /// One of your Lineform friends.
    let friend: Bool?
    let picture: String?
    /// They don't share their name with this app: don't pass it on.
    let nameHidden: Bool?
}

/// Who's in an app. `connections`: whether connecting means something there ("connections" apps). `connectUs`: whether sharing
/// it connects the two people, unless one of them turns that off.
struct AppPeople: Decodable {
    let people: [AppPerson]
    let canInvite: Bool
    let connections: Bool?
    let connectUs: Bool?
}

/// What an invite link is for, before using it.
struct InviteView: Decodable {
    struct App: Decodable { let id: String; let name: String }
    let app: App
    let invitedBy: String
    let usable: Bool
    let alreadyIn: String?
    let connectUs: Bool?
    let ageRating: Int?
    let contains: [String]?
    let blocked: String?
    let privacy: AppPrivacy?
}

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
    func acceptConnection(from: String, inApp appId: String?) async throws {
        let _: AnyCodable = try await send("POST", "/v1/connections/requests/\(from)/accept" + (appId.map { "?app=\($0)" } ?? ""), body: [:])
    }
    func dropConnectionRequest(_ other: String, inApp appId: String?) async throws {
        try await sendNoContent("DELETE", "/v1/connections/requests/\(other)" + (appId.map { "?app=\($0)" } ?? ""))
    }
    /// Stop being connected in one app; the Lineform connection stays.
    func disconnect(_ id: String, inApp appId: String) async throws { try await sendNoContent("DELETE", "/v1/connections/\(id)/apps/\(appId)") }
    /// Invites someone you know to an app, as a member; they're in once they accept. In "groups" apps, `spaceId` shares that group (and the app, if
    /// they aren't in it). In "connections" apps, `connectUs` also asks them to share.
    func addToApp(appId: String, accountId: String, spaceId: String? = nil, connectUs: Bool = true) async throws {
        var body: [String: Any] = ["accountId": accountId, "role": "member", "connectUs": connectUs]
        if let spaceId { body["spaceId"] = spaceId }
        let _: AnyCodable = try await send("POST", "/v1/apps/\(appId)/members", body: body)
    }
    func appPeople(appId: String, spaceId: String? = nil) async throws -> AppPeople {
        try await send("GET", "/v1/apps/\(appId)/people" + (spaceId.map { "?space=\($0)" } ?? ""))
    }
    func invite(token: String) async throws -> InviteView { try await send("GET", "/v1/invites/\(token)") }
    /// An invite link into a group ("groups" apps), or with `ownSpace` the app with a group of their own.
    func createInvite(appId: String, spaceId: String?, ownSpace: Bool, connectUs: Bool) async throws -> URL {
        struct Created: Decodable { let url: String }
        var body: [String: Any] = ["role": "member", "connectUs": connectUs]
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
    /// Joins with a typed code. → the app's name, and whether it only asked to join (the invite needs approval); nil if they said no.
    func joinWithCode(_ code: String) async throws -> (app: String, pending: Bool)? {
        struct Accepted: Decodable { let pending: Bool? }
        let clean = code.uppercased().filter { $0.isLetter || $0.isNumber }
        let view: InviteView = try await send("GET", "/v1/invites/code/\(clean)")
        if view.usable, view.blocked == nil, view.alreadyIn == nil { guard await Ask.join(view) else { return nil } }
        let r: Accepted = try await send("POST", "/v1/invites/code/\(clean)/accept", body: [:])
        return (view.app.name, r.pending ?? false)
    }
    func requestConnection(to: String, appId: String) async throws -> String {
        struct R: Decodable { let status: String }
        let r: R = try await send("POST", "/v1/connections/requests", body: ["to": to, "appId": appId])
        return r.status
    }
}

enum QRCode {
    /// Black on white, one pixel per square: scale it up without smoothing.
    static func image(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let out = filter.outputImage, let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}

/// Someone's picture, or their initial on a color of their own.
struct PersonAvatar: View {
    let id: String
    let name: String
    var picture: String?
    var size: CGFloat = 40
    var body: some View {
        Group {
            if let picture, let url = URL(string: picture) {
                AsyncImage(url: url) { image in image.resizable().scaledToFill() } placeholder: { initial }
            } else { initial }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }
    private var initial: some View {
        let hue = Double(id.unicodeScalars.reduce(7) { ($0 * 31 + Int($1.value)) % 360 }) / 360
        return Text(name.prefix(1).uppercased())
            .font(.hub(size: size * 0.38, weight: .bold)).foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Color(hue: hue, saturation: 0.55, brightness: 0.72))
    }
}

func pill(_ label: String, strong: Bool, color: Color = .brand, _ act: @escaping () -> Void) -> some View {
    Button(action: act) {
        Text(label).font(.hub(size: 14, weight: .semibold)).foregroundStyle(strong ? Color.white : Color.primary)
            .padding(.horizontal, 14).frame(height: 34)
            .background(strong ? color : Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
    .buttonStyle(.plain)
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
    /// The drop-in people screen (lineform.people.open).
    case manage(SheetText)
    /// Report or block someone, and optionally about an item of theirs (lineform.people.report).
    case report(id: String, item: ReportedItem?)
    /// The app's server connected the person with these people.
    case introduced([Introduction])

    /// What the app hears if the person closes the sheet without choosing.
    var cancelled: [String: Any] {
        switch self {
        case .pick: ["people": [Any]()]
        case .invite: ["added": 0]
        case .connect: ["status": "cancelled"]
        case .manage: ["changed": false]
        case .report: ["reported": false, "blocked": false]
        case .introduced: [:]
        }
    }
    var text: SheetText? {
        switch self {
        case .invite(let t), .connect(_, let t), .manage(let t): t
        case .pick, .report, .introduced: nil
        }
    }
}

extension NativeUI {
    /// "Share with each other", for whoever opens an invite link. → whether to share, or nil if they closed it.
    @MainActor
    static func askToConnect(with name: String, app: String, alreadyIn: Bool) async -> Bool? {
        return await withCheckedContinuation { reply in
            let alert = UIAlertController(
                title: alreadyIn ? "Share with \(name)?" : "\(name) invited you to \(app)",
                message: "If you share, you'll see each other's things in \(app).", preferredStyle: .alert)
            let yes = UIAlertAction(title: alreadyIn ? "Share" : "Join and share with \(name)", style: .default) { _ in reply.resume(returning: true) }
            alert.addAction(yes)
            alert.addAction(UIAlertAction(title: alreadyIn ? "Just open \(app)" : "Join without sharing", style: .default) { _ in reply.resume(returning: false) })
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in reply.resume(returning: nil) })
            alert.preferredAction = yes
            present(alert) { shown in if !shown { reply.resume(returning: nil) } }
        }
    }

    /// A short message at the bottom of the screen ("Sharing with Sam in Picks"), over whatever is showing.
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

/// Apps' own people screens: do it now, with a notice (lineform.people.request/accept/decline/disconnect).
enum PeopleActions {
    @MainActor
    static func run(_ kind: String, id: String, api: API, appId: String, appName: String) async throws -> [String: Any] {
        let name = ((try? await api.appPeople(appId: appId))?.people.first { $0.id == id }?.name) ?? "them"
        switch kind {
        case "request":
            let status = try await api.requestConnection(to: id, appId: appId)
            NativeUI.notice(status == "connected" ? "Sharing with \(name) in \(appName)" : "Asked \(name) to share")
            return ["status": status]
        case "accept":
            try await api.acceptConnection(from: id, inApp: appId)
            NativeUI.notice("Sharing with \(name) in \(appName)")
            return ["status": "connected"]
        case "decline":
            try await api.dropConnectionRequest(id, inApp: appId)
            NativeUI.notice("Declined \(name)")
            return ["ok": true]
        default:
            try await api.disconnect(id, inApp: appId)
            NativeUI.notice("Stopped sharing with \(name) in \(appName)")
            return ["ok": true]
        }
    }
}

/// Holds the reply until the sheet goes away, however it goes away (a button, or a swipe down).
@MainActor
final class PeopleSheetController: UIHostingController<AnyView> {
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
            PeopleSheetView(request: request, api: api, appId: appId, appName: appName, space: space, accent: accent.flatMap { Color(hex: $0) } ?? .brand, accentHex: accent, setReply: setReply, finish: finish)
                .environment(\.font, .hub(size: 16))
        )
        if let sheet = controller.sheetPresentationController {
            sheet.detents = switch request {
            case .connect, .introduced: [.medium()]
            case .report: [.large()]
            default: [.medium(), .large()]
            }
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
    let accentHex: String?
    let setReply: ([String: Any]) -> Void
    let finish: ([String: Any]?) -> Void

    @State private var people: [AppPerson]?
    @State private var outside: [Connection] = []
    @State private var canInvite = false
    /// Whether connecting means something in this app, and so whether sharing it can connect people.
    @State private var connecting = true
    @State private var connectOnShare = false
    @State private var connectUs = true
    @State private var qrLink: URL?
    /// The ready-made people screen, after "Add people".
    @State private var adding = false
    @State private var chosen: [String] = []
    @State private var added: Set<String> = []
    /// Friends with an unanswered invitation from you here.
    @State private var invited: Set<String> = []
    /// Who "Stop sharing" is asking about.
    @State private var stopping: AppPerson?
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
        .alert("Stop sharing with \(stopping?.name ?? "them")?", isPresented: Binding(get: { stopping != nil }, set: { if !$0 { stopping = nil } }), presenting: stopping) { p in
            Button("Stop sharing", role: .destructive) { Task { await manage("disconnect", p) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("You won't see each other's things in \(appName) any more. Anything you've sent each other stays.") }
        .task { await load() }
    }

    private var title: String {
        if let custom = request.text?.title { return custom }
        return switch request {
        case .pick(let title, _, _): title ?? "Choose someone"
        case .invite: "Add people to \(space?.name ?? appName)"
        case .manage: "People in \(space?.name ?? appName)"
        case .report(let id, _): "Report or block \(person(id)?.name ?? "them")"
        case .introduced(let list): list.count == 1 ? "\(appName) introduced you to \(list[0].name)" : "\(appName) introduced you to \(list.count) people"
        case .connect(let id, _): person(id).map { $0.connection == "connected" ? "You're sharing with \($0.name)" : "Share with \($0.name)?" } ?? "Share"
        }
    }
    private var doneLabel: String {
        if case .pick(_, true, _) = request, !chosen.isEmpty { return "Choose \(chosen.count)" }
        if case .invite = request { return "Done" }
        switch request {
        case .manage, .report, .introduced: return "Done"
        default: break
        }
        return "Cancel"
    }
    private func person(_ id: String) -> AppPerson? { people?.first { $0.id == id } }

    @ViewBuilder private var content: some View {
        switch request {
        case .pick(_, let multiple, let connections): pickList(multiple: multiple, connections: connections)
        case .invite: inviteList
        case .connect(let id, _): connectView(id)
        case .manage: manageList
        case .report(let id, let item):
            if people != nil {
                ReportForm(api: api, appId: appId, appName: appName, space: space, personId: id, name: person(id)?.name ?? "them", item: item, accent: accent, setReply: setReply)
            } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
        case .introduced(let list): IntroducedList(api: api, appName: appName, sharing: connectOnShare, accent: accent, finish: { finish(nil) }, people: list)
        }
    }

    /// Report or block, on every person in the people screen.
    private func more(_ p: AppPerson) -> some View {
        Button {
            PeopleSheets.present(.report(id: p.id, item: nil), api: api, appId: appId, appName: appName, space: space, accent: accentHex) { r in
                if r["blocked"] as? Bool == true { setReply(["changed": true]) }
                Task { await load() }
            }
        } label: { GlyphView(name: "ellipsis", size: 18, color: .secondary).frame(width: 34, height: 40).contentShape(Rectangle()) }
        .buttonStyle(.plain)
        .accessibilityLabel("Report or block \(p.name)")
    }

    // Pick: people in the app, then (if asked for and allowed) friends to invite.
    @ViewBuilder private func pickList(multiple: Bool, connections: Bool) -> some View {
        if let people {
            // "connections" apps: only people they share with can be picked, since only they can be sent things.
            let others = people.filter { connectOnShare ? $0.connection == "connected" : !$0.isYou }
            SettingsGroup("In \(appName)") {
                if others.isEmpty { Text(connectOnShare ? "Nobody yet. Share with people in \(appName) first." : "Nobody else yet.").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 50, alignment: .leading) }
                ForEach(Array(others.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Divider() }
                    pickRow(id: p.id, name: p.name, note: nil, multiple: multiple)
                }
            }
            if connections && canInvite && !connectOnShare && !outside.isEmpty {
                SettingsGroup("Friends not in \(appName)") {
                    ForEach(Array(outside.enumerated()), id: \.element.id) { i, c in
                        if i > 0 { Divider() }
                        inviteRow(c)
                    }
                }
            }
        } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
    }

    /// A friend who isn't in the app: they can be picked, or see it, once they've accepted.
    private func inviteRow(_ c: Connection) -> some View {
        HStack(spacing: 12) {
            PersonAvatar(id: c.id, name: c.name, size: 36)
            Text(c.name).font(.hub(size: 16, weight: .semibold))
            Spacer(minLength: 0)
            if added.contains(c.id) || invited.contains(c.id) {
                Text("Invited").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
            } else {
                pill("Invite", strong: true, color: accent) { Task { await add(c) } }
            }
        }
        .padding(.vertical, 10)
    }

    private func pickRow(id: String, name: String, note: String?, multiple: Bool) -> some View {
        let on = chosen.contains(id)
        return Button {
            if multiple {
                NativeUI.selection(in: nil)
                if on { chosen.removeAll { $0 == id } } else { chosen.append(id) }
            } else {
                pick([id])
            }
        } label: {
            HStack(spacing: 12) {
                PersonAvatar(id: id, name: name, picture: person(id)?.picture, size: 36)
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
            if connectOnShare {
                Toggle(isOn: $connectUs) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Share with each other").font(.hub(size: 16, weight: .semibold))
                        Text(connectUs ? "You'll see each other's things in \(appName), unless they turn this off." : "They get \(appName), but you won't see each other's things.")
                            .font(.hub(size: 13)).foregroundStyle(.secondary)
                    }
                }
                .tint(accent)
                .padding(16)
                .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
                .onChange(of: connectUs) { qrLink = nil } // the code on screen was made with the other choice
            }
            if !outside.isEmpty {
                SettingsGroup("Friends not in \(appName)") {
                    ForEach(Array(outside.enumerated()), id: \.element.id) { i, c in
                        if i > 0 { Divider() }
                        inviteRow(c)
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
            qrCard
            if let space {
                Button { Task { await shareLink(ownSpace: true) } } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Share \(appName) itself").font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary)
                        Text("They get their own group to use with their people, and won't see \(space.name).").font(.hub(size: 13)).foregroundStyle(.secondary)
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

    /// The same link as a code, for someone in the room.
    @ViewBuilder private var qrCard: some View {
        VStack(spacing: 12) {
            if let qrLink, let image = QRCode.image(qrLink.absoluteString) {
                Image(uiImage: image).interpolation(.none).resizable().scaledToFit().frame(width: 190, height: 190)
                    .padding(12).background(Color.white, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .accessibilityLabel("QR code for an invite link")
                Text(connectOnShare && connectUs ? "They scan this with their camera. If they already have \(appName), you just start sharing." : "They scan this with their camera.")
                    .font(.hub(size: 13)).foregroundStyle(.secondary).multilineTextAlignment(.center)
            } else {
                Button { Task { await showQR() } } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "qrcode").font(.system(size: 18)).foregroundStyle(Color.primary)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Show a QR code").font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary)
                            Text("For someone who's with you now.").font(.hub(size: 13)).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(16)
        .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
    }

    // The drop-in people screen: requests, your friends, who you share with, everyone else, Add people.
    @ViewBuilder private var manageList: some View {
        if let people {
            let others = people.filter { !$0.isYou }
            let incoming = connecting ? others.filter { $0.connection == "incoming" } : []
            if !incoming.isEmpty {
                SettingsGroup("Asking to share with you") {
                    ForEach(Array(incoming.enumerated()), id: \.element.id) { i, p in
                        if i > 0 { Divider() }
                        HStack(spacing: 12) {
                            PersonAvatar(id: p.id, name: p.name, picture: p.picture, size: 36)
                            Text(p.name).font(.hub(size: 16, weight: .semibold))
                            Spacer(minLength: 0)
                            pill("Share", strong: true, color: accent) { Task { await manage("accept", p) } }
                            pill("Decline", strong: false, color: accent) { Task { await manage("decline", p) } }
                            more(p)
                        }
                        .padding(.vertical, 10)
                    }
                }
            }
            // Friends come first, so sharing with several is one tap each; they stay there once asked.
            let friends = connecting ? others.filter { $0.friend == true && ($0.connection == "none" || $0.connection == "requested") } : []
            let sharing = connecting ? others.filter { $0.connection == "connected" } : []
            let rest = !connecting ? others : others.filter { $0.friend != true && $0.mutual == nil && ($0.connection == "none" || $0.connection == "requested") }
            if !friends.isEmpty { personGroup("Your friends", friends) }
            if !sharing.isEmpty { personGroup("Sharing with", sharing) }
            if !rest.isEmpty { personGroup("In \(space?.name ?? appName)", rest) }
            if others.isEmpty {
                SettingsGroup("In \(space?.name ?? appName)") {
                    Text("Nobody else yet.").foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 50, alignment: .leading)
                }
            }
            let suggested = connecting ? others.filter { $0.mutual != nil && $0.friend != true } : []
            if !suggested.isEmpty {
                SettingsGroup("You may know") {
                    ForEach(Array(suggested.enumerated()), id: \.element.id) { i, p in
                        if i > 0 { Divider() }
                        HStack(spacing: 12) {
                            PersonAvatar(id: p.id, name: p.name, picture: p.picture, size: 36)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(p.name).font(.hub(size: 16, weight: .semibold))
                                Text("\(p.mutual ?? 0) \(p.mutual == 1 ? "person" : "people") in common").font(.hub(size: 13)).foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 0)
                            pill("Share", strong: true, color: accent) { Task { await manage("request", p) } }
                            more(p)
                        }
                        .padding(.vertical, 10)
                    }
                }
            }
            if canInvite && adding {
                inviteList
            } else if canInvite {
                Button { withAnimation { adding = true } } label: {
                    Label("Add people", systemImage: "person.badge.plus").font(.hub(size: 17, weight: .semibold)).foregroundStyle(.white)
                        .frame(maxWidth: .infinity).frame(height: 50)
                        .background(accent, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .buttonStyle(.plain)
            }
        } else { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
    }

    private func personGroup(_ title: String, _ list: [AppPerson]) -> some View {
        SettingsGroup(title) {
            ForEach(Array(list.enumerated()), id: \.element.id) { i, p in
                if i > 0 { Divider() }
                HStack(spacing: 12) {
                    Button { ProfilePage.open(p.id) } label: {
                        HStack(spacing: 12) {
                            PersonAvatar(id: p.id, name: p.name, picture: p.picture, size: 36)
                            Text(p.name).font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Opens their profile")
                    Spacer(minLength: 0)
                    switch connecting ? p.connection : "" {
                    case "": EmptyView()
                    case "connected":
                        pill("Sharing", strong: false) { stopping = p }
                            .accessibilityLabel("Sharing with \(p.name)").accessibilityHint("Lets you stop sharing")
                    case "requested": Text("Asked").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
                    default: pill("Share", strong: true, color: accent) { Task { await manage("request", p) } }
                            .accessibilityLabel("Share with \(p.name)")
                    }
                    more(p)
                }
                .padding(.vertical, 10)
            }
        }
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
                PersonAvatar(id: p.id, name: p.name, picture: p.picture, size: 64)
                Text(p.connection == "connected" ? "You already see each other's things in \(appName)."
                     : p.connection == "incoming" ? "\(p.name) asked to share with you. If you say yes, you'll see each other's things in \(appName)."
                     : "\(p.name) gets a request. Once they accept, you'll see each other's things in \(appName).")
                    .font(.hub(size: 15)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                if p.connection != "connected" {
                    Button { Task { await connect(p) } } label: {
                        Text(p.connection == "incoming" ? "Share" : p.connection == "requested" ? "Ask again" : "Send request")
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
        if case .pick(_, true, _) = request, !chosen.isEmpty { pick(chosen) } else { finish(nil) }
    }

    private func load() async {
        do {
            let r = try await api.appPeople(appId: appId, spaceId: space?.id)
            switch request {
            case .connect, .report, .introduced: break
            default:
                let inApp = Set(r.people.map(\.id))
                outside = ((try? await api.connections()) ?? []).filter { !inApp.contains($0.id) }
                let sent = ((try? await api.invitations())?.outgoing ?? []).filter { $0.app.id == appId && $0.space == space?.name }
                invited = Set(sent.map(\.to.id))
            }
            canInvite = r.canInvite
            connecting = r.connections ?? true
            connectOnShare = r.connectUs ?? false
            people = r.people
        } catch { self.error = error.localizedDescription }
    }

    private func pick(_ ids: [String]) {
        NativeUI.notification("success", in: nil)
        finish(["people": ids.compactMap(person).map { ["id": $0.id, "name": $0.nameHidden == true ? "Someone" : $0.name] }])
    }

    private func add(_ c: Connection) async {
        do {
            try await api.addToApp(appId: appId, accountId: c.id, spaceId: space?.id, connectUs: connectUs)
            withAnimation { _ = added.insert(c.id) }
            NativeUI.notification("success", in: nil)
            if case .pick = request {} else { setReply(["added": added.count]) }
        } catch { self.error = error.localizedDescription }
    }

    private func shareLink(ownSpace: Bool = false) async {
        do {
            let url = try await api.createInvite(appId: appId, spaceId: space?.id, ownSpace: ownSpace, connectUs: connectUs)
            NativeUI.share(text: ownSpace ? "Try \(appName)" : "Join me in \(space?.name ?? appName)", url: url) { _ in }
        } catch { self.error = error.localizedDescription }
    }

    private func showQR() async {
        do {
            let url = try await api.createInvite(appId: appId, spaceId: space?.id, ownSpace: false, connectUs: connectUs)
            withAnimation { qrLink = url }
            // Half height would cut the code off.
            if let sheet = NativeUI.topViewController()?.sheetPresentationController { sheet.animateChanges { sheet.selectedDetentIdentifier = .large } }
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
