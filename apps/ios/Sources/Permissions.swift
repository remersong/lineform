import SwiftUI

// What each app gets about you (ADR-046): your name and picture, your location, and reminders. Each app asks for itself, the
// answers are kept on your account, and the app's settings can change them. iOS asks once more, for the whole hub.

struct AppPermissions: Codable, Equatable {
    /// Nil: not asked yet.
    var profile: Bool?
    var location: Bool?
    var reminders: Bool?
}

/// Who the app may be told is using it: no name or picture unless they share them.
struct AppUser: Decodable { let id: String; let displayName: String?; let picture: String? }

extension API {
    func permissions(appId: String) async throws -> AppPermissions { try await send("GET", "/v1/apps/\(appId)/permissions", timeout: 8) }
    @discardableResult
    func setPermission(_ name: String, _ allowed: Bool, appId: String) async throws -> AppPermissions {
        try await send("PATCH", "/v1/apps/\(appId)/permissions", body: [name: allowed])
    }
    func reportApp(_ appId: String, reason: String, details: String) async throws {
        var body: [String: Any] = ["app": true, "reason": reason]
        if !details.isEmpty { body["details"] = String(details.prefix(1000)) }
        let _: AnyCodable = try await send("POST", "/v1/apps/\(appId)/reports", body: body)
    }
}

@MainActor
enum Ask {
    /// Yes, no, or nil if the question couldn't be shown (then nothing is saved and it's asked again).
    static func permission(_ title: String, _ message: String, yes: String, no: String) async -> Bool? {
        // Automated runs can't tap: LineformAnswer = yes | no.
        if let fixed = testArgument("LineformAnswer") { return fixed == "yes" }
        return await withCheckedContinuation { c in
            NativeUI.dialog(kind: "alert", title: title, message: message, buttons: [.init(id: "no", label: no, style: "cancel"), .init(id: "yes", label: yes, style: nil)]) {
                c.resume(returning: $0.map { $0 == "yes" })
            }
        }
    }

    /// The first time you open an app someone else made.
    static func profile(app: AppSummary, me: Me?) async -> Bool? {
        let shown = me.map { "It would see “\($0.name)”\($0.picture == nil ? "" : " and your picture"). " } ?? ""
        let maker = app.ownerName.map { " Either way, \($0) made it and can read what you save in it." } ?? ""
        return await permission("Share your name and picture with \(app.name)?", "\(shown)Without it, you're “Someone” there.\(maker)", yes: "Share", no: "Don't share")
    }
}

/// The switches for one app, on its settings and About pages. Shows nothing for an app that gets nothing.
struct PermissionsSection: View {
    let app: AppSummary
    @EnvironmentObject private var session: Session
    @EnvironmentObject private var host: AppHost
    @State private var current: AppPermissions?
    @State private var error: String?

    private var rows: [(name: String, label: String, on: Bool)] {
        guard let current else { return [] }
        return [
            app.role == "owner" ? nil : ("profile", "Your name and picture", current.profile == true),
            app.capabilities?.device.contains("location") == true ? ("location", "Your location", current.location == true) : nil,
            current.reminders == nil ? nil : ("reminders", "Reminders", current.reminders == true),
        ].compactMap { $0 }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !rows.isEmpty {
                SettingsGroup("What \(app.name) gets") {
                    ForEach(Array(rows.enumerated()), id: \.element.name) { i, row in
                        if i > 0 { Divider() }
                        HStack {
                            Text(row.label).font(.hub(size: 16, weight: .medium))
                            Spacer()
                            HubToggle(isOn: Binding(get: { row.on }, set: { on in Task { await set(row.name, on) } })).accessibilityLabel(row.label)
                        }
                        .frame(height: 50)
                    }
                }
            }
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
        }
        .task { current = try? await session.api.permissions(appId: app.id) }
    }

    private func set(_ name: String, _ on: Bool) async {
        do {
            let new = try await session.api.setPermission(name, on, appId: app.id)
            current = new
            error = nil
            if name == "reminders", !on { await Reminders.shared.removeAll(appId: app.id) }
            // Location and reminders apply at once; a running app learns about your name when it starts again.
            host.running[app.id]?.bridge?.permissions = new
        } catch { self.error = error.localizedDescription }
    }
}

/// Reporting the app itself. Only Lineform's moderators see it.
struct ReportAppForm: View {
    let app: AppSummary
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var sent = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 0) {
            PageBar(title: "Report \(app.name)") { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                    if sent {
                        Label("Report sent. Thanks.", systemImage: "checkmark").font(.hub(size: 16, weight: .semibold))
                    } else {
                        ReportFields(accent: .brand, note: "It goes to \(Brand.name). The people who run \(app.name) aren't told.") { reason, details in
                            do {
                                try await session.api.reportApp(app.id, reason: reason, details: details)
                                sent = true
                                error = nil
                            } catch { self.error = error.localizedDescription }
                        }
                    }
                }
                .padding(.horizontal, 20)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
    }
}
