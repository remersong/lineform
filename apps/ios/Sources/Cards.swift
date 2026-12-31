import SwiftUI
import WebKit

// Library cards (ADR-029): each app's creator draws its card in src/card.tsx (React); the builder packs it into one
// self-contained card.html. The hub renders every card in one hidden web view, at the library's sizes, with the data
// GET /v1/cards read for it, and keeps a snapshot. The library shows the snapshots: cards are pictures, nothing in
// them can be tapped, and they show instantly and offline.

/// Any JSON value, to carry card data through untouched.
enum JSONValue: Codable, Hashable {
    case null, bool(Bool), number(Double), string(String), array([JSONValue]), object([String: JSONValue])
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case let .bool(b): try c.encode(b)
        case let .number(n): try c.encode(n)
        case let .string(s): try c.encode(s)
        case let .array(a): try c.encode(a)
        case let .object(o): try c.encode(o)
        }
    }
}

@MainActor
final class CardStore: ObservableObject {
    enum Size: String, Codable, CaseIterable {
        case wide, small
        var points: CGSize { self == .wide ? CGSize(width: 350, height: 236) : CGSize(width: 167, height: 196) }
    }
    /// Bumped when an app's card images change, so tiles redraw.
    @Published private(set) var version: [String: Int] = [:]
    private var images: [String: UIImage] = [:]
    private let renderer = CardRenderer()

    private let dir: URL = {
        let d = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("cards", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    private func imageFile(_ appId: String, _ size: Size) -> URL { dir.appendingPathComponent("\(appId)-\(size.rawValue).png") }

    func card(_ appId: String, _ size: Size) -> UIImage? {
        let key = "\(appId)-\(size.rawValue)"
        if let hit = images[key] { return hit }
        guard let data = try? Data(contentsOf: imageFile(appId, size)), let image = UIImage(data: data, scale: UIScreen.main.scale) else { return nil }
        images[key] = image
        return image
    }

    /// Fetches every card's data and redraws each card at both sizes. Offline, the saved pictures stay.
    func refresh(api: API, me: String, appIds: Set<String>) async {
        guard let response = try? await api.cards(date: Self.localDate()) else { return }
        let current = Set(response.cards.map(\.appId))
        for appId in Set(images.keys.compactMap { $0.split(separator: "-").dropLast().joined(separator: "-") }) where !current.contains(appId) {
            forget(appId) // its live version no longer has a card
        }
        for entry in response.cards where appIds.contains(entry.appId) {
            guard let html = try? await page(entry.deploymentId, api: api) else { continue }
            for size in Size.allCases {
                guard let image = await renderer.render(html: html, data: entry.data, me: me, size: size) else { continue }
                store(image, appId: entry.appId, size: size)
            }
        }
    }

    /// Renders a card once, without keeping it (the live-preview strip).
    func render(html: String, data: JSONValue, me: String, size: Size) async -> UIImage? {
        await renderer.render(html: html, data: data, me: me, size: size)
    }

    private func store(_ image: UIImage, appId: String, size: Size) {
        images["\(appId)-\(size.rawValue)"] = image
        if let png = image.pngData() { try? png.write(to: imageFile(appId, size), options: .atomic) }
        version[appId, default: 0] += 1
    }

    private func forget(_ appId: String) {
        for size in Size.allCases {
            images["\(appId)-\(size.rawValue)"] = nil
            try? FileManager.default.removeItem(at: imageFile(appId, size))
        }
        version[appId, default: 0] += 1
    }

    private func page(_ deploymentId: String, api: API) async throws -> String {
        let file = dir.appendingPathComponent("\(deploymentId).html")
        if let cached = try? String(contentsOf: file, encoding: .utf8) { return cached }
        let text = try await api.cardPage(deploymentId: deploymentId)
        try? text.write(to: file, atomically: true, encoding: .utf8)
        return text
    }

    static func localDate(_ date: Date = Date()) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }
}

/// One hidden web view that draws cards one at a time and snapshots them.
@MainActor
final class CardRenderer: NSObject, WKScriptMessageHandler {
    private var webView: WKWebView?
    private var waiting: CheckedContinuation<Bool, Never>?
    private var busy = false

    private func view() -> WKWebView {
        if let webView { return webView }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(WeakCardHandler(self), name: "card")
        let view = AppWebView(frame: CGRect(x: -2000, y: -2000, width: 350, height: 236), configuration: config)
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.isScrollEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never // no safe-area shift: cards fill their frame exactly
        view.isUserInteractionEnabled = false
        // It has to be in a window to draw; kept off screen.
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows.first }.first
        window?.addSubview(view)
        webView = view
        return view
    }

    /// Draws one card and returns its picture, or nil if it failed or took longer than 4 seconds.
    func render(html: String, data: JSONValue, me: String, size: CardStore.Size) async -> UIImage? {
        // One at a time: the web view is shared.
        while busy { try? await Task.sleep(for: .milliseconds(30)) }
        busy = true
        defer { busy = false }
        let view = view()
        view.frame.size = size.points
        let input: [String: Any] = [
            "data": (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(data), options: .fragmentsAllowed)) ?? [:],
            "size": size.rawValue,
            "me": me,
            "now": ISO8601DateFormatter().string(from: Date()),
        ]
        let json = ((try? JSONSerialization.data(withJSONObject: input)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}").replacingOccurrences(of: "<", with: "\\u003c")
        let page = html.replacingOccurrences(of: "<head>", with: "<head><script>window.__lineformCardInput = \(json);</script>", options: .caseInsensitive, range: html.range(of: "<head>", options: .caseInsensitive))
        let ok = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
            waiting = c
            view.loadHTMLString(page, baseURL: nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in self?.finish(false) }
        }
        guard ok else { return nil }
        let config = WKSnapshotConfiguration()
        config.rect = CGRect(origin: .zero, size: size.points)
        return try? await view.takeSnapshot(configuration: config)
    }

    private func finish(_ ok: Bool) {
        let c = waiting
        waiting = nil
        c?.resume(returning: ok)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let body = message.body as? [String: Any]
        if body?["ok"] as? Bool == true { finish(true) } else {
            log("card failed: \(body?["error"] as? String ?? "unknown")")
            finish(false)
        }
    }
}

private final class WeakCardHandler: NSObject, WKScriptMessageHandler {
    weak var target: CardRenderer?
    init(_ target: CardRenderer) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}
