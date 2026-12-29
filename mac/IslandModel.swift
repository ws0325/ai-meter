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

// Only presentation uses this table. The service, account lookups and pinned
// tool keys must keep their original identifiers across upgrades.
struct IslandNames: Decodable {
  struct Platform: Decodable {
    let usage, plans: [String]
  }
  let platforms: [Platform]
  let usage, quota, models, openAI: [String: String]

  static let shared: Self? = {
    #if ISLAND_TESTS
      let file: URL? = URL(fileURLWithPath: "shared/officialNames.json")
    #else
      let file = Bundle.main.url(forResource: "officialNames", withExtension: "json")
    #endif
    guard let file, let data = try? Data(contentsOf: file) else { return nil }
    return try? JSONDecoder().decode(Self.self, from: data)
  }()

  static func model(_ recorded: String) -> String {
    guard let names = shared?.models else { return recorded }
    let key = recorded.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if let literal = names[key] { return literal }
    // As in shared/modelNames.ts, only strip a namespace or effort when
    // the remaining name identifies a known product in the shared table.
    let plain = key.replacingOccurrences(
      of: "^(?:models|google|anthropic|openai)/", with: "", options: .regularExpression)
    if let exact = names[plain] { return exact }
    // Accept complete calendar dates only. Never drop arbitrary numeric IDs.
    var stem = plain
    if let suffix = plain.range(of: #"-([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{8}|[0-9]{4})$"#,
      options: .regularExpression) {
      let digits = plain[suffix].filter(\.isNumber)
      let year = digits.count == 4 ? 2000 : Int(digits.prefix(4))
      let date = DateComponents(year: year, month: Int(digits.suffix(4).prefix(2)), day: Int(digits.suffix(2)))
      if year != 0 && date.isValidDate(in: Calendar(identifier: .gregorian)) {
        stem = String(plain[..<suffix.lowerBound])
      }
    }
    if let exact = names[stem] { return exact }
    let base = stem.replacingOccurrences(
      of: "-(?:extra-low|minimal|low|medium|high|xhigh|max|thinking)$", with: "",
      options: .regularExpression)
    return names[base] ?? recorded
  }
}

extension MeterSummary.LiveSession {
  var providerName: String { IslandNames.shared?.usage[provider] ?? provider }
  var title: String { model.isEmpty ? providerName : IslandNames.model(model) }
  var modelHelp: String { model.isEmpty ? providerName : model }
  // Session navigation keeps both Gemini sources distinct. A pinned-tool
  // alias or a display label must never become a dashboard route.
  var sessionTarget: String? {
    guard let tool, provider == tool.rawValue || provider == tool.accountPlatform else { return nil }
    return "session:" + provider
  }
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
  static let lit: CGFloat = 22
  /// A wing that holds an icon and nothing else.
  static let bare: CGFloat = 34
  static let ringLine: CGFloat = 2
  // Without a gauge around it the mark can be larger in the same container.
  static let mark: CGFloat = 15
  /// A wing is exactly as wide as what it says: the shoulder with 5 pt of air,
  /// the words, 3 pt, the icon, and 4 pt before the camera.
  static func wing(_ words: String?) -> CGFloat {
    guard let words, !words.isEmpty else { return bare }
    let font = NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium)
    let text = (words as NSString).size(withAttributes: [.font: font]).width
    return min(116, 11 + ceil(text) + 3 + lit + 4)
  }
  /// The same content in a free-standing pill, whose ends are round.
  static func pill(_ wings: [CGFloat], mark: CGFloat) -> CGFloat {
    let parts = wings.map { $0 <= bare ? mark : $0 - 11 - lit - 4 + mark }
    let words = wings.contains { $0 > bare }
    return parts.reduce(0, +) + (parts.count > 1 ? (words ? 12 : 4) : 0) + (words ? 14 : 8)
  }
  // Resting on the island adds a tray below it. Beside a camera it never adds width.
  static func tray(lines: Int) -> CGFloat { 10 + 22 * CGFloat(max(1, lines)) }
  // One card per tool. Every tab is as tall as that list, so switching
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
  var key: String { rawValue.split(separator: " ")[0].lowercased() }
  var icon: String { self == .zcode ? "zhipu" : key }
  var accountPlatform: String { self == .gemini ? "Gemini · Antigravity" : rawValue }
  var name: String { IslandNames.shared?.quota[accountPlatform] ?? rawValue }
  static func resolve(_ id: String) -> Self? {
    allCases.first { $0.rawValue == id || $0.accountPlatform == id || $0.key == id.lowercased() }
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
  /// Which tools sit beside the camera, left seat first.
  ///
  /// Only a working tool may take a seat. It keeps that seat, and the side it
  /// is on, until it has really finished: for the eight seconds of "completed"
  /// the light still belongs to it. When the left tool leaves, the right one
  /// moves over and the menu bar gets its space back.
  static func top(
    _ data: MeterSummary, at time: Date, preferences: IslandPreferences = .init(),
    keeping previous: [Self] = []
  ) -> [Self] {
    let config = preferences.normalized()
    if config.mode == .pinned { return config.pinned }
    var working = Set<Self>()
    var finishing = Set<Self>()
    if let sessions = data.liveSessions {
      let ms = time.timeIntervalSince1970 * 1000
      for raw in sessions {
        let item = raw.islandState(at: ms)
        guard item.visible(at: time), let provider = item.tool else { continue }
        if item.state.priority == 2 { working.insert(provider) }
        if item.state == .completed { finishing.insert(provider) }
      }
    } else {
      for old in data.activeTools ?? [] where old.until > time.timeIntervalSince1970 * 1000 {
        if let provider = resolve(old.platform) { working.insert(provider) }
      }
    }
    let today = data.periods.first
    let arrivals = working.subtracting(previous).sorted { a, b in
      let x = a.group(today)?.tokens ?? 0
      let y = b.group(today)?.tokens ?? 0
      return x == y ? a.rawValue < b.rawValue : x > y
    }
    let staying = previous.filter { working.contains($0) || finishing.contains($0) }
    return config.slots(for: staying + arrivals)
  }
  func account(_ data: MeterSummary?) -> MeterSummary.Account? {
    data?.accounts.first { $0.platform == accountPlatform }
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
    let official = limits(data, at: time).lazy.compactMap { planName($0.plan) }.first
    return official ?? planName(link.plan)
  }
  func planName(_ raw: String?) -> String? {
    guard let name = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else {
      return nil
    }
    guard name.lowercased() != "unknown" else { return nil }
    let names = IslandNames.shared
    if self == .codex {
      let id = name.lowercased().filter { !" _-".contains($0) }
      if let tier = names?.openAI[id] { return tier }
    }
    if self == .codex && (name == "edu" || name == "education") { return "Edu" }
    let plans = names?.platforms.first { $0.usage.contains(rawValue) }?.plans
    return plans?.first { $0.lowercased() == name.lowercased() } ?? name
  }
  func group(_ period: MeterSummary.Period?) -> MeterSummary.Platform? {
    period?.groups.first { $0.platform == rawValue || $0.platform == accountPlatform }
  }
  fileprivate func usageTool(_ data: MeterSummary) -> MeterSummary.UsageActivity.Tool? {
    data.usageActivity?.tools.first { $0.platform == rawValue || $0.platform == accountPlatform }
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
    return data.checking ? tr("刷新中…") : tr("未更新")
  }
}

extension [IslandProvider] {
  fileprivate var unique: Self {
    var seen = Set<IslandProvider>()
    return filter { seen.insert($0).inserted }
  }
}

extension MeterSummary.Limit {
  var islandKey: String { "\(accountKey)\u{1F}\(name)\u{1F}\(minutes)" }
  var islandTitle: String {
    if name == platform { return label }
    return IslandNames.model(name) + " "
      + ([300: "5h", 1440: tr("每日"), 10080: tr("每周")][minutes] ?? tr("{0} 分", minutes))
  }
  func shortReset(_ time: Date, compact: Bool = false) -> String {
    let seconds = reset / 1000 - time.timeIntervalSince1970
    guard seconds > 0 else { return tr("未更新") }
    let m = Int(ceil(seconds / 60))
    if m < 60 { return tr("{0}分", m) }
    let hour = compact ? "{0}时" : "{0}小时"
    if m < 1440 {
      return tr(hour, m / 60) + (m % 60 == 0 ? "" : tr("{0}分", m % 60))
    }
    return tr("{0}天", m / 1440) + (m / 60 % 24 == 0 ? "" : tr(hour, m / 60 % 24))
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
  /// The right edge of the camera housing, on a whole point and never past it.
  let edge: CGFloat
  let topBand: CGFloat
  let anchor: CGRect?
  let position: IslandNoNotchPosition
  /// Full screen hides the menu bar, and the visible frame then reaches the top.
  let hiddenBar: Bool
  var menuBarHeight: CGFloat { hiddenBar ? 26 : max(24, frame.maxY - visible.maxY) }
  var hasNotch: Bool { cutout > 0 }
  var isVirtualNotch: Bool { !hasNotch && position == .center }
  var statusAnchored: Bool { !hasNotch && position == .menuBar && anchor != nil }
  // Beside a camera the panel also has shoulders. Line up with their inner edge.
  var inset: CGFloat { hasNotch ? 28 : 24 }
  /// A 22 pt pill leaves room for an 18 pt mark. The camera band fits 22 pt.
  var mark: CGFloat { isVirtualNotch ? min(22, topBand - 4) : IslandMetrics.lit }
  init(
    frame: CGRect, visible: CGRect, inset: CGFloat, left: CGRect?, right: CGRect?, anchor: CGRect?,
    position: IslandNoNotchPosition = .center
  ) {
    self.frame = frame
    self.visible = visible
    self.position = anchor == nil ? .center : position
    hiddenBar = frame.maxY - visible.maxY < 4
    if inset > 0, let left, let right, right.minX > left.maxX,
      right.minX - left.maxX < frame.width * 0.6
    {
      self.center = (left.maxX + right.minX) / 2
      self.cutout = (right.minX - left.maxX).rounded(.up)
      self.edge = right.minX.rounded(.down)
      self.topBand = inset
      self.anchor = nil
    } else {
      let centered = self.position == .center
      self.center = centered ? frame.midX : anchor?.midX ?? frame.midX
      self.cutout = 0
      self.edge = 0
      let bar = hiddenBar ? 26 : max(24, frame.maxY - visible.maxY)
      self.topBand = centered ? min(26, bar - 2) : 32
      self.anchor = centered ? nil : anchor
    }
  }
  /// Keep exactly the physical housing or a small patch of the menu bar
  /// sensitive to hover. Neither the wings nor the tray have a hit area here.
  var hoverZone: CGRect {
    let width = hasNotch ? cutout : min(frame.width, 160)
    let height = hasNotch ? topBand : menuBarHeight
    let x = hasNotch ? edge - width : (frame.midX - width / 2).rounded()
    return CGRect(x: x, y: frame.maxY - height, width: width, height: height)
  }

  static func select(
    _ displays: [Self], main: Int?, status: Int?, target: IslandDisplayTarget
  ) -> Self? {
    if target == .auto, let camera = displays.first(where: \.hasNotch) { return camera }
    for index in [main, status].compactMap({ $0 }) where displays.indices.contains(index) {
      return displays[index]
    }
    return displays.first
  }

  /// The first line of the open panel. A pill grows a proper title bar.
  var header: CGFloat { isVirtualNotch ? 36 : topBand }
  func rect(
    _ phase: IslandPhase, wings: [CGFloat] = [IslandMetrics.bare], lines: Int = 2, rows: Int = 2
  ) -> CGRect {
    if phase == .idle && wings.isEmpty { return hoverZone }
    let solo = wings.count <= 1
    let width: CGFloat
    let height: CGFloat
    // Each side is as wide as its own words. Only the open panel is symmetric.
    let closed = cutout + wings.reduce(0, +)
    switch phase {
    case .idle:
      if hasNotch {
        width = closed
      } else if isVirtualNotch {
        width = IslandMetrics.pill(wings, mark: mark)
      } else {
        width = solo ? 128 : 248
      }
      height = hasNotch || isVirtualNotch ? topBand : topBand + 4
    case .preview:
      width = hasNotch ? closed : 236
      height = topBand + IslandMetrics.tray(lines: lines)
    case .expanded:
      width = max(640, cutout + 392)
      height = header + IslandMetrics.details(rows: rows)
    }
    // Borderless NSPanel rounds its frame to whole points, even on Retina.
    let beside = hasNotch && phase != .expanded
    let w = min(beside ? width.rounded(.up) : ceil(width / 2) * 2, frame.width - 16)
    // One tool only ever reaches to the left. Nothing covers the menu bar's own items.
    let left = beside ? edge + (solo ? 0 : wings[1]) - w : (center - w / 2).rounded()
    let x = min(max(frame.minX + 8, left), frame.maxX - w - 8)
    let top: CGFloat
    if hasNotch {
      top = frame.maxY
    } else if isVirtualNotch {
      top = hiddenBar ? frame.maxY - 2 : frame.maxY - floor((menuBarHeight - topBand) / 2)
    } else {
      top = min(anchor?.minY ?? visible.maxY, visible.maxY) - IslandMetrics.gap
    }
    return CGRect(x: x, y: top - height, width: w, height: height)
  }
}

struct IslandUsageRanking {
  let tools: [IslandProvider]
  let noUsage: Set<IslandProvider>

  func note(_ tool: IslandProvider, _ data: MeterSummary) -> String? {
    if noUsage.contains(tool) { return tr("本月没有本机用量") }
    return tool.usageModel(data).map { tr("主要用 {0}", IslandNames.model($0)) }
  }

  init(_ data: MeterSummary, keeping held: Self? = nil) {
    let month = data.periods.dropFirst(2).first
    func tokens(_ tool: IslandProvider) -> Double { tool.group(month)?.tokens ?? 0 }
    let providers = IslandProvider.allCases
    let used = providers.filter { tokens($0) > 0 }.sorted { tokens($0) > tokens($1) }
    let empty = providers.filter {
      $0.supportsQuota && $0.account(data)?.linked == true && tokens($0) == 0
    }
    noUsage = Set(empty)
    // Swift's stable sort retains declaration order for ties. Append new
    // arrivals without moving existing rows until the panel is reopened.
    let ranked = used + empty
    let previous = held?.tools.filter { ranked.contains($0) } ?? []
    tools = previous + ranked.filter { !previous.contains($0) }
  }
}

@MainActor final class IslandModel: ObservableObject {
  @Published var phase: IslandPhase = .idle {
    didSet {
      if oldValue == .expanded && phase != .expanded {
        heldUsageOrder = nil
      }
    }
  }
  // Transient panel state, independent of the user's permanent tool slots.
  @Published var panelPinned = false
  @Published var active: [IslandProvider] = []
  @Published var sessions: [MeterSummary.LiveSession] = [] {
    didSet {
      // A resumed conversation can reuse its session key. Release the old
      // measurement at the end of its turn, even if no face will be drawn.
      for tool in Array(held.keys) where session(for: tool)?.state.priority != 2 {
        held[tool] = nil
      }
    }
  }
  @Published var preferencesConfig = IslandPreferences() {
    didSet {
      if oldValue.style != preferencesConfig.style { held.removeAll() }
    }
  }
  var onDismiss: ((MeterSummary.LiveSession) -> Void)?
  func dismiss(_ session: MeterSummary.LiveSession) {
    guard session.state == .waiting, sessions.contains(session) else { return }
    onDismiss?(session)
  }
  func session(for provider: IslandProvider) -> MeterSummary.LiveSession? {
    sessions.first { $0.tool == provider && $0.state == .awaiting }
      ?? sessions.first { $0.tool == provider && $0.state.running }
      ?? sessions.first { $0.tool == provider && $0.state == .completed }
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
    let ranking = IslandUsageRanking(summary, keeping: heldUsageOrder)
    if heldUsageOrder != nil { heldUsageOrder = ranking }
    return ranking
  }
  /// What a closed island shows. While the pointer rests on an empty camera the
  /// first favorite stands in, unless the island only follows live work.
  var shown: [IslandProvider] {
    if phase == .idle && !hasCompactPanel { return [] }
    if !active.isEmpty { return active }
    return preferencesConfig.mode == .live ? [] : Array(preferencesConfig.pinned.prefix(1))
  }
  var canPreview: Bool { !active.isEmpty || preferencesConfig.mode == .smart }
  /// The words beside an icon, or nothing when the icon alone says enough.
  func words(_ tool: IslandProvider) -> String? {
    if preferencesConfig.style == .icon { return nil }
    guard let session = session(for: tool), session.state != .waiting else { return nil }
    return session.headline
  }
  // A wing may grow during a turn and never shrinks before it ends. Otherwise the
  // edge would travel back and forth whenever long and short states alternate.
  private var held: [IslandProvider: (turn: String, width: CGFloat)] = [:]
  var wings: [CGFloat] {
    shown.map { tool in
      let width = IslandMetrics.wing(words(tool))
      let session = session(for: tool)
      guard let session, session.state.priority == 2 else {
        held[tool] = nil
        return width
      }
      let turn = session.sessionKey ?? tool.rawValue
      let kept = held[tool].flatMap { $0.turn == turn ? $0.width : nil } ?? 0
      held[tool] = (turn, max(kept, width))
      return max(kept, width)
    }
  }
  /// Lines in the tray: both windows of one tool, or one line for each tool.
  var lines: Int { shown.count == 1 && preferencesConfig.style != .icon ? 2 : max(1, shown.count) }
  // One row per tool, however many accounts it has. Only the accounts page lists those.
  var rows: Int { quotaProviders.count }
  var running: MeterSummary.LiveSession? { sessions.first { $0.state.running } }
  var bounds: CGRect { placement.rect(phase, wings: wings, lines: lines, rows: rows) }
  var hasCompactPanel: Bool { !active.isEmpty && preferencesConfig.style != .pure }
  @Published var page: IslandPage = .quota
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
}
