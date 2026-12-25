import SwiftUI

// Designed app icons (ADR-030). Mirrors packages/contracts/src/icon.ts. Every app is drawn this way: apps without a
// design get one made from their manifest icon and color, so they look finished too.

struct IconDesign: Codable, Hashable {
    var v = 1
    var symbol: Symbol
    var background: Background
    var finish: Finish
    var scale: Double = 0.55

    enum Finish: String, Codable, CaseIterable { case gloss, matte, rubber, metal, sticker }

    struct Stop: Codable, Hashable { var color: String; var at: Double }
    struct Point: Codable, Hashable { var x: Double; var y: Double }

    struct Background: Codable, Hashable {
        enum Kind: String, Codable, CaseIterable { case solid, linear, radial, angular, mesh }
        var kind: Kind
        var stops: [Stop]
        var angle: Double = 160
        var center = Point(x: 0.3, y: 0.2)
        var grain: Double = 0
    }

    enum Symbol: Codable, Hashable {
        case glyph(name: String, color: String)
        case emoji(text: String)
        case letters(text: String, color: String, font: String)
        case drawing(color: String, width: Double, paths: [String])
        case photo(hash: String)

        private enum Keys: String, CodingKey { case kind, name, color, text, font, width, paths, hash }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            switch try c.decode(String.self, forKey: .kind) {
            case "glyph": self = .glyph(name: try c.decode(String.self, forKey: .name), color: try c.decode(String.self, forKey: .color))
            case "emoji": self = .emoji(text: try c.decode(String.self, forKey: .text))
            case "letters": self = .letters(text: try c.decode(String.self, forKey: .text), color: try c.decode(String.self, forKey: .color), font: try c.decode(String.self, forKey: .font))
            case "drawing": self = .drawing(color: try c.decode(String.self, forKey: .color), width: try c.decode(Double.self, forKey: .width), paths: try c.decode([String].self, forKey: .paths))
            case "photo": self = .photo(hash: try c.decode(String.self, forKey: .hash))
            default: throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "unknown symbol")
            }
        }
        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: Keys.self)
            switch self {
            case let .glyph(name, color): try c.encode("glyph", forKey: .kind); try c.encode(name, forKey: .name); try c.encode(color, forKey: .color)
            case let .emoji(text): try c.encode("emoji", forKey: .kind); try c.encode(text, forKey: .text)
            case let .letters(text, color, font): try c.encode("letters", forKey: .kind); try c.encode(text, forKey: .text); try c.encode(color, forKey: .color); try c.encode(font, forKey: .font)
            case let .drawing(color, width, paths): try c.encode("drawing", forKey: .kind); try c.encode(color, forKey: .color); try c.encode(width, forKey: .width); try c.encode(paths, forKey: .paths)
            case let .photo(hash): try c.encode("photo", forKey: .kind); try c.encode(hash, forKey: .hash)
            }
        }
    }

    /// The design for an app that has none (same rules as defaultIconDesign in contracts).
    static func fallback(icon: String?, color: String?, name: String) -> IconDesign {
        let base = color.flatMap { Color(hex: $0) != nil ? $0 : nil } ?? "#64748b"
        let symbol: Symbol
        if let icon, icon.range(of: "^[a-z0-9-]{1,40}$", options: .regularExpression) != nil {
            symbol = .glyph(name: icon, color: "#ffffff")
        } else if let icon, !icon.isEmpty {
            symbol = .emoji(text: icon)
        } else {
            symbol = .letters(text: String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased(), color: "#ffffff", font: "rounded")
        }
        return IconDesign(symbol: symbol, background: Background(kind: .linear, stops: [Stop(color: shade(base, 0.18), at: 0), Stop(color: shade(base, -0.18), at: 1)]), finish: .gloss, scale: 0.5)
    }

    /// The color the finish's edge and shadow use: the background's darkest end, darker.
    var edgeColor: Color { Color(hex: shade(background.stops.last?.color ?? "#64748b", -0.35)) ?? .black }
    var baseColor: Color { Color(hex: background.stops.first?.color ?? "#64748b") ?? .gray }
}

extension AppSummary {
    var design: IconDesign { iconDesign ?? IconDesign.fallback(icon: icon, color: color, name: name) }
}

/// Lightens (amount > 0) or darkens (< 0) a #rrggbb color.
func shade(_ hex: String, _ amount: Double) -> String {
    guard hex.count == 7, let n = Int(hex.dropFirst(), radix: 16) else { return hex }
    let ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map { c -> Int in
        let d = Double(c)
        return Int((amount >= 0 ? d + (255 - d) * amount : d * (1 + amount)).rounded())
    }
    return String(format: "#%02x%02x%02x", ch[0], ch[1], ch[2])
}

/// Lucide's icons as path data (packages/glyphs, bundled as glyphs.json).
@MainActor
final class Glyphs {
    static let shared = Glyphs()
    private(set) lazy var all: [String: [String]] = {
        guard let url = Bundle.main.url(forResource: "glyphs", withExtension: "json"), let data = try? Data(contentsOf: url) else { return [:] }
        return (try? JSONDecoder().decode([String: [String]].self, from: data)) ?? [:]
    }()
    private var cache: [String: Path] = [:]

    func path(_ name: String) -> Path? {
        if let hit = cache[name] { return hit }
        guard let parts = all[name] else { return nil }
        var p = Path()
        for d in parts { p.addPath(SVGPath.parse(d)) }
        cache[name] = p
        return p
    }
    var names: [String] { all.keys.sorted() }
}

/// An app icon: background, symbol and finish, at any size.
struct IconView: View {
    let design: IconDesign
    var size: CGFloat = 64
    /// Draws the finish's thickness and shadow (off for tiny or flat uses).
    var depth = true

    private var radius: CGFloat { design.finish == .rubber ? size * 0.42 : size * 0.29 }
    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: radius, style: .continuous) }
    private var lift: CGFloat { depth && design.finish != .sticker ? max(1.5, size * 0.055) : 0 }

    var body: some View {
        ZStack {
            if lift > 0 {
                shape.fill(design.edgeColor).offset(y: lift)
            }
            face
        }
        .frame(width: size, height: size)
        .padding(.bottom, lift)
        .rotationEffect(design.finish == .sticker ? .degrees(-4) : .zero)
        .shadow(color: design.edgeColor.opacity(depth ? 0.45 : 0), radius: size * 0.14, y: size * 0.1)
    }

    private var face: some View {
        ZStack {
            BackgroundFill(background: design.background, size: size)
            if design.background.grain > 0 { Grain(amount: design.background.grain) }
            SymbolView(symbol: design.symbol, size: size, scale: design.scale)
            finishOverlay
        }
        .frame(width: size, height: size)
        .clipShape(shape)
        .overlay {
            if design.finish == .sticker { shape.strokeBorder(.white, lineWidth: max(2, size * 0.055)) }
        }
    }

    @ViewBuilder private var finishOverlay: some View {
        switch design.finish {
        case .gloss:
            ZStack {
                EllipticalGradient(colors: [.white.opacity(0.55), .white.opacity(0)], center: UnitPoint(x: 0.3, y: 0), startRadiusFraction: 0, endRadiusFraction: 0.55)
                shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.6), .clear, .black.opacity(0.15)], startPoint: .top, endPoint: .bottom), lineWidth: max(1, size * 0.02))
            }
        case .matte:
            shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.28), .clear], startPoint: .top, endPoint: .center), lineWidth: max(1, size * 0.012))
        case .rubber:
            ZStack {
                LinearGradient(colors: [.white.opacity(0.28), .clear], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: 0.35))
                LinearGradient(colors: [.clear, .black.opacity(0.22)], startPoint: UnitPoint(x: 0.5, y: 0.6), endPoint: .bottom)
            }
        case .metal:
            ZStack {
                LinearGradient(stops: [.init(color: .white.opacity(0), location: 0), .init(color: .white.opacity(0.55), location: 0.48), .init(color: .white.opacity(0.1), location: 0.56), .init(color: .black.opacity(0.18), location: 1)],
                               startPoint: .topLeading, endPoint: .bottomTrailing)
                    .blendMode(.overlay)
                shape.strokeBorder(.white.opacity(0.7), lineWidth: max(1, size * 0.015)).blendMode(.overlay)
            }
        case .sticker:
            EmptyView()
        }
    }
}

private struct BackgroundFill: View {
    let background: IconDesign.Background
    let size: CGFloat

    private var stops: [Gradient.Stop] {
        background.stops.sorted { $0.at < $1.at }.map { Gradient.Stop(color: Color(hex: $0.color) ?? .gray, location: $0.at) }
    }
    private var center: UnitPoint { UnitPoint(x: background.center.x, y: background.center.y) }

    var body: some View {
        switch background.kind {
        case .solid:
            Color(hex: background.stops.first?.color ?? "") ?? .gray
        case .linear:
            // 0° points up, like CSS.
            let a = background.angle * .pi / 180
            let dx = sin(a) / 2, dy = -cos(a) / 2
            LinearGradient(stops: stops, startPoint: UnitPoint(x: 0.5 - dx, y: 0.5 - dy), endPoint: UnitPoint(x: 0.5 + dx, y: 0.5 + dy))
        case .radial:
            RadialGradient(stops: stops, center: center, startRadius: 0, endRadius: size * 1.15)
        case .angular:
            AngularGradient(stops: stops + [Gradient.Stop(color: stops.first?.color ?? .gray, location: 1)], center: center, angle: .degrees(background.angle - 90))
        case .mesh:
            // Corners take stops 2…5 over the first; soft and works on iOS 17 (no MeshGradient).
            let corners: [UnitPoint] = [.topLeading, .topTrailing, .bottomTrailing, .bottomLeading]
            ZStack {
                Color(hex: background.stops.first?.color ?? "") ?? .gray
                ForEach(Array(background.stops.dropFirst().prefix(4).enumerated()), id: \.offset) { i, stop in
                    RadialGradient(colors: [Color(hex: stop.color) ?? .gray, (Color(hex: stop.color) ?? .gray).opacity(0)], center: corners[i], startRadius: 0, endRadius: size * 0.95)
                }
            }
        }
    }
}

/// Fine noise over the background (seeded, so it doesn't shimmer between redraws).
private struct Grain: View {
    let amount: Double
    var body: some View {
        Canvas { ctx, size in
            var rng = SeededRandom(seed: 7)
            let count = Int(size.width * size.height / 6)
            for _ in 0..<count {
                let x = rng.next() * size.width, y = rng.next() * size.height
                let light = rng.next() > 0.5
                ctx.fill(Path(CGRect(x: x, y: y, width: 1, height: 1)), with: .color(light ? .white.opacity(0.5) : .black.opacity(0.5)))
            }
        }
        .opacity(amount * 0.6)
        .blendMode(.overlay)
        .allowsHitTesting(false)
    }
}

struct SeededRandom {
    private var state: UInt64
    init(seed: UInt64) { state = seed &* 6364136223846793005 &+ 1442695040888963407 }
    mutating func next() -> CGFloat {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return CGFloat((state >> 33) % 10_000) / 10_000
    }
}

struct SymbolView: View {
    let symbol: IconDesign.Symbol
    let size: CGFloat
    let scale: Double
    @Environment(\.serverURL) private var serverURL

    var body: some View {
        let box = size * scale
        switch symbol {
        case let .glyph(name, color):
            if let path = Glyphs.shared.path(name) {
                path.applying(CGAffineTransform(scaleX: box / 24, y: box / 24))
                    .stroke(Color(hex: color) ?? .white, style: StrokeStyle(lineWidth: max(1, box / 12), lineCap: .round, lineJoin: .round))
                    .frame(width: box, height: box)
                    .shadow(color: .black.opacity(0.18), radius: 0, y: -max(0.5, size * 0.01))
            } else {
                Image(systemName: "app").font(.system(size: box * 0.8)).foregroundStyle(Color(hex: color) ?? .white)
            }
        case let .emoji(text):
            Text(text).font(.system(size: box * 0.92)).minimumScaleFactor(0.3)
        case let .letters(text, color, font):
            Text(text)
                .font(.system(size: box * (text.count > 1 ? 0.62 : 0.9), weight: .semibold, design: font == "serif" ? .serif : font == "mono" ? .monospaced : font == "rounded" ? .rounded : .default))
                .foregroundStyle(Color(hex: color) ?? .white)
                .minimumScaleFactor(0.3)
                .shadow(color: .black.opacity(0.2), radius: 0, y: -max(0.5, size * 0.01))
        case let .drawing(color, width, paths):
            ZStack {
                ForEach(Array(paths.enumerated()), id: \.offset) { _, d in
                    SVGPath.parse(d).applying(CGAffineTransform(scaleX: box / 100, y: box / 100))
                        .stroke(Color(hex: color) ?? .white, style: StrokeStyle(lineWidth: width * box / 100, lineCap: .round, lineJoin: .round))
                }
            }
            .frame(width: box, height: box)
        case let .photo(hash):
            AsyncImage(url: URL(string: "\(serverURL)/v1/icons/\(hash)")) { image in
                image.resizable().scaledToFill()
            } placeholder: { Color.clear }
            .frame(width: size, height: size)
        }
    }
}

private struct ServerURLKey: EnvironmentKey { static let defaultValue = "" }
extension EnvironmentValues {
    var serverURL: String {
        get { self[ServerURLKey.self] }
        set { self[ServerURLKey.self] = newValue }
    }
}
