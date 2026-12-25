import SwiftUI

// The icon maker (ADR-030): a symbol (glyph, emoji, letters or your own drawing), a background and a finish, saved
// to the app with PATCH /v1/apps/:id { iconDesign }. Owners and admins.

struct IconMakerView: View {
    let app: AppSummary
    let onSaved: (AppSummary) -> Void
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var design: IconDesign
    @State private var tab = Tab.symbol
    @State private var saving = false
    @State private var error: String?

    enum Tab: String, CaseIterable { case symbol = "Symbol", background = "Background", finish = "Finish" }

    init(app: AppSummary, onSaved: @escaping (AppSummary) -> Void) {
        self.app = app
        self.onSaved = onSaved
        _design = State(initialValue: app.design)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ZStack {
                    RadialGradient(colors: [Color.tile, Color.library], center: .center, startRadius: 10, endRadius: 200)
                    IconView(design: design, size: 140)
                }
                .frame(height: 210)
                .overlay(alignment: .topTrailing) {
                    if design.background.kind == .radial || design.background.kind == .angular {
                        Text("Drag to move the light").font(.caption2.weight(.medium)).foregroundStyle(.secondary).padding(10)
                    }
                }
                .gesture(DragGesture(minimumDistance: 0).onChanged { v in
                    // On the preview, dragging moves a radial or angular gradient's center.
                    guard design.background.kind == .radial || design.background.kind == .angular else { return }
                    let origin = CGPoint(x: UIScreen.main.bounds.width / 2 - 70, y: 35)
                    let x = Double(min(1, max(0, (v.location.x - origin.x) / 140))), y = Double(min(1, max(0, (v.location.y - origin.y) / 140)))
                    design.background.center = IconDesign.Point(x: x, y: y)
                })

                Picker("Part", selection: $tab) { ForEach(Tab.allCases, id: \.self) { Text($0.rawValue) } }
                    .pickerStyle(.segmented).padding(.horizontal, 20).padding(.vertical, 12)

                ScrollView {
                    switch tab {
                    case .symbol: SymbolEditor(design: $design)
                    case .background: BackgroundEditor(background: $design.background)
                    case .finish: FinishEditor(design: $design)
                    }
                    if let error { Text(error).font(.footnote).foregroundStyle(.red).padding() }
                }
            }
            .background(Color.library)
            .navigationTitle(app.name).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Done") { Task { await save(design) } }.bold().disabled(saving)
                }
                ToolbarItem(placement: .bottomBar) {
                    if app.iconDesign != nil {
                        Button("Use the app's own icon") { Task { await save(nil) } }.font(.footnote).disabled(saving)
                    }
                }
            }
        }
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

// MARK: - Symbol

private struct SymbolEditor: View {
    @Binding var design: IconDesign
    @State private var kind: Kind = .glyph
    @State private var search = ""

    enum Kind: String, CaseIterable { case glyph = "Glyph", emoji = "Emoji", letters = "Letters", draw = "Draw" }

    private var color: Binding<Color> {
        Binding(get: {
            switch design.symbol {
            case let .glyph(_, c), let .letters(_, c, _), let .drawing(c, _, _): Color(hex: c) ?? .white
            default: .white
            }
        }, set: { new in
            let hex = new.hexString
            switch design.symbol {
            case let .glyph(n, _): design.symbol = .glyph(name: n, color: hex)
            case let .letters(t, _, f): design.symbol = .letters(text: t, color: hex, font: f)
            case let .drawing(_, w, p): design.symbol = .drawing(color: hex, width: w, paths: p)
            default: break
            }
        })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Picker("Kind", selection: $kind) { ForEach(Kind.allCases, id: \.self) { Text($0.rawValue) } }.pickerStyle(.segmented)
            switch kind {
            case .glyph: glyphs
            case .emoji: emoji
            case .letters: letters
            case .draw: DrawingPad(design: $design)
            }
            if kind != .emoji { ColorRow(color: color, label: "Symbol color") }
            HStack {
                Text("Size").font(.subheadline.weight(.medium))
                Slider(value: $design.scale, in: 0.3...1)
            }
        }
        .padding(.horizontal, 20)
        .onAppear {
            switch design.symbol {
            case .glyph: kind = .glyph
            case .emoji: kind = .emoji
            case .letters: kind = .letters
            case .drawing: kind = .draw
            case .photo: kind = .glyph
            }
        }
    }

    private var glyphs: some View {
        VStack(spacing: 12) {
            TextField("Search icons (heart, pill, book…)", text: $search)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .padding(10).background(Color.tile, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            let q = search.lowercased().trimmingCharacters(in: .whitespaces)
            let names = Glyphs.shared.names.filter { q.isEmpty ? Self.starters.contains($0) : $0.contains(q) }.prefix(120)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 6), spacing: 6) {
                ForEach(Array(names), id: \.self) { name in
                    let selected: Bool = { if case let .glyph(n, _) = design.symbol { return n == name }; return false }()
                    Button {
                        let c: String = { if case let .glyph(_, c) = design.symbol { return c }; if case let .letters(_, c, _) = design.symbol { return c }; return "#ffffff" }()
                        design.symbol = .glyph(name: name, color: c)
                        UISelectionFeedbackGenerator().selectionChanged()
                    } label: {
                        (Glyphs.shared.path(name) ?? Path())
                            .applying(CGAffineTransform(scaleX: 1, y: 1))
                            .stroke(selected ? Color.accentColor : .primary, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                            .frame(width: 24, height: 24)
                            .frame(maxWidth: .infinity).frame(height: 48)
                            .background(selected ? Color.accentColor.opacity(0.14) : Color.tile, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(name)
                }
            }
        }
    }

    private static let starters: Set<String> = ["heart", "pill", "book-open", "star", "sun", "moon", "bell", "check", "dumbbell", "coffee", "leaf", "flame", "music", "camera", "map-pin", "wine", "carrot", "hourglass", "flask-conical", "hand", "calendar", "list-checks", "wallet", "house", "car", "plane", "dog", "cat", "gift", "trophy", "zap", "cloud", "droplet", "smile", "message-circle", "pencil"]

    @State private var emojiText = ""
    private var emoji: some View {
        TextField("Type or pick an emoji", text: $emojiText)
            .font(.system(size: 44)).multilineTextAlignment(.center)
            .padding(14).background(Color.tile, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .onAppear { if case let .emoji(t) = design.symbol { emojiText = t } }
            .onChange(of: emojiText) { _, t in
                guard let last = t.last(where: { $0.unicodeScalars.contains { $0.properties.isEmoji && $0.value > 0x238C } }) else { return }
                if emojiText != String(last) { emojiText = String(last) }
                design.symbol = .emoji(text: String(last))
            }
    }

    @State private var lettersText = ""
    @State private var font = "rounded"
    private var letters: some View {
        VStack(spacing: 12) {
            TextField("Up to 3 letters", text: $lettersText)
                .font(.system(size: 30, weight: .semibold)).multilineTextAlignment(.center)
                .padding(12).background(Color.tile, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            Picker("Typeface", selection: $font) {
                Text("Sans").tag("sans"); Text("Serif").tag("serif"); Text("Rounded").tag("rounded"); Text("Mono").tag("mono")
            }
            .pickerStyle(.segmented)
        }
        .onAppear { if case let .letters(t, _, f) = design.symbol { lettersText = t; font = f } }
        .onChange(of: lettersText) { _, _ in applyLetters() }
        .onChange(of: font) { _, _ in applyLetters() }
    }
    private func applyLetters() {
        let t = String(lettersText.prefix(3))
        if lettersText != t { lettersText = t }
        guard !t.isEmpty else { return }
        let c: String = { if case let .letters(_, c, _) = design.symbol { return c }; if case let .glyph(_, c) = design.symbol { return c }; return "#ffffff" }()
        design.symbol = .letters(text: t, color: c, font: font)
    }
}

// MARK: - Drawing (with smoothing)

/// Draw your own symbol on the icon itself. With Smooth on, each stroke is simplified and refit as curves as you go,
/// so it reads like vector art instead of a scribble. Strokes are stored in a 0–100 box.
private struct DrawingPad: View {
    @Binding var design: IconDesign
    @State private var smooth = true
    @State private var current: [CGPoint] = []
    @State private var width: Double = 7
    private let side: CGFloat = 300

    private var strokes: [String] { if case let .drawing(_, _, p) = design.symbol { return p }; return [] }
    private var inkHex: String {
        switch design.symbol {
        case let .glyph(_, c), let .letters(_, c, _), let .drawing(c, _, _): c
        default: "#ffffff"
        }
    }

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                IconView(design: IconDesign(symbol: .emoji(text: " "), background: design.background, finish: .matte), size: side, depth: false)
                Canvas { ctx, size in
                    let scale = CGAffineTransform(scaleX: size.width / 100, y: size.height / 100)
                    let style = StrokeStyle(lineWidth: width * size.width / 100, lineCap: .round, lineJoin: .round)
                    let ink = Color(hex: inkHex) ?? .white
                    for d in strokes { ctx.stroke(SVGPath.parse(d).applying(scale), with: .color(ink), style: style) }
                    if current.count > 1 {
                        if smooth {
                            ctx.stroke(Path(polyline(current)).applying(scale), with: .color(ink.opacity(0.35)), style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
                            ctx.stroke(SVGPath.parse(Smoothing.path(current)).applying(scale), with: .color(ink), style: style)
                        } else {
                            ctx.stroke(Path(polyline(current)).applying(scale), with: .color(ink), style: style)
                        }
                    }
                }
                .frame(width: side, height: side)
                // Where the symbol will sit at the chosen size.
                RoundedRectangle(cornerRadius: 12).strokeBorder(.white.opacity(0.25), style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
                    .frame(width: side * 0.8, height: side * 0.8)
                    .allowsHitTesting(false)
            }
            .frame(width: side, height: side)
            .clipShape(RoundedRectangle(cornerRadius: side * 0.29, style: .continuous))
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { v in
                    let p = CGPoint(x: min(100, max(0, v.location.x / side * 100)), y: min(100, max(0, v.location.y / side * 100)))
                    if let last = current.last, hypot(last.x - p.x, last.y - p.y) < 0.6 { return }
                    current.append(p)
                }
                .onEnded { _ in commit() })

            HStack(spacing: 10) {
                Toggle(isOn: $smooth) { Text("Smooth").font(.subheadline.weight(.semibold)) }
                    .toggleStyle(.button).buttonStyle(.bordered).tint(smooth ? .accentColor : .secondary)
                Picker("Pen", selection: $width) { Text("Fine").tag(4.0); Text("Medium").tag(7.0); Text("Bold").tag(11.0) }.pickerStyle(.segmented)
                Button { undo() } label: { Image(systemName: "arrow.uturn.backward") }.buttonStyle(.bordered).disabled(strokes.isEmpty).accessibilityLabel("Undo")
                Button(role: .destructive) { clear() } label: { Image(systemName: "trash") }.buttonStyle(.bordered).disabled(strokes.isEmpty).accessibilityLabel("Clear")
            }
            .onChange(of: width) { _, w in if case let .drawing(c, _, p) = design.symbol { design.symbol = .drawing(color: c, width: w, paths: p) } }
            Text("Draw at the full size here; Size below scales it on the icon.").font(.caption).foregroundStyle(.secondary)
        }
    }

    private func polyline(_ pts: [CGPoint]) -> CGPath {
        let p = CGMutablePath()
        p.addLines(between: pts)
        return p
    }

    private func commit() {
        defer { current = [] }
        guard current.count > 1 else { return }
        let d = smooth ? Smoothing.path(current) : Smoothing.polyline(current)
        let paths = (strokes + [d]).suffix(40)
        design.symbol = .drawing(color: inkHex, width: width, paths: Array(paths))
        design.scale = max(design.scale, 0.8)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }
    private func undo() {
        guard case let .drawing(c, w, p) = design.symbol else { return }
        let rest = Array(p.dropLast())
        design.symbol = rest.isEmpty ? .glyph(name: "pencil", color: c) : .drawing(color: c, width: w, paths: rest)
    }
    private func clear() {
        design.symbol = .glyph(name: "pencil", color: inkHex)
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
        let left = simplify(Array(pts[0...index]), epsilon: epsilon)
        let right = simplify(Array(pts[index...]), epsilon: epsilon)
        return left.dropLast() + right
    }

    private static func distance(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint) -> CGFloat {
        let dx = b.x - a.x, dy = b.y - a.y
        let len = hypot(dx, dy)
        if len == 0 { return hypot(p.x - a.x, p.y - a.y) }
        return abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len
    }

    private static func f(_ v: CGFloat) -> String { String(format: "%.1f", v) }
}

// MARK: - Background

private struct BackgroundEditor: View {
    @Binding var background: IconDesign.Background

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 8) {
                ForEach(IconDesign.Background.Kind.allCases, id: \.self) { kind in
                    Button {
                        background.kind = kind
                        if kind == .mesh, background.stops.count < 3 { background.stops.append(.init(color: shade(background.stops.first?.color ?? "#64748b", 0.4), at: 1)) }
                        UISelectionFeedbackGenerator().selectionChanged()
                    } label: {
                        VStack(spacing: 6) {
                            IconView(design: IconDesign(symbol: .emoji(text: " "), background: IconDesign.Background(kind: kind, stops: background.stops, angle: background.angle, center: background.center), finish: .matte), size: 50, depth: false)
                                .overlay(RoundedRectangle(cornerRadius: 50 * 0.29 + 3, style: .continuous).strokeBorder(background.kind == kind ? Color.primary : .clear, lineWidth: 2).padding(-4))
                            Text(kind.rawValue.capitalized).font(.caption.weight(background.kind == kind ? .bold : .regular))
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.plain)
                }
            }

            if background.kind == .solid {
                ColorRow(color: stopColor(0), label: "Color")
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text(background.kind == .mesh ? "Colors (the first fills, the rest glow from the corners)" : "Colors").font(.subheadline.weight(.medium))
                    ForEach(background.stops.indices, id: \.self) { i in
                        HStack(spacing: 12) {
                            ColorPicker("", selection: stopColor(i), supportsOpacity: false).labelsHidden()
                            if background.kind != .mesh {
                                Slider(value: Binding(get: { background.stops[i].at }, set: { background.stops[i].at = $0 }), in: 0...1)
                            } else {
                                Text(["Base", "Top left", "Top right", "Bottom right", "Bottom left"][min(i, 4)]).font(.subheadline)
                                Spacer()
                            }
                            if background.stops.count > 2 {
                                Button { background.stops.remove(at: i) } label: { Image(systemName: "minus.circle.fill").foregroundStyle(.secondary) }.accessibilityLabel("Remove color")
                            }
                        }
                    }
                    if background.stops.count < 5 {
                        Button { background.stops.append(.init(color: shade(background.stops.last?.color ?? "#64748b", 0.35), at: 1)) } label: { Label("Add a color", systemImage: "plus") }.font(.subheadline)
                    }
                }
            }

            if background.kind == .linear || background.kind == .angular {
                HStack {
                    Text("Angle").font(.subheadline.weight(.medium))
                    Slider(value: $background.angle, in: 0...360)
                    Text("\(Int(background.angle))°").font(.footnote.monospacedDigit()).foregroundStyle(.secondary).frame(width: 40)
                }
            }
            HStack {
                Text("Grain").font(.subheadline.weight(.medium))
                Slider(value: $background.grain, in: 0...1)
            }

            Text("Presets").font(.subheadline.weight(.medium))
            HStack(spacing: 12) {
                ForEach(Array(Self.presets.enumerated()), id: \.offset) { _, preset in
                    Button { background = preset } label: {
                        IconView(design: IconDesign(symbol: .emoji(text: " "), background: preset, finish: .matte), size: 44, depth: false)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.horizontal, 20)
    }

    private func stopColor(_ i: Int) -> Binding<Color> {
        Binding(get: { Color(hex: background.stops[safe: i]?.color ?? "#64748b") ?? .gray },
                set: { if background.stops.indices.contains(i) { background.stops[i].color = $0.hexString } })
    }

    static let presets: [IconDesign.Background] = [
        .init(kind: .radial, stops: [.init(color: "#ffb199", at: 0), .init(color: "#ff4d6d", at: 0.6), .init(color: "#8a1538", at: 1)], center: .init(x: 0.3, y: 0.2)),
        .init(kind: .linear, stops: [.init(color: "#a7f3d0", at: 0), .init(color: "#0ea5e9", at: 1)], angle: 160),
        .init(kind: .angular, stops: [.init(color: "#fde68a", at: 0), .init(color: "#f97316", at: 0.5)], angle: 90, center: .init(x: 0.5, y: 0.5)),
        .init(kind: .mesh, stops: [.init(color: "#6366f1", at: 0), .init(color: "#c4b5fd", at: 0), .init(color: "#f9a8d4", at: 0), .init(color: "#22d3ee", at: 0)]),
        .init(kind: .radial, stops: [.init(color: "#3fa06f", at: 0), .init(color: "#1f6b4a", at: 0.55), .init(color: "#123f2c", at: 1)], center: .init(x: 0.25, y: 0.15)),
        .init(kind: .linear, stops: [.init(color: "#2b2b30", at: 0), .init(color: "#0e0e10", at: 1)], angle: 180),
    ]
}

// MARK: - Finish

private struct FinishEditor: View {
    @Binding var design: IconDesign
    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 3), spacing: 22) {
            ForEach(IconDesign.Finish.allCases, id: \.self) { finish in
                Button {
                    design.finish = finish
                    UIImpactFeedbackGenerator(style: .soft).impactOccurred()
                } label: {
                    VStack(spacing: 10) {
                        var d = design
                        let _ = d.finish = finish
                        IconView(design: d, size: 72)
                        Text(finish.rawValue.capitalized).font(.subheadline.weight(design.finish == finish ? .bold : .regular))
                            .foregroundStyle(design.finish == finish ? .primary : .secondary)
                    }
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 8)
    }
}

// MARK: - Shared bits

private struct ColorRow: View {
    @Binding var color: Color
    let label: String
    private let swatches = ["#ffffff", "#17171c", "#f5c542", "#f43f5e", "#3d5afe", "#3fb68b", "#99f6e4", "#7c3aed"]
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(label).font(.subheadline.weight(.medium))
            HStack(spacing: 10) {
                ForEach(swatches, id: \.self) { hex in
                    let c = Color(hex: hex) ?? .white
                    Button { color = c } label: {
                        Circle().fill(c).frame(width: 30, height: 30)
                            .overlay(Circle().strokeBorder(Color.primary.opacity(0.15)))
                            .overlay(Circle().strokeBorder(Color.primary, lineWidth: color.hexString == hex ? 2 : 0).padding(-4))
                    }
                    .buttonStyle(.plain)
                }
                ColorPicker("", selection: $color, supportsOpacity: false).labelsHidden()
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

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
