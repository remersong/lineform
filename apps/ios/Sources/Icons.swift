import SwiftUI

// Designed app icons (ADR-030). Mirrors packages/contracts/src/icon.ts. Every app is drawn this way: apps without a
// design get one made from their manifest icon and color, so they look finished too.

struct IconDesign: Codable, Hashable {
    var v = 2
    var style: Style
    var symbol: Symbol
    var color: String
    var weight: Weight = .regular
    var scale: Double = 0.5

    /// flat: solid color, white mark. bleed: two-tone gradient, the mark oversized and thin, breaking out of the
    /// corner. ink: near-black, the mark glowing in the color. tint: a pale wash, the mark in the full color.
    enum Style: String, Codable, CaseIterable { case flat, bleed, ink, tint }
    enum Weight: String, Codable, CaseIterable { case thin, regular, bold }

    enum Symbol: Codable, Hashable {
        case glyph(name: String)
        case letters(text: String, font: String)
        case drawing(paths: [String])
        case photo(hash: String)

        private enum Keys: String, CodingKey { case kind, name, text, font, paths, hash }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            switch try c.decode(String.self, forKey: .kind) {
            case "glyph": self = .glyph(name: try c.decode(String.self, forKey: .name))
            case "letters": self = .letters(text: try c.decode(String.self, forKey: .text), font: try c.decode(String.self, forKey: .font))
            case "drawing": self = .drawing(paths: try c.decode([String].self, forKey: .paths))
            case "photo": self = .photo(hash: try c.decode(String.self, forKey: .hash))
            default: throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "unknown symbol")
            }
        }
        func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: Keys.self)
            switch self {
            case let .glyph(name): try c.encode("glyph", forKey: .kind); try c.encode(name, forKey: .name)
            case let .letters(text, font): try c.encode("letters", forKey: .kind); try c.encode(text, forKey: .text); try c.encode(font, forKey: .font)
            case let .drawing(paths): try c.encode("drawing", forKey: .kind); try c.encode(paths, forKey: .paths)
            case let .photo(hash): try c.encode("photo", forKey: .kind); try c.encode(hash, forKey: .hash)
            }
        }
    }

    /// The design for an app that has none: a flat mark in its color (same rules as defaultIconDesign in contracts).
    static func fallback(icon: String?, color: String?, name: String) -> IconDesign {
        let base = color.flatMap { Color(hex: $0) != nil ? $0 : nil } ?? "#64748b"
        let symbol: Symbol
        if let icon, icon.range(of: "^[a-z0-9-]{1,40}$", options: .regularExpression) != nil {
            symbol = .glyph(name: icon)
        } else {
            symbol = .letters(text: String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased(), font: "rounded")
        }
        return IconDesign(style: .flat, symbol: symbol, color: base)
    }

    var baseColor: Color { Color(hex: color) ?? .gray }
    /// The mark's color in this style.
    var markColor: Color {
        switch style {
        case .flat, .bleed: .white
        case .ink: Color(hex: shade(color, 0.35)) ?? .white
        case .tint: baseColor
        }
    }
    /// Stroke width in Lucide's 24-point box.
    var stroke: CGFloat {
        let w: CGFloat = weight == .thin ? 1.35 : weight == .bold ? 2.6 : 2
        return style == .bleed ? max(1.1, w * 0.72) : w
    }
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

/// An app icon at any size: a mark, one color, and a style.
struct IconView: View {
    let design: IconDesign
    var size: CGFloat = 64
    /// A soft shadow under it (off for flat uses, like in lists).
    var depth = true

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: size * 0.27, style: .continuous) }

    var body: some View {
        ZStack {
            background
            mark
        }
        .frame(width: size, height: size)
        .clipShape(shape)
        .overlay {
            if design.style == .tint { shape.strokeBorder(design.baseColor.opacity(0.18), lineWidth: max(0.5, size * 0.01)) }
        }
        .shadow(color: .black.opacity(depth ? 0.14 : 0), radius: size * 0.09, y: size * 0.05)
    }

    @ViewBuilder private var background: some View {
        switch design.style {
        case .flat:
            design.baseColor
        case .bleed:
            LinearGradient(colors: [Color(hex: shade(design.color, 0.28)) ?? .gray, design.baseColor], startPoint: .topLeading, endPoint: UnitPoint(x: 0.75, y: 1))
        case .ink:
            RadialGradient(colors: [Color(red: 0.165, green: 0.17, blue: 0.19), Color(red: 0.07, green: 0.075, blue: 0.09)], center: UnitPoint(x: 0.3, y: 0.2), startRadius: 0, endRadius: size * 1.1)
        case .tint:
            Color(hex: shade(design.color, 0.88)) ?? .white
        }
    }

    @ViewBuilder private var mark: some View {
        if design.style == .bleed {
            // Oversized, breaking out of the bottom-right corner.
            SymbolView(design: design, box: size * 1.13)
                .opacity(0.92)
                .offset(x: size * 0.21, y: size * 0.19)
        } else {
            SymbolView(design: design, box: size * design.scale)
                .shadow(color: design.style == .ink ? design.baseColor.opacity(0.9) : .clear, radius: size * 0.1)
        }
    }
}

/// The mark itself, in a square box.
struct SymbolView: View {
    let design: IconDesign
    let box: CGFloat
    @Environment(\.serverURL) private var serverURL

    var body: some View {
        switch design.symbol {
        case let .glyph(name):
            (Glyphs.shared.path(name) ?? Path())
                .applying(CGAffineTransform(scaleX: box / 24, y: box / 24))
                .stroke(design.markColor, style: StrokeStyle(lineWidth: design.stroke * box / 24, lineCap: .round, lineJoin: .round))
                .frame(width: box, height: box)
        case let .letters(text, font):
            Text(text)
                .font(.system(size: box * (text.count > 1 ? 0.6 : 0.86), weight: design.weight == .thin ? .light : design.weight == .bold ? .heavy : .semibold,
                              design: font == "serif" ? .serif : font == "mono" ? .monospaced : font == "rounded" ? .rounded : .default))
                .foregroundStyle(design.markColor)
                .minimumScaleFactor(0.3)
                .frame(width: box, height: box)
        case let .drawing(paths):
            ZStack {
                ForEach(Array(paths.enumerated()), id: \.offset) { _, d in
                    SVGPath.parse(d).applying(CGAffineTransform(scaleX: box / 100, y: box / 100))
                        .stroke(design.markColor, style: StrokeStyle(lineWidth: design.stroke * 2.6 * box / 100, lineCap: .round, lineJoin: .round))
                }
            }
            .frame(width: box, height: box)
        case let .photo(hash):
            AsyncImage(url: URL(string: "\(serverURL)/v1/icons/\(hash)")) { image in
                image.resizable().scaledToFill()
            } placeholder: { Color.clear }
            .frame(width: box, height: box)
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
