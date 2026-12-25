import JavaScriptCore
import SwiftUI

// Library cards (ADR-029): an app's src/card.tsx, built into card.js, runs here in a bare JavaScriptCore context (no
// network, DOM or timers) with the data GET /v1/cards read for it. What it returns is decoded into this fixed set of
// nodes (anything else fails the card, which then falls back to the snapshot) and drawn natively.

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

enum CardTone: String, Codable { case `default`, accent, good, warn, bad, muted }

indirect enum CardNode: Codable, Hashable {
    case text(text: String, style: String, tone: CardTone?)
    case stack(direction: String, gap: Int?, align: String?, children: [CardNode])
    case spacer
    case pill(text: String, tone: CardTone?)
    case dots(values: [Bool?], columns: Int?, tone: CardTone?)
    case progress(value: Double, tone: CardTone?)
    case list(items: [ListItem])

    struct ListItem: Codable, Hashable { let text: String; let detail: String?; let tone: CardTone? }

    private enum Keys: String, CodingKey { case type, text, style, tone, direction, gap, align, children, values, columns, value, items }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        let tone = try c.decodeIfPresent(CardTone.self, forKey: .tone)
        switch try c.decode(String.self, forKey: .type) {
        case "text":
            let style = try c.decode(String.self, forKey: .style)
            guard ["title", "value", "body", "caption"].contains(style) else { throw DecodingError.dataCorruptedError(forKey: .style, in: c, debugDescription: "style") }
            self = .text(text: String(try c.decode(String.self, forKey: .text).prefix(80)), style: style, tone: tone)
        case "stack":
            let children = try c.decode([CardNode].self, forKey: .children)
            self = .stack(direction: try c.decode(String.self, forKey: .direction), gap: try c.decodeIfPresent(Int.self, forKey: .gap), align: try c.decodeIfPresent(String.self, forKey: .align), children: Array(children.prefix(8)))
        case "spacer": self = .spacer
        case "pill": self = .pill(text: String(try c.decode(String.self, forKey: .text).prefix(24)), tone: tone)
        case "dots": self = .dots(values: Array(try c.decode([Bool?].self, forKey: .values).prefix(42)), columns: try c.decodeIfPresent(Int.self, forKey: .columns), tone: tone)
        case "progress": self = .progress(value: min(1, max(0, try c.decode(Double.self, forKey: .value))), tone: tone)
        case "list": self = .list(items: Array(try c.decode([ListItem].self, forKey: .items).prefix(5)))
        default: throw DecodingError.dataCorruptedError(forKey: .type, in: c, debugDescription: "unknown card piece")
        }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        switch self {
        case let .text(text, style, tone): try c.encode("text", forKey: .type); try c.encode(text, forKey: .text); try c.encode(style, forKey: .style); try c.encodeIfPresent(tone, forKey: .tone)
        case let .stack(direction, gap, align, children): try c.encode("stack", forKey: .type); try c.encode(direction, forKey: .direction); try c.encodeIfPresent(gap, forKey: .gap); try c.encodeIfPresent(align, forKey: .align); try c.encode(children, forKey: .children)
        case .spacer: try c.encode("spacer", forKey: .type)
        case let .pill(text, tone): try c.encode("pill", forKey: .type); try c.encode(text, forKey: .text); try c.encodeIfPresent(tone, forKey: .tone)
        case let .dots(values, columns, tone): try c.encode("dots", forKey: .type); try c.encode(values, forKey: .values); try c.encodeIfPresent(columns, forKey: .columns); try c.encodeIfPresent(tone, forKey: .tone)
        case let .progress(value, tone): try c.encode("progress", forKey: .type); try c.encode(value, forKey: .value); try c.encodeIfPresent(tone, forKey: .tone)
        case let .list(items): try c.encode("list", forKey: .type); try c.encode(items, forKey: .items)
        }
    }
}

struct CardTree: Codable, Hashable {
    let type: String
    let children: [CardNode]
}

/// Runs and remembers every app's card. Saved to disk, so the library shows the last cards offline and at launch.
@MainActor
final class CardStore: ObservableObject {
    enum Size: String, Codable, CaseIterable { case wide, small }
    @Published private(set) var trees: [String: [Size: CardTree]] = [:]

    private let dir: URL = {
        let d = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("cards", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    private var saved: URL { dir.appendingPathComponent("trees.json") }

    init() {
        if let data = try? Data(contentsOf: saved), let t = try? JSONDecoder().decode([String: [Size: CardTree]].self, from: data) { trees = t }
    }

    func card(_ appId: String, _ size: Size) -> CardTree? { trees[appId]?[size] }

    /// Fetches every card's data and runs each card for both sizes. Offline, keeps the saved cards.
    func refresh(api: API, me: String, appIds: Set<String>) async {
        let date = Self.localDate()
        guard let response = try? await api.cards(date: date) else { return }
        var next: [String: [Size: CardTree]] = [:]
        for entry in response.cards where appIds.contains(entry.appId) {
            guard let script = try? await script(entry.deploymentId, api: api) else { continue }
            let data = (try? String(data: JSONEncoder().encode(entry.data), encoding: .utf8)) ?? "{}"
            var sizes: [Size: CardTree] = [:]
            for size in Size.allCases {
                if let tree = await Self.run(script: script, data: data, me: me, size: size) { sizes[size] = tree }
            }
            if !sizes.isEmpty { next[entry.appId] = sizes }
        }
        trees = next
        if let data = try? JSONEncoder().encode(next) { try? data.write(to: saved, options: .atomic) }
    }

    private func script(_ deploymentId: String, api: API) async throws -> String {
        let file = dir.appendingPathComponent("\(deploymentId).js")
        if let cached = try? String(contentsOf: file, encoding: .utf8) { return cached }
        let text = try await api.cardScript(deploymentId: deploymentId)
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

    private static let queue = DispatchQueue(label: "euclid.cards", qos: .userInitiated)

    /// One run of a card function in a fresh context. Gives up after a second (a card stuck in a loop just shows
    /// its snapshot; its thread is abandoned).
    nonisolated static func run(script: String, data: String, me: String, size: Size) async -> CardTree? {
        await withCheckedContinuation { (done: CheckedContinuation<CardTree?, Never>) in
            let once = Once(done)
            queue.async {
                guard let ctx = JSContext() else { return once.finish(nil) }
                var failed: String?
                ctx.exceptionHandler = { _, e in failed = e?.toString() }
                ctx.evaluateScript(script)
                ctx.setObject(data, forKeyedSubscript: "__data" as NSString)
                ctx.setObject(me, forKeyedSubscript: "__me" as NSString)
                ctx.setObject(size.rawValue, forKeyedSubscript: "__size" as NSString)
                let out = ctx.evaluateScript("""
                (function () {
                  var mod = globalThis.__euclidCard; var fn = mod && (mod.default || mod);
                  if (typeof fn !== 'function') throw new Error('card.js has no default export');
                  return JSON.stringify(fn({ data: JSON.parse(__data), now: new Date(), me: __me, size: __size }));
                })()
                """)
                if let failed { log("card failed: \(failed)"); return once.finish(nil) }
                guard let json = out?.toString(), let bytes = json.data(using: .utf8),
                      let tree = try? JSONDecoder().decode(CardTree.self, from: bytes), tree.type == "card" else {
                    log("card returned something that isn't a card")
                    return once.finish(nil)
                }
                once.finish(tree)
            }
            queue.asyncAfter(deadline: .now() + 1) { once.finish(nil) }
        }
    }

    /// Resumes a continuation once, from whichever finishes first: the run or its time limit.
    private final class Once: @unchecked Sendable {
        private var continuation: CheckedContinuation<CardTree?, Never>?
        private let lock = NSLock()
        init(_ c: CheckedContinuation<CardTree?, Never>) { continuation = c }
        func finish(_ value: CardTree?) {
            lock.lock()
            let c = continuation
            continuation = nil
            lock.unlock()
            c?.resume(returning: value)
        }
    }
}

// MARK: - Drawing

/// A card, drawn in the library's style with the app's color as its accent.
struct CardView: View {
    let tree: CardTree
    let accent: Color
    let size: CardStore.Size

    var body: some View {
        VStack(alignment: .leading, spacing: size == .wide ? 8 : 6) {
            ForEach(Array(tree.children.enumerated()), id: \.offset) { _, node in CardNodeView(node: node, accent: accent, size: size) }
        }
        .padding(size == .wide ? 20 : 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

private struct CardNodeView: View {
    let node: CardNode
    let accent: Color
    let size: CardStore.Size

    private func color(_ tone: CardTone?) -> Color {
        switch tone ?? .default {
        case .default: .primary
        case .accent: accent
        case .good: Color(red: 0.09, green: 0.6, blue: 0.29)
        case .warn: Color(red: 0.85, green: 0.47, blue: 0.02)
        case .bad: Color(red: 0.86, green: 0.15, blue: 0.15)
        case .muted: .secondary
        }
    }

    var body: some View {
        switch node {
        case let .text(text, style, tone):
            Text(text)
                .font(font(style))
                .foregroundStyle(color(tone))
                .lineLimit(style == "body" ? 3 : 2)
                .minimumScaleFactor(0.8)
        case let .stack(direction, gap, align, children):
            let spacing = CGFloat([0, 4, 8, 14][min(3, max(0, gap ?? 1))])
            if direction == "row" {
                HStack(alignment: align == "start" ? .top : align == "end" ? .bottom : .center, spacing: spacing) {
                    ForEach(Array(children.enumerated()), id: \.offset) { _, n in CardNodeView(node: n, accent: accent, size: size) }
                }
            } else {
                VStack(alignment: align == "center" ? .center : align == "end" ? .trailing : .leading, spacing: spacing) {
                    ForEach(Array(children.enumerated()), id: \.offset) { _, n in CardNodeView(node: n, accent: accent, size: size) }
                }
            }
        case .spacer:
            Spacer(minLength: 0)
        case let .pill(text, tone):
            let c = color(tone ?? .accent)
            Text(text).font(.system(size: 13, weight: .semibold)).foregroundStyle(c)
                .padding(.horizontal, 10).padding(.vertical, 4)
                .background(c.opacity(0.14), in: Capsule())
        case let .dots(values, columns, tone):
            let cols = max(1, min(14, columns ?? 7))
            let c = color(tone ?? .accent)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 5), count: cols), spacing: 5) {
                ForEach(Array(values.enumerated()), id: \.offset) { _, v in
                    Circle()
                        .fill(v == true ? c : v == false ? Color.primary.opacity(0.1) : .clear)
                        .overlay { if v == nil { Circle().strokeBorder(c.opacity(0.6), lineWidth: 1.5) } }
                        .aspectRatio(1, contentMode: .fit)
                        .frame(maxWidth: size == .wide ? 16 : 12)
                }
            }
        case let .progress(value, tone):
            let c = color(tone ?? .accent)
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.1))
                    Capsule().fill(c).frame(width: max(6, g.size.width * value))
                }
            }
            .frame(height: 6)
        case let .list(items):
            VStack(spacing: 0) {
                ForEach(Array(items.prefix(size == .wide ? 5 : 3).enumerated()), id: \.offset) { i, item in
                    HStack(spacing: 8) {
                        Text(item.text).font(.system(size: size == .wide ? 15 : 13, weight: .medium)).lineLimit(1)
                        Spacer(minLength: 4)
                        if let d = item.detail {
                            Text(d).font(.system(size: size == .wide ? 13 : 12, weight: .semibold)).foregroundStyle(color(item.tone ?? .muted)).lineLimit(1)
                        }
                    }
                    .padding(.vertical, size == .wide ? 6 : 4)
                    if i < min(items.count, size == .wide ? 5 : 3) - 1 { Divider().opacity(0.6) }
                }
            }
        }
    }

    private func font(_ style: String) -> Font {
        let wide = size == .wide
        switch style {
        case "title": return .system(size: wide ? 24 : 19, weight: .bold, design: .rounded)
        case "value": return .system(size: wide ? 40 : 32, weight: .heavy, design: .rounded)
        case "caption": return .system(size: wide ? 14 : 12, weight: .medium)
        default: return .system(size: wide ? 16 : 14)
        }
    }
}
