import AppKit
import SwiftUI

// Coalesce service notifications without waking an occluded or parked WebView.
// The close snapshot is asynchronous. Only its original window session may release it.
struct DashboardLifecycle {
  private var revision: UInt = 0
  private var pendingRefresh = false

  mutating func opened() { revision &+= 1 }

  mutating func beginClose() -> UInt {
    revision &+= 1
    return revision
  }

  func canRelease(_ token: UInt, visible: Bool) -> Bool {
    token == revision && !visible
  }

  mutating func changed() { pendingRefresh = true }

  mutating func takeRefresh(ready: Bool, visible: Bool) -> Bool {
    guard pendingRefresh, ready, visible else { return false }
    pendingRefresh = false
    return true
  }
}

enum QuotaDisplay: String, Decodable, CaseIterable {
  case used, remaining
  var title: String { self == .used ? tr("已用") : tr("剩余") }
  func amount(_ percent: Double) -> Double {
    self == .used ? percent : 100 - percent
  }
  func label(_ percent: Double) -> String { title + " " + String(format: "%g%%", amount(percent)) }
}
struct MeterSummary: Decodable {
  var quotaDisplay: QuotaDisplay
  struct PlanValue: Decodable {
    let multiple: Double
    let saved: Double
    var excluded: Int? = nil
    var partial: Bool? = nil
    var ratio: String {
      multiple.formatted(.number.locale(Locale(identifier: "en_US")).precision(.fractionLength(0...2)))
    }
  }
  var planValue: PlanValue? = nil
  struct UsageActivity: Decodable {
    struct Tool: Decodable {
      let platform: String
      var primaryModel: String? = nil
    }
    let tools: [Tool]
  }
  var usageActivity: UsageActivity? = nil
  struct Platform: Decodable {
    let platform: String
    let model: String?
    let rows: Int
    let priced: Int
    let tokens: Double
    let amount: Double?
  }
  struct Period: Decodable {
    let name: String
    let amount: Double?
    let tokens: Double
    let rows: Int
    let priced: Int
    let groups: [Platform]
  }
  struct Account: Decodable {
    let platform: String
    let linked: Bool
    let checked: Double?
    let verified: Bool
    let message: String?
    /// The subscription recorded in the ledger, for a tool that reports no plan.
    var plan: String? = nil
  }
  struct Limit: Decodable {
    let name: String
    let plan: String?
    var label: String {
      let kind =
        [300: tr("5 小时"), 1440: tr("每日"), 10080: tr("每周"), 43200: tr("每月")][minutes]
        ?? tr("{0} 分钟", minutes)
      return name == platform ? kind : name + " · " + kind
    }
    let platform: String
    let minutes: Int
    let percent: Double
    let origin: String?
    let reset: Double
    let at: Double
    var account: String? = nil
    var accountKey: String {
      guard origin == "账号", let account, account.utf8.count == 12,
        account.allSatisfy({ "abcdef0123456789".contains($0) }) else { return platform }
      return platform + "|" + account
    }
  }
  let deviceCount: Int?
  let busy: Bool
  let failed: Bool
  let currency: String
  let zone: String
  let at: Double
  let lastClaude: Double?
  let claudeEnabled: Bool?
  let threshold: Double
  let periods: [Period]
  let windows: [Limit]
  let checking: Bool
  let accounts: [Account]
  struct ActiveTool: Decodable, Equatable {
    let platform: String
    let until: Double
  }
  var oneReset: OneResetState? = nil
  var language: String? = nil
  var activeTools: [ActiveTool]? = nil
  enum SessionState: String, Decodable, Equatable {
    case thinking, planning, executing, streaming, compacting, awaiting, completed, waiting, stopped

    init(from decoder: Decoder) throws {
      let box = try decoder.singleValueContainer()
      self = (try? box.decode(String.self)).flatMap(Self.init(rawValue:)) ?? .thinking
    }
    var running: Bool {
      switch self {
      case .thinking, .planning, .executing, .streaming, .compacting: return true
      case .awaiting, .completed, .waiting, .stopped: return false
      }
    }
    var priority: Int { running || self == .awaiting ? 2 : 1 }
    var showsRate: Bool { running }
    var breath: Double? {
      switch self {
      case .streaming: return 0.92
      case .executing: return 1.25
      case .thinking, .planning, .compacting: return 1.65
      case .awaiting, .completed, .waiting, .stopped: return nil
      }
    }
  }
  struct LiveSession: Decodable, Equatable {
    let provider, model: String
    let state: SessionState
    let tokensPerSecond: Double?
    let sessionTokens, elapsedSeconds, updatedAt: Double
    var until: Double? = nil
    var activeUntil: Double? = nil
    var leaseUntil: Double? = nil
    var sessionKey: String? = nil
    var tool: IslandProvider? { IslandProvider.resolve(provider) }
    // Keep these durations aligned with sessionTiming. All dates are absolute
    // milliseconds, so a delayed poll or wake cannot restart the notice.
    static let minimumLease: Double = 45_000
    private static let writes: Double = 3_500
    private static let reasoning: Double = 25_000
    private static let notice: Double = 8_000
    private static let processExit: Double = 12_000
    private var quietAt: Double { updatedAt + Self.writes }
    private var softEnd: Double? {
      if state == .streaming { return quietAt }
      if state == .compacting && tool == .codex { return updatedAt + 4_000 }
      return nil
    }
    // Only a stream of writes is over once it goes quiet. The service gives an
    // answer that was logged whole a longer window, since its turn is still open.
    private var endsOnSilence: Bool {
      if tool == .gemini || tool == .qwen || tool == .kimi { return true }
      return state == .streaming && workEnd <= quietAt
    }
    // The service knows whether a tool is still running. Older payloads only
    // carry a display deadline, which must not outlast the state it describes.
    var workEnd: Double {
      guard state.running else { return activeUntil ?? updatedAt }
      if let activeUntil { return activeUntil }
      let limit: Double
      switch state {
      case .streaming: limit = quietAt
      case .executing: limit = updatedAt + 600_000
      case .compacting where tool != .codex: limit = updatedAt + 45_000
      default: limit = updatedAt + Self.reasoning
      }
      return min(until ?? limit, limit)
    }
    var exited: Bool {
      guard state == .stopped, let leaseUntil else { return false }
      return leaseUntil <= workEnd + Self.processExit
    }
    var leaseEnd: Double {
      if let leaseUntil { return leaseUntil }
      let paused = state == .stopped || (state.running && !endsOnSilence)
      return workEnd + (paused ? 180_000 : 360_000)
    }
    // The next visual boundary, not the end of the whole session.
    var deadline: Double {
      if let softEnd { return min(softEnd, workEnd, leaseEnd) }
      if state.running { return min(workEnd, leaseEnd) }
      if state == .completed { return min(workEnd + Self.notice, leaseEnd) }
      return leaseEnd
    }
    func islandState(at ms: Double) -> Self {
      let end = workEnd
      if let softEnd, ms >= softEnd, ms < end {
        // A whole answer or Codex compaction was logged inside an open turn.
        return .init(
          provider: provider, model: model, state: .thinking, tokensPerSecond: tokensPerSecond,
          sessionTokens: sessionTokens, elapsedSeconds: elapsedSeconds, updatedAt: updatedAt,
          until: until, activeUntil: activeUntil, leaseUntil: leaseUntil, sessionKey: sessionKey)
      }
      guard ms >= end, state.running || state == .completed else { return self }
      let paused = state.running && !endsOnSilence
      let next: SessionState = paused ? .stopped : ms >= end + Self.notice ? .waiting : .completed
      guard next != state else { return self }
      return .init(
        provider: provider, model: model, state: next, tokensPerSecond: tokensPerSecond,
        sessionTokens: sessionTokens, elapsedSeconds: elapsed(atMillis: end), updatedAt: end,
        until: leaseEnd, activeUntil: end, leaseUntil: leaseEnd, sessionKey: sessionKey)
    }
    func visible(at time: Date) -> Bool {
      let now = time.timeIntervalSince1970 * 1000
      return updatedAt <= now && leaseEnd > now && tool != nil
    }
    private func elapsed(atMillis ms: Double) -> Double {
      let delta = max(0, min(ms, workEnd) - updatedAt)
      return max(0, elapsedSeconds) + (state.running ? delta / 1000 : 0)
    }
    func elapsed(at time: Date) -> Double {
      elapsed(atMillis: time.timeIntervalSince1970 * 1000)
    }
  }
  var liveSessions: [LiveSession]? = nil
  var islandPreferences: IslandPreferences? = nil
  func quota(_ platform: String) -> [Limit] {
    windows.filter { $0.platform == platform && $0.origin == "账号" }
  }
  func money(_ n: Double?) -> String {
    guard let value = n else { return "—" }
    let unit = currency == "CNY" ? "¥" : currency == "MYR" ? "RM " : "$"
    return unit + String(format: value > 0 && value < 0.01 ? "%.4f" : "%.2f", value)
  }
  func compactMoney(_ n: Double?, digits: Int = 0) -> String {
    guard let value = n, abs(value) >= 1000 else { return money(n) }
    let unit = currency == "CNY" ? "¥" : currency == "MYR" ? "RM " : "$"
    return unit + value.formatted(
      .number.locale(Locale(identifier: "en_US")).precision(.fractionLength(digits)))
  }
  var planCaption: String? {
    guard let planValue, planValue.multiple.isFinite, planValue.multiple >= 0 else { return nil }
    if planValue.multiple < 1 {
      return tr("本月回本进度 {0}", "\(min(99, Int(planValue.multiple * 100)))%")
    }
    return tr("本月订阅价值 {0}× · 省 {1}", planValue.ratio, compactMoney(planValue.saved, digits: 2))
  }
  var planHelp: String? {
    guard let planValue, planValue.multiple.isFinite, planValue.multiple >= 0 else { return nil }
    var notes = [String]()
    if planValue.partial == true { notes.append(tr("至少 {0}×", planValue.ratio)) }
    if let count = planValue.excluded, count > 0 {
      notes.append(tr("{0} 个订阅暂无等效，未计入", count))
    }
    return notes.isEmpty ? nil : notes.joined(separator: "\n")
  }
  func clock(_ ms: Double, date: Bool = false) -> String {
    if ms == 0 { return tr("待同步") }
    let zoneID = TimeZone(identifier: zone) ?? .current
    let f = date ? Self.dateClock : Self.timeClock
    if f.timeZone != zoneID { f.timeZone = zoneID }
    return f.string(from: Date(timeIntervalSince1970: ms / 1000))
  }
  private static let dateClock = formatter("MM/dd HH:mm")
  private static let timeClock = formatter("HH:mm:ss")
  private static func formatter(_ format: String) -> DateFormatter {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = format
    return f
  }
  static func compact(_ n: Double) -> String {
    let units = AppLanguage.tokenUnits
    let locale = Locale(identifier: AppLanguage.language)
    let base = AppLanguage.language == "en" ? 1000.0 : 10000.0
    if n < base { return n.formatted(.number.locale(locale).precision(.fractionLength(0))) }
    var scale = 1
    while scale < units.count - 1 && n >= pow(base, Double(scale + 1)) { scale += 1 }
    var amount = ((n / pow(base, Double(scale))) * 100).rounded() / 100
    if amount >= base && scale < units.count - 1 {
      scale += 1
      amount = 1
    }
    return amount.formatted(
      .number.locale(locale).grouping(.never).precision(.fractionLength(0...2))) + units[scale]
  }
}

@MainActor
final class MeterBar: NSObject, ObservableObject {
  @Published private(set) var accent: DashboardAccent
  // Cache the last dashboard choice for launches that start with only the island.
  // Do not re-present the panel or touch its pose, timers or session selection.
  func applyAccent(_ id: String) {
    guard let next = DashboardAccent.presets[id], next != accent else { return }
    accent = next
    displayDefaults?.set(id, forKey: "accentColor")
  }
  var languageChanged: (() -> Void)?
  func applyLanguage(_ language: String?) {
    if AppLanguage.select(language) {
      button?.setAccessibilityLabel(tr("QuotaWink 用量"))
      languageChanged?()
    }
  }

  @Published var summary: MeterSummary? {
    didSet {
      guard let summary else { return }
      applyLanguage(summary.language)
      if retryPreferences { sendIslandPreferences() }
      if !savingPreferences, let settings = summary.islandPreferences, settings != islandPreferences
      {
        applyPreferences(settings)
      }
      island?.receive(summary)
    }
  }
  @Published private(set) var islandPreferences: IslandPreferences
  var islandPreferencesChanged: ((IslandPreferences) -> Void)?
  var islandEnabledChanged: ((Bool) -> Void)?
  private var savingPreferences = false
  private var retryPreferences = false
  weak var island: MeterIsland?
  var islandButton: NSStatusBarButton? { item?.button }
  @Published var islandEnabled: Bool {
    didSet {
      guard oldValue != islandEnabled else { return }
      if !test {
        UserDefaults.standard.set(islandEnabled, forKey: "islandEnabled")
        updateIslandMonitor()
      }
      islandEnabledChanged?(islandEnabled)
      island?.relocate()
      render()
    }
  }
  @Published var failed = false
  @Published var refreshing = false
  @Published var feedback = ""
  @Published var mode: Int {
    didSet {
      compacted = false
      if let displayDefaults, displayDefaults.integer(forKey: "barMode") != mode {
        displayDefaults.set(mode, forKey: "barMode")
      }
      render()
    }
  }
  static var modeTitles: [String] {
    [
      tr("今日等效费用"), tr("今日 Token"), tr("本月等效费用"), tr("仅图标"), tr("Claude 5 小时额度"),
      tr("Claude 每周额度"), tr("Codex 首个窗口额度"),
    ]
  }
  @Published var menuOnly: Bool {
    didSet { if !test { UserDefaults.standard.set(menuOnly, forKey: "menuOnly") } }
  }
  private let item: NSStatusItem?
  // A smoke test must never register, hide or change a real menu bar item.
  private let isolatedButton = NSButton()
  private var button: NSButton? { test ? isolatedButton : item?.button }
  var addUpdateItems: ((NSMenu) -> Void)?
  private let server: URL
  private var timer: Timer?
  private var previous: Data?
  private var stopped = false
  private var polling = false
  private var pollAgain = false
  @Published private(set) var changingReset: ResetProvider?
  @Published private(set) var resetSaveFailed: ResetProvider?
  var resetAvailable: Bool { !stopped && summary?.oneReset != nil }
  #if ISLAND_TESTS
    var resetProbe: ((URLRequest) -> Void)?
    var testMenuTitle: String { isolatedButton.attributedTitle.string }
    var testMenuHint: String { isolatedButton.toolTip ?? "" }
  #endif
  @Published private(set) var savingDisplay = false
  private let quotaChanged: () -> Void
  private let reveal: (String) -> Void
  private let net = URLSession(configuration: .ephemeral)
  private let test: Bool
  let displayDefaults: UserDefaults?
  var rendered: Bool { summary?.periods.count == 3 && button?.image != nil && !failed }
  init(
    server: URL, test: Bool, displayDefaults: UserDefaults? = nil,
    quotaChanged: @escaping () -> Void, reveal: @escaping (String) -> Void
  ) {
    self.server = server
    let settings = displayDefaults ?? (test ? nil : UserDefaults.standard)
    self.displayDefaults = settings
    self.accent = DashboardAccent.presets[settings?.string(forKey: "accentColor") ?? "amber"] ?? .amber
    self.islandPreferences = test ? .init() : (IslandPreferences.saved() ?? .init())
    self.islandEnabled =
      test || (UserDefaults.standard.object(forKey: "islandEnabled") as? Bool ?? true)
    self.test = test
    self.reveal = reveal
    self.quotaChanged = quotaChanged
    self.mode = settings?.integer(forKey: "barMode") ?? 0
    self.menuOnly = UserDefaults.standard.bool(forKey: "menuOnly")
    if !test {
      // Pre-1.1 smoke tests inadvertently persisted the hidden state for the default item.
      let legacy = "NSStatusItem VisibleCC Item-0"
      if UserDefaults.standard.object(forKey: legacy) as? Bool == false {
        UserDefaults.standard.removeObject(forKey: legacy)
      }
    }
    self.item = test ? nil : NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    super.init()
    if let item {
      item.autosaveName = "AIMeterMain"
      item.isVisible = true
    }
    if let button = self.button {
      // QuotaWink menu bar mark. Template image: a pill with two eyes cut out.
      // The right eye is a disc closed to 56 % by a flat lid. Coordinates are y-down (flipped: true).
      let mark = NSImage(size: NSSize(width: 24, height: 18), flipped: true) { _ in
        let path = NSBezierPath(
          roundedRect: NSRect(x: 1, y: 2.5, width: 22, height: 13), xRadius: 6.5, yRadius: 6.5)
        path.windingRule = .evenOdd
        path.appendOval(in: NSRect(x: 3.3, y: 5.3, width: 7.4, height: 7.4))
        let center = NSPoint(x: 17, y: 9), radius: CGFloat = 3.7
        let lid = center.y + radius - 2 * radius * 0.56
        let half = (radius * radius - (lid - center.y) * (lid - center.y)).squareRoot()
        let angle = asin((lid - center.y) / radius) * 180 / .pi
        let eye = NSBezierPath()
        eye.move(to: NSPoint(x: center.x + half, y: lid))
        // Through the bottom of the disc, from the right end of the lid to the left end.
        eye.appendArc(withCenter: center, radius: radius, startAngle: angle, endAngle: 180 - angle)
        eye.close()
        path.append(eye)
        NSColor.black.setFill()
        path.fill()
        return true
      }
      mark.isTemplate = true
      button.image = mark
      button.imagePosition = .imageLeading
      button.target = self
      button.action = #selector(toggle)
      button.sendAction(on: [.leftMouseUp, .rightMouseUp])
      button.setAccessibilityLabel(tr("QuotaWink 用量"))
    }
    if let settings {
      NotificationCenter.default.addObserver(
        self, selector: #selector(defaultsChanged(_:)), name: UserDefaults.didChangeNotification,
        object: settings)
    }
    #if ISLAND_TESTS
      if test { return }
    #endif
    render()
    if !test {
      DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.ensureVisible() }
      DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
        guard let self, self.menuOnly, !self.visibleOnScreen else { return }
        self.reveal("")
      }
    }
    poll()
    // Changes are pushed by the local service. This timer also covers midnight and expiry.
    let t = Timer(timeInterval: 60, repeats: true) { [weak self] _ in
      DispatchQueue.main.async { self?.poll() }
    }
    t.tolerance = 6
    RunLoop.main.add(t, forMode: .common)
    timer = t
  }
  @objc nonisolated private func defaultsChanged(_ notification: Notification) {
    DispatchQueue.main.async { [weak self] in
      guard let self, !self.stopped, let settings = self.displayDefaults else { return }
      let next = settings.integer(forKey: "barMode")
      if self.mode != next && Self.modeTitles.indices.contains(next) { self.mode = next }
      self.island?.model.reloadDisplayPreferences()
    }
  }
  private var compacted = false
  var visibleOnScreen: Bool {
    guard let item, item.isVisible, let win = item.button?.window, win.isVisible,
      let screen = win.screen
    else { return false }
    let frame = win.frame
    guard frame.width > 1, frame.height > 1, screen.frame.intersects(frame),
      frame.minX >= screen.frame.minX, frame.maxX <= screen.frame.maxX + 1
    else { return false }
    if let right = screen.auxiliaryTopRightArea, frame.maxY > right.minY && frame.minX < right.minX
    {
      return false
    }
    return true
  }
  func ensureVisible() {
    guard !test, let item else { return }
    if !item.isVisible { item.isVisible = true }
    if !visibleOnScreen && mode != 3 && !compacted {
      compacted = true
      render()
    }
  }
  @objc func locate() {
    guard !test, let item else { return }
    item.isVisible = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
      guard let self else { return }
      self.ensureVisible()
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
        guard let self else { return }
        if self.visibleOnScreen {
          self.openIsland()
        } else {
          let alert = NSAlert()
          alert.messageText = tr("菜单栏暂时没有可用位置")
          alert.informativeText = tr(
            "已请求系统显示 QuotaWink。请在系统设置的「菜单栏」中打开 QuotaWink，并检查屏幕顶部是否有足够空间。")
          alert.runModal()
        }
      }
    }
  }
  func openIslandSettings() { openWindow("island-settings") }
  // The dashboard already saved this selection. Do not echo it back to the
  // service or let a status request started before the edit undo it.
  func receiveIslandPreferences(_ value: IslandPreferences) {
    guard !stopped, !savingPreferences else { return }
    if polling { pollAgain = true }
    let next = value.normalized()
    if next != islandPreferences { applyPreferences(next) }
  }
  func setIslandPreferences(_ value: IslandPreferences) {
    let next = value.normalized()
    guard next != islandPreferences else { return }
    applyPreferences(next)
    if !test { sendIslandPreferences() }
  }
  private func applyPreferences(_ value: IslandPreferences) {
    islandPreferences = value
    if !test { value.save() }
    islandPreferencesChanged?(value)
    island?.preferencesChanged()
  }
  // Serialize rapid tool edits. A late status response cannot undo a newer selection.
  private func sendIslandPreferences() {
    guard !stopped, !savingPreferences else { return }
    savingPreferences = true
    retryPreferences = false
    let requested = islandPreferences
    var r = request("island-preferences")
    r.timeoutInterval = 6
    r.httpBody = try? JSONEncoder().encode(requested)
    net.dataTask(with: r) { [weak self] _, response, _ in
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        self.savingPreferences = false
        if self.islandPreferences != requested {
          self.sendIslandPreferences()
        } else if (response as? HTTPURLResponse)?.statusCode != 200 {
          self.retryPreferences = true
          self.failed = true
        } else {
          self.poll(afterChange: true)
        }
      }
    }.resume()
  }

  private var updatingIsland = false
  private func updateIslandMonitor() {
    guard !stopped, !updatingIsland else { return }
    updatingIsland = true
    let requested = islandEnabled
    var r = request("island")
    r.timeoutInterval = 6
    r.httpBody = try? JSONSerialization.data(withJSONObject: ["enabled": requested])
    net.dataTask(with: r) { [weak self] _, response, _ in
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        self.updatingIsland = false
        if self.islandEnabled != requested {
          self.updateIslandMonitor()
        } else if (response as? HTTPURLResponse)?.statusCode != 200 {
          self.failed = true
        }
        self.poll(afterChange: true)
      }
    }.resume()
  }
  func showIsland() {
    if island?.model.phase == .expanded { island?.collapseUnlessPinned() } else { openIsland() }
  }
  private func openIsland() {
    guard let island else {
      openWindow()
      return
    }
    if island.model.phase != .expanded { island.expand(manual: true) }
  }
  @objc func toggle() {
    let event = NSApp.currentEvent
    if event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true {
      guard let button else { return }
      island?.collapseUnlessPinned()
      let point = NSPoint(
        x: button.bounds.minX, y: button.isFlipped ? button.bounds.maxY : button.bounds.minY)
      makeMenu().popUp(positioning: nil, at: point, in: button)
    } else {
      showIsland()
    }
  }
  func makeMenu() -> NSMenu {
    let menu = NSMenu()
    menu.autoenablesItems = false
    func add(_ title: String, _ selector: Selector, to parent: NSMenu) -> NSMenuItem {
      let item = parent.addItem(withTitle: title, action: selector, keyEquivalent: "")
      item.target = self
      return item
    }
    for (title, target) in [
      (tr("打开主窗口"), ""), (tr("模型明细"), "models"), (tr("账号与额度"), "accounts"),
      (tr("设置…"), "settings"),
    ] {
      add(title, #selector(navigate(_:)), to: menu).representedObject = target
    }
    addResetMenu(to: menu)
    menu.addItem(.separator())
    let display = NSMenu(title: tr("菜单栏显示"))
    menu.addItem(withTitle: display.title, action: nil, keyEquivalent: "").submenu = display
    for (index, title) in Self.modeTitles.enumerated() {
      let item = add(title, #selector(chooseMode(_:)), to: display)
      item.tag = index
      item.state = mode == index ? .on : .off
    }
    add(tr("启用灵动岛"), #selector(toggleAutomaticIsland), to: menu).state =
      islandEnabled ? .on : .off
    add(tr("灵动岛设置"), #selector(navigate(_:)), to: menu).representedObject = "island-settings"
    add(tr("启动时仅显示菜单栏"), #selector(toggleMenuOnly), to: menu).state = menuOnly ? .on : .off
    if let addUpdateItems {
      menu.addItem(.separator())
      addUpdateItems(menu)
    }
    menu.addItem(.separator())
    menu.addItem(
      withTitle: tr("退出 QuotaWink"), action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q"
    ).target = NSApp
    return menu
  }

  // Read only the service snapshot. Opening the window does not mark anything read.
  private func addResetMenu(to menu: NSMenu) {
    let unread = summary?.oneReset?.firstUnread != nil
    let entry = menu.addItem(
      withTitle: unread ? "● One Reset" : "One Reset",
      action: #selector(showOneReset), keyEquivalent: "")
    entry.identifier = NSUserInterfaceItemIdentifier("OneReset")
    entry.target = self
    entry.toolTip = tr("公开重置公告")
  }

  @objc func showOneReset() { openWindow("one-reset") }

  func setResetFeed(_ provider: ResetProvider, enabled: Bool) {
    guard let feed = summary?.oneReset?[provider], feed.enabled != enabled else { return }
    changeReset(provider, "reset-feed", ["provider": provider.rawValue, "enabled": enabled])
  }

  func markResetRead(_ provider: ResetProvider, id: String) {
    guard let feed = summary?.oneReset?[provider], feed.hasUnread,
      feed.latest?.id == id, provider.validID(id)
    else { return }
    changeReset(provider, "reset-read", ["provider": provider.rawValue, "id": id])
  }

  private func changeReset(
    _ provider: ResetProvider, _ operation: String, _ payload: [String: Any]
  ) {
    guard !stopped, changingReset == nil else { return }
    var req = request(operation)
    req.timeoutInterval = 8
    req.httpBody = try? JSONSerialization.data(withJSONObject: payload)
    #if ISLAND_TESTS
      if test {
        resetProbe?(req)
        return
      }
    #endif
    guard !test else { return }
    changingReset = provider
    resetSaveFailed = nil
    net.dataTask(with: req) { [weak self] _, response, _ in
      let success = (response as? HTTPURLResponse)?.statusCode == 200
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        self.changingReset = nil
        self.resetSaveFailed = success ? nil : provider
        self.poll(afterChange: true)
      }
    }.resume()
  }
  @objc private func navigate(_ item: NSMenuItem) {
    openWindow(item.representedObject as? String ?? "")
  }
  @objc private func chooseMode(_ item: NSMenuItem) { mode = item.tag }
  @objc private func toggleAutomaticIsland() { islandEnabled.toggle() }
  @objc private func toggleMenuOnly() { menuOnly.toggle() }

  func openWindow(_ target: String = "") {
    island?.collapseUnlessPinned()
    reveal(target)
  }
  func refreshForIsland() {
    guard !stopped, !test else { return }
    poll()
    // The service coalesces per provider. A busy account must not block the others.
    net.dataTask(with: request("refresh-linked")).resume()
  }
  func refreshRates(daily: Bool) {
    guard !stopped, !test else { return }
    net.dataTask(with: request(daily ? "daily-fx" : "auto-fx")).resume()
  }
  private func request(_ op: String) -> URLRequest {
    var r = URLRequest(url: URL(string: "/api/" + op, relativeTo: server)!.absoluteURL)
    r.httpMethod = "POST"
    r.timeoutInterval = op == "status" ? 10 : 120
    r.httpBody = Data("{}".utf8)
    r.setValue("Bearer " + (server.fragment ?? ""), forHTTPHeaderField: "Authorization")
    r.setValue("application/json", forHTTPHeaderField: "Content-Type")
    return r
  }
  func sync() {
    guard !stopped, !refreshing else { return }
    refreshing = true
    feedback = ""
    net.dataTask(with: request("sync")) { [weak self] data, response, _ in
      let stats = data.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }
      let count = stats?["added"] as? Int
      let claude = stats?["claudeAdded"] as? Int
      let bad = (stats?["issues"] as? Int ?? 0) > 0
      let missing = stats?["claudeMissing"] as? Bool == true
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        self.refreshing = false
        self.feedback =
          missing
          ? tr("未找到 Claude 日志目录")
          : count.map {
            tr("新增 {0} 条", $0) + (claude.map { tr(" · Claude {0} 条", $0) } ?? "")
              + (bad ? tr(" · 部分来源异常") : "")
          } ?? tr("未完成，请在主窗口检查来源")
        self.poll()
      }
    }.resume()
  }
  func setQuotaDisplay(_ display: QuotaDisplay) {
    guard !stopped, !savingDisplay, display != summary?.quotaDisplay else { return }
    savingDisplay = true
    var req = request("quota-display")
    req.timeoutInterval = 8
    req.httpBody = try? JSONSerialization.data(withJSONObject: ["display": display.rawValue])
    net.dataTask(with: req) { [weak self] _, response, _ in
      let saved = (response as? HTTPURLResponse)?.statusCode == 200
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        self.savingDisplay = false
        if saved {
          self.summary?.quotaDisplay = display
          self.feedback = ""
          self.render()
          self.quotaChanged()
        } else {
          self.feedback = tr("未能保存额度显示设置，请重试")
        }
        self.poll(afterChange: true)
      }
    }.resume()
  }
  // A terminated service cannot recover on its old, ephemeral loopback port.
  // Prevent outstanding callbacks from replacing the error with stale values.
  func serviceStopped() {
    guard !stopped else { return }
    stopped = true
    changingReset = nil
    timer?.invalidate()
    timer = nil
    net.invalidateAndCancel()
    refreshing = false
    savingDisplay = false
    failed = true
    render()
  }
  func poll(afterChange: Bool = false) {
    guard !stopped else { return }
    if polling {
      pollAgain = pollAgain || afterChange
      return
    }
    polling = true
    net.dataTask(with: request("status")) { [weak self] data, _, _ in
      let value = data.flatMap { try? JSONDecoder().decode(MeterSummary.self, from: $0) }
      DispatchQueue.main.async {
        guard let self, !self.stopped else { return }
        self.polling = false
        if self.pollAgain {
          self.pollAgain = false
          self.poll()
          return
        }
        if data == self.previous, value != nil, !self.failed { return }
        self.previous = data
        self.failed = value == nil || value?.failed == true
        if let value { self.summary = value }
        self.render()
      }
    }.resume()
  }
  func render(at now: Date = Date()) {
    guard let b = self.button else { return }
    var label = ""
    b.toolTip = nil
    if let s = summary, let day = s.periods.first {
      switch mode {
      case 0: label = s.money(day.amount)
      case 1: label = day.rows > 0 ? MeterSummary.compact(day.tokens) : "—"
      case 2: label = s.money(s.periods.last?.amount)
      case 4, 5:
        let minutes = mode == 4 ? 300 : 10080
        let w = s.quota("Claude Code").first { $0.minutes == minutes && $0.name == "Claude Code" }
        label =
          (mode == 4 ? "C·5h " : tr("C·周 ")) + (w.map { s.quotaDisplay.label($0.percent) } ?? "—")
      case 6:
        label = "Codex " + (s.quota("Codex").first.map { s.quotaDisplay.label($0.percent) } ?? "—")
      default: break
      }
      let alert = s.windows.contains { $0.percent >= s.threshold }
      let sessions = islandEnabled ? (s.liveSessions ?? []).compactMap { raw -> MeterSummary.LiveSession? in
        let item = raw.islandState(at: now.timeIntervalSince1970 * 1000)
        return item.state.priority == 2 && item.visible(at: now) ? item : nil
      } : []
      let awaiting = sessions.contains { $0.state == .awaiting }
      if (alert || awaiting) && mode < 3 { label += " •" }
      b.toolTip =
        tr("QuotaWink · 今日 API 等效 ") + s.money(day.amount) + " · "
        + (day.rows > 0 ? MeterSummary.compact(day.tokens) : "—") + " Token"
        + (alert ? tr(" · 额度提醒") : "")
      if awaiting {
        var seen = Set<String>()
        let lines = sessions.compactMap { item -> String? in
          let label = item.providerName + " " + item.statusText
          return seen.insert(label).inserted ? label : nil
        }
        b.toolTip = (b.toolTip ?? "") + "\n" + lines.joined(separator: " · ")
      }
      for w in s.windows.filter({ $0.origin == "账号" }).prefix(4) {
        let platform = IslandNames.shared?.quota[w.platform] ?? w.platform
        b.toolTip =
          (b.toolTip ?? "") + "\n" + platform + " · " + w.label + " "
          + s.quotaDisplay.label(w.percent) + " · "
          + tr("{0} 重置", s.clock(w.reset, date: true))
      }
    }
    if failed {
      label = "!"
      b.toolTip = tr("QuotaWink · 同步异常")
    }
    let hint = tr("点按展开或收起刘海，右键打开菜单栏偏好")
    b.toolTip = (b.toolTip.map { $0 + "\n" } ?? "") + hint
    b.setAccessibilityHelp(hint)
    if compacted { label = "" }
    b.attributedTitle = NSAttributedString(
      string: label.isEmpty ? "" : " " + label,
      attributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium)])
  }
}
