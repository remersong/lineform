import SwiftUI
import WebKit

// The app everyone starts from, running, so you can feel what's already there before you've made anything. It's the template, packed into one page when
// the hub is built (apps/web/scripts/make-starter.mjs), and the same page runs on the website's /start. What you add stays in the page until you close it.

struct StarterAppView: View {
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var use: StarterWeb.Use?

    private var now: (String, String) {
        switch use {
        case .kept(let text): ("Memory", "It just kept “\(text)”.")
        case .everyone: ("Sharing", "This side is the same for everyone in the app.")
        case nil: ("Already there", "Add something, or switch to Everyone. \(Brand.name) does the rest.")
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            PageBar(title: "Your start") { dismiss() }
            StarterWeb(server: session.serverURL) { u in withAnimation(.easeOut(duration: 0.25)) { use = u } }
                .background(Color.white)
            VStack(alignment: .leading, spacing: 3) {
                Text(now.0).font(.hub(size: 18, weight: .bold)).foregroundStyle(.white)
                Text(now.1).font(.hub(size: 16)).foregroundStyle(Color.onBase).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
            .id(now.1).transition(.opacity)
            .padding(.horizontal, 24).padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.base.ignoresSafeArea(edges: .bottom))
            .accessibilityElement(children: .combine)
        }
        .background(Color.library.ignoresSafeArea())
        .hubPage()
    }
}

struct StarterWeb: UIViewRepresentable {
    enum Use: Equatable { case kept(String), everyone }
    let server: String
    let onUse: (Use) -> Void

    /// Nil if this build doesn't have it.
    static let page: String? = Bundle.main.url(forResource: "app", withExtension: "txt", subdirectory: "starter").flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    func makeCoordinator() -> Coordinator { Coordinator(server: server, onUse: onUse) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        // The page tells its parent what happened. Here it's its own parent, so that's passed on.
        config.userContentController.addUserScript(WKUserScript(
            source: "addEventListener('message',e=>{if(e.data&&e.data.starter)webkit.messageHandlers.starter.postMessage(e.data.starter)})",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(context.coordinator, name: "starter")
        config.userContentController.add(context.coordinator, name: "lineform")
        let view = WKWebView(frame: .zero, configuration: config)
        view.scrollView.bounces = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.overrideUserInterfaceStyle = .light
        view.navigationDelegate = context.coordinator
        context.coordinator.view = view
        if let page = Self.page { view.loadHTMLString(page.replacingOccurrences(of: "https://starter.invalid", with: server), baseURL: nil) }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) { view.configuration.userContentController.removeAllScriptMessageHandlers() }

    /// Answers the app's hello, and nothing else it might ask a hub for.
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        weak var view: WKWebView?
        private let server: String
        private let onUse: (Use) -> Void
        init(server: String, onUse: @escaping (Use) -> Void) { self.server = server; self.onUse = onUse }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any] else { return }
            if message.name == "starter" {
                if let text = body["kept"] as? String { onUse(.kept(String(text.prefix(80)))) } else if body["everyone"] != nil { onUse(.everyone) }
            } else if body["type"] as? String == "hello" {
                let payload: [String: Any] = [
                    "token": "here", "tokenExpiresAt": ISO8601DateFormatter().string(from: .now.addingTimeInterval(86_400)), "apiUrl": server,
                    "user": ["id": "you", "displayName": "You", "email": "", "picture": NSNull()] as [String: Any],
                    "app": ["id": "template", "name": "My App", "role": "owner", "env": "preview", "deploymentNumber": 0] as [String: Any],
                    "surface": "ios", "theme": "light", "safeArea": ["top": 0, "right": 0, "bottom": 0, "left": 0], "locale": "en-US",
                ]
                guard let data = try? JSONSerialization.data(withJSONObject: ["v": 1, "id": "h1", "type": "init", "payload": payload] as [String: Any]),
                      let json = String(data: data, encoding: .utf8) else { return }
                view?.evaluateJavaScript("window.__lineformReceive && window.__lineformReceive(\(json))")
            }
        }

        /// It's one page. Nothing in it leads anywhere.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            decisionHandler(action.navigationType == .other ? .allow : .cancel)
        }
    }
}
