import SafariServices
import UIKit

/// Native feel for apps (ADR-026): real haptics, iOS dialogs and the share sheet, asked for through the bridge.
@MainActor
enum NativeUI {
    // Generators are kept and prepared rather than made per tap: a generator released right after firing can play
    // nothing. Since iOS 17.5 they're attached to the view the feedback is for (the app's web view).
    private static var impacts: [UIImpactFeedbackGenerator.FeedbackStyle: UIImpactFeedbackGenerator] = [:]
    private static var notifier: UINotificationFeedbackGenerator?
    private static var selector: UISelectionFeedbackGenerator?
    private static weak var attachedTo: UIView?

    private static func attach(_ view: UIView?) {
        guard view !== attachedTo else { return }
        impacts = [:]
        notifier = nil
        selector = nil
        attachedTo = view
    }

    static func impact(_ style: String, in view: UIView?) {
        attach(view)
        let s: UIImpactFeedbackGenerator.FeedbackStyle = switch style {
        case "medium": .medium
        case "heavy": .heavy
        case "soft": .soft
        case "rigid": .rigid
        default: .light
        }
        let g = impacts[s] ?? {
            if #available(iOS 17.5, *), let view { return UIImpactFeedbackGenerator(style: s, view: view) }
            return UIImpactFeedbackGenerator(style: s)
        }()
        impacts[s] = g
        if #available(iOS 17.5, *), let view { g.impactOccurred(at: CGPoint(x: view.bounds.midX, y: view.bounds.midY)) } else { g.impactOccurred() }
        g.prepare() // ready for the next one
    }

    static func notification(_ type: String, in view: UIView?) {
        attach(view)
        let t: UINotificationFeedbackGenerator.FeedbackType = switch type {
        case "warning": .warning
        case "error": .error
        default: .success
        }
        let g = notifier ?? {
            if #available(iOS 17.5, *), let view { return UINotificationFeedbackGenerator(view: view) }
            return UINotificationFeedbackGenerator()
        }()
        notifier = g
        if #available(iOS 17.5, *), let view { g.notificationOccurred(t, at: CGPoint(x: view.bounds.midX, y: view.bounds.midY)) } else { g.notificationOccurred(t) }
        g.prepare()
    }

    static func selection(in view: UIView?) {
        attach(view)
        let g = selector ?? {
            if #available(iOS 17.5, *), let view { return UISelectionFeedbackGenerator(view: view) }
            return UISelectionFeedbackGenerator()
        }()
        selector = g
        if #available(iOS 17.5, *), let view { g.selectionChanged(at: CGPoint(x: view.bounds.midX, y: view.bounds.midY)) } else { g.selectionChanged() }
        g.prepare()
    }

    struct Button { let id: String; let label: String; let style: String? }

    /// Shows an alert or action sheet; calls back with the tapped button's id, or nil if it couldn't be shown.
    static func dialog(kind: String?, title: String?, message: String?, buttons: [Button], done: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: title, message: message, preferredStyle: kind == "sheet" ? .actionSheet : .alert)
        for b in buttons {
            let style: UIAlertAction.Style = b.style == "cancel" ? .cancel : b.style == "destructive" ? .destructive : .default
            alert.addAction(UIAlertAction(title: b.label, style: style) { _ in done(b.id) })
        }
        present(alert) { shown in if !shown { done(nil) } }
    }

    /// Opens a link in its own app if the phone has it (Google Maps, a restaurant's app), else in a browser over the hub,
    /// with its address showing. Closing it lands back in the app.
    static func open(_ url: URL, done: @escaping (Bool) -> Void) {
        UIApplication.shared.open(url, options: [.universalLinksOnly: true]) { inApp in
            Task { @MainActor in
                if inApp { return done(true) }
                guard let presenter = topViewController(), !(presenter is SFSafariViewController) else { return done(false) }
                presenter.present(SFSafariViewController(url: url), animated: true) { done(true) }
            }
        }
    }

    static func share(text: String?, url: URL?, done: @escaping (Bool) -> Void) {
        let items: [Any] = [text as Any?, url as Any?].compactMap { $0 }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, completed, _, _ in done(completed) }
        present(sheet) { shown in if !shown { done(false) } }
    }

    /// Files to save or send, in one share sheet.
    static func share(files: [URL], done: @escaping (Bool) -> Void) {
        let sheet = UIActivityViewController(activityItems: files, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, completed, _, _ in done(completed) }
        present(sheet) { shown in if !shown { done(false) } }
    }

    /// Shows something over whatever is on screen, once nothing there is still coming or going: iOS drops what's shown
    /// during that, and whoever is waiting for an answer would wait forever. `shown` says whether it's up.
    static func present(_ controller: UIViewController, shown: @escaping (Bool) -> Void) {
        Task { @MainActor in
            for _ in 0..<60 { // 3 seconds
                guard let top = topViewController() else { break }
                // Over a sheet, iOS can take a moment to say it's up. Showing it again, on itself, is a crash.
                if top === controller || controller.presentingViewController != nil { return shown(true) }
                let moving = top.isBeingPresented || top.presentedViewController != nil || top.transitionCoordinator != nil
                if !moving {
                    top.present(controller, animated: true)
                    if controller.presentingViewController != nil { return shown(true) }
                }
                try? await Task.sleep(for: .milliseconds(50))
            }
            shown(false)
        }
    }

    /// The view controller on top (the running app is itself presented full screen over the library).
    static func topViewController() -> UIViewController? {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        var top = window?.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
}
