import CoreLocation
import UIKit
import WebKit

/// The hub's side of the bridge protocol (docs/sdk.md) for one running app. The SDK posts through
/// `window.webkit.messageHandlers.lineform`; replies go back through `window.__lineformReceive(...)`.
/// Apps are untrusted: only known message types are acted on, and the app only ever gets its own app token.
@MainActor
final class AppBridge: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?
    let appId: String
    let appName: String
    let role: String
    var deploymentNumber: Int
    let user: AppUser?
    /// What the person lets this app have (ADR-046). Previews don't save the answers.
    var permissions = AppPermissions()
    private var asking: Task<Bool, Never>?
    let apiUrl: String
    /// Device features the app declared in lineform.json; anything else is refused.
    let device: [String]
    private let api: API
    private lazy var locator = Locator()
    private(set) var appToken: String
    private var tokenExpiresAt: String

    /// "prod", or "preview" for live-preview sessions.
    var env = "prod"
    /// The app's color (people sheets use it).
    var accent: String?
    /// The group this session is in, for apps with "sharing": "groups" (ADR-034; "spaces" was their first name).
    var space: SpaceRef?
    /// Reopens the app in another group (set by AppHost).
    var onOpenSpace: (String) async throws -> Void = { _ in }
    /// How to get a fresh app token; defaults to the app's own (live preview swaps in its own).
    lazy var refresh: () async throws -> TokenResponse = { [weak self, api, appId] in try await api.refreshToken(appId: appId, spaceId: self?.space?.id) }
    var onHome: () -> Void = {}
    var onTitle: (String) -> Void = { _ in }
    var onStarted: () -> Void = {}
    var onPrivacyChanged: () -> Void = {}
    var onAppError: (String) -> Void = { _ in }
    var onConsole: (_ level: String, _ text: String) -> Void = { _, _ in }

    init(appId: String, appName: String, role: String, deploymentNumber: Int, user: AppUser?, apiUrl: String, device: [String], api: API, token: String, expiresAt: String) {
        self.appId = appId
        self.appName = appName
        self.role = role
        self.deploymentNumber = deploymentNumber
        self.user = user
        self.apiUrl = apiUrl
        self.device = device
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

    /// Says who the app's server connected the person with, if it's the app on screen (previews connect nobody).
    func checkIntroductions() {
        guard env == "prod", webView?.window != nil else { return }
        Task { await Introductions.check(api: api, appId: appId, appName: appName, accent: accent) { [weak self] in self?.webView?.window != nil } }
    }

    private func handle(type: String, id: String, payload: [String: Any]?) {
        switch type {
        case "hello":
            send(["type": "init", "payload": initPayload()])
            onStarted()
        case "token.refresh":
            Task {
                do {
                    let fresh = try await refresh()
                    appToken = fresh.appToken
                    tokenExpiresAt = fresh.appTokenExpiresAt
                    reply(to: id, ["token": appToken, "tokenExpiresAt": tokenExpiresAt])
                } catch {
                    if (error as? APIError)?.code == "privacy_changed" { onPrivacyChanged() }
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
        case "device.location":
            guard device.contains("location") else {
                reply(to: id, ["error": ["code": "not_declared", "message": "Add \"device\": [\"location\"] to lineform.json to use location"]])
                return
            }
            Task {
                guard await may(\.location, "location", "Let \(appName) use your location?") else {
                    return reply(to: id, ["error": ["code": "permission_denied", "message": "Location is off for \(appName). It can be turned on in the app's settings."]])
                }
                do {
                    let l = try await locator.current()
                    reply(to: id, ["latitude": l.coordinate.latitude, "longitude": l.coordinate.longitude, "accuracy": l.horizontalAccuracy])
                } catch let e as Locator.Failure {
                    reply(to: id, ["error": ["code": e.code, "message": e.message]])
                } catch {
                    reply(to: id, ["error": ["code": "location_unavailable", "message": error.localizedDescription]])
                }
            }
        case "console":
            if env == "preview", let level = payload?["level"] as? String, let text = payload?["text"] as? String {
                onConsole(level, String(text.prefix(2000)))
            }
        case "haptics.impact":
            log("bridge \(type) \(payload?["style"] ?? "")")
            NativeUI.impact(payload?["style"] as? String ?? "light", in: webView)
        case "haptics.notification":
            log("bridge \(type) \(payload?["type"] ?? "")")
            NativeUI.notification(payload?["type"] as? String ?? "success", in: webView)
        case "haptics.selection":
            log("bridge \(type)")
            NativeUI.selection(in: webView)
        case "ui.dialog":
            // Validated like the web shell does (packages/bridge/src/schemas.ts): bounded text, 1–6 buttons.
            let buttons = ((payload?["buttons"] as? [[String: Any]]) ?? []).prefix(6).compactMap { b -> NativeUI.Button? in
                guard let id = b["id"] as? String, let label = b["label"] as? String, !id.isEmpty, !label.isEmpty else { return nil }
                return NativeUI.Button(id: String(id.prefix(40)), label: String(label.prefix(40)), style: b["style"] as? String)
            }
            guard !buttons.isEmpty else {
                reply(to: id, ["error": ["code": "invalid", "message": "A dialog needs at least one button"]])
                return
            }
            NativeUI.dialog(kind: payload?["kind"] as? String, title: (payload?["title"] as? String).map { String($0.prefix(120)) },
                            message: (payload?["message"] as? String).map { String($0.prefix(1000)) }, buttons: Array(buttons)) { [weak self] tapped in
                self?.reply(to: id, ["buttonId": tapped as Any])
            }
        case "photos.pick":
            let camera = payload?["source"] as? String == "camera"
            let size = min(4096, max(256, payload?["maxDimension"] as? Int ?? 2048))
            PhotoPicker.pick(camera: camera, multiple: payload?["multiple"] as? Bool ?? false, maxDimension: size) { [weak self] photos in
                self?.reply(to: id, ["photos": photos.map { ["name": $0.name, "type": "image/jpeg", "width": $0.width, "height": $0.height, "base64": $0.base64] }])
            }
        case "ui.share":
            let text = (payload?["text"] as? String).map { String($0.prefix(4000)) }
            let url = (payload?["url"] as? String).flatMap(URL.init(string:)).flatMap { ["http", "https"].contains($0.scheme ?? "") ? $0 : nil }
            guard text != nil || url != nil else {
                reply(to: id, ["error": ["code": "invalid", "message": "Share text or a URL"]])
                return
            }
            NativeUI.share(text: text, url: url) { [weak self] completed in self?.reply(to: id, ["completed": completed]) }
        case "ui.open":
            guard let url = (payload?["url"] as? String).flatMap(URL.init(string:)), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil else {
                return reply(to: id, ["error": ["code": "invalid", "message": "Only http and https links can be opened"]])
            }
            // Only the app on screen, and one page at a time: an app in the background can't send anyone anywhere.
            guard webView?.window != nil else { return reply(to: id, ["opened": false]) }
            NativeUI.open(url) { [weak self] opened in self?.reply(to: id, ["opened": opened]) }
        case "people.request", "people.accept", "people.decline", "people.disconnect":
            // Apps' own people screens: done right away, with a notice so it never happens unseen.
            guard webView?.window != nil else { return reply(to: id, ["error": ["code": "not_visible", "message": "Open the app first"]]) }
            guard let person = payload?["id"] as? String, !person.isEmpty, person.count <= 64 else {
                return reply(to: id, ["error": ["code": "invalid", "message": "Who? Pass someone's id from lineform.members()"]])
            }
            Task {
                do {
                    reply(to: id, try await PeopleActions.run(String(type.dropFirst("people.".count)), id: person, api: api, appId: appId, appName: appName))
                } catch let e as APIError {
                    reply(to: id, ["error": ["code": e.code, "message": e.message]])
                } catch {
                    reply(to: id, ["error": ["code": "failed", "message": error.localizedDescription]])
                }
            }
        case "people.changed":
            checkIntroductions()
        case "people.pick", "people.invite", "people.connect", "people.open", "people.report":
            // The hub's own screens (People.swift): the app gets only what the person chose. Only the app on screen.
            guard webView?.window != nil else { return reply(to: id, ["error": ["code": "not_visible", "message": "Open the app first"]]) }
            let request: PeopleRequest
            switch type {
            case "people.pick":
                request = .pick(title: (payload?["title"] as? String).map { String($0.prefix(80)) }, multiple: payload?["multiple"] as? Bool ?? false,
                                connections: payload?["include"] as? String == "connections")
            case "people.invite":
                request = .invite(SheetText(payload))
            case "people.open":
                request = .manage(SheetText(payload))
            default:
                guard let person = payload?["id"] as? String, !person.isEmpty, person.count <= 64 else {
                    return reply(to: id, ["error": ["code": "invalid", "message": "Who? Pass someone's id from lineform.members()"]])
                }
                if type == "people.report" {
                    let item = (payload?["item"] as? [String: Any]).flatMap { i -> ReportedItem? in
                        guard let collection = i["collection"] as? String, let id = i["id"] as? String, collection.count <= 40, id.count <= 64 else { return nil }
                        return ReportedItem(collection: collection, id: id)
                    }
                    request = .report(id: person, item: item)
                } else {
                    request = .connect(id: person, SheetText(payload))
                }
            }
            PeopleSheets.present(request, api: api, appId: appId, appName: appName, space: space, accent: accent) { [weak self] result in self?.reply(to: id, result) }
        case "spaces.open":
            guard let space = payload?["id"] as? String, !space.isEmpty, space.count <= 64 else {
                return reply(to: id, ["error": ["code": "invalid", "message": "Which group? Pass an id from lineform.groups.list()"]])
            }
            reply(to: id, ["ok": true])
            Task { do { try await onOpenSpace(space) } catch { onAppError(error.localizedDescription) } }
        case "reminders.list":
            Task {
                let permission = await Reminders.shared.permission()
                reply(to: id, ["supported": true, "permission": permission, "reminders": Reminders.shared.list(appId: appId).map(\.payload)])
            }
        case "reminders.set":
            guard env == "prod" else { return reply(to: id, ["error": ["code": "preview", "message": "Reminders are off in previews (they'd write test data from the lock screen)"]]) }
            guard let payload, let rule = ReminderRule(payload: payload) else {
                return reply(to: id, ["error": ["code": "invalid", "message": "That reminder rule isn't valid (see docs/sdk.md)"]])
            }
            Task {
                guard await may(\.reminders, "reminders", "Let \(appName) send you reminders?") else {
                    return reply(to: id, ["error": ["code": "permission_denied", "message": "Reminders are off for \(appName). They can be turned on in the app's settings."]])
                }
                do {
                    try await Reminders.shared.set(rule, appId: appId, appName: appName)
                    reply(to: id, ["ok": true])
                } catch let e as APIError {
                    reply(to: id, ["error": ["code": e.code, "message": e.message]])
                }
            }
        case "reminders.markDone":
            guard let rule = payload?["id"] as? String else { return }
            let date = (payload?["date"] as? String).flatMap { $0.range(of: "^\\d{4}-\\d{2}-\\d{2}$", options: .regularExpression) != nil ? $0 : nil } ?? Reminders.day()
            Task {
                await Reminders.shared.markDone(appId: appId, ruleId: rule, date: date)
                reply(to: id, ["ok": true])
            }
        case "reminders.remove":
            guard let rule = payload?["id"] as? String else { return }
            Task {
                await Reminders.shared.remove(appId: appId, ruleId: rule)
                reply(to: id, ["ok": true])
            }
        default:
            break // unknown types are ignored (docs/sdk.md)
        }
    }

    /// Whether the person lets this app do something, asking the first time. One question at a time.
    private func may(_ key: WritableKeyPath<AppPermissions, Bool?>, _ name: String, _ question: String) async -> Bool {
        if let asking { _ = await asking.value }
        if let known = permissions[keyPath: key] { return known }
        let task = Task { () -> Bool in
            guard let answer = await Ask.permission(question, "You can change this later in the app's settings.", yes: "Allow", no: "Don't allow") else { return false }
            permissions[keyPath: key] = answer
            if env == "prod" { _ = try? await api.setPermission(name, answer, appId: appId) }
            return answer
        }
        asking = task
        defer { asking = nil }
        return await task.value
    }

    private func initPayload() -> [String: Any] {
        let insets = webView?.safeAreaInsets ?? .zero
        let dark = webView?.traitCollection.userInterfaceStyle == .dark
        // No email: apps aren't given addresses (ADR-046).
        let who: [String: Any] = ["id": user?.id ?? "", "displayName": user?.displayName ?? NSNull(), "email": "", "picture": user?.picture ?? NSNull()]
        return [
            "token": appToken,
            "tokenExpiresAt": tokenExpiresAt,
            "apiUrl": apiUrl,
            "user": who,
            "app": ["id": appId, "name": appName, "role": role, "env": env, "deploymentNumber": deploymentNumber],
            "surface": "ios",
            "theme": dark ? "dark" : "light",
            "safeArea": ["top": insets.top, "right": insets.right, "bottom": insets.bottom, "left": insets.left],
            "locale": Locale.current.identifier.replacingOccurrences(of: "_", with: "-"),
        ].merging(space.map { ["space": ["id": $0.id, "name": $0.name]] } ?? [:]) { a, _ in a }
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
        webView?.evaluateJavaScript("window.__lineformReceive && window.__lineformReceive(\(json))")
    }
}

/// One-shot location for apps that declare it. iOS asks once for the whole hub ("while using"); after that, the app's
/// declaration (shown in its info) is what decides.
@MainActor
final class Locator: NSObject, CLLocationManagerDelegate {
    struct Failure: Error { let code: String; let message: String }

    private let manager = CLLocationManager()
    private var waiting: [CheckedContinuation<CLLocation, Error>] = []

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func current() async throws -> CLLocation {
        if let recent = manager.location, recent.timestamp.timeIntervalSinceNow > -60 { return recent }
        return try await withCheckedThrowingContinuation { continuation in
            waiting.append(continuation)
            if waiting.count == 1 { request() }
        }
    }

    private func request() {
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization() // continues in locationManagerDidChangeAuthorization
        case .denied, .restricted: finish(.failure(Failure(code: "permission_denied", message: "Location is off for \(Brand.name). Turn it on in Settings.")))
        default: manager.requestLocation()
        }
    }

    private func finish(_ result: Result<CLLocation, Error>) {
        let all = waiting
        waiting = []
        all.forEach { $0.resume(with: result) }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in if !self.waiting.isEmpty, manager.authorizationStatus != .notDetermined { self.request() } }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let last = locations.last else { return }
        Task { @MainActor in self.finish(.success(last)) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let message = error.localizedDescription
        Task { @MainActor in self.finish(.failure(Failure(code: "location_unavailable", message: message))) }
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
