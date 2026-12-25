import SwiftUI

// The dial: hold the app's handle and a quarter-wheel rolls out of the corner with your wheel apps sitting at notches
// along its arc. Slide along the arc (one click per app), the name reads out on the dial; let go to switch, or come
// back to the corner to cancel.

@MainActor
final class WheelModel: ObservableObject {
    @Published var items: [AppSummary] = []
    @Published var showing = false
    @Published var selected: Int?
    /// The handle's center, in screen coordinates: the dial's hub.
    var pivot: CGPoint = .zero
    static let radius: CGFloat = 300     // the disc
    static let track: CGFloat = 212      // where the apps sit
    private static let start = 97.0, end = 173.0

    /// Item `i`'s angle in degrees, between straight left (180) and straight down (90) of the handle: the first item at
    /// the top of the dial, running down to the last.
    func angle(_ i: Int) -> Double {
        items.count <= 1 ? 135 : Self.end - (Self.end - Self.start) * Double(i) / Double(items.count - 1)
    }
    func position(_ i: Int) -> CGPoint {
        let a = angle(i) * .pi / 180
        return CGPoint(x: pivot.x + Self.track * CGFloat(cos(a)), y: pivot.y + Self.track * CGFloat(sin(a)))
    }

    func begin(items: [AppSummary], pivot: CGPoint) {
        guard !items.isEmpty else { return }
        self.items = items
        self.pivot = pivot
        selected = nil
        withAnimation(.spring(response: 0.38, dampingFraction: 0.78)) { showing = true }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    /// The app whose slot is nearest the finger's direction; none while the finger is near the handle (cancel).
    func move(to point: CGPoint) {
        let dx = point.x - pivot.x, dy = point.y - pivot.y
        var next: Int?
        if hypot(dx, dy) > 80 {
            let deg = atan2(Double(dy), Double(dx)) * 180 / .pi
            next = items.indices.min { abs(angle($0) - deg) < abs(angle($1) - deg) }
        }
        if next != selected {
            selected = next
            if next != nil { UISelectionFeedbackGenerator().selectionChanged() } else { UIImpactFeedbackGenerator(style: .soft).impactOccurred() }
        }
    }

    func end() -> AppSummary? {
        defer { withAnimation(.easeOut(duration: 0.2)) { showing = false } }
        return selected.map { items[$0] }
    }
}

struct WheelOverlay: View {
    @ObservedObject var model: WheelModel

    var body: some View {
        ZStack {
            if model.showing {
                Color.black.opacity(0.45).ignoresSafeArea().transition(.opacity)
                disc
                    .transition(.scale(scale: 0.1, anchor: anchor).combined(with: .opacity))
            }
        }
        .allowsHitTesting(false)
        .ignoresSafeArea()
    }

    private var anchor: UnitPoint {
        let s = UIScreen.main.bounds.size
        return UnitPoint(x: model.pivot.x / s.width, y: model.pivot.y / s.height)
    }

    private var disc: some View {
        let r = WheelModel.radius
        return ZStack {
            // The wheel: a dark disc with ticks around its rim.
            Circle()
                .fill(RadialGradient(colors: [Color(white: 0.21), Color(white: 0.1), Color(white: 0.075)], center: UnitPoint(x: 0.25, y: 0.75), startRadius: 0, endRadius: r * 1.2))
                .overlay(Canvas { ctx, size in
                    let c = CGPoint(x: size.width / 2, y: size.height / 2)
                    for i in 0..<90 {
                        let a = Double(i) * 4 * .pi / 180
                        let outer = CGPoint(x: c.x + (r - 4) * CGFloat(cos(a)), y: c.y + (r - 4) * CGFloat(sin(a)))
                        let inner = CGPoint(x: c.x + (r - (i % 5 == 0 ? 16 : 11)) * CGFloat(cos(a)), y: c.y + (r - (i % 5 == 0 ? 16 : 11)) * CGFloat(sin(a)))
                        var p = Path()
                        p.move(to: inner)
                        p.addLine(to: outer)
                        ctx.stroke(p, with: .color(.white.opacity(i % 5 == 0 ? 0.35 : 0.16)), lineWidth: 1.5)
                    }
                })
                .overlay(Canvas { ctx, size in
                    // A bright notch on the rim for each app, like the stops on a dial.
                    let c = CGPoint(x: size.width / 2, y: size.height / 2)
                    for i in model.items.indices {
                        let a = model.angle(i) * .pi / 180
                        var p = Path()
                        p.move(to: CGPoint(x: c.x + (r - 26) * CGFloat(cos(a)), y: c.y + (r - 26) * CGFloat(sin(a))))
                        p.addLine(to: CGPoint(x: c.x + (r - 4) * CGFloat(cos(a)), y: c.y + (r - 4) * CGFloat(sin(a))))
                        ctx.stroke(p, with: .color(.white.opacity(model.selected == i ? 0.95 : 0.5)), style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    }
                })
                .frame(width: r * 2, height: r * 2)
                .shadow(color: .black.opacity(0.5), radius: 40, y: 20)
                .position(model.pivot)

            // The pointer: from the hub toward the chosen app.
            if let i = model.selected {
                Rectangle()
                    .fill(LinearGradient(colors: [.white.opacity(0), .white.opacity(0.55)], startPoint: .leading, endPoint: .trailing))
                    .frame(width: r - 20, height: 2)
                    .offset(x: (r - 20) / 2)
                    .rotationEffect(.degrees(model.angle(i)))
                    .position(model.pivot)
                    .animation(.spring(response: 0.22, dampingFraction: 0.7), value: i)
            }

            ForEach(Array(model.items.enumerated()), id: \.element.id) { i, app in
                let on = model.selected == i
                IconView(design: app.design, size: on ? 62 : 50)
                    .shadow(color: on ? app.design.baseColor.opacity(0.75) : .black.opacity(0.5), radius: on ? 18 : 6, y: on ? 0 : 4)
                    .offset(y: on ? -4 : 0)
                .position(model.position(i))
                .animation(.spring(response: 0.22, dampingFraction: 0.65), value: on)
            }

            // The readout, just below the dial (its face is busy with the apps and the pointer).
            VStack(alignment: .center, spacing: 2) {
                Text(model.selected.map { model.items[$0].name } ?? "Switch to…")
                    .font(.hub(size: 30, weight: .heavy)).kerning(-0.5)
                    .foregroundStyle(.white)
                    .lineLimit(1).minimumScaleFactor(0.6)
                Text(model.selected == nil ? "Slide along the dial" : "Let go to open")
                    .font(.hub(size: 13, weight: .medium)).foregroundStyle(.white.opacity(0.6))
            }
            .frame(width: 300)
            .position(x: UIScreen.main.bounds.width / 2, y: model.pivot.y + WheelModel.radius + 56)
        }
    }
}
