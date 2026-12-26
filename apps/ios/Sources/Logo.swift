import SwiftUI

/// The name people see in the hub. A working name (CLAUDE.md, Renaming): change it here and in project.yml.
enum Brand { static let name = "Lineform" }

/// The logo: a half circle above, its twin turned upside down below, and two linked rings between them. The same drawing
/// as logo-experiments/03-four-piece.svg, kept as lines so it can draw itself (`progress` 0 → 1) and be any size.
struct LogoMark: View, Animatable {
    enum Paint { case gradient, solid(Color) }
    var paint: Paint = .gradient
    var progress: Double = 1
    var line: CGFloat = 26

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    // The drawing's own units. Everything has a twin, turned 180° about the middle.
    private static let size = CGSize(width: 292, height: 287)
    private static let gap: CGFloat = 7
    private static let bowl: Path = {
        var p = Path()
        p.move(to: CGPoint(x: 10, y: 10))
        p.addLine(to: CGPoint(x: 190, y: 10))
        p.addArc(center: CGPoint(x: 100, y: 10), radius: 90, startAngle: .degrees(0), endAngle: .degrees(180), clockwise: false)
        p.closeSubpath()
        return p
    }()
    private static let ring = Path { $0.addArc(center: CGPoint(x: 192, y: 108), radius: 90, startAngle: .degrees(-90), endAngle: .degrees(270), clockwise: false) }
    private static let turn = CGAffineTransform(translationX: 292, y: 287).rotated(by: .pi)

    var body: some View {
        Canvas { ctx, size in
            // The outer edge of the lines, not their middle, touches the frame.
            let full = CGSize(width: Self.size.width - 20 + line, height: Self.size.height - 20 + line)
            let k = min(size.width / full.width, size.height / full.height)
            ctx.translateBy(x: size.width / 2, y: size.height / 2)
            ctx.scaleBy(x: k, y: k)
            ctx.translateBy(x: -Self.size.width / 2, y: -Self.size.height / 2)

            // The half circles draw first, then the rings run out from behind them.
            let bowls = min(1, progress / 0.6), rings = max(0, (progress - 0.3) / 0.7)
            let pen = StrokeStyle(lineWidth: line), channel = StrokeStyle(lineWidth: line + 2 * Self.gap)
            func drawn(_ p: Path, _ t: Double) -> Path { t >= 1 ? p : p.trimmedPath(from: 0, to: t) }

            ctx.drawLayer { behind in
                for twin in [false, true] {
                    behind.drawLayer { c in
                        // Over and under: each ring gives way to the other at one of their two crossings.
                        c.stroke(place(drawn(Self.ring, rings), twin), with: shading(twin, ring: true), style: pen)
                        c.blendMode = .destinationOut
                        c.clip(to: Path(CGRect(x: -40, y: twin ? 143.5 : -40, width: 372, height: 183.5)))
                        c.stroke(place(drawn(Self.ring, rings), !twin), with: .color(.black), style: channel)
                    }
                }
                behind.blendMode = .destinationOut
                for twin in [false, true] {
                    behind.fill(place(Self.bowl, twin), with: .color(.black))
                    behind.stroke(place(Self.bowl, twin), with: .color(.black), style: channel)
                }
            }
            for twin in [false, true] { ctx.stroke(place(drawn(Self.bowl, bowls), twin), with: shading(twin, ring: false), style: pen) }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    private func place(_ p: Path, _ twin: Bool) -> Path { twin ? p.applying(Self.turn) : p }

    private func shading(_ twin: Bool, ring: Bool) -> GraphicsContext.Shading {
        switch paint {
        case .solid(let color): return .color(color)
        case .gradient:
            var from = ring ? CGPoint(x: 120, y: 60) : CGPoint(x: 20, y: 0)
            var to = ring ? CGPoint(x: 270, y: 190) : CGPoint(x: 170, y: 110)
            if twin { from = from.applying(Self.turn); to = to.applying(Self.turn) }
            return .linearGradient(Self.warm, startPoint: from, endPoint: to)
        }
    }

    private static let warm = Gradient(stops: [
        .init(color: Color(hex: "#ffe02e")!, location: 0), .init(color: Color(hex: "#fdc20c")!, location: 0.3),
        .init(color: Color(hex: "#f3863c")!, location: 0.68), .init(color: Color(hex: "#e93e3a")!, location: 1),
    ])
}

/// The logo drawing itself: once as a greeting, or over and over while something loads. Still if Reduce Motion is on.
struct LogoDrawing: View {
    var paint: LogoMark.Paint = .gradient
    var loops = false
    var line: CGFloat = 26
    @State private var progress = 0.0
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        LogoMark(paint: paint, progress: still ? 1 : progress, line: line)
            .onAppear {
                let draw = Animation.easeInOut(duration: loops ? 1.0 : 1.1)
                withAnimation(loops ? draw.repeatForever(autoreverses: true) : draw) { progress = 1 }
            }
    }
}

/// While the hub starts: the logo, where the launch screen had it (UILaunchScreen in project.yml).
struct HubLoading: View {
    var body: some View {
        LogoMark().frame(width: 104, height: 104)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color("LaunchBackground"))
            .ignoresSafeArea()
            .accessibilityElement()
            .accessibilityLabel("Opening \(Brand.name)")
    }
}

/// The field behind the hub's header: the brand color, warming toward the top corner like the app icon, with the
/// logo large and faint, cropped by the edge.
struct BrandField: View {
    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.brand
            RadialGradient(colors: [.brandWarm, .brandWarm.opacity(0)], center: UnitPoint(x: 1, y: 0), startRadius: 0, endRadius: 330)
            LogoMark(paint: .solid(.white), line: 24)
                .frame(width: 250, height: 250)
                .opacity(0.12)
                .offset(x: 62, y: -34)
        }
        .clipped()
        .accessibilityHidden(true)
    }
}

/// The hub's main button.
struct BrandButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.hub(size: 17, weight: .bold)).foregroundStyle(.white)
            .frame(maxWidth: .infinity).frame(height: 52)
            .background(Color.brand, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .opacity(enabled ? (configuration.isPressed ? 0.85 : 1) : 0.4)
    }
}
