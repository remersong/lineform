import AuthenticationServices
import UIKit

/// Google sign-in through Apple's secure browser sheet: the server runs the Google flow and finishes at
/// lineform://auth?token=…, which ASWebAuthenticationSession hands back to the hub only (not to other apps).
@MainActor
final class GoogleSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private static var current: GoogleSignIn? // kept alive while the sheet is up
    private var session: ASWebAuthenticationSession?

    static func run(server: URL) async throws -> String {
        let flow = GoogleSignIn()
        current = flow
        defer { current = nil }
        var start = URLComponents(url: server.appendingPathComponent("/v1/auth/google/start"), resolvingAgainstBaseURL: false)!
        start.queryItems = [URLQueryItem(name: "surface", value: "ios")]
        let callback: URL = try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: start.url!, callbackURLScheme: "lineform") { url, error in
                if let url { continuation.resume(returning: url) } else { continuation.resume(throwing: error ?? CancellationError()) }
            }
            session.presentationContextProvider = flow
            session.prefersEphemeralWebBrowserSession = false // stay signed in to Google for next time
            flow.session = session
            session.start()
        }
        guard callback.host == "auth", let token = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "token" })?.value else {
            throw APIError(status: 400, code: "signin", message: "Sign-in didn't finish. Try again.")
        }
        return token
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
        }
    }
}
