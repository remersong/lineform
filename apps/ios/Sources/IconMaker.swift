import SwiftUI

// The icon maker (ADR-030 v3). Three questions, one per tab: what's the mark, what's behind it, and which faint figure
// sits under it. Saved to the app with PATCH /v1/apps/:id { iconDesign }. Owners and admins.

struct IconMakerView: View {
    let app: AppSummary
    let onSaved: (AppSummary) -> Void
    @EnvironmentObject private var session: Session
    @Environment(\.dismiss) private var dismiss
    @State private var design: IconDesign
    @State private var tab = Tab.mark
    @State private var markKind: MarkKind
    @State private var saving = false
    @State private var error: String?

    enum Tab: String, CaseIterable { case mark = "Mark", background = "Background", pattern = "Pattern" }
    enum MarkKind: String, CaseIterable { case glyph = "Icon", letters = "Letters", draw = "Draw" }

    init(app: AppSummary, onSaved: @escaping (AppSummary) -> Void) {
        self.app = app
        self.onSaved = onSaved
        let d = app.design
        _design = State(initialValue: d)
        let screen = UserDefaults.standard.string(forKey: "LineformScreen")?.split(separator: ":").last.map { String($0).capitalized }
        _tab = State(initialValue: Tab(rawValue: screen ?? "") ?? .mark)
        switch d.mark {
        case .letters: _markKind = State(initialValue: .letters)
        case .drawing: _markKind = State(initialValue: .draw)
        default: _markKind = State(initialValue: .glyph)
        }
    }

    private var drawing: Bool { tab == .mark && markKind == .draw }

    var body: some View {
        VStack(spacing: 0) {
            // The stage: the icon, big, on a wash of its own color.
            VStack(spacing: 0) {
                HStack {
                    Button("Cancel") { dismiss() }.font(.hub(size: 16, weight: .medium)).foregroundStyle(.secondary)
                    Spacer()
                    Text(app.name).font(.hub(size: 16, weight: .bold))
                    Spacer()
                    Button { Task { await save(design) } } label: {
                        Text(saving ? "Saving…" : "Done").font(.hub(size: 15, weight: .bold)).foregroundStyle(.white)
                            .padding(.horizontal, 16).frame(height: 34)
                            .background(Color.brand, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    .disabled(saving)
                }
                .padding(.horizontal, 18)
                .frame(height: 56)
                IconView(design: design, size: drawing ? 84 : 150)
                    .shadow(color: design.baseColor.opacity(0.35), radius: 24, y: 14)
                    .padding(.top, drawing ? 2 : 14)
                    .padding(.bottom, drawing ? 18 : 34)
                    .animation(.spring(response: 0.3, dampingFraction: 0.8), value: design)
                    .animation(.spring(response: 0.35, dampingFraction: 0.85), value: drawing)
            }
            .frame(maxWidth: .infinity)

            // The tray: one tab per question.
            VStack(spacing: 0) {
                HStack(spacing: 26) {
                    ForEach(Tab.allCases, id: \.self) { t in
                        Button { withAnimation(.easeOut(duration: 0.15)) { tab = t } } label: {
                            Text(t.rawValue).font(.hub(size: 15, weight: tab == t ? .bold : .medium))
                                .foregroundStyle(tab == t ? Color.primary : .secondary)
                                .padding(.vertical, 12)
                                .overlay(alignment: .bottom) { Rectangle().fill(tab == t ? Color.brand : .clear).frame(height: 3) }
                        }
                        .buttonStyle(.plain)
                    }
                    Spacer()
                }
                .padding(.horizontal, 22)
                .overlay(alignment: .bottom) { Rectangle().fill(Color.primary.opacity(0.08)).frame(height: 1) }

                if drawing {
                    // Not in a scroll view: drawing strokes must reach the pad.
                    VStack(spacing: 14) {
                        markKindPicker
                        DrawingPad(design: $design)
                        WeightPicker(weight: $design.weight)
                    }
                    .padding(.horizontal, 22).padding(.top, 16)
                    Spacer(minLength: 0)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 22) {
                            switch tab {
                            case .mark: markTab
                            case .background: BackgroundTab(design: $design)
                            case .pattern: PatternTab(design: $design)
                            }
                            if let error { Text(error).font(.hub(.footnote)).foregroundStyle(.red) }
                            if app.iconDesign != nil {
                                Button("Back to the default icon") { Task { await save(nil) } }
                                    .font(.hub(size: 14, weight: .medium)).foregroundStyle(.secondary)
                                    .frame(maxWidth: .infinity).padding(.top, 4)
                                    .disabled(saving)
                            }
                        }
                        .padding(.horizontal, 22)
                        .padding(.top, 18)
                        .padding(.bottom, 30)
                    }
                }
            }
            .background(Color.menu, in: UnevenRoundedRectangle(topLeadingRadius: 30, topTrailingRadius: 30, style: .continuous))
            .background(Color.menu.padding(.top, 60).ignoresSafeArea(edges: .bottom))
        }
        // The stage's wash runs behind the tray too, so its rounded corners sit on it.
        .background(alignment: .top) {
            ZStack {
                Color.library
                RadialGradient(colors: [design.baseColor.opacity(0.22), design.baseColor.opacity(0.07)], center: UnitPoint(x: 0.5, y: 0.2), startRadius: 0, endRadius: 320)
            }
            .ignoresSafeArea()
        }
        .interactiveDismissDisabled(drawing)
        .hubPage()
    }

    private var markKindPicker: some View {
        Chips(options: MarkKind.allCases.map { ($0, $0.rawValue) }, selection: $markKind)
    }

    @ViewBuilder private var markTab: some View {
        markKindPicker
        if markKind == .glyph { GlyphPicker(design: $design) } else { LettersEditor(design: $design) }
        TitledGroup("Layout") {
            HStack(spacing: 12) {
                ForEach(IconDesign.Layout.allCases, id: \.self) { layout in
                    OptionCard(selected: design.layout == layout, label: layout == .center ? "Centered" : "Bleed") {
                        IconView(design: { var d = design; d.layout = layout; return d }(), size: 52, depth: false)
                    } action: { design.layout = layout }
                }
            }
            if design.layout == .center {
                HStack(spacing: 12) {
                    GlyphView(name: "minimize-2", size: 16, color: .secondary)
                    Slider(value: $design.size, in: 0.3...0.8)
                    GlyphView(name: "maximize-2", size: 16, color: .secondary)
                }
            }
        }
        TitledGroup("Weight") { WeightPicker(weight: $design.weight) }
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

/// A titled group in the maker.
private struct TitledGroup<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content
    init(_ title: String, @ViewBuilder content: () -> Content) { self.title = title; self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.hub(.subheadline).weight(.semibold)).foregroundStyle(.secondary)
            content
        }
    }
}

/// A choice shown as a preview with a label under it.
private struct OptionCard<Preview: View>: View {
    let selected: Bool
    let label: String
    @ViewBuilder let preview: Preview
    let action: () -> Void
    var body: some View {
        Button {
            action()
            UISelectionFeedbackGenerator().selectionChanged()
        } label: {
            VStack(spacing: 6) {
                preview
                Text(label).font(.hub(size: 12, weight: selected ? .bold : .medium)).foregroundStyle(selected ? .primary : .secondary)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
            .background(Color.tile, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(selected ? Color.primary : Color.primary.opacity(0.08), lineWidth: selected ? 2 : 1))
        }
        .buttonStyle(.plain)
    }
}

private struct WeightPicker: View {
    @Binding var weight: IconDesign.Weight
    var body: some View {
        Chips(options: [(.thin, "Thin"), (.regular, "Regular"), (.bold, "Bold")], selection: $weight)
    }
}

/// A row of choices, the chosen one filled: the hub's stand-in for a segmented control.
private struct Chips<Value: Hashable>: View {
    let options: [(Value, String)]
    @Binding var selection: Value
    var body: some View {
        HStack(spacing: 6) {
            ForEach(options, id: \.0) { value, label in
                let on = selection == value
                Button {
                    selection = value
                    UISelectionFeedbackGenerator().selectionChanged()
                } label: {
                    Text(label).font(.hub(size: 14, weight: on ? .bold : .medium))
                        .foregroundStyle(on ? Color.menu : .primary)
                        .frame(maxWidth: .infinity).frame(height: 36)
                        .background(on ? Color.primary : Color.tile, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).strokeBorder(on ? .clear : Color.primary.opacity(0.08)))
                }
                .buttonStyle(.plain)
            }
        }
    }
}

// MARK: - Background

private struct BackgroundTab: View {
    @Binding var design: IconDesign
    private static let gradients: [(String, String)] = [
        ("#7b8cff", "#3d5afe"), ("#a7f3d0", "#0ea5e9"), ("#fde68a", "#f97316"), ("#fbcfe8", "#f43f5e"),
        ("#c4b5fd", "#7c3aed"), ("#5fd3a5", "#1f6b4a"), ("#94a3b8", "#1e293b"), ("#fda4af", "#7c3aed"),
    ]
    private static let directions: [(Double, String)] = [(90, "arrow-right"), (135, "arrow-down-right"), (180, "arrow-down"), (45, "arrow-up-right")]

    var body: some View {
        TitledGroup("Background") {
            HStack(spacing: 10) {
                ForEach(IconDesign.Fill.Kind.allCases, id: \.self) { kind in
                    OptionCard(selected: design.fill.kind == kind, label: kind.rawValue.capitalized) {
                        IconView(design: { var d = design; d.fill = fill(kind); return d }(), size: 46, depth: false)
                    } action: { design.fill = fill(kind); if kind == .light { design.markColorHex = nil } }
                }
            }
        }
        switch design.fill {
        case let .gradient(from, to, angle):
            TitledGroup("Gradient") {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 4), spacing: 10) {
                    ForEach(Array(Self.gradients.enumerated()), id: \.offset) { _, pair in
                        Button { design.fill = .gradient(from: pair.0, to: pair.1, angle: angle) } label: {
                            LineformTile().fill(LinearGradient(colors: [Color(hex: pair.0) ?? .gray, Color(hex: pair.1) ?? .gray], startPoint: .topLeading, endPoint: .bottomTrailing))
                                .frame(height: 52)
                                .overlay(LineformTile().strokeBorder(Color.primary, lineWidth: from == pair.0 && to == pair.1 ? 2 : 0).padding(-3))
                        }
                        .buttonStyle(.plain)
                    }
                }
                HStack(spacing: 14) {
                    ColorWell(label: "From", hex: Binding(get: { from }, set: { design.fill = .gradient(from: $0, to: to, angle: angle) }))
                    ColorWell(label: "To", hex: Binding(get: { to }, set: { design.fill = .gradient(from: from, to: $0, angle: angle) }))
                    Spacer()
                    ForEach(Self.directions, id: \.0) { dir in
                        Button { design.fill = .gradient(from: from, to: to, angle: dir.0) } label: {
                            GlyphView(name: dir.1, size: 18, color: angle == dir.0 ? Color.library : .primary)
                                .frame(width: 36, height: 36)
                                .background(angle == dir.0 ? Color.primary : Color.tile, in: Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Direction \(dir.1)")
                    }
                }
            }
        case .light:
            // Light: you pick the mark's color, and the background is a faint tint of it.
            TitledGroup("Mark color") {
                Swatches(hex: Binding(get: { design.fill.main }, set: { design.fill = .light($0); design.markColorHex = nil }))
                Text("The background is a light tint of the mark's color.").font(.hub(.footnote)).foregroundStyle(.secondary)
            }
        default:
            TitledGroup(design.fill.kind == .dark ? "Glow color" : "Color") {
                Swatches(hex: Binding(get: { design.fill.main }, set: { design.fill = fill(design.fill.kind, color: $0) }))
            }
        }
        if design.fill.kind != .light {
            TitledGroup("Mark color") { MarkColorRow(design: $design) }
        }
    }

    /// The same color, as another kind of fill.
    private func fill(_ kind: IconDesign.Fill.Kind, color: String? = nil) -> IconDesign.Fill {
        let c = color ?? design.fill.main
        switch kind {
        case .solid: return .solid(c)
        case .gradient:
            if case let .gradient(f, t, a) = design.fill, color == nil { return .gradient(from: f, to: t, angle: a) }
            return .gradient(from: shade(c, 0.3), to: c, angle: 135)
        case .dark: return .dark(c)
        case .light: return .light(c)
        }
    }
}

private struct ColorWell: View {
    let label: String
    @Binding var hex: String
    var body: some View {
        HStack(spacing: 6) {
            ColorPicker(label, selection: Binding(get: { Color(hex: hex) ?? .gray }, set: { hex = $0.hexString }), supportsOpacity: false).labelsHidden()
            Text(label).font(.hub(.footnote).weight(.medium)).foregroundStyle(.secondary)
        }
    }
}

/// Curated colors that look good as a background, plus your own.
private struct Swatches: View {
    @Binding var hex: String
    private let colors = ["#3d5afe", "#0ea5e9", "#14b8a6", "#1f9e74", "#84cc16", "#f5c542", "#f97316", "#f43f5e", "#ec4899", "#7c3aed", "#475569", "#18181b", "#a7f3d0"]
    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 7), spacing: 10) {
            ForEach(colors, id: \.self) { c in
                Button { hex = c; UISelectionFeedbackGenerator().selectionChanged() } label: {
                    Circle().fill(Color(hex: c) ?? .gray).frame(width: 32, height: 32)
                        .overlay(Circle().strokeBorder(Color.primary, lineWidth: hex.lowercased() == c ? 2 : 0).padding(-4))
                }
                .buttonStyle(.plain)
            }
            ColorPicker("", selection: Binding(get: { Color(hex: hex) ?? .gray }, set: { hex = $0.hexString }), supportsOpacity: false)
                .labelsHidden().frame(width: 32, height: 32)
        }
    }
}

/// The mark's color: Auto (whatever reads on the background) or one you pick.
private struct MarkColorRow: View {
    @Binding var design: IconDesign
    private let options = ["#ffffff", "#17171c", "#fde68a", "#fbcfe8", "#bfdbfe"]
    var body: some View {
        HStack(spacing: 10) {
            Button { design.markColorHex = nil } label: {
                Text("Auto").font(.hub(size: 13, weight: .semibold)).padding(.horizontal, 14).frame(height: 32)
                    .background(design.markColorHex == nil ? Color.primary : Color.tile, in: Capsule())
                    .foregroundStyle(design.markColorHex == nil ? Color.library : .primary)
            }
            .buttonStyle(.plain)
            ForEach(options, id: \.self) { hex in
                Button { design.markColorHex = hex } label: {
                    Circle().fill(Color(hex: hex) ?? .white).frame(width: 30, height: 30)
                        .overlay(Circle().strokeBorder(Color.primary.opacity(0.15)))
                        .overlay(Circle().strokeBorder(Color.primary, lineWidth: design.markColorHex == hex ? 2 : 0).padding(-4))
                }
                .buttonStyle(.plain)
            }
        }
    }
}

// MARK: - Pattern

private struct PatternTab: View {
    @Binding var design: IconDesign
    private let about: [IconDesign.Pattern: String] = [
        .grid: "Ruled lines and a diagonal, like a drafting sheet.",
        .circle: "One compass circle.",
        .compass: "An arc swung from the cut corner, with its point.",
        .vesica: "Two circles through each other's centers.",
        .none: "Just the mark.",
    ]
    var body: some View {
        TitledGroup("Pattern") {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 3), spacing: 12) {
                ForEach(IconDesign.Pattern.allCases, id: \.self) { pattern in
                    OptionCard(selected: design.pattern == pattern, label: pattern.rawValue.capitalized) {
                        // Without the mark, so the faint figure itself is what you compare.
                        IconView(design: { var d = design; d.pattern = pattern; d.mark = .drawing(paths: ["M0 0"]); return d }(), size: 64, depth: false)
                    } action: { design.pattern = pattern }
                }
            }
            Text(about[design.pattern] ?? "").font(.hub(.footnote)).foregroundStyle(.secondary)
        }
    }
}

// MARK: - Mark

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
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Color.primary.opacity(0.08)))
            let q = search.lowercased().trimmingCharacters(in: .whitespaces)
            let names = q.isEmpty ? Self.starters.filter { Glyphs.shared.path($0) != nil } : Array(Glyphs.shared.names.filter { $0.contains(q) }.prefix(120))
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 6), spacing: 8) {
                ForEach(names, id: \.self) { name in
                    let on: Bool = { if case let .glyph(n) = design.mark { return n == name }; return false }()
                    Button {
                        design.mark = .glyph(name: name)
                        UISelectionFeedbackGenerator().selectionChanged()
                    } label: {
                        GlyphView(name: name, size: 24, color: on ? .white : .primary)
                            .frame(maxWidth: .infinity).frame(height: 50)
                            .background(on ? design.baseColor : Color.tile, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Color.primary.opacity(on ? 0 : 0.08)))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(name)
                }
            }
        }
    }
}

private struct LettersEditor: View {
    @Binding var design: IconDesign
    @State private var text = ""
    @State private var font = "geist"

    var body: some View {
        VStack(spacing: 12) {
            TextField("Up to 3 letters", text: $text)
                .font(.hub(size: 28, weight: .semibold)).multilineTextAlignment(.center)
                .padding(12).background(Color.tile, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.primary.opacity(0.08)))
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                ForEach(IconFonts.options, id: \.key) { option in
                    Button { font = option.key; UISelectionFeedbackGenerator().selectionChanged() } label: {
                        VStack(spacing: 2) {
                            Text(text.isEmpty ? "Aa" : String(text.prefix(2))).font(IconFonts.font(option.key, size: 26, weight: .semibold))
                            Text(option.label).font(.hub(size: 11, weight: .medium)).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity).frame(height: 64)
                        .background(Color.tile, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(font == option.key ? Color.primary : Color.primary.opacity(0.08), lineWidth: font == option.key ? 2 : 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .onAppear {
            if case let .letters(t, f) = design.mark { text = t; font = f } else { text = "" }
        }
        .onChange(of: text) { _, _ in apply() }
        .onChange(of: font) { _, _ in apply() }
    }

    private func apply() {
        let t = String(text.prefix(3))
        if text != t { text = t }
        if !t.isEmpty { design.mark = .letters(text: t, font: font) }
    }
}

/// Draw your own mark on the icon itself. With Smooth on, each stroke is simplified and refit as curves as you go,
/// so it reads like vector art. Strokes are stored in a 0–100 box.
private struct DrawingPad: View {
    @Binding var design: IconDesign
    @State private var smooth = true
    @State private var current: [CGPoint] = []
    private let side: CGFloat = 250

    private var strokes: [String] { if case let .drawing(p) = design.mark { return p }; return [] }

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                IconView(design: { var d = design; d.mark = .drawing(paths: ["M0 0"]); d.layout = .center; return d }(), size: side, depth: false)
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
                .clipShape(LineformTile())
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
                Toggle(isOn: $smooth) { Text("Smooth").font(.hub(.subheadline).weight(.semibold)) }
                    .toggleStyle(.button).buttonStyle(.bordered).tint(smooth ? .primary : .secondary)
                Spacer()
                Button { undo() } label: { GlyphView(name: "undo-2", size: 18) }.buttonStyle(.bordered).disabled(strokes.isEmpty).accessibilityLabel("Undo")
                Button { design.mark = .glyph(name: "pencil") } label: { GlyphView(name: "trash", size: 18) }.buttonStyle(.bordered).disabled(strokes.isEmpty).accessibilityLabel("Clear")
            }
        }
    }

    private func commit() {
        defer { current = [] }
        guard current.count > 1 else { return }
        let d = smooth ? Smoothing.path(current) : Smoothing.polyline(current)
        design.mark = .drawing(paths: Array((strokes + [d]).suffix(40)))
        design.size = max(design.size, 0.75)
        design.layout = .center
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }
    private func undo() {
        let rest = Array(strokes.dropLast())
        design.mark = rest.isEmpty ? .glyph(name: "pencil") : .drawing(paths: rest)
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

extension Color {
    /// #rrggbb for this color (in sRGB).
    var hexString: String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a)
        let c = [r, g, b].map { Int((min(1, max(0, $0)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", c[0], c[1], c[2])
    }
}
