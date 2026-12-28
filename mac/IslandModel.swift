import AppKit
import SwiftUI

enum IslandPhase: Equatable { case idle, preview, expanded }
// Three independent tabs. Quota is always first and always the one that opens,
// so a running session can never take the place of the gauges.
enum IslandPage: String, CaseIterable {
  case quota = "额度"
  case usage = "用量与费用"
  case live = "实时会话"
}

// One 4 pt grid for every surface of the island.
enum IslandMetrics {
  static let gap: CGFloat = 4
  static let group: CGFloat = 8
  static let bar: CGFloat = 28
  static let chip: CGFloat = 24
  static let card: CGFloat = 56
  static let gauge: CGFloat = 24
  // The only three icon containers. The last one is a ring around its mark.
  static let smallIcon: CGFloat = 16
  static let icon: CGFloat = 20
  static let ring: CGFloat = 24
  static let ringLine: CGFloat = 2
  static let mark: CGFloat = 12.5
  // A panel with one wing leans left, which gives that wing its usual width.
  static let lean: CGFloat = 56
  // One card per account. Every tab is as tall as that list, so switching
  // never resizes. A single account gets the room of two.
  static func content(rows: Int) -> CGFloat {
    let rows = CGFloat(max(2, rows))
    return card * rows + group * (rows - 1)
  }
  static func details(rows: Int) -> CGFloat {
    gap + bar + group + content(rows: rows) + group + bar + 12
  }
}

enum IslandChart: String, CaseIterable {
  case rail, ring, grid, steps, history
  var title: String {
    switch self {
    case .rail: return tr("进度条")
    case .ring: return tr("圆环")
    case .grid: return tr("点阵")
    case .steps: return tr("刻度")
    case .history: return tr("实测曲线")
    }
  }
  var symbol: String {
    switch self {
    case .rail: return "rectangle.leadinghalf.filled"
    case .ring: return "circle.dotted"
    case .grid: return "square.grid.3x3.fill"
    case .steps: return "chart.bar.fill"
    case .history: return "chart.xyaxis.line"
    }
  }
}

enum IslandProvider: String, CaseIterable {
  case claude = "Claude Code"
  case codex = "Codex"
  case gemini = "Gemini CLI"
  case qwen = "Qwen Code"
  case kimi = "Kimi Code"
  case zcode = "ZCode"
  case opencode = "OpenCode"
  var name: String { rawValue.components(separatedBy: " ").first ?? rawValue }
  var key: String { name.lowercased() }
  var icon: String { self == .zcode ? "zhipu" : key }
  var displayName: String { self == .gemini ? "Gemini · Antigravity" : rawValue }
  static func resolve(_ id: String) -> Self? {
    allCases.first { $0.rawValue == id || $0.displayName == id || $0.key == id.lowercased() }
  }
  var supportsQuota: Bool { self == .claude || self == .codex || self == .gemini }
  var target: String { self == .claude ? "claude" : supportsQuota ? "accounts" : "" }
  var color: Color {
    switch self {
    case .claude: return Color(red: 1, green: 0.595, blue: 0.426)
    case .codex: return Color(red: 0.35, green: 0.735, blue: 1)
    case .gemini: return Color(red: 0.69, green: 0.70, blue: 1)
    case .kimi: return Color(red: 0.55, green: 0.86, blue: 1)
    case .opencode: return .white
    case .qwen: return Color(red: 0.76, green: 0.61, blue: 1)
    case .zcode: return Color(red: 0.41, green: 0.91, blue: 0.72)
    }
  }
  // Use the ledger's own day boundary, device deduplication and Token totals.
  // Rank working tools first. A retained seat stays put when it cools down
  // or when the same two tools trade places in today's token ranking.
  static func top(
    _ data: MeterSummary, at time: Date, preferences: IslandPreferences = .init(),
    keeping previous: [Self] = []
  ) -> [Self] {
    let config = preferences.normalized()
    if config.mode == .pinned { return config.pinned }
    var priority = [Self: Int]()
    if let sessions = data.liveSessions {
      let ms = time.timeIntervalSince1970 * 1000
      for raw in sessions {
        let item = raw.islandState(at: ms)
        guard item.visible(at: time), let provider = item.tool else { continue }
        priority[provider] = max(priority[provider] ?? 0, item.state.priority)
      }
    } else {
      for old in data.activeTools ?? [] where old.until > time.timeIntervalSince1970 * 1000 {
        if let provider = resolve(old.platform) { priority[provider] = 2 }
      }
    }
    let today = data.periods.first
    let ranked = priority.keys.sorted { a, b in
      if priority[a] != priority[b] { return (priority[a] ?? 0) > (priority[b] ?? 0) }
      if priority[a] == 1, previous.contains(a) != previous.contains(b) {
        return previous.contains(a)
      }
      let x = a.group(today)?.tokens ?? 0
      let y = b.group(today)?.tokens ?? 0
      return x == y ? a.rawValue < b.rawValue : x > y
    }
    let slots = config.slots(for: ranked)
    if slots.count == 2, previous.count == 2, slots.elementsEqual(previous.reversed()),
      config.mode == .live || slots.allSatisfy({ !config.pinned.contains($0) })
    {
      return previous
    }
    return slots
  }
  func account(_ data: MeterSummary?) -> MeterSummary.Account? {
    data?.accounts.first { $0.platform == displayName }
      ?? data?.accounts.first { $0.platform == rawValue }
  }
  /// The plan as its provider names it. A reading of the account comes first.
  /// An unknown plan stays blank, because a guess would look like a fact.
  func plan(_ data: MeterSummary?, at time: Date) -> String? {
    guard let link = account(data), link.linked else { return nil }
    // Gemini's status line supplies the display name. A ledger entry may
    // describe another account, and an unfamiliar tier must keep its spelling.
    if self == .gemini {
      return limits(data, at: time).compactMap(\.plan).first { !$0.isEmpty }
    }
    let official = limits(data, at: time).lazy.compactMap { Self.planName($0.plan) }.first
    return official ?? Self.planName(link.plan)
  }
  static func planName(_ raw: String?) -> String? {
    guard let name = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else {
      return nil
    }
    switch name.lowercased() {
    case "unknown": return nil
    case "prolite", "pro_lite": return "Pro Lite"
    case "edu", "education": return "Edu"
    default: return name == name.lowercased() ? name.capitalized : name
    }
  }
  func group(_ period: MeterSummary.Period?) -> MeterSummary.Platform? {
    period?.groups.first { $0.platform == rawValue || $0.platform == displayName }
  }
  fileprivate func usageTool(_ data: MeterSummary) -> MeterSummary.UsageActivity.Tool? {
    data.usageActivity?.tools.first { $0.platform == rawValue || $0.platform == displayName }
  }
  func usageModel(_ data: MeterSummary) -> String? { usageTool(data)?.primaryModel }
  func limits(_ data: MeterSummary?, at time: Date) -> [MeterSummary.Limit] {
    guard let data, let link = account(data), link.linked, link.verified else { return [] }
    let now = time.timeIntervalSince1970 * 1000
    let active = data.quota(link.platform).filter {
      $0.reset > now && $0.at <= now && $0.minutes > 0 && (0...100).contains($0.percent)
    }
    // Prefer platform-wide readings. Never relabel an arbitrary window as five hours.
    var picked = [MeterSummary.Limit]()
    for minutes in [300, 10080] {
      if let row = active.first(where: { $0.minutes == minutes && $0.name == link.platform }) {
        picked.append(row)
      }
    }
    for row in active where picked.count < 2 {
      if !picked.contains(where: { $0.name == row.name && $0.minutes == row.minutes }) {
        picked.append(row)
      }
    }
    return picked.sorted { $0.minutes < $1.minutes }
  }
  func missing(_ data: MeterSummary?) -> String {
    guard let data else { return tr("读取中") }
    guard let link = account(data), link.linked else { return tr("未连接") }
    return data.checking ? tr("核实中") : tr("待核实")
  }
}

extension [IslandProvider] {
  fileprivate var unique: Self {
    var seen = Set<IslandProvider>()
    return filter { seen.insert($0).inserted }
  }
}

extension MeterSummary.Limit {
  var islandKey: String { "\(platform)\u{1F}\(name)\u{1F}\(minutes)" }
  var islandTitle: String {
    if name == platform { return label }
    return name + " "
      + ([300: "5h", 1440: tr("每日"), 10080: tr("每周")][minutes] ?? tr("{0} 分", minutes))
  }
  func shortReset(_ time: Date) -> String {
    let seconds = reset / 1000 - time.timeIntervalSince1970
    guard seconds > 0 else { return tr("待核实") }
    let m = Int(ceil(seconds / 60))
    if m < 60 { return tr("{0}分", m) }
    if m < 1440 {
      return tr("{0}时", m / 60) + (m % 60 == 0 ? "" : tr("{0}分", m % 60))
    }
    return tr("{0}天", m / 1440) + (m / 60 % 24 == 0 ? "" : tr("{0}时", m / 60 % 24))
  }
}

// Keep only verified quota samples in memory, never prompts, project names or credentials.
// A different reset is a different quota cycle, even when the percentage is identical.
struct IslandHistory: Equatable {
  struct Point: Equatable { let at, used: Double }
  private struct Series: Equatable {
    var reset: Double
    var points: [Point]
  }
  private var series = [String: Series]()
  mutating func observe(_ data: MeterSummary, now: Date) {
    var live = Set<String>()
    for provider in [IslandProvider.claude, .codex, .gemini] {
      for window in provider.limits(data, at: now) {
        let key = window.islandKey
        live.insert(key)
        var current = series[key] ?? Series(reset: window.reset, points: [])
        if current.reset != window.reset { current = Series(reset: window.reset, points: []) }
        let sample = Point(at: window.at, used: window.percent)
        if let last = current.points.last, last.at == sample.at {
          current.points[current.points.count - 1] = sample
        } else if current.points.last?.at ?? -1 < sample.at {
          current.points.append(sample)
          if current.points.count > 96 { current.points.removeFirst() }
        }
        series[key] = current
      }
    }
    series = series.filter { live.contains($0.key) }
  }
  func points(for row: MeterSummary.Limit) -> [Point] {
    guard let item = series[row.islandKey], item.reset == row.reset else { return [] }
    return item.points
  }
}

// AppKit coordinates are global points, including for a secondary display above the main screen.
struct IslandPlacement: Equatable {
  let frame: CGRect
  let visible: CGRect
  let center: CGFloat
  let cutout: CGFloat
  let topBand: CGFloat
  let anchor: CGRect?
  var hasNotch: Bool { cutout > 0 }
  // Beside a camera the panel also has shoulders. Line up with their inner edge.
  var inset: CGFloat { hasNotch ? 28 : 24 }
  var statusAnchored: Bool { !hasNotch && anchor != nil }
  init(
    frame: CGRect, visible: CGRect, inset: CGFloat, left: CGRect?, right: CGRect?, anchor: CGRect?
  ) {
    self.frame = frame
    self.visible = visible
    if inset > 0, let left, let right, right.minX > left.maxX,
      right.minX - left.maxX < frame.width * 0.6
    {
      self.center = (left.maxX + right.minX) / 2
      self.cutout = (right.minX - left.maxX).rounded(.up)
      self.topBand = inset
      self.anchor = nil
    } else {
      self.center = anchor?.midX ?? frame.midX
      self.cutout = 0
      self.topBand = 32
      self.anchor = anchor
    }
  }
  // The wings hold one or two tools. The open panel lists every account.
  func rect(_ phase: IslandPhase, count: Int = 2, rows: Int = 2) -> CGRect {
    let width: CGFloat
    let height: CGFloat
    switch phase {
    case .idle:
      width = hasNotch ? cutout + (count == 1 ? 128 : 240) : (count == 1 ? 128 : 248)
      height = hasNotch ? topBand : topBand + 4
    case .preview:
      width = hasNotch ? cutout + 368 : 368
      height = topBand + 8
    case .expanded:
      width = max(640, cutout + 392)
      height = topBand + IslandMetrics.details(rows: rows)
    }
    // Borderless NSPanel rounds its frame to whole points, even on Retina.
    // Leave an extra point for an odd camera width to keep the two wings centered.
    let w = min(ceil(width / 2) * 2, frame.width - 16)
    let shift: CGFloat = hasNotch && count == 1 && phase == .idle ? -IslandMetrics.lean : 0
    let x = min(max(frame.minX + 8, (center - w / 2 + shift).rounded()), frame.maxX - w - 8)
    let top =
      hasNotch ? frame.maxY : min(anchor?.minY ?? visible.maxY, visible.maxY) - IslandMetrics.gap
    return CGRect(x: x, y: top - height, width: w, height: height)
  }
}

struct IslandUsageRanking {
  let recent, older: [IslandProvider]
  let olderTokens: Double

  var olderCaption: String? {
    guard !older.isEmpty else { return nil }
    var amount = MeterSummary.compact(olderTokens)
    if AppLanguage.language == "zh-Hans",
      let unit = AppLanguage.tokenUnits.reversed().first(where: { !$0.isEmpty && amount.hasSuffix($0) })
    {
      amount = String(amount.dropLast(unit.count)) + " " + unit
    }
    return older.count == 1
      ? tr("另外 1 个工具 · 本月 {0}", amount)
      : tr("另外 {0} 个工具 · 本月 {1}", older.count, amount)
  }

  init(_ data: MeterSummary, keeping held: Self? = nil) {
    let month = data.periods.dropFirst(2).first
    func tokens(_ tool: IslandProvider) -> Double { tool.group(month)?.tokens ?? 0 }
    if let held {
      recent = held.recent
      older = held.older
    } else {
      let ranked = IslandProvider.allCases.sorted {
        let a = tokens($0), b = tokens($1)
        return a == b ? $0.rawValue < $1.rawValue : a > b
      }
      if let dates = data.usageActivity {
        recent = ranked.filter {
          guard let day = $0.usageTool(data)?.lastUsed else { return false }
          return dates.since <= day && day <= dates.today
        }
        let visible = recent
        older = ranked.filter { tokens($0) > 0 && !visible.contains($0) }
      } else {
        // Older services do not report dates. Keep their usable rows visible.
        recent = ranked.filter { tool in
          data.periods.prefix(3).contains { (tool.group($0)?.tokens ?? 0) > 0 }
        }
        older = []
      }
    }
    olderTokens = older.reduce(0) { $0 + tokens($1) }
  }
}

@MainActor final class IslandModel: ObservableObject {
  @Published var phase: IslandPhase = .idle {
    didSet {
      if oldValue == .expanded && phase != .expanded {
        heldUsageOrder = nil
        showOlderUsage = false
      }
    }
  }
  // Transient panel state, independent of the user's permanent tool slots.
  @Published var panelPinned = false
  @Published var active: [IslandProvider] = []
  @Published var sessions: [MeterSummary.LiveSession] = []
  @Published var preferencesConfig = IslandPreferences()
  var onDismiss: ((MeterSummary.LiveSession) -> Void)?
  func dismiss(_ session: MeterSummary.LiveSession) {
    guard session.state == .waiting, sessions.contains(session) else { return }
    onDismiss?(session)
  }
  func session(for provider: IslandProvider) -> MeterSummary.LiveSession? {
    sessions.first { $0.tool == provider && $0.state == .awaiting }
      ?? sessions.first { $0.tool == provider && $0.state.running }
      ?? sessions.first { $0.tool == provider }
  }
  var providers: [IslandProvider] { active.isEmpty ? preferencesConfig.pinned : active }
  let pages = IslandPage.allCases
  @Published var linked: [IslandProvider] = []
  // The wings show one or two tools. Opening the panel shows every account.
  // Favorites come first and the rest keep one order, so that no row moves
  // when a tool starts or stops.
  var quotaProviders: [IslandProvider] {
    let others = IslandProvider.allCases.filter { linked.contains($0) || active.contains($0) }
    let list = (preferencesConfig.pinned + others).filter(\.supportsQuota).unique
    return list.isEmpty ? providers : list
  }
  // Hold the two groups from panel-open until collapse. Values still refresh.
  private var heldUsageOrder: IslandUsageRanking?
  func holdUsageOrder(_ summary: MeterSummary) {
    if heldUsageOrder == nil { heldUsageOrder = IslandUsageRanking(summary) }
  }
  func usageRanking(_ summary: MeterSummary) -> IslandUsageRanking {
    IslandUsageRanking(summary, keeping: heldUsageOrder)
  }
  var rows: Int { max(2, quotaProviders.count) }
  var running: MeterSummary.LiveSession? { sessions.first { $0.state.running } }
  var bounds: CGRect { placement.rect(phase, count: providers.count, rows: rows) }
  var hasCompactPanel: Bool { !active.isEmpty }
  @Published var page: IslandPage = .quota
  @Published var showOlderUsage = false
  @Published var placement: IslandPlacement
  @Published var chart: IslandChart {
    didSet { preferences?.set(chart.rawValue, forKey: "islandChart") }
  }
  @Published var relative: Bool {
    didSet { preferences?.set(relative, forKey: "relativeReset") }
  }
  @Published var history = IslandHistory()
  private let preferences: UserDefaults?
  init(placement: IslandPlacement, preferences: UserDefaults? = .standard) {
    self.placement = placement
    self.preferences = preferences
    chart = IslandChart(rawValue: preferences?.string(forKey: "islandChart") ?? "") ?? .steps
    relative = preferences?.object(forKey: "relativeReset") as? Bool ?? true
  }
  func reloadDisplayPreferences() {
    guard let preferences else { return }
    let style = IslandChart(rawValue: preferences.string(forKey: "islandChart") ?? "") ?? .steps
    let countdown = preferences.object(forKey: "relativeReset") as? Bool ?? true
    if chart != style { chart = style }
    if relative != countdown { relative = countdown }
  }
  func cycleChart() {
    let charts = IslandChart.allCases
    chart = charts[((charts.firstIndex(of: chart) ?? 0) + 1) % charts.count]
  }
  func movePage(_ delta: Int) {
    let index = (pages.firstIndex(of: page) ?? 0) + delta
    page = pages[min(max(index, 0), pages.count - 1)]
  }
}
