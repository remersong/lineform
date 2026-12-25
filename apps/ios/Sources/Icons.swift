import SwiftUI

// Designed app icons (ADR-030). Mirrors packages/contracts/src/icon.ts. Every app is drawn this way: apps without a
// design get one made from their manifest icon and color, so they look finished too.

struct IconDesign: Codable, Hashable {
    var v = 2
    var style: Style
    var symbol: Symbol
    var color: String
    /// The mark's color; nil lets the style pick one that reads on the background.
    var markColorHex: String?
    var pattern: Pattern = .grid
    var weight: Weight = .regular
    var scale: Double = 0.5

    /// Faint geometry behind the mark. The tile's shape (EuclidTile) is fixed.
    enum Pattern: String, Codable, CaseIterable { case grid, circle, compass, vesica, none }

    private enum Keys: String, CodingKey { case v, style, symbol, color, markColor, pattern, weight, scale }
    init(style: Style, symbol: Symbol, color: String, markColorHex: String? = nil, pattern: Pattern = .grid, weight: Weight = .regular, scale: Double = 0.5) {
        self.style = style; self.symbol = symbol; self.color = color; self.markColorHex = markColorHex; self.pattern = pattern; self.weight = weight; self.scale = scale
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        guard try c.decode(Int.self, forKey: .v) == 2 else { throw DecodingError.dataCorruptedError(forKey: .v, in: c, debugDescription: "unknown version") }
        style = try c.decode(Style.self, forKey: .style)
        symbol = try c.decode(Symbol.self, forKey: .symbol)
        color = try c.decode(String.self, forKey: .color)
        markColorHex = try c.decodeIfPresent(String.self, forKey: .markColor)
        pattern = try c.decodeIfPresent(Pattern.self, forKey: .pattern) ?? .grid
        weight = try c.decodeIfPresent(Weight.self, forKey: .weight) ?? .regular
        scale = try c.decodeIfPresent(Double.self, forKey: .scale) ?? 0.5
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(2, forKey: .v); try c.encode(style, forKey: .style); try c.encode(symbol, forKey: .symbol); try c.encode(color, forKey: .color)
        try c.encodeIfPresent(markColorHex, forKey: .markColor); try c.encode(pattern, forKey: .pattern); try c.encode(weight, forKey: .weight); try c.encode(scale, forKey: .scale)
    }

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

    static let defaultColors = ["#3d5afe", "#0ea5e9", "#14b8a6", "#1f9e74", "#84cc16", "#f5c542", "#f97316", "#f43f5e", "#ec4899", "#7c3aed", "#475569", "#a7f3d0"]

    /// The design for an app that has none: its first letter on a color picked by its id, with the grid. Must match
    /// defaultIconDesign in packages/contracts/src/icon.ts (same palette, same hash).
    static func fallback(appId: String, name: String) -> IconDesign {
        var h: UInt32 = 0
        for unit in appId.utf16 { h = h &* 31 &+ UInt32(unit) }
        let letter = String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased()
        return IconDesign(style: .flat, symbol: .letters(text: letter.isEmpty ? "?" : letter, font: "geist"), color: defaultColors[Int(h % UInt32(defaultColors.count))])
    }

    var baseColor: Color { Color(hex: color) ?? .gray }
    /// The mark's color: the chosen one, else what reads on this style's background.
    var markColor: Color {
        if let hex = markColorHex, let c = Color(hex: hex) { return c }
        switch style {
        case .flat, .bleed: return luminance(color) > 0.5 ? Color(red: 0.09, green: 0.09, blue: 0.11) : .white
        case .ink: return Color(hex: shade(color, 0.35)) ?? .white
        case .tint: return baseColor
        }
    }
    /// The pattern's line color (faint).
    var patternColor: Color {
        switch style {
        case .flat, .bleed: return (luminance(color) > 0.5 ? Color.black : .white).opacity(0.13)
        case .ink: return Color.white.opacity(0.08)
        case .tint: return baseColor.opacity(0.18)
        }
    }
    /// Stroke width in Lucide's 24-point box.
    var stroke: CGFloat {
        let w: CGFloat = weight == .thin ? 1.35 : weight == .bold ? 2.6 : 2
        return style == .bleed ? max(1.1, w * 0.72) : w
    }
}

extension AppSummary {
    var design: IconDesign { iconDesign ?? IconDesign.fallback(appId: id, name: name) }
}

/// Relative luminance of a #rrggbb color (0 dark … 1 light).
func luminance(_ hex: String) -> Double {
    guard hex.count == 7, let n = Int(hex.dropFirst(), radix: 16) else { return 0 }
    let ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map { c -> Double in
        let v = Double(c) / 255
        return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

/// The Euclid tile: rounded, with the bottom-right corner cut straight, like a line drawn with a ruler. Every app
/// icon has this shape.
struct EuclidTile: InsettableShape {
    var inset: CGFloat = 0
    func inset(by amount: CGFloat) -> EuclidTile { EuclidTile(inset: inset + amount) }
    func path(in rect: CGRect) -> Path {
        let r = rect.insetBy(dx: inset, dy: inset)
        let s = min(r.width, r.height)
        let radius = s * 0.27, cut = s * 0.21
        var p = Path()
        p.move(to: CGPoint(x: r.minX + radius, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX - radius, y: r.minY))
        p.addArc(tangent1End: CGPoint(x: r.maxX, y: r.minY), tangent2End: CGPoint(x: r.maxX, y: r.minY + radius), radius: radius)
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - cut))
        p.addLine(to: CGPoint(x: r.maxX - cut, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX + radius, y: r.maxY))
        p.addArc(tangent1End: CGPoint(x: r.minX, y: r.maxY), tangent2End: CGPoint(x: r.minX, y: r.maxY - radius), radius: radius)
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + radius))
        p.addArc(tangent1End: CGPoint(x: r.minX, y: r.minY), tangent2End: CGPoint(x: r.minX + radius, y: r.minY), radius: radius)
        p.closeSubpath()
        return p
    }
}

/// The faint figure behind the mark.
struct PatternView: View {
    let pattern: IconDesign.Pattern
    let color: Color
    var body: some View {
        Canvas { ctx, size in
            let s = size.width
            let line = StrokeStyle(lineWidth: max(0.5, s / 96))
            func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * s, y: y * s) }
            var p = Path()
            switch pattern {
            case .grid:
                for v in [0.25, 0.75] as [CGFloat] {
                    p.move(to: pt(0, v)); p.addLine(to: pt(1, v))
                    p.move(to: pt(v, 0)); p.addLine(to: pt(v, 1))
                }
                p.move(to: pt(0, 0)); p.addLine(to: pt(1, 1))
            case .circle:
                p.addEllipse(in: CGRect(x: s * 0.17, y: s * 0.17, width: s * 0.66, height: s * 0.66))
            case .compass:
                // An arc swung from the cut corner, and the point it was drawn from.
                p.addArc(center: pt(1, 1), radius: s * 0.68, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
                ctx.fill(Path(ellipseIn: CGRect(x: s * 0.9 - s * 0.022, y: s * 0.9 - s * 0.022, width: s * 0.044, height: s * 0.044)), with: .color(color.opacity(3)))
            case .vesica:
                p.addEllipse(in: CGRect(x: s * 0.2, y: s * 0.3, width: s * 0.4, height: s * 0.4))
                p.addEllipse(in: CGRect(x: s * 0.4, y: s * 0.3, width: s * 0.4, height: s * 0.4))
            case .none:
                break
            }
            ctx.stroke(p, with: .color(color), style: line)
        }
        .allowsHitTesting(false)
    }
}

/// The typefaces bundled for icon letters (apps/ios/Fonts, SIL OFL), registered once at launch.
enum IconFonts {
    static let options: [(key: String, label: String)] = [
        ("geist", "Geist"), ("sora", "Sora"), ("instrument-serif", "Instrument"), ("geist-mono", "Geist Mono"),
        ("bricolage", "Bricolage"), ("unbounded", "Unbounded"), ("fraunces", "Fraunces"), ("syne", "Syne"), ("system", "System"),
    ]
    private static var families: [String: String] = [:]
    private static var registered = false

    static func registerAll() {
        guard !registered else { return }
        registered = true
        for (key, _) in options where key != "system" {
            guard let url = Bundle.main.url(forResource: key, withExtension: "ttf") else { continue }
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
            if let descriptors = CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor],
               let family = descriptors.first.flatMap({ CTFontDescriptorCopyAttribute($0, kCTFontFamilyNameAttribute) as? String }) {
                families[key] = family
            }
        }
    }

    static func font(_ key: String, size: CGFloat, weight: Font.Weight) -> Font {
        registerAll()
        guard let family = families[key] else { return .system(size: size, weight: weight, design: key == "rounded" ? .rounded : key == "serif" ? .serif : key == "mono" ? .monospaced : .default) }
        return .custom(family, fixedSize: size).weight(weight)
    }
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

    private var shape: EuclidTile { EuclidTile() }

    var body: some View {
        ZStack {
            background
            if design.pattern != .none { PatternView(pattern: design.pattern, color: design.patternColor) }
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
                .font(IconFonts.font(font, size: box * (text.count > 1 ? 0.6 : 0.86), weight: design.weight == .thin ? .light : design.weight == .bold ? .heavy : .semibold))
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
