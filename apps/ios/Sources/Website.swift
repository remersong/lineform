import SwiftUI

// Getting from the phone to the website. Apps are made there, mostly on a computer, and the address is long, so nobody should have to remember or
// copy it by eye: email it to yourself, AirDrop it, copy it, or let someone scan it. The address is there to read and type too.

/// A page on the website worth sending to a computer.
struct WebPage: Identifiable {
    /// What you'd do there, like "Make an app".
    var title: String
    /// "/start/codex"
    var path: String
    /// Something you wrote down, for the messages on the page. It goes after the #, which browsers keep to themselves.
    var idea: String?
    var appId: String?
    var id: String { path + (idea ?? "") + (appId ?? "") }

    func url(_ server: String) -> URL? {
        var parts = URLComponents(string: server + path)
        if let appId { parts?.queryItems = [URLQueryItem(name: "app", value: appId)] }
        // The page reads it the way a browser reads a form, where a plain + means a space.
        if let idea, let text = idea.addingPercentEncoding(withAllowedCharacters: .alphanumerics) { parts?.percentEncodedFragment = "idea=\(text)" }
        return parts?.url
    }
}

/// The address as people type it: no https://, and broken where it's easiest to read back.
private func spoken(_ server: String, _ path: String) -> String {
    let host = (testArgument("LineformShowAddress") ?? server).replacingOccurrences(of: "https://", with: "").replacingOccurrences(of: "http://", with: "")
    return host.replacingOccurrences(of: ".workers.dev", with: "\n.workers.dev") + path
}

/// At the bottom of a page about making apps, whatever part of it you're reading.
struct WebsiteBar: View {
    @EnvironmentObject private var session: Session
    let page: WebPage
    @State private var open = false

    var body: some View {
        Button { open = true } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Easiest on a computer").font(.hub(size: 15, weight: .bold)).foregroundStyle(Color.primary)
                    Text(spoken(session.serverURL, "").replacingOccurrences(of: "\n", with: ""))
                        .font(.hub(size: 13)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
                }
                Spacer(minLength: 0)
                Text("Send it there").font(.hub(size: 15, weight: .bold)).foregroundStyle(.white)
                    .padding(.horizontal, 15).frame(height: 42)
                    .background(Color.brand, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
            }
            .padding(.leading, 18).padding(.trailing, 9).padding(.vertical, 9)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Color.primary.opacity(0.1)))
            .shadow(color: .black.opacity(0.14), radius: 14, y: 5)
            .contentShape(Rectangle())
        }
        .buttonStyle(TilePress())
        .padding(.horizontal, 14).padding(.top, 26).padding(.bottom, 6)
        // What's scrolling by fades out behind it.
        .background(LinearGradient(stops: [.init(color: Color.library.opacity(0), location: 0.4), .init(color: Color.library, location: 0.8)], startPoint: .top, endPoint: .bottom).ignoresSafeArea().allowsHitTesting(false))
        .accessibilityLabel("Easiest on a computer. Send the address there")
        .sheet(isPresented: $open) { WebsiteSheet(page: page) }
    }
}

struct WebsiteSheet: View {
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let page: WebPage
    @State private var copied = false

    private var url: URL? { page.url(session.serverURL) }

    var body: some View {
        VStack(spacing: 0) {
            PageBar { dismiss() }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Open it on your computer").font(.hub(size: 28, weight: .heavy)).kerning(-0.6).accessibilityAddTraits(.isHeader)
                    Text("Send yourself the link, and carry on there.").font(.hub(size: 16)).foregroundStyle(.secondary).padding(.top, 6)

                    if let url {
                        VStack(spacing: 10) {
                            Button { email(url) } label: { label("mail", "Email it to myself") }.buttonStyle(BrandButton())
                            HStack(spacing: 10) {
                                Button { NativeUI.share(text: nil, url: url) { _ in } } label: { label("share", "AirDrop or send").modifier(Quieter()) }.buttonStyle(TilePress())
                                Button { copy(url) } label: { label(copied ? "check" : "copy", copied ? "Copied" : "Copy").modifier(Quieter()) }.buttonStyle(TilePress())
                            }
                            if copied {
                                Text("If your Mac is nearby and uses the same Apple Account, you can paste it there.")
                                    .font(.hub(size: 14)).foregroundStyle(.secondary).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                                    .transition(.opacity)
                            }
                        }
                        .padding(.top, 20)

                        heading("Or type it")
                        Text(spoken(session.serverURL, "/start")).font(.hub(size: 27, weight: .bold)).kerning(-0.5)
                            .lineLimit(2).minimumScaleFactor(0.6).textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityLabel(session.serverURL + "/start")

                        heading("Or show it to someone")
                        HStack(alignment: .center, spacing: 18) {
                            if let image = QRCode.image((testArgument("LineformShowAddress") ?? session.serverURL) + "/start") {
                                Image(uiImage: image).interpolation(.none).resizable().scaledToFit().frame(width: 116, height: 116).padding(10)
                                    .background(Color.white, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                                    .accessibilityLabel("QR code for the website's page on making apps")
                            }
                            Text("They point their phone's camera at this, and see how to make an app of their own.")
                                .font(.hub(size: 16)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        }

                        Button { openURL(url) } label: {
                            Text("Open it on this phone instead").font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.brandText)
                                .frame(maxWidth: .infinity).frame(height: 46).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).padding(.top, 22)
                    }
                }
                .padding(.horizontal, 24).padding(.bottom, 24)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .background(Color.library.ignoresSafeArea())
        .presentationDragIndicator(.visible)
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(.hub(size: 15, weight: .semibold)).foregroundStyle(.secondary).padding(.top, 30).padding(.bottom, 10).accessibilityAddTraits(.isHeader)
    }

    private func label(_ glyph: String, _ text: String) -> some View {
        HStack(spacing: 9) {
            GlyphView(name: glyph, size: 18, color: glyph == "mail" ? .white : .primary)
            Text(text)
        }
    }

    /// Their mail app, with a message to themselves ready to send. Nothing goes through us. Without a mail app, the share sheet.
    private func email(_ url: URL) {
        // Apple's hidden addresses only take mail from us, so those are left for the person to fill in.
        let to = session.me?.email ?? ""
        var mail = URLComponents()
        mail.scheme = "mailto"
        mail.path = to.hasSuffix("privaterelay.appleid.com") ? "" : to
        mail.queryItems = [URLQueryItem(name: "subject", value: "\(page.title) on \(Brand.name)"), URLQueryItem(name: "body", value: "Open this on your computer:\n\n\(url.absoluteString)")]
        guard let message = mail.url else { return }
        openURL(message) { opened in if !opened { NativeUI.share(text: nil, url: url) { _ in } } }
    }

    private func copy(_ url: URL) {
        UIPasteboard.general.url = url
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        withAnimation { copied = true }
    }
}

/// The plainer button beside a brand-colored one.
private struct Quieter: ViewModifier {
    func body(content: Content) -> some View {
        content.font(.hub(size: 16, weight: .semibold)).foregroundStyle(Color.primary).lineLimit(1).minimumScaleFactor(0.85)
            .frame(maxWidth: .infinity).frame(height: 50)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.primary.opacity(0.12)))
            .contentShape(Rectangle())
    }
}

/// Lets a Mac nearby offer the page in its Dock while this is on screen (Handoff).
struct OffersWebPage: ViewModifier {
    static let activity = "dev.lineform.hub.webpage"
    let url: URL?
    func body(content: Content) -> some View {
        content.userActivity(Self.activity, isActive: url != nil) { a in
            a.title = Brand.name
            a.webpageURL = url
            a.isEligibleForHandoff = true
            a.isEligibleForSearch = false
        }
    }
}
