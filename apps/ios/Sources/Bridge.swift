import UIKit
import WebKit

/// The hub's side of the bridge protocol (docs/sdk.md) for one running app. The SDK posts through
/// `window.webkit.messageHandlers.euclid`; replies go back through `window.__euclidReceive(...)`.
/// Apps are untrusted: only known message types are acted on, and the app only ever gets its own app token.
@MainActor
final class AppBridge: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?
    let appId: String
    let appName: String
    let role: String
    let deploymentNumber: Int
    let user: Me?
    let apiUrl: String
    private let api: API
    private(set) var appToken: String
    private var tokenExpiresAt: String

    var onHome: () -> Void = {}
    var onTitle: (String) -> Void = { _ in }
    var onStarted: () -> Void = {}
    var onAppError: (String) -> Void = { _ in }

    init(appId: String, appName: String, role: String, deploymentNumber: Int, user: Me?, apiUrl: String, api: API, token: String, expiresAt: String) {
        self.appId = appId
        self.appName = appName
        self.role = role
        self.deploymentNumber = deploymentNumber
        self.user = user
        self.apiUrl = apiUrl
        self.api = api
        appToken = token
        tokenExpiresAt = expiresAt
    }

    nonisolated func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], body["v"] as? Int == 1,
              let type = body["type"] as? String, let id = body["id"] as? String, id.count <= 64 else { return }
        let payload = body["payload"] as? [String: Any]
        Task { @MainActor in self.handle(type: type, id: id, payload: payload) }
    }

    private func handle(type: String, id: String, payload: [String: Any]?) {
        switch type {
        case "hello":
            send(["type": "init", "payload": initPayload()])
            onStarted()
        case "token.refresh":
            Task {
                do {
                    let fresh = try await api.refreshToken(appId: appId)
                    appToken = fresh.appToken
                    tokenExpiresAt = fresh.appTokenExpiresAt
                    reply(to: id, ["token": appToken, "tokenExpiresAt": tokenExpiresAt])
                } catch {
                    reply(to: id, ["error": ["code": "token_refresh_failed", "message": error.localizedDescription]])
                }
            }
        case "shell.home":
            onHome()
        case "shell.setTitle":
            if let title = payload?["title"] as? String { onTitle(String(title.prefix(80))) }
        case "error.report":
            let message = (payload?["message"] as? String).map { String($0.prefix(2000)) } ?? "Unknown error"
            onAppError(message)
            if payload?["recorded"] as? Bool != true, !appToken.isEmpty {
                let stack = payload?["stack"] as? String
                Task { await api.reportError(appToken: appToken, message: message, stack: stack) }
            }
        case "reminders.list":
            reply(to: id, ["supported": false, "permission": "undetermined", "reminders": []])
        case "reminders.set", "reminders.markDone", "reminders.remove":
            reply(to: id, ["error": ["code": "unsupported", "message": "Reminders aren't available yet"]])
        default:
            break // unknown types are ignored (docs/sdk.md)
        }
    }

    private func initPayload() -> [String: Any] {
        let insets = webView?.window?.safeAreaInsets ?? .zero
        let dark = webView?.traitCollection.userInterfaceStyle == .dark
        return [
            "token": appToken,
            "tokenExpiresAt": tokenExpiresAt,
            "apiUrl": apiUrl,
            "user": ["id": user?.id ?? "", "displayName": user?.displayName as Any, "email": user?.email ?? ""],
            "app": ["id": appId, "name": appName, "role": role, "env": "prod", "deploymentNumber": deploymentNumber],
            "surface": "ios",
            "theme": dark ? "dark" : "light",
            "safeArea": ["top": insets.top, "right": insets.right, "bottom": insets.bottom, "left": insets.left],
            "locale": Locale.current.identifier.replacingOccurrences(of: "_", with: "-"),
        ]
    }

    func themeChanged(dark: Bool) {
        send(["type": "theme.changed", "payload": ["theme": dark ? "dark" : "light"]])
    }

    private var nextId = 0
    private func reply(to id: String, _ payload: [String: Any]) { send(["type": "reply", "replyTo": id, "payload": payload]) }

    private func send(_ message: [String: Any]) {
        nextId += 1
        var msg = message
        msg["v"] = 1
        msg["id"] = "h\(nextId)"
        guard let data = try? JSONSerialization.data(withJSONObject: msg), let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.__euclidReceive && window.__euclidReceive(\(json))")
    }
}

/// WKUserContentController retains its handlers; this breaks the cycle with the bridge.
final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}
