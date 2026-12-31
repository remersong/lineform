import AuthenticationServices
import Foundation
import Security

/// Where the hub connects. Only development builds can point at another server or sign in without Google.
enum Server {
    static let live = "https://lineform.remersong.workers.dev"
    #if DEBUG
    static var initial: String { UserDefaults.standard.string(forKey: "LineformAPI") ?? "http://localhost:8787" }
    static func remember(_ server: String) { UserDefaults.standard.set(server, forKey: "LineformAPI") }
    #else
    static let initial = live
    static func remember(_ server: String) {}
    #endif
}

/// A launch argument for automated runs (run.sh). Development builds only: some skip questions people have to answer themselves.
func testArgument(_ name: String) -> String? {
    #if DEBUG
    UserDefaults.standard.string(forKey: name)
    #else
    nil
    #endif
}

/// Who's signed in. The session token lives in the Keychain; apps never see it (docs/security.md, invariant 1).
@MainActor
final class Session: ObservableObject {
    enum State { case loading, signedOut, signedIn }

    @Published private(set) var state: State = .loading
    @Published private(set) var me: Me?
    @Published var serverURL: String

    private(set) var api: API

    init() {
        let server = Server.initial
        serverURL = server
        api = API(baseURL: URL(string: server)!, token: Keychain.read())
    }

    func restore() async {
        guard api.token != nil else { state = .signedOut; return }
        do {
            me = try await api.me()
            state = .signedIn
        } catch let e as APIError where e.isOffline {
            state = .signedIn // keep the session; the library works from cache until we're back online
        } catch {
            Keychain.delete()
            api.token = nil
            state = .signedOut
        }
    }

    #if DEBUG
    func signIn(email: String, server: String) async throws {
        try await start(server: server) { try await API(baseURL: $0, token: nil).devLogin(email: email) }
    }
    #endif

    /// Google sign-in (servers that offer it), through Apple's secure sign-in sheet.
    func signInWithGoogle(server: String) async throws {
        try await start(server: server) { try await GoogleSignIn.run(server: $0) }
    }

    func signInWithApple(_ authorization: ASAuthorization, nonce: String, server: String) async throws {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let token = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }) else {
            throw APIError(status: 400, code: "signin", message: "Sign-in didn't finish. Try again.")
        }
        // Apple gives the name the first time only.
        let name = credential.fullName.map { PersonNameComponentsFormatter().string(from: $0) }
        try await start(server: server) { try await API(baseURL: $0, token: nil).appleLogin(identityToken: token, nonce: nonce, name: name) }
    }

    /// App Review's own account (ADR-048).
    func signInAsReviewer(username: String, password: String, server: String) async throws {
        try await start(server: server) { try await API(baseURL: $0, token: nil).reviewLogin(username: username, password: password) }
    }

    /// Gets a session token from a server and signs in with it.
    private func start(server: String, token: (URL) async throws -> String) async throws {
        guard let url = URL(string: server.trimmingCharacters(in: .whitespaces)) else {
            throw APIError(status: 400, code: "invalid", message: "That server address isn't valid")
        }
        let token = try await token(url)
        let candidate = API(baseURL: url, token: token)
        me = try await candidate.me()
        Keychain.save(token)
        Server.remember(server)
        serverURL = server
        api = candidate
        state = .signedIn
    }

    /// After changing your profile.
    func set(_ me: Me) { self.me = me }

    func signOut() async {
        await api.logout()
        forget()
    }

    /// Signed out on this phone, without asking the server (the account is gone).
    func forget() {
        Keychain.delete()
        api.token = nil
        me = nil
        state = .signedOut
    }
}

enum Keychain {
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "dev.lineform.hub",
        kSecAttrAccount as String: "session",
    ]

    static func save(_ token: String) {
        delete()
        var item = query
        item[kSecValueData as String] = Data(token.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        let status = SecItemAdd(item as CFDictionary, nil)
        if status != errSecSuccess { log("keychain save failed (\(status)); you'll need to sign in again next launch") }
    }

    static func read() -> String? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete() {
        SecItemDelete(query as CFDictionary)
    }
}
