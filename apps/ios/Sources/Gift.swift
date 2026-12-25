import SwiftUI

// An app someone shares with you arrives wrapped (in paper the color of its icon) until you pull the ribbon.

private let satin = LinearGradient(colors: [Color(red: 1, green: 0.98, blue: 0.94), Color(red: 0.9, green: 0.86, blue: 0.78), Color(red: 1, green: 0.98, blue: 0.94), Color(red: 0.84, green: 0.79, blue: 0.7)],
                                   startPoint: .leading, endPoint: .trailing)
private let satinDown = LinearGradient(colors: [Color(red: 1, green: 0.98, blue: 0.94), Color(red: 0.9, green: 0.86, blue: 0.78), Color(red: 1, green: 0.98, blue: 0.94), Color(red: 0.84, green: 0.79, blue: 0.7)],
                                       startPoint: .top, endPoint: .bottom)

/// Matte paper with a fine dot pattern, in the app's colors.
private struct Paper: View {
    let design: IconDesign
    var body: some View {
        ZStack {
            design.baseColor
            LinearGradient(colors: [.white.opacity(0.16), .clear, .black.opacity(0.14)], startPoint: .topLeading, endPoint: .bottomTrailing)
            Canvas { ctx, size in
                let step: CGFloat = 9
                for y in stride(from: step / 2, to: size.height, by: step) {
                    for x in stride(from: (Int(y / step) % 2 == 0 ? 0 : step / 2), to: size.width, by: step) {
                        ctx.fill(Path(ellipseIn: CGRect(x: x, y: y, width: 1.6, height: 1.6)), with: .color(.white.opacity(0.13)))
                    }
                }
            }
        }
    }
}

private struct Bow: View {
    let size: CGFloat
    var body: some View {
        ZStack {
            loop.rotationEffect(.degrees(-24)).offset(x: -size * 0.2, y: -size * 0.06)
            loop.rotationEffect(.degrees(24)).offset(x: size * 0.2, y: -size * 0.06)
            RoundedRectangle(cornerRadius: size * 0.05, style: .continuous).fill(satinDown)
                .frame(width: size * 0.15, height: size * 0.13)
                .shadow(color: .black.opacity(0.25), radius: size * 0.02, y: size * 0.015)
        }
    }
    private var loop: some View {
        Ellipse().fill(satin)
            .overlay(Ellipse().fill(Color(red: 0.55, green: 0.48, blue: 0.38).opacity(0.55)).frame(width: size * 0.2, height: size * 0.07))
            .frame(width: size * 0.4, height: size * 0.24)
            .shadow(color: .black.opacity(0.22), radius: size * 0.025, y: size * 0.02)
    }
}

/// The library tile's picture for a wrapped app.
struct GiftWrap: View {
    let design: IconDesign
    var body: some View {
        GeometryReader { g in
            let band = min(g.size.width, g.size.height) * 0.11
            ZStack {
                Paper(design: design)
                Rectangle().fill(satin).frame(width: band)
                Rectangle().fill(satinDown).frame(height: band)
                Bow(size: min(g.size.width, g.size.height) * 0.75)
            }
        }
    }
}

/// The small wrapped box shown where a wrapped app's icon would be.
struct WrappedIcon: View {
    let design: IconDesign
    let size: CGFloat
    var body: some View {
        ZStack {
            Paper(design: design)
            Rectangle().fill(satin).frame(width: size * 0.16)
            Rectangle().fill(satinDown).frame(height: size * 0.16)
            Circle().fill(satinDown).frame(width: size * 0.28)
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.29, style: .continuous))
        .shadow(color: .black.opacity(0.2), radius: size * 0.12, y: size * 0.08)
    }
}

/// Opening a shared app for the first time: pull the ribbon's tail down until it gives.
struct UnwrapView: View {
    let app: AppSummary
    let onDone: () -> Void
    let onLater: () -> Void
    @State private var pull: CGFloat = 0
    @State private var opened = false
    @State private var revealed = false

    private let box: CGFloat = 210
    private let threshold: CGFloat = 130

    var body: some View {
        ZStack {
            Color.library.ignoresSafeArea()
            RadialGradient(colors: [.white.opacity(0.5), .clear], center: UnitPoint(x: 0.5, y: 0.36), startRadius: 0, endRadius: 320).ignoresSafeArea().allowsHitTesting(false)

            VStack(spacing: 0) {
                Spacer()
                ZStack {
                    // The app underneath.
                    IconView(design: app.design, size: box * 0.72)
                        .scaleEffect(revealed ? 1 : 0.6)
                        .opacity(revealed ? 1 : 0)
                    if !revealed {
                        wrapped
                            .scaleEffect(opened ? 1.25 : 1 + min(pull, threshold) / threshold * 0.03)
                            .opacity(opened ? 0 : 1)
                            .rotationEffect(.degrees(opened ? 0 : -3))
                    }
                }
                .frame(height: box + 160, alignment: .top)

                VStack(spacing: 8) {
                    Text(revealed ? app.name : "\(app.name) was shared with you")
                        .font(.system(size: 26, weight: .heavy)).multilineTextAlignment(.center)
                    Text(revealed ? "It's in your library now." : "Pull the ribbon to open it.")
                        .font(.body).foregroundStyle(.secondary)
                }
                .padding(.horizontal, 32)
                .animation(.easeOut(duration: 0.2), value: revealed)
                Spacer()
                Button("Not now", action: onLater).font(.body.weight(.semibold)).foregroundStyle(.secondary).padding(.bottom, 24).opacity(revealed ? 0 : 1)
            }
        }
    }

    private var wrapped: some View {
        ZStack(alignment: .top) {
            ZStack {
                Paper(design: app.design)
                Rectangle().fill(satin).frame(width: box * 0.11)
                Rectangle().fill(satinDown).frame(height: box * 0.11)
            }
            .frame(width: box, height: box)
            .clipShape(RoundedRectangle(cornerRadius: box * 0.27, style: .continuous))
            .shadow(color: .black.opacity(0.28), radius: 24, y: 18)

            // The tail you pull: hangs from the knot, stretches as you drag.
            ZStack(alignment: .bottom) {
                Rectangle().fill(satin)
                    .frame(width: 18, height: box * 0.55 + pull)
                    .clipShape(TailEnd())
                Circle().fill(.white).frame(width: 40, height: 40)
                    .shadow(color: .black.opacity(0.2), radius: 6, y: 3)
                    .overlay(Circle().strokeBorder(Color(red: 0.84, green: 0.79, blue: 0.7), lineWidth: 1.5))
                    .offset(y: 20)
            }
            .rotationEffect(.degrees(-8), anchor: .top)
            .offset(x: 10, y: box / 2)
            .gesture(
                DragGesture()
                    .onChanged { v in
                        guard !opened else { return }
                        let next = max(0, v.translation.height)
                        if Int(next / 30) != Int(pull / 30) { UISelectionFeedbackGenerator().selectionChanged() }
                        pull = next
                        if pull > threshold { open() }
                    }
                    .onEnded { _ in if !opened { withAnimation(.spring(response: 0.35, dampingFraction: 0.55)) { pull = 0 } } }
            )

            Bow(size: box).offset(y: box / 2 - box * 0.07).allowsHitTesting(false)
        }
        .frame(width: box, height: box + 160, alignment: .top)
    }

    private func open() {
        opened = true
        UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        withAnimation(.easeIn(duration: 0.28)) { pull = threshold * 1.6 }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) {
            withAnimation(.spring(response: 0.5, dampingFraction: 0.62)) { revealed = true }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.3, execute: onDone)
    }
}

/// A ribbon end cut in a V.
private struct TailEnd: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: .zero)
        p.addLine(to: CGPoint(x: r.width, y: 0))
        p.addLine(to: CGPoint(x: r.width, y: r.height))
        p.addLine(to: CGPoint(x: r.width / 2, y: r.height - 10))
        p.addLine(to: CGPoint(x: 0, y: r.height))
        p.closeSubpath()
        return p
    }
}
