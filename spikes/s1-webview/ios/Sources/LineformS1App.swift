import SwiftUI
import WebKit

@main
struct LineformS1App: App {
    @StateObject private var harness = Harness()

    var body: some Scene {
        WindowGroup {
            VStack(spacing: 0) {
                WebViewHost(webView: harness.webView)
                ScrollView {
                    Text(harness.lines.joined(separator: "\n"))
                        .font(.system(size: 9, design: .monospaced))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(8)
                }
                .frame(height: 160)
                .background(Color(.secondarySystemBackground))
            }
            .onAppear { harness.start() }
        }
    }
}

struct WebViewHost: UIViewRepresentable {
    let webView: WKWebView?

    func makeUIView(context: Context) -> UIView { UIView() }

    func updateUIView(_ container: UIView, context: Context) {
        guard let webView, webView.superview !== container else { return }
        container.subviews.forEach { $0.removeFromSuperview() }
        webView.frame = container.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(webView)
    }
}
