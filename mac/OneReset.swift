import Foundation

// Public notices are kept separate from account quota windows and token logs.
enum ResetProvider: String, CaseIterable, Identifiable {
  case codex, claude, gemini
  var id: String { rawValue }
  var title: String { rawValue.capitalized }
  var site: String {
    switch self {
    case .codex: return "codex-reset.com"
    case .claude: return "clauderesets.com"
    case .gemini: return "agyresets.com"
    }
  }
  var credit: String {
    switch self {
    case .codex: return "Data: codex-reset.com"
    case .claude: return "Claude Resets"
    case .gemini: return "AGY Resets"
    }
  }
  private func numeric(_ id: String) -> Bool {
    (1...20).contains(id.utf8.count) && id.first != "0"
      && id.utf8.allSatisfy { (48...57).contains($0) }
  }
  func validID(_ id: String) -> Bool {
    if self != .claude { return numeric(id) }
    return id.first != "-" && (1...128).contains(id.utf8.count)
      && id.utf8.allSatisfy {
        (48...57).contains($0) || (97...122).contains($0) || $0 == 45
      }
  }
  func original(_ post: ResetPost) -> URL? {
    guard validID(post.id) else { return nil }
    let authors: [String]
    switch self {
    case .codex: authors = ["thsottiaux"]
    case .gemini: authors = ["_mohansolo"]
    case .claude: authors = ["ClaudeDevs", "lydiahallie", "AnthropicAI", "claudeai", "bcherny"]
    }
    let number = String(post.url.split(separator: "/").last ?? "")
    guard numeric(number), self == .claude || number == post.id else { return nil }
    let valid =
      authors.contains { post.url == "https://x.com/" + $0 + "/status/" + number }
      || (self == .claude && post.url == "https://support.claude.com/en/articles/" + number)
    return valid ? URL(string: post.url) : nil
  }
}

struct ResetPost: Decodable {
  let id, url: String
  let announcedAt: Double?
  let announcedOn: String?
  let effectiveAt, expiresAt: Double?
  let confirmed: Bool
  let banked: Bool?
  var byTime: Bool?

  func expired(_ now: Date) -> Bool {
    guard let expiresAt else { return false }
    return expiresAt <= now.timeIntervalSince1970 * 1000
  }
  func status(_ now: Date) -> String {
    if banked == true {
      return tr("Claude 重置券") + " · " + (expired(now) ? tr("已过期") : tr("需手动使用"))
    }
    if expired(now) { return tr("已过期") }
    if byTime == true && (effectiveAt ?? 0) <= now.timeIntervalSince1970 * 1000 {
      return tr("重置尚未确认")
    }
    return confirmed ? tr("重置已公告") : tr("重置尚未确认")
  }

  // A date-only announcement belongs to its original calendar day, in every time zone.
  func announcement(zone: TimeZone, preferEffective: Bool = false) -> (day: String, time: String?) {
    let format = DateFormatter()
    format.locale = Locale(identifier: AppLanguage.language)
    format.calendar = Calendar(identifier: .gregorian)
    if let instant = preferEffective ? (effectiveAt ?? announcedAt) : announcedAt {
      let date = Date(timeIntervalSince1970: instant / 1000)
      format.timeZone = zone
      format.dateFormat = "HH:mm"
      let time = format.string(from: date)
      format.setLocalizedDateFormatFromTemplate("yMMMd")
      return (
        format.string(from: date), preferEffective && byTime == true ? tr("{0} 前", time) : time
      )
    }
    guard let announcedOn else { return (tr("尚未公布"), nil) }
    let raw = DateFormatter()
    raw.locale = Locale(identifier: "en_US_POSIX")
    raw.dateFormat = "yyyy-MM-dd"
    raw.timeZone = TimeZone(secondsFromGMT: 0)
    guard let day = raw.date(from: announcedOn), raw.string(from: day) == announcedOn else {
      return (tr("尚未公布"), nil)
    }
    format.timeZone = raw.timeZone
    format.setLocalizedDateFormatFromTemplate("yMMMd")
    return (format.string(from: day), nil)
  }
}

struct OneResetState: Decodable {
  struct Feed: Decodable {
    let enabled, unread, failed: Bool
    let checkedAt, nextCheckAt: Double?
    let latest: ResetPost?
    var previous: ResetPost?
    var next: ResetPost?

    // The latest post may be an offer or an unconfirmed comment. Never
    // infer a schedule from it, a personal quota or the service's next poll.
    func times(at now: Date) -> (previous: ResetPost?, next: ResetPost?) {
      guard enabled else { return (nil, nil) }
      let ms = now.timeIntervalSince1970 * 1000
      var last: ResetPost?
      if let previous, previous.confirmed, previous.banked != true, previous.byTime != true,
        (previous.effectiveAt ?? previous.announcedAt ?? 0) <= ms
      {
        last = previous
      }
      guard let next, next.confirmed, next.banked != true, let start = next.effectiveAt
      else { return (last, nil) }
      // The passing of a deadline does not confirm that a reset occurred.
      return (last, start > ms ? next : nil)
    }
    var hasUnread: Bool { enabled && unread && latest != nil }
  }
  let feeds: [String: Feed]
  subscript(_ provider: ResetProvider) -> Feed? { feeds[provider.rawValue] }
  var firstUnread: ResetProvider? {
    ResetProvider.allCases.first { self[$0]?.hasUnread == true }
  }
}
