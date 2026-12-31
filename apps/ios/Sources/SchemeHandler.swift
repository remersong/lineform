import Foundation
import WebKit

/// Serves `lineform://<appId>/<path>` from the bundle cache, so every app has its own origin (separate storage) and
/// runs from files on the phone (spike S1). Only paths listed in the app's files.json exist; unknown extensionless
/// paths fall back to index.html for client-side routes.
final class SchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "lineform"
    private let cache: BundleCache

    init(cache: BundleCache) { self.cache = cache }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let appId = url.host, let app = cache.cached(appId: appId) else {
            return respond(task, url: task.request.url ?? URL(string: "lineform://unknown/")!, status: 404, data: Data("Not found".utf8), type: "text/plain", csp: "")
        }
        var path = String(url.path.dropFirst())
        if path.isEmpty { path = "index.html" }
        // The shared runtime (ADR-028) ships inside the hub, so apps built with it open offline too.
        if path.hasPrefix("_runtime/"), !path.contains(".."), let base = Bundle.main.resourceURL {
            let file = base.appendingPathComponent("dist").appendingPathComponent(String(path.dropFirst("_runtime/".count)))
            guard file.pathExtension == "js", let data = try? Data(contentsOf: file) else {
                return respond(task, url: url, status: 404, data: Data("Not found".utf8), type: "text/plain", csp: "")
            }
            return respond(task, url: url, status: 200, data: data, type: "text/javascript", csp: "")
        }
        var entry = app.files.first { $0.path == path }
        let lastSegment = path.split(separator: "/").last.map(String.init) ?? ""
        if entry == nil, !lastSegment.contains(".") { entry = app.files.first { $0.path == "index.html" } }
        guard let entry, let data = try? Data(contentsOf: cache.blobURL(entry.sha256)) else {
            return respond(task, url: url, status: 404, data: Data("Not found".utf8), type: "text/plain", csp: "")
        }
        respond(task, url: url, status: 200, data: data, type: entry.contentType, csp: app.csp ?? Self.csp(apiUrl: app.apiUrl))
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    /// docs/security.md: the policy for caches saved before the server sent one (only the Lineform API).
    static func csp(apiUrl: String) -> String {
        [
            "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob: data:", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
            "font-src 'self' data:", "media-src 'self' data: blob:",
            "connect-src 'self' data: blob: \(apiUrl) \(apiUrl.replacingOccurrences(of: "http", with: "ws", options: .anchored))", "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
        ].joined(separator: "; ")
    }

    private func respond(_ task: WKURLSchemeTask, url: URL, status: Int, data: Data, type: String, csp: String) {
        var headers = ["Content-Type": type, "Content-Length": String(data.count), "Cache-Control": "no-cache"]
        if !csp.isEmpty { headers["Content-Security-Policy"] = csp }
        task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }
}
