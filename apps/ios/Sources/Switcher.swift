import SwiftUI

// The switcher wheel: hold the capsule and your wheel apps (Add to the wheel, in the library) fan out in an arc under
// your thumb; slide to one (each is a click) and let go. Without favorites it shows your recent apps.

@MainActor
final class WheelModel: ObservableObject {
    @Published var items: [AppSummary] = []
    @Published var showing = false
    @Published var selected: Int?
    /// The capsule's center, in the screen's coordinates: the arc's pivot.
    var pivot: CGPoint = .zero
    static let radius: CGFloat = 200

    /// Where item `i` of `n` sits: an arc from straight down to straight left of the capsule.
    func position(_ i: Int) -> CGPoint {
        let n = max(1, items.count)
        let start = 96.0, end = 182.0
        let angle = CGFloat((n == 1 ? 130 : start + (end - start) * Double(i) / Double(n - 1)) * .pi / 180)
        return CGPoint(x: pivot.x + Self.radius * cos(angle), y: pivot.y + Self.radius * sin(angle))
    }

    func begin(items: [AppSummary], pivot: CGPoint) {
        guard !items.isEmpty else { return }
        self.items = items
        self.pivot = pivot
        selected = nil
        withAnimation(.spring(response: 0.32, dampingFraction: 0.72)) { showing = true }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    func move(to point: CGPoint) {
        let nearest = items.indices.min { dist(position($0), point) < dist(position($1), point) }
        let next = nearest.flatMap { dist(position($0), point) < 70 ? $0 : nil }
        if next != selected {
            selected = next
            if next != nil { UISelectionFeedbackGenerator().selectionChanged() }
        }
    }

    /// The app to open, if the finger ended on one.
    func end() -> AppSummary? {
        defer { withAnimation(.easeOut(duration: 0.18)) { showing = false } }
        return selected.map { items[$0] }
    }

    private func dist(_ a: CGPoint, _ b: CGPoint) -> CGFloat { hypot(a.x - b.x, a.y - b.y) }
}

/// The arc itself, over the app.
struct WheelOverlay: View {
    @ObservedObject var model: WheelModel

    var body: some View {
        if model.showing {
            ZStack {
                Rectangle().fill(.black.opacity(0.55)).background(.ultraThinMaterial).ignoresSafeArea()
                    .transition(.opacity)
                Circle().strokeBorder(.white.opacity(0.14), lineWidth: 1.5)
                    .frame(width: WheelModel.radius * 2, height: WheelModel.radius * 2)
                    .position(model.pivot)
                ForEach(Array(model.items.enumerated()), id: \.element.id) { i, app in
                    let on = model.selected == i
                    IconView(design: app.design, size: on ? 76 : 58)
                        .position(model.position(i))
                        .opacity(model.selected == nil || on ? 1 : 0.6)
                        .animation(.spring(response: 0.22, dampingFraction: 0.7), value: on)
                        .transition(.scale(scale: 0.2, anchor: .topTrailing).combined(with: .opacity))
                }
                VStack(spacing: 6) {
                    Text(model.selected.map { model.items[$0].name } ?? " ")
                        .font(.system(size: 34, weight: .heavy)).foregroundStyle(.white)
                    Text(model.selected == nil ? "Slide to an app and let go" : "Let go to open")
                        .font(.subheadline.weight(.medium)).foregroundStyle(.white.opacity(0.7))
                }
                .frame(maxHeight: .infinity, alignment: .center)
                .padding(.top, 120)
            }
            .allowsHitTesting(false)
            .ignoresSafeArea()
        }
    }
}
