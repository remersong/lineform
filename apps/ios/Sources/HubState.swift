import SwiftUI
import WebKit

/// What the hub remembers on this phone: when each app was last opened (the library's order), which apps are on the
/// switcher wheel, which shared apps have been unwrapped, and whether to reopen the last app at launch.
@MainActor
final class HubState: ObservableObject {
    private let defaults = UserDefaults.standard

    @Published private(set) var lastOpened: [String: Date] = [:]
    @Published private(set) var unwrapped: Set<String> = []
    /// Favorites: the apps you pick for switching (hold an app's corner icon), in order. Empty: switching shows recent apps.
    @Published private(set) var favorites: [String] = []
    @Published var reopenLast: Bool { didSet { defaults.set(reopenLast, forKey: "hub.reopenLast") } }

    static let maxFavorites = 5

    init() {
        reopenLast = defaults.bool(forKey: "hub.reopenLast")
        lastOpened = (defaults.dictionary(forKey: "hub.lastOpened") as? [String: Date]) ?? [:]
        unwrapped = Set(defaults.stringArray(forKey: "hub.unwrapped") ?? [])
        favorites = defaults.stringArray(forKey: "hub.favorites") ?? []
    }

    func opened(_ appId: String) {
        lastOpened[appId] = Date()
        defaults.set(lastOpened, forKey: "hub.lastOpened")
        defaults.set(appId, forKey: "hub.lastApp")
    }
    var lastAppId: String? { defaults.string(forKey: "hub.lastApp") }

    /// A shared app shows wrapped until it's unwrapped or has been opened on this phone.
    func isWrapped(_ app: AppSummary) -> Bool { app.role != "owner" && app.blocked == nil && !unwrapped.contains(app.id) && lastOpened[app.id] == nil }
    func unwrap(_ appId: String) {
        unwrapped.insert(appId)
        defaults.set(Array(unwrapped), forKey: "hub.unwrapped")
    }

    func isFavorite(_ appId: String) -> Bool { favorites.contains(appId) }
    func toggleFavorite(_ appId: String) {
        if let i = favorites.firstIndex(of: appId) { favorites.remove(at: i) } else if favorites.count < Self.maxFavorites { favorites.append(appId) }
        defaults.set(favorites, forKey: "hub.favorites")
    }
    func setFavorites(_ ids: [String]) {
        favorites = Array(ids.prefix(Self.maxFavorites))
        defaults.set(favorites, forKey: "hub.favorites")
    }
}

/// The picture of each app's screen from when you last left it (the library shows it for apps without a card).
@MainActor
final class SnapshotStore: ObservableObject {
    @Published private(set) var version: [String: Int] = [:]
    private let dir: URL = {
        let d = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("snapshots", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    private var images: [String: UIImage] = [:]

    private func file(_ appId: String) -> URL { dir.appendingPathComponent("\(appId).jpg") }

    func image(_ appId: String) -> UIImage? {
        if let hit = images[appId] { return hit }
        guard let data = try? Data(contentsOf: file(appId)), let image = UIImage(data: data) else { return nil }
        images[appId] = image
        return image
    }

    func capture(_ app: RunningApp) {
        guard app.previewBuild == nil, app.started, !app.didntStart else { return }
        let config = WKSnapshotConfiguration()
        config.afterScreenUpdates = false
        config.snapshotWidth = 390 // points; plenty for a card
        let appId = app.summary.id
        app.webView.takeSnapshot(with: config) { [weak self] image, _ in
            guard let self, let image, let data = image.jpegData(compressionQuality: 0.75) else { return }
            try? data.write(to: self.file(appId), options: .atomic)
            self.images[appId] = image
            self.version[appId, default: 0] += 1
        }
    }

    func remove(_ appId: String) {
        try? FileManager.default.removeItem(at: file(appId))
        images[appId] = nil
    }
}
