import SwiftUI

/// The hub's brand color, which can be changed in Account to try new ones out (kept on this phone), and the colors
/// you've saved while trying. Everything brand-colored (Color.brand and the brand-tinted surfaces) reads it.
@MainActor
final class BrandColor: ObservableObject {
    static let shared = BrandColor()
    static let defaultHex = "#bd4e0d"
    private let defaults = UserDefaults.standard

    @Published var hex: String { didSet { defaults.set(hex, forKey: "hub.brand") } }
    @Published private(set) var saved: [String] { didSet { defaults.set(saved, forKey: "hub.brandSaved") } }

    private init() {
        hex = defaults.string(forKey: "hub.brand") ?? Self.defaultHex
        saved = defaults.stringArray(forKey: "hub.brandSaved") ?? []
    }

    /// The current color, readable from anywhere (the static colors below).
    nonisolated static var current: String { UserDefaults.standard.string(forKey: "hub.brand") ?? defaultHex }

    func isSaved(_ hex: String) -> Bool { saved.contains(hex.lowercased()) }
    func toggleSaved(_ hex: String) {
        let h = hex.lowercased()
        if let i = saved.firstIndex(of: h) { saved.remove(at: i) } else { saved.insert(h, at: 0) }
    }
    func remove(_ hex: String) { saved.removeAll { $0 == hex.lowercased() } }

    /// "#rrggbb" from what someone typed or pasted ("bd4e0d", "#BD4E0D", " #bd4e0d "), or nil.
    static func normalize(_ text: String) -> String? {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if t.hasPrefix("#") { t.removeFirst() }
        guard t.count == 6, t.allSatisfy(\.isHexDigit) else { return nil }
        return "#" + t
    }
}
