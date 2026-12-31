import AppKit
import SwiftUI
import UserNotifications

/// Which reminders the user turned on. All of them are off until then.
struct ReminderSettings: Codable, Equatable {
  /// A verified window has reached its reset time.
  var reset = false
  /// Minutes of warning before a reset. Zero means none.
  var early = 0
  /// An account window has crossed the percentage set under One Reset.
  var threshold = false
  /// A new public notice from a source that is turned on.
  var notices = false
  /// Windows without reminders, by `Limit.reminderKey`.
  var muted: Set<String> = []
  var active: Bool { reset || early > 0 || threshold || notices }
  static let earlyChoices = [0, 5, 10, 30, 60]

  static func validWindowKey(_ key: String) -> Bool {
    guard key.utf8.count <= 512, key.rangeOfCharacter(from: .controlCharacters) == nil else { return false }
    let parts = key.components(separatedBy: "|")
    if parts.count == 3 { return true }
    return parts.count == 4 && parts[1].utf8.count == 12
      && parts[1].allSatisfy { "abcdef0123456789".contains($0) }
  }
}

extension MeterSummary.Limit {
  /// Names one quota window, whichever cycle it is in.
  var reminderKey: String { accountKey + "|" + name + "|" + String(minutes) }
  var reminderCycle: String { reminderKey + "|" + String(Int(reset / 60_000)) }
  /// How far the window has come, from its last reset to the next one.
  func progress(at time: Date) -> Double {
    let length = Double(minutes) * 60_000
    guard length > 0 else { return 0 }
    return min(1, max(0, 1 - (reset - time.timeIntervalSince1970 * 1000) / length))
  }
}

extension MeterSummary {
  /// Every verified account window that is still open, the next reset first.
  func upcoming(at time: Date) -> [Limit] {
    let now = time.timeIntervalSince1970 * 1000
    let verified = Set(accounts.filter { $0.linked && $0.verified }.map(\.platform))
    var seen = Set<String>()
    return
      windows
      .filter { $0.origin == "账号" && $0.reset > now && verified.contains($0.platform) }
      .sorted { ($0.reset, $0.minutes) < ($1.reset, $1.minutes) }
      .filter { seen.insert($0.reminderKey).inserted }
  }
}

/// Decides what to say and when. It has no clock and no side effects.
struct ReminderPlan: Equatable {
  struct Item: Equatable {
    let id, title, body: String
    /// Nil means now.
    let at: Date?
  }
  var scheduled: [Item] = []
  var immediate: [Item] = []

  static func make(
    _ data: MeterSummary, settings: ReminderSettings, delivered: Set<String>, at now: Date
  ) -> Self {
    var plan = Self()
    let windows = data.upcoming(at: now).filter { !settings.muted.contains($0.reminderKey) }
    for window in windows {
      let end = Date(timeIntervalSince1970: window.reset / 1000)
      let cycle = window.reminderCycle
      let name = (IslandNames.shared?.quota[window.platform] ?? window.platform) + " · " + window.label
      let left = String(format: "%g%%", max(0, 100 - window.percent))
      if settings.reset {
        // The next status snapshot drops the window at this instant. A later
        // trigger could be cancelled by that snapshot before it ever fires.
        plan.scheduled.append(
          Item(
            id: "reset|" + cycle, title: tr("{0} 到重置时间了", name),
            body: tr("可以开始新一轮额度。打开 QuotaWink 刷新额度。"), at: end))
      }
      let early = end.addingTimeInterval(-Double(settings.early) * 60)
      if settings.early > 0, early > now {
        plan.scheduled.append(
          Item(
            id: "early|" + cycle, title: tr("{0} 还有 {1} 分钟重置", name, settings.early),
            body: tr("上次更新还剩 {0}，重置前可以用掉。", left), at: early))
      }
      let crossed = "threshold|" + cycle
      if settings.threshold, window.percent >= data.threshold, !delivered.contains(crossed) {
        plan.immediate.append(
          Item(
            id: crossed, title: tr("{0} 已用 {1}", name, String(format: "%g%%", window.percent)),
            body: tr("{0} 重置", data.clock(window.reset, date: true)), at: nil))
      }
    }
    if settings.notices, let feeds = data.oneReset {
      for provider in ResetProvider.allCases {
        guard let feed = feeds[provider], feed.hasUnread, let post = feed.latest else { continue }
        var id = noticeID(provider, post)
        guard !delivered.contains(id) else { continue }
        var title = tr("{0} 有新的公开重置公告", provider.title)
        var body = post.status(now)
        if provider == .codex {
          // The timeline's latest post and its public schedule are separate. A “by”
          // commitment lives in next even when the post itself remains unconfirmed.
          let (previous, next) = feed.times(at: now)
          let schedule = next.flatMap { $0.id == post.id ? $0 : nil } ?? post
          if schedule.confirmed, schedule.banked != true, !schedule.expired(now),
            let start = schedule.effectiveAt, start > now.timeIntervalSince1970 * 1000
          {
            let stamp = data.clock(start, date: true)
            title = tr("Tibo 预告了 Codex 临时重置")
            body = schedule.byTime == true ? tr("{0} 前", stamp) : stamp
          } else if post.confirmed, !post.expired(now), post.byTime != true,
            post.effectiveAt == nil || previous?.id == post.id
          {
            title = tr("{0} 有新的公开重置公告", "Codex · Tibo")
          } else {
            // Allow one follow-up when the full history confirms an unread post.
            // The base ID above suppresses regressions after a deadline passes.
            id += "|pending"
            guard !delivered.contains(id) else { continue }
            title = tr("Tibo 发布了 Codex 重置消息")
            body = tr("重置尚未确认")
          }
        }
        plan.immediate.append(
          Item(
            id: id, title: title,
            body: body + " · " + tr("公开公告不代表个人额度已重置。"), at: nil))
      }
    }
    return plan
  }
  private static func noticeID(_ provider: ResetProvider, _ post: ResetPost) -> String {
    "notice|" + provider.rawValue + "|" + post.id
  }

  /// An unread post that predates opt-in stays quiet, including any later confirmation.
  static func baseline(
    _ data: MeterSummary, at now: Date, threshold: Bool = true, notices: Bool = true
  ) -> Set<String> {
    let enabled = ReminderSettings(threshold: threshold, notices: notices)
    var ids = Set(make(data, settings: enabled, delivered: [], at: now).immediate.map(\.id))
    if notices, let feed = data.oneReset?[.codex], feed.hasUnread, let post = feed.latest {
      ids.insert(noticeID(.codex, post))
    }
    return ids
  }
}

@MainActor protocol ReminderCenter: AnyObject {
  func permission() async -> DashboardReminders.Permission
  func ask() async -> Bool
  func replace(_ items: [ReminderPlan.Item]) async
  func deliver(_ item: ReminderPlan.Item) async
}

@MainActor final class DashboardReminders: ObservableObject {
  enum Permission { case unknown, allowed, denied }
  @Published private(set) var settings: ReminderSettings
  @Published private(set) var permission = Permission.unknown
  private let defaults: UserDefaults?
  private let center: (any ReminderCenter)?
  private var delivered: [String]
  private var planned: [ReminderPlan.Item]?
  private var selectedAccounts: [String: String] = [:]
  private static let settingsKey = "quotaReminders"
  private static let deliveredKey = "quotaRemindersDelivered"
  var available: Bool { center != nil }

  init(defaults: UserDefaults?, center: (any ReminderCenter)?) {
    self.defaults = defaults
    self.center = center
    settings =
      defaults?.data(forKey: Self.settingsKey)
      .flatMap { try? JSONDecoder().decode(ReminderSettings.self, from: $0) } ?? .init()
    delivered = defaults?.stringArray(forKey: Self.deliveredKey) ?? []
  }

  func refreshPermission() async {
    guard let center else { return }
    permission = await center.permission()
  }

  /// The system asks for permission only when the user turns a reminder on.
  @discardableResult func change(
    _ summary: MeterSummary?, now: Date = Date(), _ edit: (inout ReminderSettings) -> Void
  ) async -> Bool {
    var next = settings
    edit(&next)
    guard next != settings else { return true }
    let turningOn =
      (next.reset && !settings.reset) || (next.early > 0 && settings.early == 0)
      || (next.threshold && !settings.threshold) || (next.notices && !settings.notices)
    if turningOn, let center {
      let granted = await center.ask()
      permission = granted ? .allowed : .denied
      guard granted else { return false }
      if let summary {
        remember(
          ReminderPlan.baseline(
            summary, at: now, threshold: next.threshold && !settings.threshold,
            notices: next.notices && !settings.notices))
      }
    }
    settings = next
    if let data = try? JSONEncoder().encode(next) { defaults?.set(data, forKey: Self.settingsKey) }
    if let summary { await update(summary, now: now) }
    return true
  }

  func update(_ summary: MeterSummary, now: Date = Date()) async {
    guard let center else { return }
    // Switching the default account changes the reading without any usage.
    // Establish a quiet baseline for that account's already-high windows only.
    // A first connection and a later crossing still notify as usual.
    let linked = Set(summary.accounts.filter(\.linked).map(\.platform))
    selectedAccounts = selectedAccounts.filter { linked.contains($0.key) }
    let windows = summary.upcoming(at: now)
    if settings.threshold {
      remember(windows.compactMap { window in
        guard let prior = selectedAccounts[window.platform], prior != window.accountKey,
          window.percent >= summary.threshold else { return nil }
        return "threshold|" + window.reminderCycle
      })
    }
    for window in windows { selectedAccounts[window.platform] = window.accountKey }
    guard settings.active else {
      if planned?.isEmpty == false || planned == nil {
        planned = []
        await center.replace([])
      }
      return
    }
    let plan = ReminderPlan.make(
      summary, settings: settings, delivered: Set(delivered), at: now)
    if plan.scheduled != planned {
      planned = plan.scheduled
      await center.replace(plan.scheduled)
    }
    if !plan.immediate.isEmpty {
      remember(plan.immediate.map(\.id))
      for item in plan.immediate { await center.deliver(item) }
    }
  }
  private func remember(_ ids: some Collection<String>) {
    guard !ids.isEmpty else { return }
    let known = Set(delivered)
    delivered = Array((delivered + ids.filter { !known.contains($0) }).suffix(200))
    defaults?.set(delivered, forKey: Self.deliveredKey)
  }

  /// Lets the user see one before relying on them.
  func test() async -> Bool {
    guard let center else { return false }
    let granted = await center.ask()
    permission = granted ? .allowed : .denied
    guard granted else { return false }
    await center.deliver(
      .init(
        id: "test|" + UUID().uuidString, title: tr("One Reset 提醒已就绪"),
        body: tr("额度重置时会像这样通知你。"), at: nil))
    return true
  }
}

/// The real notification center. Scheduled reminders stay with the system, so
/// they arrive on time even while the window is closed.
@MainActor final class SystemReminders: NSObject, ReminderCenter, UNUserNotificationCenterDelegate {
  private let center = UNUserNotificationCenter.current()
  private let open: () -> Void
  private static let prefixes = ["reset|", "early|"]
  init(open: @escaping () -> Void) {
    self.open = open
    super.init()
    center.delegate = self
  }
  func permission() async -> DashboardReminders.Permission {
    switch await center.notificationSettings().authorizationStatus {
    case .authorized, .provisional: return .allowed
    case .denied: return .denied
    default: return .unknown
    }
  }
  func ask() async -> Bool {
    (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
  }
  func replace(_ items: [ReminderPlan.Item]) async {
    let old = await center.pendingNotificationRequests().map(\.identifier)
      .filter { id in Self.prefixes.contains { id.hasPrefix($0) } }
    center.removePendingNotificationRequests(withIdentifiers: old)
    for item in items {
      // Use the absolute deadline without truncating milliseconds or
      // reinterpreting a wall-clock date when the system time zone changes.
      guard let delay = item.at?.timeIntervalSinceNow, delay > 0 else { continue }
      await add(item, UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false))
    }
  }
  func deliver(_ item: ReminderPlan.Item) async { await add(item, nil) }
  private func add(_ item: ReminderPlan.Item, _ trigger: UNNotificationTrigger?) async {
    let content = UNMutableNotificationContent()
    content.title = item.title
    content.body = item.body
    content.sound = .default
    try? await center.add(
      UNNotificationRequest(identifier: item.id, content: content, trigger: trigger))
  }
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions { [.banner, .sound] }
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
  ) async {
    await MainActor.run { self.open() }
  }
}
