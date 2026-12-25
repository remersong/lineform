import SwiftUI

/// SVG path data ("M10 10 L20 20 a5 5 0 0 1 …") as a SwiftUI Path, for Lucide glyphs and icon-maker drawings (ADR-030).
/// Supports every command (M L H V C S Q T A Z, absolute and relative).
enum SVGPath {
    static func parse(_ d: String) -> Path {
        var path = Path()
        var tokens = Tokenizer(d)
        var current = CGPoint.zero, start = CGPoint.zero
        var lastControl: CGPoint?   // for S/T reflection
        var lastCommand: Character = "Z"
        var command: Character?

        while true {
            if let c = tokens.nextCommand() {
                command = c
            } else if command == nil || !tokens.numberAhead() {
                break // done, or junk
            }
            guard let cmd = command else { break }
            let rel = cmd.isLowercase
            func point() -> CGPoint? {
                guard let x = tokens.number(), let y = tokens.number() else { return nil }
                return rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
            }
            switch Character(cmd.uppercased()) {
            case "M":
                guard let p = point() else { return path }
                path.move(to: p); current = p; start = p; lastControl = nil
                command = rel ? "l" : "L" // more pairs after a move are lines
            case "L":
                guard let p = point() else { return path }
                path.addLine(to: p); current = p; lastControl = nil
            case "H":
                guard let x = tokens.number() else { return path }
                current = CGPoint(x: rel ? current.x + x : x, y: current.y); path.addLine(to: current); lastControl = nil
            case "V":
                guard let y = tokens.number() else { return path }
                current = CGPoint(x: current.x, y: rel ? current.y + y : y); path.addLine(to: current); lastControl = nil
            case "C":
                guard let c1 = point(), let c2 = point(), let p = point() else { return path }
                path.addCurve(to: p, control1: c1, control2: c2); lastControl = c2; current = p
            case "S":
                guard let c2 = point(), let p = point() else { return path }
                let c1 = "CScs".contains(lastCommand) ? reflect(lastControl ?? current, about: current) : current
                path.addCurve(to: p, control1: c1, control2: c2); lastControl = c2; current = p
            case "Q":
                guard let c = point(), let p = point() else { return path }
                path.addQuadCurve(to: p, control: c); lastControl = c; current = p
            case "T":
                guard let p = point() else { return path }
                let c = "QTqt".contains(lastCommand) ? reflect(lastControl ?? current, about: current) : current
                path.addQuadCurve(to: p, control: c); lastControl = c; current = p
            case "A":
                guard let rx = tokens.number(), let ry = tokens.number(), let rot = tokens.number(),
                      let large = tokens.flag(), let sweep = tokens.flag(), let p = point() else { return path }
                addArc(&path, from: current, to: p, rx: rx, ry: ry, rotation: rot, large: large, sweep: sweep)
                current = p; lastControl = nil
            case "Z":
                path.closeSubpath(); current = start; lastControl = nil
                command = nil // numbers can't follow Z without a command
            default:
                return path
            }
            lastCommand = cmd
        }
        return path
    }

    private static func reflect(_ p: CGPoint, about c: CGPoint) -> CGPoint { CGPoint(x: 2 * c.x - p.x, y: 2 * c.y - p.y) }

    /// SVG's endpoint arc, converted to cubic Béziers (SVG spec, appendix F.6).
    private static func addArc(_ path: inout Path, from p0: CGPoint, to p1: CGPoint, rx rxIn: CGFloat, ry ryIn: CGFloat, rotation: CGFloat, large: Bool, sweep: Bool) {
        var rx = abs(rxIn), ry = abs(ryIn)
        if rx == 0 || ry == 0 || p0 == p1 { path.addLine(to: p1); return }
        let phi = rotation * .pi / 180, cosPhi = cos(phi), sinPhi = sin(phi)
        let dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2
        let x1 = cosPhi * dx + sinPhi * dy, y1 = -sinPhi * dx + cosPhi * dy
        let lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
        if lambda > 1 { rx *= sqrt(lambda); ry *= sqrt(lambda) }
        let num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
        let den = rx * rx * y1 * y1 + ry * ry * x1 * x1
        var coef = sqrt(max(0, num / den))
        if large == sweep { coef = -coef }
        let cx1 = coef * rx * y1 / ry, cy1 = -coef * ry * x1 / rx
        let cx = cosPhi * cx1 - sinPhi * cy1 + (p0.x + p1.x) / 2
        let cy = sinPhi * cx1 + cosPhi * cy1 + (p0.y + p1.y) / 2
        func angle(_ ux: CGFloat, _ uy: CGFloat, _ vx: CGFloat, _ vy: CGFloat) -> CGFloat {
            let a = atan2(ux * vy - uy * vx, ux * vx + uy * vy)
            return a
        }
        let theta1 = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
        var delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
        if !sweep && delta > 0 { delta -= 2 * .pi } else if sweep && delta < 0 { delta += 2 * .pi }
        let segments = Int(ceil(abs(delta) / (.pi / 2)))
        let step = delta / CGFloat(segments)
        let t = 4 / 3 * tan(step / 4)
        func pointAt(_ a: CGFloat) -> CGPoint {
            CGPoint(x: cx + rx * cos(a) * cosPhi - ry * sin(a) * sinPhi, y: cy + rx * cos(a) * sinPhi + ry * sin(a) * cosPhi)
        }
        func derivative(_ a: CGFloat) -> CGPoint {
            CGPoint(x: -rx * sin(a) * cosPhi - ry * cos(a) * sinPhi, y: -rx * sin(a) * sinPhi + ry * cos(a) * cosPhi)
        }
        var a = theta1
        for _ in 0..<segments {
            let b = a + step
            let from = pointAt(a), to = pointAt(b), d1 = derivative(a), d2 = derivative(b)
            path.addCurve(to: to, control1: CGPoint(x: from.x + t * d1.x, y: from.y + t * d1.y), control2: CGPoint(x: to.x - t * d2.x, y: to.y - t * d2.y))
            a = b
        }
    }

    private struct Tokenizer {
        let chars: [Character]
        var i = 0
        init(_ s: String) { chars = Array(s) }

        mutating func skip() { while i < chars.count, chars[i] == " " || chars[i] == "," || chars[i] == "\n" || chars[i] == "\t" { i += 1 } }

        mutating func peekCommand() -> Character? {
            skip()
            guard i < chars.count, chars[i].isLetter, chars[i] != "e", chars[i] != "E" else { return nil }
            return chars[i]
        }
        mutating func numberAhead() -> Bool {
            skip()
            guard i < chars.count else { return false }
            return chars[i].isNumber || chars[i] == "-" || chars[i] == "+" || chars[i] == "."
        }
        mutating func nextCommand() -> Character? {
            guard let c = peekCommand() else { return nil }
            i += 1
            return c
        }
        /// Arc flags may be written without separators ("a1 1 0 104 0"): one digit each.
        mutating func flag() -> Bool? {
            skip()
            guard i < chars.count, chars[i] == "0" || chars[i] == "1" else { return nil }
            defer { i += 1 }
            return chars[i] == "1"
        }
        mutating func number() -> CGFloat? {
            skip()
            let begin = i
            if i < chars.count, chars[i] == "-" || chars[i] == "+" { i += 1 }
            var dot = false, digits = false
            while i < chars.count {
                let c = chars[i]
                if c.isNumber { digits = true; i += 1 }
                else if c == "." && !dot { dot = true; i += 1 }
                else if (c == "e" || c == "E") && digits {
                    i += 1
                    if i < chars.count, chars[i] == "-" || chars[i] == "+" { i += 1 }
                    while i < chars.count, chars[i].isNumber { i += 1 }
                    break
                } else { break }
            }
            guard digits, let v = Double(String(chars[begin..<i])) else { i = begin; return nil }
            return CGFloat(v)
        }
    }
}
