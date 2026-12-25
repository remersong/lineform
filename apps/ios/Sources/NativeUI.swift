import UIKit

/// Native feel for apps (ADR-026): real haptics, iOS dialogs and the share sheet, asked for through the bridge.
@MainActor
enum NativeUI {
    static func impact(_ style: String) {
        let s: UIImpactFeedbackGenerator.FeedbackStyle = switch style {
        case "medium": .medium
        case "heavy": .heavy
        case "soft": .soft
        case "rigid": .rigid
        default: .light
        }
        UIImpactFeedbackGenerator(style: s).impactOccurred()
    }

    static func notification(_ type: String) {
        let t: UINotificationFeedbackGenerator.FeedbackType = switch type {
        case "warning": .warning
        case "error": .error
        default: .success
        }
        UINotificationFeedbackGenerator().notificationOccurred(t)
    }

    static func selection() { UISelectionFeedbackGenerator().selectionChanged() }

    struct Button { let id: String; let label: String; let style: String? }

    /// Shows an alert or action sheet; calls back with the tapped button's id, or nil if it couldn't be shown.
    static func dialog(kind: String?, title: String?, message: String?, buttons: [Button], done: @escaping (String?) -> Void) {
        guard let presenter = topViewController() else { return done(nil) }
        let alert = UIAlertController(title: title, message: message, preferredStyle: kind == "sheet" ? .actionSheet : .alert)
        for b in buttons {
            let style: UIAlertAction.Style = b.style == "cancel" ? .cancel : b.style == "destructive" ? .destructive : .default
            alert.addAction(UIAlertAction(title: b.label, style: style) { _ in done(b.id) })
        }
        presenter.present(alert, animated: true)
    }

    static func share(text: String?, url: URL?, done: @escaping (Bool) -> Void) {
        guard let presenter = topViewController() else { return done(false) }
        let items: [Any] = [text as Any?, url as Any?].compactMap { $0 }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, completed, _, _ in done(completed) }
        presenter.present(sheet, animated: true)
    }

    /// The view controller on top (the running app is itself presented full screen over the library).
    private static func topViewController() -> UIViewController? {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        var top = window?.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
}
