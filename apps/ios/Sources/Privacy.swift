import SwiftUI
import WebKit

/// Who can see what people add to an app, in words from the server (ADR-053).
struct AppPrivacy: Codable, Hashable { let sealed: Bool; let lines: [String] }

/// The page's own web view goes nowhere but its own app. A page's CSP doesn't cover navigation, so without this an app could
/// send what it knows to a site by going there.
final class StayInApp: NSObject, WKNavigationDelegate {
    /// The app's host, once it has one. Before that (a spare), and for cards, only a page this app loads itself.
    var host: String?

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(allows(action.request.url, mainFrame: action.targetFrame?.isMainFrame == true) && !action.shouldPerformDownload ? .allow : .cancel)
    }
    func allows(_ url: URL?, mainFrame: Bool) -> Bool {
        guard mainFrame, let url else { return false }
        if let host { return url.scheme == SchemeHandler.scheme && url.host == host }
        return url.absoluteString == "about:blank"
    }
}

/// A web view that runs people's code: it can't leave its app, and starts with the guard (packages/contracts/src/guard.ts).
final class AppWebView: WKWebView {
    let stay = StayInApp()
    private static let guardScript = Bundle.main.url(forResource: "guard", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        guard let source = Self.guardScript else { fatalError("guard.js is missing from the app") }
        configuration.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        super.init(frame: frame, configuration: configuration)
        navigationDelegate = stay
        allowsLinkPreview = false // a preview loads the link's site
    }
    required init?(coder: NSCoder) { fatalError() }
}

/// Something the people who run an app did.
struct Did: Decodable, Identifiable {
    let id: Int; let kind: String; let detail: String?; let at: String; let by: String
    var text: String {
        switch kind {
        case "live": "\(by) made version \(detail ?? "") live"
        case "admin": "\(by) made someone an admin"
        case "not_admin": "\(by) made an admin a member"
        case "removed": "\(by) removed someone"
        case "download": "\(by) downloaded the data they can see"
        case "secret": "\(by) set the key “\(detail ?? "")”"
        default: "\(by) changed something"
        }
    }
}

extension API {
    func activity(appId: String) async throws -> [Did] {
        struct R: Decodable { let activity: [Did] }
        let r: R = try await send("GET", "/v1/apps/\(appId)/activity")
        return r.activity
    }
    /// Yes to a live version that shows more than the last one they said yes to.
    func agree(appId: String, deploymentId: String) async throws { try await sendNoContent("POST", "/v1/apps/\(appId)/agree", body: ["deploymentId": deploymentId]) }
    /// What they added to an app, as a file.
    func myData(app: AppSummary) async throws -> URL {
        let data: JSONValue = try await send("GET", "/v1/apps/\(app.id)/my-data", timeout: 60)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(app.slug)-my-data.json")
        try encoder.encode(data).write(to: file, options: .completeFileProtection)
        return file
    }
}

/// On an app's settings and About pages: who can see what, what the people who run it did, and a copy of your own things.
struct PrivacySection: View {
    let app: AppSummary
    @EnvironmentObject private var session: Session
    @State private var activity: [Did]?
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            SettingsGroup("Who can see what you add") {
                if let lines = app.privacy?.lines, !lines.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(lines, id: \.self) { Text($0).font(.hub(size: 15)).fixedSize(horizontal: false, vertical: true) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 14)
                    Divider()
                }
                MenuRow(glyph: "download", label: saving ? "Getting it…" : "Save what you added", first: true) { Task { await save() } }.disabled(saving)
            }
            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
            if let activity, !activity.isEmpty {
                SettingsGroup("What the people who run it did") {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(activity.prefix(8)) { a in
                            VStack(alignment: .leading, spacing: 1) {
                                Text(a.text).font(.hub(size: 15))
                                Text(String(a.at.prefix(10))).font(.hub(size: 12)).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 14)
                }
                .padding(.top, 14)
            }
        }
        .task { activity = try? await session.api.activity(appId: app.id) }
    }

    private func save() async {
        saving = true
        defer { saving = false }
        do {
            let file = try await session.api.myData(app: app)
            NativeUI.share(files: [file]) { _ in try? FileManager.default.removeItem(at: file) }
            error = nil
        } catch { self.error = error.localizedDescription }
    }
}

extension Ask {
    /// The live version shows more than the last one they said yes to. It doesn't open until they say yes.
    static func wider(app: AppSummary, changes: [String]) async -> Bool {
        await permission("\(app.name) changed who can see what you add", changes.joined(separator: "\n\n") + "\n\nWhat you already added is still shown only to the people who could see it before.",
                         yes: "OK, open it", no: "Not now") == true
    }
    /// Before joining: who can see what they add, and who it's for if that's older people.
    static func join(_ invite: InviteView) async -> Bool {
        var parts = invite.privacy?.lines ?? []
        if let age = invite.ageRating, age > 13 {
            let has = invite.contains ?? []
            parts.insert("For people \(age) and over\(has.isEmpty ? "" : ": it has \(has.formatted(.list(type: .and)))").", at: 0)
        }
        return await permission("Join \(invite.app.name)?", parts.joined(separator: "\n\n"), yes: "Join", no: "Not now") == true
    }
}
