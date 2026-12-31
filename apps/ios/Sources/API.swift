import Foundation

/// The Lineform HTTP API (docs/api.md), as the hub uses it: a session bearer token for account routes, app tokens
/// only for what an app's own bridge needs.
struct APIError: LocalizedError {
    let status: Int
    let code: String
    let message: String
    var details: [String] = []
    /// With "privacy_changed": the version to say yes to.
    var deploymentId: String?
    var errorDescription: String? { message }
    var isOffline: Bool { status == 0 }
}

/// What an app connects to (ADR-025), shown before and while people use it.
struct Capabilities: Codable, Hashable {
    let connects: [String]
    let services: [String]
    let reads: [String]
    let device: [String]
}

struct Me: Decodable {
    let id: String; let email: String; let displayName: String?
    let about: String?; let picture: String?
    /// Whether apps show on your profile; nil until you've chosen (none do).
    let showApps: Bool?
    let friendRequests: Bool?
    /// The highest age rating they may open (ADR-052); nil until they've said when they were born.
    let ageGroup: Int?
    var needsAge: Bool { ageGroup == nil }
    var needsName: Bool { (displayName ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    var name: String { displayName ?? String(email.prefix { $0 != "@" }) }
}

struct AppSummary: Codable, Identifiable, Hashable {
    let id: String
    let slug: String
    let name: String
    let icon: String?
    let color: String?
    let role: String
    let liveDeploymentId: String?
    let liveDeploymentNumber: Int?
    let capabilities: Capabilities?
    /// Your live-preview build from the desktop app or web editor, if any.
    let devBuild: DevBuildInfo?
    /// The icon maker's design (ADR-030); nil draws the manifest icon and color.
    var iconDesign: IconDesign?
    /// The live version has a library card (ADR-029).
    var hasCard: Bool?
    /// Who made it.
    var ownerName: String?
    /// Who it's for (nil: its maker hasn't said what's in it), what makes it so, and what keeps this person out of it.
    var ageRating: Int?
    var contains: [String]?
    var raised: Bool?  // a moderator set it above what the maker said
    var blocked: String?
    /// nil from an older saved library, or before a version is live.
    var privacy: AppPrivacy?
    /// Set for your own copy of someone's app.
    var copy: Copied?
    struct Copied: Codable, Hashable {}

    private enum CodingKeys: String, CodingKey { case id, slug, name, icon, color, role, liveDeploymentId, liveDeploymentNumber, capabilities, devBuild, iconDesign, hasCard, ownerName, ageRating, contains, raised, blocked, privacy, copy }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        slug = try c.decode(String.self, forKey: .slug)
        name = try c.decode(String.self, forKey: .name)
        icon = try c.decodeIfPresent(String.self, forKey: .icon)
        color = try c.decodeIfPresent(String.self, forKey: .color)
        role = try c.decode(String.self, forKey: .role)
        liveDeploymentId = try c.decodeIfPresent(String.self, forKey: .liveDeploymentId)
        liveDeploymentNumber = try c.decodeIfPresent(Int.self, forKey: .liveDeploymentNumber)
        capabilities = try c.decodeIfPresent(Capabilities.self, forKey: .capabilities)
        devBuild = try c.decodeIfPresent(DevBuildInfo.self, forKey: .devBuild)
        // A design this hub doesn't understand (an older or newer format) falls back to icon + color.
        iconDesign = try? c.decodeIfPresent(IconDesign.self, forKey: .iconDesign)
        hasCard = try c.decodeIfPresent(Bool.self, forKey: .hasCard)
        ownerName = try c.decodeIfPresent(String.self, forKey: .ownerName)
        ageRating = try c.decodeIfPresent(Int.self, forKey: .ageRating)
        contains = try c.decodeIfPresent([String].self, forKey: .contains)
        raised = try c.decodeIfPresent(Bool.self, forKey: .raised)
        blocked = try c.decodeIfPresent(String.self, forKey: .blocked)
        privacy = try? c.decodeIfPresent(AppPrivacy.self, forKey: .privacy)
        copy = try? c.decodeIfPresent(Copied.self, forKey: .copy)
    }
}

struct DevBuildInfo: Codable, Hashable { let build: Int; let updatedAt: String }

#if LIVE_PREVIEWS
/// A live-preview build: the files themselves (base64) plus a preview-data token.
struct DevBuildResponse: Decodable {
    struct File: Decodable { let path: String; let contentType: String; let sha256: String; let base64: String }
    let build: Int
    let files: [File]
    let csp: String?
    let capabilities: Capabilities?
    let role: String
    let appToken: String
    let appTokenExpiresAt: String
}

struct DevBuildStatus: Decodable { let build: Int; let appToken: String?; let appTokenExpiresAt: String? }
#endif

struct AppsResponse: Codable { let owned: [AppSummary]; let shared: [AppSummary] }

struct FileEntry: Codable, Hashable { let path: String; let sha256: String; let size: Int; let contentType: String }

struct LaunchResponse: Decodable {
    struct Deployment: Decodable { let id: String; let number: Int }
    struct Bundle: Decodable { let baseUrl: String; let files: [FileEntry] }
    let deployment: Deployment
    let env: String
    let role: String
    let bundle: Bundle
    let csp: String?
    let capabilities: Capabilities?
    let appToken: String
    let appTokenExpiresAt: String
    /// Apps with "sharing": "groups" (ADR-034): the group this session is in.
    let space: SpaceRef?
    let permissions: AppPermissions
    let user: AppUser
}

struct SpaceRef: Decodable { let id: String; let name: String }

struct TokenResponse: Decodable { let appToken: String; let appTokenExpiresAt: String }
private struct NewSession: Decodable { let token: String }
/// Accepts any JSON value (for responses we only need to succeed).
struct AnyCodable: Decodable {
    init(from decoder: Decoder) throws { _ = try? decoder.singleValueContainer() }
}
private struct Empty: Decodable {}

final class API {
    let baseURL: URL
    var token: String?

    init(baseURL: URL, token: String?) {
        self.baseURL = baseURL
        self.token = token
    }

    func send<T: Decodable>(_ method: String, _ path: String, body: [String: Any]? = nil, raw: Data? = nil, bearer: String? = nil, timeout: TimeInterval = 15) async throws -> T {
        // appendingPathComponent would escape a query string's "?".
        let url = path.contains("?") ? URL(string: baseURL.absoluteString.replacingOccurrences(of: "/+$", with: "", options: .regularExpression) + path)! : baseURL.appendingPathComponent(path)
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = timeout
        if let auth = bearer ?? token { req.setValue("Bearer \(auth)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        if let raw { req.httpBody = raw }
        let (data, res): (Data, URLResponse)
        do {
            (data, res) = try await URLSession.shared.data(for: req)
        } catch {
            throw Self.transportError(error)
        }
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        if status == 204 || status == 202, let empty = Empty() as? T { return empty }
        guard (200..<300).contains(status) else {
            let err = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? [String: Any]
            throw APIError(status: status, code: err?["code"] as? String ?? "http_error", message: err?["message"] as? String ?? "HTTP \(status)",
                           details: err?["details"] as? [String] ?? [], deploymentId: err?["deploymentId"] as? String)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// For routes that answer 204 with no body.
    func sendNoContent(_ method: String, _ path: String, body: [String: Any]? = nil) async throws { let _: Empty = try await send(method, path, body: body) }

    // MARK: Account

    struct Methods: Decodable { let dev: Bool; let google: Bool; let apple: Bool?; let review: Bool? }
    func methods() async throws -> Methods { try await send("GET", "/v1/auth/methods", timeout: 8) }
    func appleLogin(identityToken: String, nonce: String, name: String?) async throws -> String {
        var body = ["identityToken": identityToken, "nonce": nonce]
        if let name, !name.isEmpty { body["name"] = String(name.prefix(80)) }
        let r: NewSession = try await send("POST", "/v1/auth/apple", body: body)
        return r.token
    }
    /// App Review's own account (ADR-048).
    func reviewLogin(username: String, password: String) async throws -> String {
        let r: NewSession = try await send("POST", "/v1/auth/review-login", body: ["username": username, "password": password])
        return r.token
    }

    #if DEBUG
    func devLogin(email: String) async throws -> String {
        let r: NewSession = try await send("POST", "/v1/auth/dev-login", body: ["email": email, "surface": "ios"])
        return r.token
    }
    #endif
    func me() async throws -> Me { try await send("GET", "/v1/me") }
    /// `born`: a year and month, like 1990-05. False: they're under 13, and the account is closed.
    func sayAge(born: String) async throws -> Bool {
        struct R: Decodable { let open: Bool }
        let r: R = try await send("POST", "/v1/me/age", body: ["born": born])
        return r.open
    }
    func deleteAccount(email: String) async throws { let _: Empty = try await send("DELETE", "/v1/me", body: ["email": email]) }
    /// An app's code and data as a file to keep.
    func exportApp(_ app: AppSummary) async throws -> URL {
        var req = URLRequest(url: baseURL.appendingPathComponent("/v1/apps/\(app.id)/export"))
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let data: Data, res: URLResponse
        do { (data, res) = try await URLSession.shared.data(for: req) } catch { throw Self.transportError(error) }
        guard (res as? HTTPURLResponse)?.statusCode == 200 else { throw APIError(status: 500, code: "export", message: "Couldn't get a copy of \(app.name)") }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(app.slug).json")
        try data.write(to: file)
        return file
    }
    func logout() async { let _: Empty? = try? await send("POST", "/v1/auth/logout") }

    // MARK: Apps

    func apps() async throws -> AppsResponse { try await send("GET", "/v1/apps") }
    /// A new invite link for an app (owners and admins), to send with the share sheet.
    func createInvite(appId: String, role: String = "member") async throws -> URL {
        struct Created: Decodable { let url: String }
        let r: Created = try await send("POST", "/v1/apps/\(appId)/invites", body: ["role": role])
        guard let url = URL(string: r.url) else { throw APIError(status: 500, code: "invalid", message: "The server sent a bad invite link") }
        return url
    }

    /// Joins an app with an invite link's token. `pending`: the invite needs approval, so this asked to join instead.
    func acceptInvite(token: String, connectUs: Bool = true) async throws -> (appId: String, pending: Bool) {
        struct Accepted: Decodable { let appId: String; let pending: Bool? }
        let r: Accepted = try await send("POST", "/v1/invites/\(token)/accept", body: ["connectUs": connectUs])
        return (r.appId, r.pending ?? false)
    }
    func deleteApp(id: String) async throws { let _: AnyCodable? = try? await send("DELETE", "/v1/apps/\(id)") }
    /// Quick look at one app (its live version), for deciding whether a running copy is out of date.
    func app(id: String, timeout: TimeInterval = 15) async throws -> AppSummary { try await send("GET", "/v1/apps/\(id)", timeout: timeout) }
    func launch(appId: String, spaceId: String? = nil) async throws -> LaunchResponse {
        try await send("POST", "/v1/apps/\(appId)/launch", body: spaceId.map { ["spaceId": $0] } ?? [:])
    }
    func refreshToken(appId: String, spaceId: String? = nil) async throws -> TokenResponse {
        try await send("POST", "/v1/apps/\(appId)/token", body: spaceId.map { ["spaceId": $0] } ?? [:])
    }

    /// Saves the icon maker's design (nil goes back to the manifest's icon and color). Owners and admins.
    func setIconDesign(appId: String, design: IconDesign?) async throws -> AppSummary {
        let json: Any = try design.map { try JSONSerialization.jsonObject(with: JSONEncoder().encode($0)) } ?? NSNull()
        return try await send("PATCH", "/v1/apps/\(appId)", body: ["iconDesign": json])
    }

    // MARK: Library cards (ADR-029)

    struct CardsResponse: Decodable {
        struct Entry: Decodable { let appId: String; let deploymentId: String; let data: JSONValue }
        let cards: [Entry]
    }
    /// A card's data in an app token's env (live preview: test data), with that token's lineform.json.
    func cardData(appToken: String, date: String) async throws -> JSONValue {
        struct R: Decodable { let data: JSONValue }
        let r: R = try await send("POST", "/v1/card-data", body: ["date": date], bearer: appToken, timeout: 10)
        return r.data
    }
    func cards(date: String) async throws -> CardsResponse { try await send("GET", "/v1/cards?date=\(date)", timeout: 10) }
    func cardPage(deploymentId: String) async throws -> String {
        var req = URLRequest(url: baseURL.appendingPathComponent("/v1/cards/\(deploymentId)/card.html"))
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, res) = try await URLSession.shared.data(for: req)
        guard (res as? HTTPURLResponse)?.statusCode == 200, let text = String(data: data, encoding: .utf8) else {
            throw APIError(status: (res as? HTTPURLResponse)?.statusCode ?? 0, code: "card", message: "Couldn't load the card")
        }
        return text
    }

#if LIVE_PREVIEWS
    // MARK: Live preview
    func devBuild(appId: String) async throws -> DevBuildResponse { try await send("GET", "/v1/apps/\(appId)/dev-build", timeout: 30) }
    /// Sends a preview's console lines so the desktop app and web editor can show them.
    func sendConsole(appId: String, lines: [[String: String]]) async throws {
        let _: AnyCodable = try await send("POST", "/v1/apps/\(appId)/dev-build/console", body: ["lines": lines], timeout: 5)
    }
    func devBuildStatus(appId: String, token: Bool = false) async throws -> DevBuildStatus {
        try await send("GET", "/v1/apps/\(appId)/dev-build/status\(token ? "?token=1" : "")", timeout: 5)
    }
#endif

    /// Records an app error with the app's own token (fallback when the app couldn't send it itself).
    func reportError(appToken: String, message: String, stack: String?) async {
        var body: [String: Any] = ["message": String(message.prefix(2000)), "context": ["surface": "ios", "via": "bridge"]]
        if let stack { body["stack"] = String(stack.prefix(10_000)) }
        let _: Empty? = try? await send("POST", "/v1/errors", body: body, bearer: appToken)
    }

    // MARK: Data with an app's own token (reminders: doneWhen checks and lock-screen actions)

    func documentExists(appToken: String, collection: String, id: String) async throws -> Bool {
        do {
            let _: [String: AnyCodable] = try await send("GET", "/v1/data/\(collection)/\(id)", bearer: appToken, timeout: 10)
            return true
        } catch let e as APIError where e.status == 404 {
            return false
        }
    }

    func putDocument(appToken: String, collection: String, id: String, data: [String: Any]) async throws {
        let _: [String: AnyCodable] = try await send("PUT", "/v1/data/\(collection)/\(id)", body: data, bearer: appToken, timeout: 10)
    }

    func download(_ url: URL) async throws -> Data {
        do {
            let (data, res) = try await URLSession.shared.data(from: url)
            guard (res as? HTTPURLResponse)?.statusCode == 200 else { throw APIError(status: 500, code: "download", message: "Couldn't download the app") }
            return data
        } catch let e as APIError {
            throw e
        } catch {
            throw Self.transportError(error)
        }
    }

    /// A cancelled request stays a cancellation; only real connection failures count as "offline" (which makes the
    /// hub fall back to saved copies).
    private static func transportError(_ error: Error) -> Error {
        if error is CancellationError || (error as? URLError)?.code == .cancelled { return CancellationError() }
        return APIError(status: 0, code: "offline", message: "Can't reach \(Brand.name). Check your connection.")
    }
}
