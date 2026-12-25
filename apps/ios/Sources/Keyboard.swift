import ObjectiveC
import UIKit
import WebKit

extension WKWebView {
    /// Removes the ‹ › Done bar iOS shows above the keyboard for web text fields, which native apps don't have.
    /// WKWebView offers no setting for it, so (like Capacitor and Cordova) we give its content view a subclass whose
    /// inputAccessoryView is nil. If WebKit's internals change, this quietly does nothing.
    func hideFormAccessoryBar() {
        guard let content = scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }),
              let base: AnyClass = object_getClass(content) else { return }
        let name = "\(base)_EuclidNoAccessoryBar"
        if let existing = NSClassFromString(name) {
            object_setClass(content, existing)
            return
        }
        guard let subclass = objc_allocateClassPair(base, name, 0) else { return }
        let noBar: @convention(block) (AnyObject) -> UIView? = { _ in nil }
        class_addMethod(subclass, #selector(getter: UIResponder.inputAccessoryView), imp_implementationWithBlock(noBar), "@@:")
        objc_registerClassPair(subclass)
        object_setClass(content, subclass)
    }
}

/// The web view apps run in. It adds the hub's own bottom chrome (the back-to-library handle) to the safe area, so
/// pages that respect `env(safe-area-inset-bottom)` keep their content clear of it, the same way they do for the home
/// indicator.
final class AppWebView: WKWebView {
    var extraBottom: CGFloat = 0 {
        didSet { if extraBottom != oldValue { safeAreaInsetsDidChange() } }
    }

    override var safeAreaInsets: UIEdgeInsets {
        var insets = super.safeAreaInsets
        insets.bottom += extraBottom
        return insets
    }
}
