import Foundation
import WebKit

/// Serves `lineform://<appId>/<path>` from `<root>/<appId>/<path>`, the way the real hub serves cached bundles.
/// Unknown extensionless paths fall back to index.html so client-side routes work.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "lineform"

    let root: URL
    let csp: String

    init(root: URL, csp: String) {
        self.root = root
        self.csp = csp
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let appId = url.host, !appId.isEmpty else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let appDir = root.appendingPathComponent(appId, isDirectory: true).standardizedFileURL
        let path = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        var file = appDir.appendingPathComponent(path).standardizedFileURL

        guard file.path.hasPrefix(appDir.path + "/") else {
            respond(task, url: url, status: 403, data: Data("forbidden".utf8), type: "text/plain")
            return
        }
        if !FileManager.default.fileExists(atPath: file.path) {
            guard file.pathExtension.isEmpty else {
                respond(task, url: url, status: 404, data: Data("not found".utf8), type: "text/plain")
                return
            }
            file = appDir.appendingPathComponent("index.html")
        }
        do {
            let data = try Data(contentsOf: file)
            respond(task, url: url, status: 200, data: data, type: Self.mimeType(for: file.pathExtension))
        } catch {
            task.didFailWithError(error)
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func respond(_ task: WKURLSchemeTask, url: URL, status: Int, data: Data, type: String) {
        let headers = [
            "Content-Type": type,
            "Content-Length": String(data.count),
            "Content-Security-Policy": csp,
            "Cache-Control": "no-cache",
        ]
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }
}
