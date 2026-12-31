import SwiftUI

// Reporting, blocking, and hearing that an app introduced you to someone (ADR-035). The sheets open through
// PeopleSheets (People.swift); reports waiting on you are on the Requests page.

struct Introduction: Decodable, Identifiable {
    let appId: String
    let app: String
    let personId: String
    let name: String
    var id: String { personId + appId }
    enum CodingKeys: String, CodingKey { case appId, app, personId = "id", name }
}

struct BlockedPerson: Decodable, Identifiable { let id: String; let name: String }

/// Something an app's owner and admins, or Lineform's moderators, have to look at.
struct Report: Decodable, Identifiable {
    struct Named: Decodable { let id: String; let name: String }
    struct Item: Decodable { let collection: String; let data: [String: ReportedValue] }
    let id: String
    /// Nil when it's about someone's profile.
    let app: Named?
    let person: Named
    let reason: String
    let details: String?
    let item: Item?
    let aboutMakers: Bool
    /// About the app itself; `person` is its owner.
    let aboutApp: Bool?
    let status: String
    let at: String
    let reportedBy: String?
}

/// A field of a reported item, as text to read.
struct ReportedValue: Decodable {
    let text: String
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let s = try? c.decode(String.self) { text = s }
        else if let b = try? c.decode(Bool.self) { text = b ? "yes" : "no" }
        else if let n = try? c.decode(Double.self) { text = n.formatted(.number.grouping(.never)) }
        else { text = c.decodeNil() ? "empty" : "(a list or more fields)" }
    }
}

let reportReasons: [(id: String, label: String)] = [
    ("harassment", "Harassment or threats"), ("inappropriate", "Inappropriate content"), ("spam", "Spam or a scam"), ("age", "Not right for its age rating"), ("other", "Something else"),
]

extension API {
    func introductions() async throws -> [Introduction] {
        struct R: Decodable { let introductions: [Introduction] }
        let r: R = try await send("GET", "/v1/connections/introductions")
        return r.introductions
    }
    func seen(_ i: Introduction) async throws { try await sendNoContent("DELETE", "/v1/connections/introductions/\(i.appId)/\(i.personId)") }
    func blockedPeople() async throws -> [BlockedPerson] {
        struct R: Decodable { let blocked: [BlockedPerson] }
        let r: R = try await send("GET", "/v1/blocks")
        return r.blocked
    }
    func block(_ id: String) async throws { let _: AnyCodable = try await send("POST", "/v1/blocks", body: ["personId": id]) }
    func unblock(_ id: String) async throws { try await sendNoContent("DELETE", "/v1/blocks/\(id)") }
    func report(_ person: String, item: ReportedItem?, reason: String, details: String, appId: String, spaceId: String?) async throws {
        var body: [String: Any] = ["personId": person, "reason": reason]
        if !details.isEmpty { body["details"] = String(details.prefix(1000)) }
        if let item { body["item"] = ["collection": item.collection, "id": item.id] }
        if let spaceId { body["spaceId"] = spaceId }
        let _: AnyCodable = try await send("POST", "/v1/apps/\(appId)/reports", body: body)
    }
    func reports() async throws -> (moderator: Bool, reports: [Report]) {
        struct R: Decodable { let moderator: Bool; let reports: [Report] }
        let r: R = try await send("GET", "/v1/reports")
        return (r.moderator, r.reports)
    }
    func answer(_ r: Report, _ action: String) async throws { let _: AnyCodable = try await send("POST", "/v1/reports/\(r.id)", body: ["action": action]) }
}

struct ReportedItem { let collection: String; let id: String }

enum Introductions {
    /// Tells the person about anyone the app on screen introduced them to, unless another sheet or alert is open
    /// (the People page keeps it until they've seen it).
    @MainActor
    static func check(api: API, appId: String, appName: String, accent: String?, stillOpen: () -> Bool) async {
        let mine = ((try? await api.introductions()) ?? []).filter { $0.appId == appId }
        guard !mine.isEmpty, stillOpen(), !(NativeUI.topViewController() is PeopleSheetController) else { return }
        PeopleSheets.present(.introduced(mine), api: api, appId: appId, appName: appName, space: nil, accent: accent) { _ in
            // However it was closed, they've seen it. (Undoing removes it too.)
            Task { for i in mine { try? await api.seen(i) } }
        }
    }
}

private extension View {
    func safetyCard() -> some View {
        frame(maxWidth: .infinity, alignment: .leading).padding(16)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.07)))
    }
}

private func wideButton(_ label: String, color: Color, _ act: @escaping () async -> Void) -> some View {
    Button { Task { await act() } } label: {
        Text(label).font(.hub(size: 16, weight: .semibold)).foregroundStyle(.white)
            .frame(maxWidth: .infinity).frame(height: 46)
            .background(color, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
    }
    .buttonStyle(.plain)
}

/// What's wrong, in one of a few reasons and words of your own.
struct ReportFields: View {
    let accent: Color
    let note: String
    /// About an app itself, which can have the wrong age rating. A person can't.
    var aboutApp = false
    let send: (_ reason: String, _ details: String) async -> Void
    @State private var reason: String?
    @State private var details = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("What's wrong?").font(.hub(size: 16, weight: .semibold))
            ForEach(reportReasons.filter { aboutApp || $0.id != "age" }, id: \.id) { r in
                Button { reason = r.id; NativeUI.selection(in: nil) } label: {
                    HStack(spacing: 10) {
                        Image(systemName: reason == r.id ? "largecircle.fill.circle" : "circle").font(.system(size: 20)).foregroundStyle(reason == r.id ? accent : Color.primary.opacity(0.25))
                        Text(r.label).font(.hub(size: 15.5)).foregroundStyle(Color.primary)
                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: 30).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(reason == r.id ? .isSelected : [])
            }
            TextField("More, if you like", text: $details, axis: .vertical).font(.hub(size: 15.5)).lineLimit(2...5)
                .padding(12).background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            wideButton("Send report", color: accent) {
                guard let reason else { return }
                await send(reason, details.trimmingCharacters(in: .whitespacesAndNewlines))
            }
            .opacity(reason == nil ? 0.4 : 1).disabled(reason == nil)
            Text(note).font(.hub(size: 13)).foregroundStyle(.secondary)
        }
    }
}

/// Report someone (and what of theirs), or block them. Without an app it's their profile.
struct ReportForm: View {
    let api: API
    let appId: String?
    let appName: String
    let space: SpaceRef?
    let personId: String
    let name: String
    let item: ReportedItem?
    let accent: Color
    let setReply: ([String: Any]) -> Void
    @State private var reported = false
    @State private var blocked = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            VStack(alignment: .leading, spacing: 12) {
                if reported {
                    Label("Report sent. Thanks.", systemImage: "checkmark").font(.hub(size: 16, weight: .semibold))
                } else {
                    ReportFields(accent: accent, note: appId == nil ? "It goes to \(Brand.name), with a copy of their profile. They aren't told." : "It goes to the people who run \(appName), without your name\(item == nil ? "" : " and with a copy of what you're reporting"), and to \(Brand.name). If it's about one of them, only \(Brand.name) sees it.") { reason, more in
                        await run {
                            if let appId { try await api.report(personId, item: item, reason: reason, details: more, appId: appId, spaceId: space?.id) }
                            else { try await api.reportProfile(personId, reason: reason, details: more) }
                            reported = true
                        }
                    }
                }
            }
            .safetyCard()
            VStack(alignment: .leading, spacing: 10) {
                if blocked {
                    Text("\(name == "them" ? "They're" : "\(name) is") blocked. You can undo it on your People page.").font(.hub(size: 15.5))
                } else {
                    wideButton("Block \(name)", color: .red) { await run { try await api.block(personId); blocked = true } }
                    Text("You won't see each other's things or be able to contact each other, in any app. They aren't told." + (space.map { " You'll both still see what's shared in \($0.name), unless one of you leaves it." } ?? ""))
                        .font(.hub(size: 13)).foregroundStyle(.secondary)
                }
            }
            .safetyCard()
        }
        .disabled(busy)
    }

    private func run(_ work: () async throws -> Void) async {
        busy = true
        defer { busy = false }
        do {
            try await work()
            error = nil
            NativeUI.notification("success", in: nil)
            setReply(["reported": reported, "blocked": blocked])
        } catch { self.error = error.localizedDescription }
    }
}

/// "Snaps introduced you to Eva", with a way to undo it.
struct IntroducedList: View {
    let api: API
    let appName: String
    let sharing: Bool
    let accent: Color
    let finish: () -> Void
    @State var people: [Introduction]
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if sharing { Text("You now see each other's things in \(appName).").font(.hub(size: 15)).foregroundStyle(.secondary).padding(.horizontal, 4) }
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            VStack(spacing: 0) {
                ForEach(Array(people.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Divider() }
                    HStack(spacing: 12) {
                        PersonAvatar(id: p.personId, name: p.name, size: 36)
                        Text(p.name).font(.hub(size: 16, weight: .semibold))
                        Spacer(minLength: 0)
                        Button(sharing ? "Stop sharing" : "Undo") { Task { await undo(p) } }.font(.hub(size: 14, weight: .semibold)).foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 10)
                }
            }
            .hubCard()
            wideButton("OK", color: accent) { finish() }
        }
    }

    private func undo(_ p: Introduction) async {
        do {
            try await api.disconnect(p.personId, inApp: p.appId)
            if people.count == 1 { finish() } else { withAnimation { people.removeAll { $0.id == p.id } } }
        } catch { self.error = error.localizedDescription }
    }
}

/// Reports waiting on this person, above the requests. Shows nothing when there are none.
struct ReportsSection: View {
    @EnvironmentObject private var session: Session
    @State private var reports: [Report] = []
    @State private var error: String?
    @State private var removing: Report?
    @State private var moderator = false
    /// A moderator about to take an app down or close an account.
    @State private var closing: (report: Report, action: String)?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            if !reports.isEmpty {
                SettingsGroup("Reports") {
                    ForEach(Array(reports.enumerated()), id: \.element.id) { i, r in
                        if i > 0 { Divider() }
                        row(r)
                    }
                }
            }
        }
        .task { await load() }
        .alert("Remove \(removing?.person.name ?? "") from \(removing?.app?.name ?? "")?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), presenting: removing) { r in
            Button("Remove", role: .destructive) { Task { await act(r, "remove_person") } }
        } message: { _ in Text("Invite links won't let them back in. You can add them again yourself.") }
        .alert(closing?.action == "close_account" ? "Close \(closing?.report.person.name ?? "")'s account?" : "Take down \(closing?.report.app?.name ?? "")?", isPresented: Binding(get: { closing != nil }, set: { if !$0 { closing = nil } })) {
            Button(closing?.action == "close_account" ? "Close account" : "Take down", role: .destructive) { if let c = closing { Task { await act(c.report, c.action) } } }
        } message: { Text(closing?.action == "close_account" ? "They're signed out everywhere and every app they own goes down. You can undo it on the website." : "Nobody will be able to open it. You can undo it on the website.") }
    }

    private func row(_ r: Report) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("\(about(r)): \((reportReasons.first { $0.id == r.reason }?.label ?? r.reason).lowercased())").font(.hub(size: 16, weight: .semibold))
            if let details = r.details { Text("“\(details)”").font(.hub(size: 15)) }
            if let item = r.item {
                Text(item.data.sorted { $0.key < $1.key }.map { "\($0.key): \($0.value.text)" }.joined(separator: "\n"))
                    .font(.hub(size: 13)).lineLimit(8).frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10).background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            Text([ago(r.at), r.app == nil || r.aboutApp == true ? "" : r.item.map { "from \($0.collection)" } ?? "", r.reportedBy.map { "sent by \($0)" } ?? "", r.aboutMakers && r.aboutApp != true ? "about someone who runs the app" : "", handled(r.status)]
                .filter { !$0.isEmpty }.joined(separator: " · ")).font(.hub(size: 13)).foregroundStyle(.secondary)
            HStack(spacing: 18) {
                if r.item != nil, r.aboutApp != true, r.status != "item_removed" { Button(r.app == nil ? "Clear their picture and about line" : "Remove the item") { Task { await act(r, "remove_item") } }.foregroundStyle(.red) }
                if r.app != nil, r.aboutApp != true, r.status != "person_removed" { Button("Remove them") { removing = r }.foregroundStyle(.red) }
                Button("Dismiss") { Task { await act(r, "dismiss") } }.foregroundStyle(.secondary)
            }
            .font(.hub(size: 14, weight: .semibold)).buttonStyle(.plain).frame(minHeight: 34)
            if moderator {
                HStack(spacing: 18) {
                    if r.app != nil {
                        Button("Rate 16+") { Task { await act(r, "rate_16") } }.foregroundStyle(Color.primary)
                        Button("Rate 18+") { Task { await act(r, "rate_18") } }.foregroundStyle(Color.primary)
                    }
                }
                .font(.hub(size: 14, weight: .semibold)).buttonStyle(.plain).frame(minHeight: 34)
                HStack(spacing: 18) {
                    if r.app != nil { Button("Take down the app") { closing = (r, "take_down_app") } }
                    Button("Close \(r.person.name)'s account") { closing = (r, "close_account") }
                }
                .foregroundStyle(.red).font(.hub(size: 14, weight: .semibold)).buttonStyle(.plain).frame(minHeight: 34)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 12)
    }

    private func about(_ r: Report) -> String {
        guard let app = r.app else { return "\(r.person.name)'s profile" }
        return r.aboutApp == true ? "\(app.name), by \(r.person.name)" : "\(r.person.name) in \(app.name)"
    }

    private func handled(_ status: String) -> String {
        switch status {
        case "item_removed": "the app removed the item"
        case "person_removed": "the app removed them"
        case "dismissed": "the app dismissed it"
        default: ""
        }
    }

    private func load() async {
        do { (moderator, reports) = try await session.api.reports() } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }

    private func act(_ r: Report, _ action: String) async {
        do { try await session.api.answer(r, action); error = nil } catch { self.error = error.localizedDescription }
        await load()
    }
}
