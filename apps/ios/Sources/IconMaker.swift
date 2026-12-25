import SwiftUI

// The icon maker (ADR-030 v2): a style, a mark (glyph, monogram or your own drawing), a weight, a size and a color,
// saved to the app with PATCH /v1/apps/:id { iconDesign }. Owners and admins. Every combination is meant to look good:
// sleek and minimal, with the expression coming from the mark, the color and the composition.

struct IconMakerView: View {
    let app: AppSummary
    let onSaved: (AppSummary) -> Void
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var design: IconDesign
    @State private var kind: Kind
    @State private var saving = false
    @State private var error: String?

    enum Kind: String, CaseIterable { case glyph = "Glyph", letters = "Letters", draw = "Draw" }

    init(app: AppSummary, onSaved: @escaping (AppSummary) -> Void) {
        self.app = app
        self.onSaved = onSaved
        let d = app.design
        _design = State(initialValue: d)
        switch d.symbol {
        case .letters: _kind = State(initialValue: .letters)
        case .drawing: _kind = State(initialValue: .draw)
        default: _kind = State(initialValue: .glyph)
        }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                IconView(design: design, size: 128)
                    .padding(.vertical, 22)
                    .animation(.spring(response: 0.3, dampingFraction: 0.8), value: design)
                styles.padding(.bottom, 14)
                Picker("Mark", selection: $kind) { ForEach(Kind.allCases, id: \.self) { Text($0.rawValue) } }
                    .pickerStyle(.segmented).padding(.horizontal, 20).padding(.bottom, 12)
                if kind == .draw {
                    // Not in a scroll view: drawing strokes must reach the pad.
                    DrawingPad(design: $design).padding(.horizontal, 20)
                    controls.padding(.top, 14)
                    Spacer(minLength: 0)
                } else {
                    ScrollView {
                        VStack(spacing: 18) {
                            if kind == .glyph { GlyphPicker(design: $design) } else { LettersEditor(design: $design) }
                            controls
                        }
                        .padding(.bottom, 30)
                    }
                }
                if let error { Text(error).font(.footnote).foregroundStyle(.red).padding(.horizontal) }
            }
            .background(Color.library.ignoresSafeArea())
            .interactiveDismissDisabled(kind == .draw)
            .navigationTitle(app.name).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(saving ? "Saving…" : "Done") { Task { await save(design) } }.bold().disabled(saving) }
                if app.iconDesign != nil {
                    ToolbarItem(placement: .bottomBar) { Button("Use the app's own icon") { Task { await save(nil) } }.font(.footnote).disabled(saving) }
                }
            }
        }
    }

    private var styles: some View {
        HStack(spacing: 14) {
            ForEach(IconDesign.Style.allCases, id: \.self) { style in
                Button {
                    design.style = style
                    UISelectionFeedbackGenerator().selectionChanged()
                } label: {
                    VStack(spacing: 6) {
                        IconView(design: { var d = design; d.style = style; return d }(), size: 56, depth: false)
                            .overlay(EuclidTile().strokeBorder(design.style == style ? Color.primary : .clear, lineWidth: 2).padding(-4))
                        Text(style.rawValue.capitalized).font(.system(size: 12, weight: design.style == style ? .bold : .medium))
                            .foregroundStyle(design.style == style ? .primary : .secondary)
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                ForEach(IconDesign.Pattern.allCases, id: \.self) { pattern in
                    Button {
                        design.pattern = pattern
                        UISelectionFeedbackGenerator().selectionChanged()
                    } label: {
                        VStack(spacing: 5) {
                            ZStack {
                                EuclidTile().fill(design.baseColor)
                                if pattern != .none { PatternView(pattern: pattern, color: .white.opacity(0.45)) }
                            }
                            .frame(width: 44, height: 44)
                            .overlay(EuclidTile().strokeBorder(design.pattern == pattern ? Color.primary : .clear, lineWidth: 2).padding(-3))
                            Text(pattern.rawValue.capitalized).font(.system(size: 11, weight: design.pattern == pattern ? .bold : .medium))
                                .foregroundStyle(design.pattern == pattern ? .primary : .secondary)
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.plain)
                }
            }
            Picker("Weight", selection: $design.weight) {
                Text("Thin").tag(IconDesign.Weight.thin); Text("Regular").tag(IconDesign.Weight.regular); Text("Bold").tag(IconDesign.Weight.bold)
            }
            .pickerStyle(.segmented)
            if design.style != .bleed {
                HStack(spacing: 12) {
                    GlyphView(name: "minimize-2", size: 16, color: .secondary)
                    Slider(value: $design.scale, in: 0.3...0.8)
                    GlyphView(name: "maximize-2", size: 16, color: .secondary)
                }
            }
            ColorRow(color: $design.color)
            MarkColorRow(design: $design)
        }
        .padding(.horizontal, 20)
    }

    private func save(_ value: IconDesign?) async {
        saving = true
        defer { saving = false }
        do {
            let updated = try await session.api.setIconDesign(appId: app.id, design: value)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onSaved(updated)
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct GlyphPicker: View {
    @Binding var design: IconDesign
    @State private var search = ""
    private static let starters = ["pill", "heart", "book-open", "star", "sun", "moon", "bell", "check", "dumbbell", "coffee", "leaf", "flame", "music", "camera", "map-pin", "wine", "carrot", "hourglass", "flask-conical", "hand", "calendar", "list-checks", "wallet", "house", "car", "plane", "dog", "cat", "gift", "trophy", "zap", "cloud", "droplet", "smile", "message-circle", "pencil", "sparkles", "mountain", "bike", "shopping-basket", "utensils", "baby"]

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 8) {
                GlyphView(name: "search", size: 16, color: .secondary)
                TextField("Search 2,000 icons", text: $search).textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            .padding(12).background(Color.tile, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            let q = search.lowercased().trimmingCharacters(in: .whitespaces)
            let names = q.isEmpty ? Self.starters.filter { Glyphs.shared.path($0) != nil } : Array(Glyphs.shared.names.filter { $0.contains(q) }.prefix(120))
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 6), spacing: 8) {
                ForEach(names, id: \.self) { name in
                    let on: Bool = { if case let .glyph(n) = design.symbol { return n == name }; return false }()
                    Button {
                        design.symbol = .glyph(name: name)
                        UISelectionFeedbackGenerator().selectionChanged()
                    } label: {
                        GlyphView(name: name, size: 24, color: on ? .white : .primary)
                            .frame(maxWidth: .infinity).frame(height: 50)
                            .background(on ? design.baseColor : Color.tile, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(name)
                }
            }
        }
        .padding(.horizontal, 20)
    }
}

private struct LettersEditor: View {
    @Binding var design: IconDesign
    @State private var text = ""
    @State private var font = "geist"

    var body: some View {
        VStack(spacing: 12) {
            TextField("Up to 3 letters", text: $text)
                .font(.system(size: 28, weight: .semibold)).multilineTextAlignment(.center)
                .padding(12).background(Color.tile, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                ForEach(IconFonts.options, id: \.key) { option in
                    Button { font = option.key; UISelectionFeedbackGenerator().selectionChanged() } label: {
                        VStack(spacing: 2) {
                            Text(text.isEmpty ? "Aa" : String(text.prefix(2))).font(IconFonts.font(option.key, size: 26, weight: .semibold))
                            Text(option.label).font(.system(size: 11, weight: .medium)).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity).frame(height: 64)
                        .background(Color.tile, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(font == option.key ? Color.primary : .clear, lineWidth: 2))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.horizontal, 20)
        .onAppear {
            if case let .letters(t, f) = design.symbol { text = t; font = f } else { text = "" }
        }
        .onChange(of: text) { _, _ in apply() }
        .onChange(of: font) { _, _ in apply() }
    }

    private func apply() {
        let t = String(text.prefix(3))
        if text != t { text = t }
        if !t.isEmpty { design.symbol = .letters(text: t, font: font) }
    }
}

/// Draw your own mark on the icon itself. With Smooth on, each stroke is simplified and refit as curves as you go,
/// so it reads like vector art. Strokes are stored in a 0–100 box.
private struct DrawingPad: View {
    @Binding var design: IconDesign
    @State private var smooth = true
    @State private var current: [CGPoint] = []
    private let side: CGFloat = 250

    private var strokes: [String] { if case let .drawing(p) = design.symbol { return p }; return [] }

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                IconView(design: { var d = design; d.symbol = .drawing(paths: ["M0 0"]); d.style = design.style == .bleed ? .flat : design.style; return d }(), size: side, depth: false)
                Canvas { ctx, size in
                    let t = CGAffineTransform(scaleX: size.width / 100, y: size.height / 100)
                    let style = StrokeStyle(lineWidth: design.stroke * 2.6 * size.width / 100, lineCap: .round, lineJoin: .round)
                    for d in strokes { ctx.stroke(SVGPath.parse(d).applying(t), with: .color(design.markColor), style: style) }
                    if current.count > 1 {
                        if smooth {
                            ctx.stroke(SVGPath.parse(Smoothing.polyline(current)).applying(t), with: .color(design.markColor.opacity(0.3)), style: StrokeStyle(lineWidth: 1.2, lineCap: .round))
                            ctx.stroke(SVGPath.parse(Smoothing.path(current)).applying(t), with: .color(design.markColor), style: style)
                        } else {
                            ctx.stroke(SVGPath.parse(Smoothing.polyline(current)).applying(t), with: .color(design.markColor), style: style)
                        }
                    }
                }
                .frame(width: side, height: side)
                .clipShape(EuclidTile())
            }
            .frame(width: side, height: side)
            .contentShape(Rectangle())
            .highPriorityGesture(DragGesture(minimumDistance: 0)
                .onChanged { v in
                    let p = CGPoint(x: min(100, max(0, v.location.x / side * 100)), y: min(100, max(0, v.location.y / side * 100)))
                    if let last = current.last, hypot(last.x - p.x, last.y - p.y) < 0.6 { return }
                    current.append(p)
                }
                .onEnded { _ in commit() })

            HStack(spacing: 10) {
                Toggle(isOn: $smooth) { Text("Smooth").font(.subheadline.weight(.semibold)) }
                    .toggleStyle(.button).buttonStyle(.bordered).tint(smooth ? .primary : .secondary)
                Spacer()
                Button { undo() } label: { GlyphView(name: "undo-2", size: 18) }.buttonStyle(.bordered).disabled(strokes.isEmpty).accessibilityLabel("Undo")
                Button { design.symbol = .glyph(name: "pencil") } label: { GlyphView(name: "trash-2", size: 18) }.buttonStyle(.bordered).disabled(strokes.isEmpty).accessibilityLabel("Clear")
            }
        }
    }

    private func commit() {
        defer { current = [] }
        guard current.count > 1 else { return }
        let d = smooth ? Smoothing.path(current) : Smoothing.polyline(current)
        design.symbol = .drawing(paths: Array((strokes + [d]).suffix(40)))
        design.scale = max(design.scale, 0.75)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }
    private func undo() {
        let rest = Array(strokes.dropLast())
        design.symbol = rest.isEmpty ? .glyph(name: "pencil") : .drawing(paths: rest)
    }
}

/// Turns a freehand stroke into clean SVG path data: drop the jitter (Ramer–Douglas–Peucker), then pass a smooth
/// curve through what's left (Catmull–Rom, written as cubic Béziers).
enum Smoothing {
    static func path(_ raw: [CGPoint]) -> String {
        let pts = simplify(raw, epsilon: 1.4)
        guard pts.count > 2 else { return polyline(pts) }
        var d = "M\(f(pts[0].x)) \(f(pts[0].y))"
        for i in 0..<(pts.count - 1) {
            let p0 = pts[max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[min(pts.count - 1, i + 2)]
            let c1 = CGPoint(x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6)
            let c2 = CGPoint(x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6)
            d += "C\(f(c1.x)) \(f(c1.y)) \(f(c2.x)) \(f(c2.y)) \(f(p2.x)) \(f(p2.y))"
        }
        return d
    }

    static func polyline(_ pts: [CGPoint]) -> String {
        guard let first = pts.first else { return "" }
        return "M\(f(first.x)) \(f(first.y))" + pts.dropFirst().map { "L\(f($0.x)) \(f($0.y))" }.joined()
    }

    static func simplify(_ pts: [CGPoint], epsilon: CGFloat) -> [CGPoint] {
        guard pts.count > 2 else { return pts }
        let a = pts.first!, b = pts.last!
        var index = 0, far: CGFloat = 0
        for i in 1..<(pts.count - 1) {
            let d = distance(pts[i], a, b)
            if d > far { far = d; index = i }
        }
        if far <= epsilon { return [a, b] }
        return simplify(Array(pts[0...index]), epsilon: epsilon).dropLast() + simplify(Array(pts[index...]), epsilon: epsilon)
    }

    private static func distance(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint) -> CGFloat {
        let dx = b.x - a.x, dy = b.y - a.y
        let len = hypot(dx, dy)
        if len == 0 { return hypot(p.x - a.x, p.y - a.y) }
        return abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len
    }

    private static func f(_ v: CGFloat) -> String { String(format: "%.1f", v) }
}

/// The mark's color: Auto (white or dark, whichever reads on the background) or one you pick.
private struct MarkColorRow: View {
    @Binding var design: IconDesign
    private let options = ["#ffffff", "#17171c", "#fde68a", "#fbcfe8", "#bfdbfe"]
    var body: some View {
        HStack(spacing: 10) {
            Text("Mark").font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
            Button { design.markColorHex = nil } label: {
                Text("Auto").font(.system(size: 13, weight: .semibold)).padding(.horizontal, 12).frame(height: 32)
                    .background(design.markColorHex == nil ? Color.primary : Color.tile, in: Capsule())
                    .foregroundStyle(design.markColorHex == nil ? Color.library : .primary)
            }
            .buttonStyle(.plain)
            ForEach(options, id: \.self) { hex in
                Button { design.markColorHex = hex } label: {
                    Circle().fill(Color(hex: hex) ?? .white).frame(width: 28, height: 28)
                        .overlay(Circle().strokeBorder(Color.primary.opacity(0.15)))
                        .overlay(Circle().strokeBorder(Color.primary, lineWidth: design.markColorHex == hex ? 2 : 0).padding(-4))
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// Curated colors that look good in every style, plus your own.
private struct ColorRow: View {
    @Binding var color: String
    private let swatches = ["#3d5afe", "#0ea5e9", "#14b8a6", "#1f9e74", "#84cc16", "#f59e0b", "#f97316", "#f43f5e", "#ec4899", "#7c3aed", "#475569", "#18181b"]
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 7), spacing: 10) {
                ForEach(swatches, id: \.self) { hex in
                    Button { color = hex; UISelectionFeedbackGenerator().selectionChanged() } label: {
                        Circle().fill(Color(hex: hex) ?? .gray).frame(width: 32, height: 32)
                            .overlay(Circle().strokeBorder(Color.primary, lineWidth: color.lowercased() == hex ? 2 : 0).padding(-4))
                    }
                    .buttonStyle(.plain)
                }
                ColorPicker("", selection: Binding(get: { Color(hex: color) ?? .gray }, set: { color = $0.hexString }), supportsOpacity: false)
                    .labelsHidden().frame(width: 32, height: 32)
            }
        }
    }
}

extension Color {
    /// #rrggbb for this color (in sRGB).
    var hexString: String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a)
        let c = [r, g, b].map { Int((min(1, max(0, $0)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", c[0], c[1], c[2])
    }
}
