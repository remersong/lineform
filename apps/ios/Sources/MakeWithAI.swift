import SwiftUI

// Which AI to use, and how to start with it. The facts come from the website's file (apps/web/public/start/ais.json): a copy ships in the hub, and the newest
// is fetched when the page opens, because prices and menus change more often than the hub does.

struct AIGuide: Decodable {
    struct Button: Decodable { let label: String; let open: String?; let copy: String? }
    struct Step: Decodable {
        let title: String, text: String
        /// What to say instead of `text` when the message already has somebody's idea in it.
        let withIdea: String?
        let buttons: [Button]?
    }
    struct AI: Decodable, Identifiable {
        let id: String, name: String, also: String, makes: String, cost: String, on: String
        /// What to send it, for a new app and for one you have.
        let message: String?, change: String?
        /// What to do on this phone. AIs that need a computer have `there` instead.
        let here: [Step]?, there: [String]?
    }
    let version: Int
    let ais: [AI]

    static let shipped: AIGuide? = Bundle.main.url(forResource: "ais", withExtension: "json", subdirectory: "start").flatMap { try? Data(contentsOf: $0) }.flatMap(read)
    private static var newest: AIGuide?
    @MainActor static var current: AIGuide? { newest ?? shipped }

    /// Only a file this hub understands.
    private static func read(_ data: Data) -> AIGuide? {
        guard let g = try? JSONDecoder().decode(AIGuide.self, from: data), g.version == 1, !g.ais.isEmpty else { return nil }
        return g
    }

    @MainActor static func refresh(_ server: String) async -> AIGuide? {
        if newest == nil, let url = URL(string: server + "/start/ais.json"), let (data, _) = try? await URLSession.shared.data(from: url) { newest = read(data) }
        return current
    }
}

struct AIPicker: View {
    @EnvironmentObject private var session: Session
    @Environment(\.openURL) private var openURL
    let title: String?
    var idea: String?
    var app: AppSummary?
    @State private var guide = AIGuide.current
    @State private var open: String? = testArgument("LineformOpen")
    @State private var copied: String?
    @State private var sending: WebPage?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let title {
                Heading(title)
                Text("If you have a computer, start with Codex: it comes with ChatGPT and it's free to try. If you already pay for Claude, use Claude Code. With only this phone, use Claude chat.")
                    .modifier(Lead()).padding(.top, 10).padding(.bottom, 26)
            }
            if let guide {
                group("On this phone", guide.ais.filter { $0.here != nil }, first: "mcp")
                group("On a computer", guide.ais.filter { $0.here == nil }, first: "codex").padding(.top, 26)
            }
            Text("How good their apps are is our own opinion, from using them. You can switch at any point, and the new one carries on with the same app.")
                .font(.hub(size: 14)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true).padding(.top, 14).padding(.horizontal, 4)
        }
        .task { if let fresh = await AIGuide.refresh(session.serverURL) { guide = fresh } }
        .sheet(item: $sending) { WebsiteSheet(page: $0) }
    }

    private func group(_ name: String, _ ais: [AIGuide.AI], first: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(name).font(.hub(size: 15, weight: .semibold)).foregroundStyle(.secondary).padding(.horizontal, 4).accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) {
                ForEach(Array(ais.enumerated()), id: \.element.id) { i, ai in
                    if i > 0 { Divider() }
                    row(ai, best: ai.id == first)
                }
            }
            .hubCard()
        }
    }

    private func row(_ ai: AIGuide.AI, best: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.easeOut(duration: 0.22)) { open = open == ai.id ? nil : ai.id } } label: {
                HStack(alignment: .top, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(ai.name).font(.hub(size: 18, weight: .bold)).foregroundStyle(Color.primary)
                            if best { Text("Start here").font(.hub(size: 14, weight: .bold)).foregroundStyle(Color.brandText) }
                        }
                        Text(fill(ai.also)).font(.hub(size: 14)).foregroundStyle(.secondary)
                        Text("\(ai.makes) · \(ai.cost)").font(.hub(size: 15, weight: .medium)).foregroundStyle(Color.primary).padding(.top, 2)
                    }
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    GlyphView(name: "plus", size: 20, color: .secondary).rotationEffect(.degrees(open == ai.id ? 45 : 0)).padding(.top, 3)
                }
                .padding(.vertical, 15).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(open == ai.id ? "Open" : "Closed")
            if open == ai.id {
                VStack(alignment: .leading, spacing: 20) {
                    if let steps = ai.here { ForEach(Array(steps.enumerated()), id: \.offset) { i, s in here(s, i, of: steps.count, ai) } }
                    if let steps = ai.there { there(steps, ai) }
                }
                .padding(.top, 6).padding(.bottom, 22)
            }
        }
    }

    private func here(_ step: AIGuide.Step, _ i: Int, of count: Int, _ ai: AIGuide.AI) -> some View {
        numbered(count > 1 ? i + 1 : nil) {
            Text(fill(step.title)).font(.hub(size: 16, weight: .bold)).fixedSize(horizontal: false, vertical: true)
            Text(fill((app == nil && idea != nil ? step.withIdea : nil) ?? step.text)).font(.hub(size: 16)).foregroundStyle(.secondary).lineSpacing(2).fixedSize(horizontal: false, vertical: true)
            if let buttons = step.buttons {
                VStack(spacing: 8) {
                    ForEach(Array(buttons.enumerated()), id: \.offset) { n, b in
                        button(b, main: n == 0, key: "\(ai.id)\(i)\(n)", ai)
                    }
                }
                .padding(.top, 8)
            }
        }
    }

    private func button(_ b: AIGuide.Button, main: Bool, key: String, _ ai: AIGuide.AI) -> some View {
        Button {
            if let text = b.copy {
                UIPasteboard.general.string = fill(text, ai)
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                withAnimation { copied = key }
            } else if let link = b.open.flatMap({ URL(string: fill($0, ai)) }), link.scheme == "https" || link.absoluteString.hasPrefix(session.serverURL) { openURL(link) }
        } label: {
            HStack(spacing: 8) {
                Text(copied == key ? "Copied" : fill(b.label))
                GlyphView(name: copied == key ? "check" : b.copy != nil ? "copy" : "external-link", size: 16, color: main ? .white : .primary)
            }
            .font(.hub(size: 16, weight: .bold)).foregroundStyle(main ? Color.white : Color.primary)
            .frame(maxWidth: .infinity).frame(height: 46)
            .background(main ? Color.brand : Color.primary.opacity(0.07), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(TilePress())
    }

    @ViewBuilder private func there(_ steps: [String], _ ai: AIGuide.AI) -> some View {
        Text("What you'll do there").font(.hub(size: 16, weight: .bold)).padding(.bottom, -10)
        ForEach(Array(steps.enumerated()), id: \.offset) { i, s in
            numbered(i + 1) { Text(fill(s)).font(.hub(size: 16)).lineSpacing(2).fixedSize(horizontal: false, vertical: true) }
        }
        Button { sending = WebPage(title: app.map { "Change \($0.name)" } ?? "Make an app", path: ai.id == "other" ? "/start" : "/start/\(ai.id)", idea: app == nil ? idea : nil, appId: app?.id) } label: {
            Text("Send these steps to my computer")
        }
        .buttonStyle(BrandButton())
    }

    private func numbered<V: View>(_ n: Int?, @ViewBuilder _ content: () -> V) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if let n { Text("\(n)").font(.hub(size: 17, weight: .heavy)).foregroundStyle(Color.brandText).frame(width: 13, alignment: .leading) }
            VStack(alignment: .leading, spacing: 4) { content() }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// The names and addresses in the file's text, and for an AI the message it's sent.
    private func fill(_ text: String, _ ai: AIGuide.AI? = nil) -> String {
        var out = text
        if let ai, text.contains("{message}") || text.contains("{query}") {
            let start = fill((app == nil ? ai.message : ai.change) ?? "")
            let message = "\(start)\n\nWhat I want\(app == nil ? "" : " to change"): \(app == nil ? idea ?? "" : "")"
            out = out.replacingOccurrences(of: "{message}", with: message)
                .replacingOccurrences(of: "{query}", with: message.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")
            return out
        }
        let page = WebPage(title: "", path: "", idea: app == nil ? idea : nil, appId: app?.id).url(session.serverURL)?.absoluteString ?? session.serverURL
        out = out.replacingOccurrences(of: "{for}", with: page.dropFirst(session.serverURL.count))
        for (key, value) in ["name": Brand.name, "site": session.serverURL, "app": app?.name ?? "", "appId": app?.id ?? "", "slug": app?.slug ?? ""] {
            out = out.replacingOccurrences(of: "{\(key)}", with: value)
        }
        return out
    }
}
