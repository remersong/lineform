import Foundation
import UserNotifications

/// Reminders (ADR-015, docs/ios.md): apps declare rules through the bridge; the hub schedules them as local
/// notifications, so they work with no server, no push and no connection. A rolling 7-day window, refilled whenever
/// the hub becomes active or gets a background refresh. A lock-screen action writes the app's declared document with
/// that app's own token, without opening it.
struct ReminderRule: Codable, Equatable {
    struct Ref: Codable, Equatable { let collection: String; let id: String }
    struct Action: Codable, Equatable {
        let label: String
        let set: Ref
        /// The document to write, as JSON text (any shape; `{date}` and `{now}` filled in when it runs).
        let data: String
    }
    let id: String
    let title: String
    let body: String?
    let firstAt: String // "HH:MM"
    let repeatEveryMinutes: Int?
    let maxPerDay: Int?
    let doneWhen: Ref?
    let action: Action?

    /// From a bridge payload, checked the same way as packages/bridge/src/schemas.ts.
    init?(payload p: [String: Any]) {
        guard let id = p["id"] as? String, id.range(of: "^[a-z0-9-]{1,40}$", options: .regularExpression) != nil,
              let title = p["title"] as? String, !title.isEmpty, title.count <= 80,
              let firstAt = p["firstAt"] as? String, firstAt.range(of: "^([01][0-9]|2[0-3]):[0-5][0-9]$", options: .regularExpression) != nil
        else { return nil }
        let body = p["body"] as? String
        if let body, body.count > 200 { return nil }
        let repeatEvery = p["repeatEveryMinutes"] as? Int
        if let r = repeatEvery, !(5...720).contains(r) { return nil }
        let maxPerDay = p["maxPerDay"] as? Int
        if let m = maxPerDay, !(1...24).contains(m) { return nil }
        func ref(_ any: Any?) -> Ref? {
            guard let d = any as? [String: Any], let c = d["collection"] as? String, let i = d["id"] as? String,
                  c.range(of: "^[a-z][a-z0-9_]{0,39}$", options: .regularExpression) != nil, !i.isEmpty, i.count <= 64 else { return nil }
            return Ref(collection: c, id: i)
        }
        var action: Action?
        if let a = p["action"] as? [String: Any] {
            guard let label = a["label"] as? String, !label.isEmpty, label.count <= 30, let set = a["set"] as? [String: Any], let target = ref(set),
                  let data = set["data"] as? [String: Any], let json = try? JSONSerialization.data(withJSONObject: data),
                  let text = String(data: json, encoding: .utf8) else { return nil }
            action = Action(label: label, set: target, data: text)
        }
        self.id = id
        self.title = title
        self.body = body
        self.firstAt = firstAt
        self.repeatEveryMinutes = repeatEvery
        self.maxPerDay = maxPerDay
        doneWhen = ref(p["doneWhen"])
        self.action = action
    }

    /// Back to the bridge's shape, for reminders.list.
    var payload: [String: Any] {
        var out: [String: Any] = ["id": id, "title": title, "firstAt": firstAt]
        if let body { out["body"] = body }
        if let repeatEveryMinutes { out["repeatEveryMinutes"] = repeatEveryMinutes }
        if let maxPerDay { out["maxPerDay"] = maxPerDay }
        if let doneWhen { out["doneWhen"] = ["collection": doneWhen.collection, "id": doneWhen.id] }
        if let action, let data = try? JSONSerialization.jsonObject(with: Data(action.data.utf8)) {
            out["action"] = ["label": action.label, "set": ["collection": action.set.collection, "id": action.set.id, "data": data]]
        }
        return out
    }
}

@MainActor
final class Reminders: NSObject, ObservableObject, UNUserNotificationCenterDelegate {
    static let shared = Reminders()
    static let maxPerApp = 10
    static let windowDays = 7
    static let cap = 60 // iOS keeps at most 64 pending notifications per app

    struct Stored: Codable {
        var appId: String
        var appName: String
        var rule: ReminderRule
        var done: [String] // local dates ("yyyy-MM-dd") marked done
    }
    /// A lock-screen "Taken" that couldn't reach the server yet; retried when the hub is next active.
    struct PendingWrite: Codable { let appId: String; let collection: String; let id: String; let data: String }

    private(set) var items: [Stored] = []
    private var pending: [PendingWrite] = []
    /// Set by tapping a notification: the app to open.
    @Published var openRequest: String?
    weak var session: Session?

    private let center = UNUserNotificationCenter.current()
    private let file = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("reminders.json")

    override init() {
        super.init()
        if let data = try? Data(contentsOf: file), let saved = try? JSONDecoder().decode(Saved.self, from: data) {
            items = saved.items
            pending = saved.pending
        }
    }

    private struct Saved: Codable { var items: [Stored]; var pending: [PendingWrite] }
    private func save() { try? JSONEncoder().encode(Saved(items: items, pending: pending)).write(to: file, options: .atomic) }

    nonisolated static func day(_ date: Date = Date()) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }

    // MARK: Bridge

    func permission() async -> String {
        switch await center.notificationSettings().authorizationStatus {
        case .authorized, .provisional, .ephemeral: "granted"
        case .denied: "denied"
        default: "undetermined"
        }
    }

    /// Adds or replaces a rule. Asks for notification permission the first time (not at hub launch).
    func set(_ rule: ReminderRule, appId: String, appName: String) async throws {
        if await permission() == "undetermined" {
            // Automated runs (run.sh) can't tap Allow; provisional permission is granted without asking (quiet delivery).
            let quiet = UserDefaults.standard.bool(forKey: "LineformProvisionalNotifications")
            _ = try? await center.requestAuthorization(options: quiet ? [.alert, .sound, .provisional] : [.alert, .sound, .badge])
        }
        guard await permission() == "granted" else {
            throw APIError(status: 403, code: "permission_denied", message: "Notifications are off for \(Brand.name). Turn them on in Settings.")
        }
        if let i = items.firstIndex(where: { $0.appId == appId && $0.rule.id == rule.id }) {
            items[i].rule = rule
            items[i].appName = appName
        } else {
            guard items.filter({ $0.appId == appId }).count < Self.maxPerApp else {
                throw APIError(status: 400, code: "too_many", message: "An app can have up to \(Self.maxPerApp) reminders")
            }
            items.append(Stored(appId: appId, appName: appName, rule: rule, done: []))
        }
        save()
        await reschedule()
    }

    func markDone(appId: String, ruleId: String, date: String = Reminders.day()) async {
        guard let i = items.firstIndex(where: { $0.appId == appId && $0.rule.id == ruleId }) else { return }
        if !items[i].done.contains(date) { items[i].done.append(date) }
        items[i].done = items[i].done.filter { $0 >= Self.day(Date().addingTimeInterval(-14 * 86400)) } // keep two weeks
        save()
        center.removeDeliveredNotifications(withIdentifiers: await delivered(prefix: "\(appId):\(ruleId):\(date):"))
        await reschedule()
    }

    func remove(appId: String, ruleId: String) async {
        items.removeAll { $0.appId == appId && $0.rule.id == ruleId }
        save()
        await reschedule()
    }

    /// All of an app's reminders (when its access goes away, e.g. the app is deleted).
    func removeAll(appId: String) async {
        items.removeAll { $0.appId == appId }
        save()
        await reschedule()
    }

    func list(appId: String) -> [ReminderRule] { items.filter { $0.appId == appId }.map(\.rule) }

    // MARK: Scheduling

    /// Replaces every pending Lineform reminder with the next week's, capped for iOS. Identifiers are
    /// "<appId>:<ruleId>:<date>:<k>", so one app's rules can never touch another's.
    func pendingCount() async -> Int { await center.pendingNotificationRequests().count }

    func reschedule(now: Date = Date()) async {
        let cal = Calendar.current
        var planned: [(date: Date, id: String, item: Stored, day: String)] = []
        for item in items {
            let parts = item.rule.firstAt.split(separator: ":").compactMap { Int($0) }
            guard parts.count == 2 else { continue }
            let count = item.rule.repeatEveryMinutes == nil ? 1 : (item.rule.maxPerDay ?? 8)
            for offset in 0..<Self.windowDays {
                guard let dayStart = cal.date(byAdding: .day, value: offset, to: cal.startOfDay(for: now)) else { continue }
                let day = Self.day(dayStart)
                if item.done.contains(day) { continue }
                for k in 0..<count {
                    let minutes = parts[0] * 60 + parts[1] + k * (item.rule.repeatEveryMinutes ?? 0)
                    guard minutes < 24 * 60, let at = cal.date(byAdding: .minute, value: minutes, to: dayStart), at > now else { continue }
                    planned.append((at, "\(item.appId):\(item.rule.id):\(day):\(k)", item, day))
                }
            }
        }
        planned.sort { $0.date < $1.date }
        let kept = Array(planned.prefix(Self.cap - 1))

        let ours = await center.pendingNotificationRequests().map(\.identifier).filter { $0.contains(":") }
        center.removePendingNotificationRequests(withIdentifiers: ours)

        var categories = Set<UNNotificationCategory>()
        for p in kept {
            let content = UNMutableNotificationContent()
            content.title = p.item.rule.title
            content.body = p.item.rule.body ?? p.item.appName
            content.sound = .default
            content.threadIdentifier = "\(p.item.appId):\(p.item.rule.id)"
            content.userInfo = ["appId": p.item.appId, "ruleId": p.item.rule.id, "date": p.day]
            if let action = p.item.rule.action {
                let category = "rem:\(p.item.appId):\(p.item.rule.id)"
                content.categoryIdentifier = category
                categories.insert(UNNotificationCategory(identifier: category, actions: [UNNotificationAction(identifier: "done", title: action.label, options: [])],
                                                         intentIdentifiers: []))
            }
            let trigger = UNCalendarNotificationTrigger(dateMatching: cal.dateComponents([.year, .month, .day, .hour, .minute], from: p.date), repeats: false)
            try? await center.add(UNNotificationRequest(identifier: p.id, content: content, trigger: trigger))
        }
        // Don't fail silently: if the hub isn't opened for the whole window, say so after the last reminder.
        if let last = kept.last {
            let content = UNMutableNotificationContent()
            content.title = "Open \(Brand.name) to keep reminders going"
            content.body = "Reminders are scheduled a week at a time."
            let trigger = UNCalendarNotificationTrigger(dateMatching: cal.dateComponents([.year, .month, .day, .hour, .minute], from: last.date.addingTimeInterval(60)), repeats: false)
            try? await center.add(UNNotificationRequest(identifier: "lineform:keep-going:0:0", content: content, trigger: trigger))
        }
        center.setNotificationCategories(categories)
        log("reminders: \(kept.count) scheduled for \(Set(kept.map { "\($0.item.appId):\($0.item.rule.id)" }).count) rule(s)")
    }

    private func delivered(prefix: String) async -> [String] {
        await center.deliveredNotifications().map(\.request.identifier).filter { $0.hasPrefix(prefix) }
    }

    // MARK: Staying in sync (hub active, background refresh)

    /// Retries queued lock-screen writes, checks each rule's doneWhen for today (catching doses marked elsewhere),
    /// then refills the window.
    func refresh() async {
        guard let session, session.state == .signedIn else { return await reschedule() }
        for write in pending {
            if await (try? self.write(write, session: session)) != nil { pending.removeAll { $0.appId == write.appId && $0.id == write.id } }
        }
        let today = Self.day()
        for item in items where !item.done.contains(today) {
            guard let ref = item.rule.doneWhen,
                  let token = try? await session.api.refreshToken(appId: item.appId).appToken else { continue }
            if (try? await session.api.documentExists(appToken: token, collection: ref.collection, id: fill(ref.id, day: today))) == true {
                if let i = items.firstIndex(where: { $0.appId == item.appId && $0.rule.id == item.rule.id }) { items[i].done.append(today) }
            }
        }
        save()
        await reschedule()
    }

    private func fill(_ template: String, day: String) -> String {
        template.replacingOccurrences(of: "{date}", with: day).replacingOccurrences(of: "{now}", with: ISO8601DateFormatter().string(from: Date()))
    }

    private func write(_ w: PendingWrite, session: Session) async throws {
        let token = try await session.api.refreshToken(appId: w.appId).appToken
        let data = (try? JSONSerialization.jsonObject(with: Data(w.data.utf8)) as? [String: Any]) ?? [:]
        try await session.api.putDocument(appToken: token, collection: w.collection, id: w.id, data: data)
    }

    // MARK: Notifications

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        guard let appId = info["appId"] as? String, let ruleId = info["ruleId"] as? String, let day = info["date"] as? String else { return }
        let action = response.actionIdentifier
        if action == "done" {
            await handleDone(appId: appId, ruleId: ruleId, day: day)
        } else if action == UNNotificationDefaultActionIdentifier {
            await MainActor.run { self.openRequest = appId }
        }
    }

    /// The lock-screen action: mark the day done right away (so the nagging stops), then write the app's document.
    /// Internal (not private) so the test autopilot can press it.
    func handleDone(appId: String, ruleId: String, day: String) async {
        guard let item = items.first(where: { $0.appId == appId && $0.rule.id == ruleId }), let action = item.rule.action else { return }
        await markDone(appId: appId, ruleId: ruleId, date: day)
        let data = fill(action.data, day: day)
        let write = PendingWrite(appId: appId, collection: action.set.collection, id: fill(action.set.id, day: day), data: data)
        guard let session, (try? await self.write(write, session: session)) != nil else {
            pending.append(write)
            save()
            log("reminders: queued \(ruleId) for \(day) (offline)")
            return
        }
        log("reminders: \(ruleId) done for \(day) from the notification")
    }
}
