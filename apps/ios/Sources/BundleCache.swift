import CryptoKit
import Foundation

/// App bundles saved on the phone (ADR-007). Files are stored once by content hash (blobs/<sha256>), so versions
/// that share files don't download them twice; each app remembers which version it has (apps/<appId>.json).
/// Apps launch from here, which is also what makes them open offline.
final class BundleCache {
    struct CachedApp: Codable {
        let appId: String
        let deploymentId: String
        let number: Int
        let apiUrl: String
        let files: [FileEntry]
        /// The app's security policy from the server (its declared hosts included); nil in caches from before ADR-025.
        let csp: String?
        let capabilities: Capabilities?
        /// What the person let the app have when it was last opened online; nil in caches from before ADR-046.
        var permissions: AppPermissions?
    }

    private let root: URL
    private let fm = FileManager.default

    init() {
        root = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("bundles", isDirectory: true)
        try? fm.createDirectory(at: root.appendingPathComponent("blobs"), withIntermediateDirectories: true)
        try? fm.createDirectory(at: root.appendingPathComponent("apps"), withIntermediateDirectories: true)
    }

    func blobURL(_ sha: String) -> URL { root.appendingPathComponent("blobs/\(sha)") }

    // The last library seen online, so apps can still be opened from saved copies without a connection.
    private var libraryURL: URL { root.appendingPathComponent("library.json") }
    /// Kept in memory after the first read: views ask for it while animating (the panel's recent apps, the dial).
    private var library: [AppSummary]?
    func saveLibrary(_ apps: [AppSummary]) {
        library = apps
        try? JSONEncoder().encode(apps).write(to: libraryURL, options: .atomic)
    }
    func savedLibrary() -> [AppSummary] {
        if let library { return library }
        let read = (try? JSONDecoder().decode([AppSummary].self, from: Data(contentsOf: libraryURL))) ?? []
        library = read
        return read
    }
    private func manifestURL(_ appId: String) -> URL { root.appendingPathComponent("apps/\(appId).json") }

    func cached(appId: String) -> CachedApp? {
        guard let data = try? Data(contentsOf: manifestURL(appId)) else { return nil }
        return try? JSONDecoder().decode(CachedApp.self, from: data)
    }

#if LIVE_PREVIEWS
    /// Saves a live-preview build under its own id ("dev-<appId>", so its origin and storage are separate from the
    /// real app's) and switches to it.
    func installDev(appId: String, build: DevBuildResponse, apiUrl: String) throws -> CachedApp {
        var entries: [FileEntry] = []
        for f in build.files {
            guard let data = Data(base64Encoded: f.base64) else { throw APIError(status: 500, code: "integrity", message: "A preview file was damaged. Try again.") }
            let sha = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            guard sha == f.sha256 else { throw APIError(status: 500, code: "integrity", message: "A preview file didn't match. Try again.") }
            if !fm.fileExists(atPath: blobURL(sha).path) { try data.write(to: blobURL(sha), options: .atomic) }
            entries.append(FileEntry(path: f.path, sha256: sha, size: data.count, contentType: f.contentType))
        }
        let cached = CachedApp(appId: "dev-\(appId)", deploymentId: "dev", number: build.build, apiUrl: apiUrl, files: entries,
                               csp: build.csp, capabilities: build.capabilities)
        try JSONEncoder().encode(cached).write(to: manifestURL(cached.appId), options: .atomic)
        return cached
    }
#endif

    /// Downloads whatever this version needs that isn't already saved, checks every file's hash, then switches the
    /// app to it.
    func install(appId: String, launch: LaunchResponse, apiUrl: String, api: API) async throws -> CachedApp {
        for file in launch.bundle.files where !fm.fileExists(atPath: blobURL(file.sha256).path) {
            guard let url = URL(string: launch.bundle.baseUrl + file.path) else { continue }
            let data = try await api.download(url)
            let sha = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            guard sha == file.sha256 else { throw APIError(status: 500, code: "integrity", message: "A downloaded file didn't match. Try again.") }
            try data.write(to: blobURL(file.sha256), options: .atomic)
        }
        let cached = CachedApp(appId: appId, deploymentId: launch.deployment.id, number: launch.deployment.number, apiUrl: apiUrl,
                               files: launch.bundle.files, csp: launch.csp, capabilities: launch.capabilities, permissions: launch.permissions)
        try JSONEncoder().encode(cached).write(to: manifestURL(appId), options: .atomic)
        return cached
    }
}
