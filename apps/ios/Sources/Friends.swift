import SwiftUI

// Friends and profiles (ADR-036): the hub's People page, someone's profile, adding a friend with a link or QR code, and
// your own profile's settings (on the Account page).

struct Person: Decodable, Identifiable, Hashable { let id: String; let name: String; let picture: String? }

/// An app as a profile shows it: enough to draw its icon.
struct ProfileApp: Decodable, Identifiable {
    let id: String
    let name: String
    let iconDesign: IconDesign?
    let ownerName: String?
    /// On someone's profile: "have", "ask", "asked" or "closed" (they can't share it).
    let get: String?
    /// On your own list: whether its owner allows it on profiles, and whether you show it.
    var allowed: Bool?
    var shown: Bool?
    var design: IconDesign { iconDesign ?? IconDesign.fallback(appId: id, name: name) }

    private enum CodingKeys: String, CodingKey { case id, name, iconDesign, ownerName, get, allowed, shown }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        iconDesign = try? c.decodeIfPresent(IconDesign.self, forKey: .iconDesign)
        ownerName = try c.decodeIfPresent(String.self, forKey: .ownerName)
        get = try c.decodeIfPresent(String.self, forKey: .get)
        allowed = try c.decodeIfPresent(Bool.self, forKey: .allowed)
        shown = try c.decodeIfPresent(Bool.self, forKey: .shown)
    }
}

struct Friend: Decodable, Identifiable { let id: String; let name: String; let picture: String?; let isNew: Bool; let apps: [ProfileApp] }
/// A friend asking for an app on your profile.
struct AppAsk: Decodable, Identifiable {
    struct App: Decodable { let id: String; let name: String }
    let askId: String; let personId: String; let name: String; let picture: String?; let app: App
    var id: String { askId }
    enum CodingKeys: String, CodingKey { case askId, personId = "id", name, picture, app }
}
struct Suggestion: Decodable, Identifiable { let id: String; let name: String; let picture: String?; let via: String? }
struct Friends: Decodable {
    var friends: [Friend]; var incoming: [Person]; var outgoing: [Person]; var asks: [AppAsk]; var suggestions: [Suggestion]
    var waiting: Int { incoming.count + asks.count + friends.filter(\.isNew).count }
}

/// Someone inviting you to an app (ADR-037), or if you have it, to share in it. `connectUs`: accepting can also start sharing.
struct AppInvitation: Decodable, Identifiable {
    let id: String; let app: ProfileApp; let space: String?; let role: String; let from: Person; let alreadyIn: Bool; let connectUs: Bool; let ageRating: Int?; let privacy: AppPrivacy?
}
struct SentInvitation: Decodable, Identifiable { let id: String; let app: ProfileApp; let space: String?; let to: Person }
struct Invitations: Decodable { let incoming: [AppInvitation]; let outgoing: [SentInvitation] }

/// `friend`: "you", "friends", "requested", "incoming" or "none". `about` and `apps` are nil unless you're friends.
struct Profile: Decodable, Identifiable { let id: String; let name: String; let picture: String?; let friend: String; let canAsk: Bool; let about: String?; let apps: [ProfileApp]? }
struct FriendLinkOwner: Decodable { let id: String; let name: String; let picture: String?; let friend: String }

extension API {
    func invitations() async throws -> Invitations { try await send("GET", "/v1/invitations") }
    func answer(_ i: AppInvitation, accept: Bool, connectUs: Bool) async throws { let _: AnyCodable = try await send("POST", "/v1/invitations/\(i.id)", body: ["accept": accept, "connectUs": connectUs]) }
    func cancelInvitation(_ id: String) async throws { try await sendNoContent("DELETE", "/v1/invitations/\(id)") }
    /// The app goes from your library; someone in it can invite you again.
    func leaveApp(_ appId: String) async throws { try await sendNoContent("DELETE", "/v1/apps/\(appId)/members/me") }
    func friends() async throws -> Friends { try await send("GET", "/v1/friends") }
    func seenFriends() async throws { try await sendNoContent("POST", "/v1/friends/seen") }
    func requestFriend(_ id: String) async throws { let _: AnyCodable = try await send("POST", "/v1/friends/requests", body: ["to": id]) }
    func acceptFriend(_ id: String) async throws { let _: AnyCodable = try await send("POST", "/v1/friends/requests/\(id)/accept", body: [:]) }
    func dropFriendRequest(_ id: String) async throws { try await sendNoContent("DELETE", "/v1/friends/requests/\(id)") }
    func removeFriend(_ id: String) async throws { try await sendNoContent("DELETE", "/v1/friends/\(id)") }
    func dropSuggestion(_ id: String) async throws { try await sendNoContent("DELETE", "/v1/friends/suggestions/\(id)") }
    func makeFriendLink() async throws -> URL {
        struct R: Decodable { let url: String }
        let r: R = try await send("POST", "/v1/friends/link", body: [:])
        guard let url = URL(string: r.url) else { throw APIError(status: 500, code: "invalid", message: "The server sent a bad link") }
        return url
    }
    func dropFriendLinks() async throws { try await sendNoContent("DELETE", "/v1/friends/links") }
    func friendLink(_ token: String) async throws -> FriendLinkOwner { try await send("GET", "/v1/friends/link/\(token)") }
    func useFriendLink(_ token: String) async throws { let _: AnyCodable = try await send("POST", "/v1/friends/link/\(token)", body: [:]) }
    func profile(_ id: String) async throws -> Profile { try await send("GET", "/v1/profiles/\(id)") }
    func reportProfile(_ id: String, reason: String, details: String) async throws {
        var body = ["reason": reason]
        if !details.isEmpty { body["details"] = String(details.prefix(1000)) }
        let _: AnyCodable = try await send("POST", "/v1/profiles/\(id)/reports", body: body)
    }
    func askForApp(_ appId: String, from person: String) async throws { let _: AnyCodable = try await send("POST", "/v1/friends/asks", body: ["personId": person, "appId": appId]) }
    func answerAsk(_ id: String, share: Bool) async throws { let _: AnyCodable = try await send("POST", "/v1/friends/asks/\(id)", body: ["share": share]) }

    func updateMe(_ patch: [String: Any]) async throws -> Me { try await send("PATCH", "/v1/me", body: patch) }
    func setPicture(_ jpeg: Data) async throws -> Me { try await send("PUT", "/v1/me/picture", raw: jpeg) }
    func removePicture() async throws -> Me { try await send("DELETE", "/v1/me/picture") }
    func profileApps() async throws -> [ProfileApp] {
        struct R: Decodable { let apps: [ProfileApp] }
        let r: R = try await send("GET", "/v1/me/apps")
        return r.apps
    }
    func showOnProfile(_ appId: String, _ shown: Bool) async throws { let _: AnyCodable = try await send("PATCH", "/v1/me/apps/\(appId)", body: ["shown": shown]) }
    func allowOnProfiles(_ appId: String, _ allowed: Bool) async throws { let _: AnyCodable = try await send("PATCH", "/v1/apps/\(appId)", body: ["onProfiles": allowed]) }
}

private func wide(_ label: String, strong: Bool = true, _ act: @escaping () -> Void) -> some View {
    Button(action: act) {
        Text(label).font(.hub(size: 16, weight: .semibold)).foregroundStyle(strong ? Color.white : Color.primary)
            .frame(maxWidth: .infinity).frame(height: 48)
            .background(strong ? Color.brand : Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
    .buttonStyle(.plain)
}

/// Apps people have invited you to, at the top of the library and the People page until you answer.
struct InvitationList: View {
    @EnvironmentObject private var session: Session
    let invitations: [AppInvitation]
    let answered: () async -> Void
    /// The ones where you turned sharing off.
    @State private var apart: Set<String> = []
    @State private var busy: String?
    @State private var error: String?

    var body: some View {
        if !invitations.isEmpty || error != nil {
            VStack(alignment: .leading, spacing: 8) {
                if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                if !invitations.isEmpty {
                    SettingsGroup("Invitations") {
                        ForEach(Array(invitations.enumerated()), id: \.element.id) { i, invitation in
                            if i > 0 { Divider() }
                            row(invitation)
                        }
                    }
                }
            }
        }
    }

    private func row(_ i: AppInvitation) -> some View {
        HStack(alignment: .top, spacing: 14) {
            IconView(design: i.app.design, size: 48, depth: false)
            VStack(alignment: .leading, spacing: 2) {
                Text(i.app.name).font(.hub(size: 16, weight: .semibold))
                Text("\(i.from.name) \(i.alreadyIn ? "wants to share with you" : i.space.map { "invited you to \($0)" } ?? (i.role == "admin" ? "invited you to help run it" : "invited you"))\((i.ageRating ?? 13) > 13 ? " · \(i.ageRating!)+" : "")")
                    .font(.hub(size: 14)).foregroundStyle(.secondary)
                if !i.alreadyIn, let lines = i.privacy?.lines, !lines.isEmpty {
                    Text(lines.joined(separator: "\n")).font(.hub(size: 13)).foregroundStyle(.secondary).padding(.top, 4)
                }
                if i.connectUs && !i.alreadyIn {
                    HStack {
                        Text("See each other's things in it").font(.hub(size: 14))
                        Spacer(minLength: 8)
                        HubToggle(isOn: Binding(get: { !apart.contains(i.id) }, set: { on in if on { apart.remove(i.id) } else { apart.insert(i.id) } }))
                    }
                    .padding(.top, 8)
                }
                HStack(spacing: 8) {
                    pill(i.alreadyIn ? "Share" : "Accept", strong: true) { answer(i, true) }
                    pill("Decline", strong: false) { answer(i, false) }
                }
                .disabled(busy != nil).opacity(busy == i.id ? 0.5 : 1).padding(.top, 8)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 14)
    }

    private func answer(_ i: AppInvitation, _ accept: Bool) {
        busy = i.id
        Task {
            do {
                try await session.api.answer(i, accept: accept, connectUs: !apart.contains(i.id))
                NativeUI.notification("success", in: nil)
                error = nil
            } catch { self.error = error.localizedDescription }
            await answered()
            busy = nil
        }
    }
}

// MARK: - The People page

struct PeoplePage: View {
    @EnvironmentObject private var session: Session
    let apps: [AppSummary]
    let refresh: Int
    /// The count beside "People" in the hub's list of pages.
    @Binding var waiting: Int
    let invitations: [AppInvitation]
    /// Gets the library and invitations again, after answering one.
    let answered: () async -> Void
    @State private var invited: [SentInvitation] = []
    @State private var people: Friends?
    @State private var connecting: [ConnectionRequest] = []
    @State private var outgoing: [ConnectionRequest] = []
    @State private var joins: [JoinRequest] = []
    @State private var introduced: [Introduction] = []
    @State private var blocked: [BlockedPerson] = []
    @State private var error: String?
    @State private var code = ""
    @State private var codeResult: String?
    @State private var adding = false
    @State private var opened: Person?

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            HStack(spacing: 10) {
                wide("Add a friend") { adding = true }
                wide("Your profile", strong: false) { if let me = session.me { opened = Person(id: me.id, name: me.name, picture: me.picture) } }
            }
            if session.me != nil, session.me?.showApps == nil, people != nil { showAppsCard }
            InvitationList(invitations: invitations) { await answered(); await load() }
            if let people {
                section("Friend requests", people.incoming) { r in
                    row(r.id, r.name, r.picture, note: nil) {
                        pill("Accept", strong: true) { act { try await session.api.acceptFriend(r.id) } }
                        pill("Decline", strong: false) { act { try await session.api.dropFriendRequest(r.id) } }
                    }
                }
                section("Asking for an app", people.asks) { r in
                    row(r.personId, r.name, r.picture, note: "Wants \(r.app.name)") {
                        pill("Share", strong: true) { act { try await session.api.answerAsk(r.askId, share: true) } }
                        pill("Not now", strong: false) { act { try await session.api.answerAsk(r.askId, share: false) } }
                    }
                }
            }
            section("Asking to join", joins) { r in
                row(r.id, r.name, nil, note: r.space.map { "\($0) in \(r.app)" } ?? r.app) {
                    pill("Let in", strong: true) { act { try await session.api.answerJoinRequest(r, approve: true) } }
                    pill("Decline", strong: false) { act { try await session.api.answerJoinRequest(r, approve: false) } }
                }
            }
            section("Asking to share with you", connecting) { r in
                row(r.personId, r.name, nil, note: r.app.map { "To see each other's things in \($0)" }) {
                    pill("Share", strong: true) { act { try await session.api.acceptConnection(from: r.personId, inApp: r.appId) } }
                    pill("Decline", strong: false) { act { try await session.api.dropConnectionRequest(r.personId, inApp: r.appId) } }
                }
            }
            section("Introduced by an app", introduced) { p in
                row(p.personId, p.name, nil, note: "\(p.app) introduced you") {
                    pill("OK", strong: true) { act { try await session.api.seen(p) } }
                    pill("Undo", strong: false) { act { try await session.api.disconnect(p.personId, inApp: p.appId) } }
                }
            }
            if let people {
                if people.friends.isEmpty { Quiet("No friends here yet. Send someone your link, or show them your QR code.") }
                section("Friends", people.friends) { friendRow($0) }
                section("People you may know", people.suggestions) { s in
                    row(s.id, s.name, s.picture, note: s.via.map { "From \($0)" }) {
                        pill("Add friend", strong: true) { act { try await session.api.requestFriend(s.id) } }
                        pill("Remove", strong: false) { act { try await session.api.dropSuggestion(s.id) } }
                    }
                }
                section("Waiting on them", people.outgoing) { r in
                    line(r.id, r.name, r.picture, note: "Friend request") { pill("Cancel", strong: false) { act { try await session.api.dropFriendRequest(r.id) } } }
                }
                section("Invited to an app", invited) { i in
                    line(i.to.id, i.to.name, i.to.picture, note: i.space.map { "\($0) in \(i.app.name)" } ?? i.app.name) { pill("Cancel", strong: false) { act { try await session.api.cancelInvitation(i.id) } } }
                }
                section("Asked to share", outgoing) { r in
                    line(r.personId, r.name, nil, note: r.app) { pill("Cancel", strong: false) { act { try await session.api.dropConnectionRequest(r.personId, inApp: r.appId) } } }
                }
                section("Blocked", blocked) { p in
                    line(p.id, p.name, nil, note: nil) { pill("Unblock", strong: false) { act { try await session.api.unblock(p.id) } } }
                }
                codeField
            } else if error == nil {
                LogoDrawing(loops: true).frame(width: 64, height: 64).frame(maxWidth: .infinity).padding(.top, 60)
                    .accessibilityElement().accessibilityLabel("Loading your people")
            }
        }
        .task(id: refresh) {
            await load()
            // New friends stay marked on this visit; the next one starts clean.
            if people?.friends.contains(where: \.isNew) == true { try? await session.api.seenFriends() }
        }
        .fullScreenCover(isPresented: $adding) { AddFriendPage() }
        .fullScreenCover(item: $opened, onDismiss: { Task { await load() } }) { p in ProfilePage(personId: p.id, apps: apps) }
    }

    private var showAppsCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text("Show your apps on your profile?").font(.hub(size: 16, weight: .semibold))
                Text("Friends would see which apps you use, never what's in them. You can hide any of them in your account.")
                    .font(.hub(size: 14)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 8) {
                pill("Show them", strong: true) { act { session.set(try await session.api.updateMe(["showApps": true])) } }
                pill("Keep hidden", strong: false) { act { session.set(try await session.api.updateMe(["showApps": false])) } }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 16).hubCard()
    }

    @ViewBuilder private func section<T: Identifiable, Content: View>(_ title: String, _ items: [T], @ViewBuilder content: @escaping (T) -> Content) -> some View {
        if !items.isEmpty {
            SettingsGroup(title) {
                ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                    if i > 0 { Divider() }
                    content(item)
                }
            }
        }
    }

    /// Someone waiting for an answer: the buttons go under their name, so long names keep their room.
    private func row<Buttons: View>(_ id: String, _ name: String, _ picture: String?, note: String?, @ViewBuilder buttons: () -> Buttons) -> some View {
        HStack(alignment: .top, spacing: 12) {
            PersonAvatar(id: id, name: name, picture: picture)
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.hub(size: 16, weight: .semibold))
                if let note { Text(note).font(.hub(size: 13)).foregroundStyle(.secondary) }
                HStack(spacing: 8) { buttons() }.padding(.top, 8)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 12)
    }

    private func line<Trailing: View>(_ id: String, _ name: String, _ picture: String?, note: String?, @ViewBuilder trailing: () -> Trailing) -> some View {
        HStack(spacing: 12) {
            PersonAvatar(id: id, name: name, picture: picture, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.hub(size: 16, weight: .semibold)).lineLimit(1)
                if let note { Text(note).font(.hub(size: 13)).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 0)
            trailing()
        }
        .padding(.vertical, 10)
    }

    private func friendRow(_ f: Friend) -> some View {
        Button { opened = Person(id: f.id, name: f.name, picture: f.picture) } label: {
            line(f.id, f.name, f.picture, note: f.isNew ? "New friend" : nil) {
                HStack(spacing: -6) { ForEach(f.apps.prefix(4)) { IconView(design: $0.design, size: 26, depth: false) } }
                GlyphView(name: "chevron-right", size: 16, color: .secondary)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPress())
    }

    private var codeField: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                TextField("Code for an app: ABCD-2345", text: $code)
                    .font(.hub(size: 16)).textInputAutocapitalization(.characters).autocorrectionDisabled()
                    .submitLabel(.join).onSubmit(joinCode)
                if !code.isEmpty { pill("Join", strong: true, joinCode) }
            }
            .frame(minHeight: 52).hubCard()
            if let codeResult { Text(codeResult).font(.hub(size: 13)).foregroundStyle(.secondary).padding(.horizontal, 4) }
        }
    }

    private func joinCode() {
        let typed = code
        Task {
            do {
                guard let r = try await session.api.joinWithCode(typed) else { return }
                code = ""
                codeResult = r.pending ? "You've asked to join \(r.app). It shows up in your library once someone lets you in." : "You joined \(r.app). It's in your library."
                NativeUI.notification("success", in: nil)
                error = nil
            } catch { self.error = error.localizedDescription }
        }
    }

    private func load() async {
        do {
            async let friends = session.api.friends()
            async let requests = session.api.connectionRequests()
            async let joining = session.api.joinRequests()
            async let met = session.api.introductions()
            async let hidden = session.api.blockedPeople()
            async let sent = session.api.invitations()
            let (f, r) = try await (friends, requests)
            (joins, introduced, blocked) = try await (joining, met, hidden)
            let mine = try await sent.outgoing
            withAnimation { invited = mine; people = f; connecting = r.incoming; outgoing = r.outgoing }
            waiting = f.incoming.count + f.asks.count // being here is seeing the new friends
            error = nil
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }

    private func act(_ work: @escaping () async throws -> Void) {
        Task {
            var failed: String?
            do { try await work(); NativeUI.selection(in: nil) } catch { failed = error.localizedDescription }
            await load()
            if let failed { error = failed }
        }
    }
}

// MARK: - A profile

/// Someone's profile, or your own as friends see it.
struct ProfilePage: View {
    let personId: String
    let apps: [AppSummary]
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @Environment(\.dismiss) private var dismiss
    @State private var p: Profile?
    @State private var error: String?
    @State private var sharing = false
    /// Apps they have an unanswered invitation to, from you.
    @State private var invited: Set<String> = []
    @State private var removing = false
    @State private var blocking = false
    @State private var reporting = false

    var body: some View {
        VStack(spacing: 0) {
            PageBar(title: reporting ? "Report or block" : nil) { if reporting { reporting = false } else { dismiss() } }
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                    if let p {
                        if reporting {
                            ReportForm(api: session.api, appId: nil, appName: "", space: nil, personId: p.id, name: p.name, item: nil, accent: .brand) { r in
                                if r["blocked"] as? Bool == true { dismiss() }
                            }
                        } else { content(p) }
                    } else if error == nil {
                        LogoDrawing(loops: true).frame(width: 64, height: 64).frame(maxWidth: .infinity).padding(.top, 90)
                    }
                }
                .padding(.horizontal, 20).padding(.bottom, 30)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        .task { await load() }
        .alert("Remove \(p?.name ?? "") from your friends?", isPresented: $removing) {
            Button("Remove", role: .destructive) { leave { try await session.api.removeFriend(personId) } }
        } message: { Text("What you share inside apps stays as it is.") }
        .alert("Block \(p?.name ?? "")?", isPresented: $blocking) {
            Button("Block", role: .destructive) { leave { try await session.api.block(personId) } }
        } message: { Text("You won't see each other's things or be able to contact each other, in any app. They aren't told.") }
    }

    @ViewBuilder private func content(_ p: Profile) -> some View {
        VStack(spacing: 10) {
            PersonAvatar(id: p.id, name: p.name, picture: p.picture, size: 104)
            Text(p.name).font(.hub(size: 26, weight: .heavy)).kerning(-0.5).multilineTextAlignment(.center)
            if let about = p.about { Text(about).font(.hub(size: 16)).multilineTextAlignment(.center) }
            if p.friend == "requested" { Text("Waiting for them to accept.").font(.hub(size: 14)).foregroundStyle(.secondary) }
            if p.friend == "incoming" { Text("Wants to be friends.").font(.hub(size: 14)).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity)

        switch p.friend {
        case "none" where p.canAsk: wide("Add friend") { act { try await session.api.requestFriend(p.id) } }
        case "incoming":
            HStack(spacing: 10) {
                wide("Accept") { act { try await session.api.acceptFriend(p.id) } }
                wide("Decline", strong: false) { act { try await session.api.dropFriendRequest(p.id) } }
            }
        case "requested": wide("Cancel request", strong: false) { act { try await session.api.dropFriendRequest(p.id) } }
        case "friends": wide(sharing ? "Close" : "Share an app", strong: !sharing) { withAnimation { sharing.toggle() } }
        default: EmptyView()
        }

        if sharing {
            let have = Set((p.apps ?? []).filter { $0.get == "have" }.map(\.id))
            let mine = apps.filter { $0.role != "member" && $0.liveDeploymentId != nil && !have.contains($0.id) }
            if mine.isEmpty { Quiet("No other apps of yours to share.") } else {
                SettingsGroup("Your apps") {
                    ForEach(Array(mine.enumerated()), id: \.element.id) { i, a in
                        if i > 0 { Divider() }
                        appRow(a.design, a.name, nil) {
                            if invited.contains(a.id) { Text("Invited").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary) } else {
                                pill("Share", strong: true) { act { try await session.api.addToApp(appId: a.id, accountId: p.id); invited.insert(a.id) } }
                            }
                        }
                    }
                }
            }
        }

        if let list = p.apps {
            if list.isEmpty {
                Quiet(p.friend != "you" ? "No apps to show." : session.me?.showApps == nil ? "Your friends can't see your apps yet. Choose in your account." : "You're not showing any apps.")
            } else {
                SettingsGroup("Apps") {
                    ForEach(Array(list.enumerated()), id: \.element.id) { i, a in
                        if i > 0 { Divider() }
                        appRow(a.design, a.name, a.ownerName.map { "By \($0)" }) {
                            if p.friend == "you" { pill("Hide", strong: false) { act { try await session.api.showOnProfile(a.id, false) } } }
                            switch a.get {
                            case "have":
                                if let app = apps.first(where: { $0.id == a.id }) {
                                    pill("Open", strong: false) {
                                        dismiss()
                                        Task { try? await Task.sleep(for: .milliseconds(450)); await host.open(app, session: session) }
                                    }
                                }
                            case "ask": pill("Ask", strong: false) { act { try await session.api.askForApp(a.id, from: p.id) } }
                            case "asked": Text("Asked").font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
                            default: EmptyView()
                            }
                        }
                    }
                }
            }
        }

        if p.friend != "you" {
            SettingsGroup("More") {
                if p.friend == "friends" { MenuRow(glyph: "user-minus", label: "Remove friend", first: true) { removing = true } }
                MenuRow(glyph: "flag", label: "Report", first: p.friend != "friends") { reporting = true }
                MenuRow(glyph: "ban", label: "Block", destructive: true) { blocking = true }
            }
        }
    }

    private func appRow<Trailing: View>(_ design: IconDesign, _ name: String, _ note: String?, @ViewBuilder trailing: () -> Trailing) -> some View {
        HStack(spacing: 12) {
            IconView(design: design, size: 42, depth: false)
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.hub(size: 16, weight: .semibold)).lineLimit(1)
                if let note { Text(note).font(.hub(size: 13)).foregroundStyle(.secondary).lineLimit(1) }
            }
            Spacer(minLength: 0)
            trailing()
        }
        .padding(.vertical, 10)
    }

    /// The signed-in session, for opening profiles from the people screens over an app.
    @MainActor static var context: (session: Session, host: AppHost)?
    @MainActor
    static func open(_ id: String) {
        guard let context, let top = NativeUI.topViewController() else { return }
        let page = ProfilePage(personId: id, apps: context.host.cache.savedLibrary()).environmentObject(context.session).environmentObject(context.host)
        let controller = UIHostingController(rootView: page)
        controller.modalPresentationStyle = .fullScreen
        top.present(controller, animated: true)
    }

    private func load() async {
        do { p = try await session.api.profile(personId); error = nil; invited = Set(((try? await session.api.invitations())?.outgoing ?? []).filter { $0.to.id == personId }.map(\.app.id)) } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
    private func act(_ work: @escaping () async throws -> Void) {
        Task {
            do { try await work(); NativeUI.selection(in: nil); await load() } catch { self.error = error.localizedDescription }
        }
    }
    private func leave(_ work: @escaping () async throws -> Void) {
        Task { do { try await work(); dismiss() } catch { self.error = error.localizedDescription } }
    }
}

// MARK: - Adding a friend

/// Your friend link as a QR code, and to send.
private struct AddFriendPage: View {
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var link: URL?
    @State private var off = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 0) {
            PageBar(title: "Add a friend") { dismiss() }
            VStack(spacing: 18) {
                if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                if off {
                    Text("Your links are off. Nobody can add you with one you've already shared.").font(.hub(size: 16)).multilineTextAlignment(.center)
                } else {
                    Group {
                        if let link, let image = QRCode.image(link.absoluteString) {
                            Image(uiImage: image).interpolation(.none).resizable().scaledToFit().accessibilityLabel("QR code for your friend link")
                        } else { Color.clear }
                    }
                    .frame(width: 230, height: 230).padding(16)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                    Text("Whoever scans this or opens your link can become your friend. It works for 7 days.")
                        .font(.hub(size: 15)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    wide("Send your link") { if let link { NativeUI.share(text: "Add me on \(Brand.name)", url: link) { _ in } } }.disabled(link == nil)
                    Button("Turn off links I've shared") {
                        Task { do { try await session.api.dropFriendLinks(); off = true } catch { self.error = error.localizedDescription } }
                    }
                    .font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
                }
            }
            .padding(.horizontal, 24).padding(.top, 24)
            Spacer(minLength: 0)
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        .task { do { link = try await session.api.makeFriendLink() } catch { self.error = error.localizedDescription } }
    }
}

/// Opening someone's friend link (lineform://friend/<token>). Nothing happens until you say yes.
struct FriendLinkPage: View {
    let token: String
    let session: Session
    let close: () -> Void
    @State private var p: FriendLinkOwner?
    @State private var error: String?
    @State private var done = false

    var body: some View {
        VStack(spacing: 0) {
            PageBar(title: "Add a friend", done: close)
            VStack(spacing: 18) {
                if let error { Text(error).font(.hub(size: 16)).foregroundStyle(.red).multilineTextAlignment(.center) }
                if let p {
                    PersonAvatar(id: p.id, name: p.name, picture: p.picture, size: 112)
                    Text(p.name).font(.hub(size: 26, weight: .heavy)).kerning(-0.5)
                    if p.friend == "you" { Text("This is your own link. Send it to someone else.").font(.hub(size: 15)).foregroundStyle(.secondary) }
                    else if done || p.friend == "friends" { Text("You're friends. Their profile is on your People page.").font(.hub(size: 15)).foregroundStyle(.secondary) }
                    else {
                        wide("Add \(p.name) as a friend") {
                            Task { do { try await session.api.useFriendLink(token); NativeUI.notification("success", in: nil); done = true } catch { self.error = error.localizedDescription } }
                        }
                        Text("You'll see each other's profiles. It doesn't share anything you have inside apps.").font(.hub(size: 15)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    }
                }
            }
            .padding(.horizontal, 24).padding(.top, 40)
            Spacer(minLength: 0)
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
        .task { do { p = try await session.api.friendLink(token) } catch { self.error = error.localizedDescription } }
    }

    /// Over whatever is on screen, an open app included.
    @MainActor
    static func open(_ url: URL, session: Session) {
        guard let top = NativeUI.topViewController() else { return }
        var page: UIViewController?
        let host = UIHostingController(rootView: FriendLinkPage(token: url.lastPathComponent, session: session) { page?.dismiss(animated: true); page = nil })
        host.modalPresentationStyle = .fullScreen
        page = host
        top.present(host, animated: true)
    }
}

// MARK: - Your profile's settings

/// On the Account page: your picture, name and line about you, and which apps friends see.
struct ProfileSettings: View {
    @EnvironmentObject private var session: Session
    @State private var name = ""
    @State private var about = ""
    @State private var apps: [ProfileApp] = []
    @State private var error: String?

    var body: some View {
        if let me = session.me {
            VStack(alignment: .leading, spacing: 22) {
                if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                SettingsGroup("Profile") {
                    HStack(spacing: 16) {
                        Button(action: choosePicture) {
                            PersonAvatar(id: me.id, name: me.name, picture: me.picture, size: 72)
                                .overlay(alignment: .bottomTrailing) {
                                    GlyphView(name: "pencil", size: 13, color: .primary).frame(width: 26, height: 26)
                                        .background(Color.tile, in: Circle()).shadow(color: .black.opacity(0.2), radius: 3, y: 1)
                                }
                        }
                        .buttonStyle(TilePress())
                        .accessibilityLabel(me.picture == nil ? "Add a picture" : "Change your picture")
                        VStack(alignment: .leading, spacing: 0) {
                            TextField("Your name", text: $name).font(.hub(size: 18, weight: .semibold)).submitLabel(.done).frame(height: 40)
                                .onChange(of: name) { _, t in if t.count > 80 { name = String(t.prefix(80)) } }
                            Divider()
                            TextField("About you", text: $about, axis: .vertical).font(.hub(size: 15)).lineLimit(1...4).padding(.vertical, 10)
                                .onChange(of: about) { _, t in if t.count > 160 { about = String(t.prefix(160)) } }
                        }
                    }
                    .padding(.vertical, 14)
                    if changed(me) {
                        wide("Save") { run { try await session.api.updateMe(["displayName": trimmed(name), "about": trimmed(about)]) } }
                            .disabled(trimmed(name).isEmpty).padding(.bottom, 14)
                    }
                    if me.picture != nil { MenuRow(glyph: "trash", label: "Remove picture") { run { try await session.api.removePicture() } } }
                }
                SettingsGroup("Apps friends see on your profile") {
                    toggle("Show my apps to friends", "Also decides for apps you get later. They never see what's in an app.", me.showApps ?? false) { on in
                        run { try await session.api.updateMe(["showApps": on]) }
                    }
                    ForEach(apps) { a in
                        Divider()
                        HStack(spacing: 12) {
                            IconView(design: a.design, size: 30, depth: false)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(a.name).font(.hub(size: 16, weight: .medium)).lineLimit(1)
                                if a.allowed == false { Text("Its owner keeps it off profiles").font(.hub(size: 13)).foregroundStyle(.secondary) }
                            }
                            Spacer(minLength: 0)
                            if a.allowed != false {
                                HubToggle(isOn: Binding(get: { a.shown ?? false }, set: { on in
                                    if let i = apps.firstIndex(where: { $0.id == a.id }) { apps[i].shown = on }
                                    run { try await session.api.showOnProfile(a.id, on); return nil }
                                }))
                                .accessibilityLabel("Show \(a.name) on your profile")
                            }
                        }
                        .frame(minHeight: 54)
                    }
                }
                SettingsGroup("Friend requests") {
                    toggle("From people in your apps", "When off, people can only add you with your link.", me.friendRequests ?? true) { on in
                        run { try await session.api.updateMe(["friendRequests": on]) }
                    }
                }
            }
            .task { name = me.displayName ?? ""; about = me.about ?? ""; await loadApps() }
        }
    }

    private func toggle(_ title: String, _ note: String, _ on: Bool, _ set: @escaping (Bool) -> Void) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.hub(size: 16, weight: .medium))
                Text(note).font(.hub(size: 13)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            HubToggle(isOn: Binding(get: { on }, set: set)).accessibilityLabel(title)
        }
        .padding(.vertical, 12)
    }

    private func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }
    private func changed(_ me: Me) -> Bool { trimmed(name) != (me.displayName ?? "") || trimmed(about) != (me.about ?? "") }
    private func loadApps() async { if let fresh = try? await session.api.profileApps() { apps = fresh } }

    private func run(_ work: @escaping () async throws -> Me?) {
        Task {
            do { if let me = try await work() { session.set(me) }; error = nil } catch { self.error = error.localizedDescription }
            await loadApps()
        }
    }

    /// The photo picker re-encodes what's chosen, which also leaves out where it was taken; this cuts it to a small square.
    private func choosePicture() {
        PhotoPicker.pick(camera: false, multiple: false, maxDimension: 1024) { photos in
            guard let data = photos.first.flatMap({ Data(base64Encoded: $0.base64) }), let image = UIImage(data: data) else { return }
            let side: CGFloat = 320, scale = side / min(image.size.width, image.size.height)
            let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let square = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
                image.draw(in: CGRect(origin: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2), size: size))
            }
            guard let jpeg = square.jpegData(compressionQuality: 0.85) else { return }
            run { try await session.api.setPicture(jpeg) }
        }
    }
}
