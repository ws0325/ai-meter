import AppKit
import SwiftUI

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
    let models: [Platform]
  }
  struct Account: Decodable {
    let platform: String
    let linked: Bool
    let checked: Double?
    let verified: Bool
    let message: String?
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
    func until(_ now: Date) -> String {
      let delta = reset / 1000 - now.timeIntervalSince1970
      if delta <= 0 { return tr("待核实") }
      let min = Int(ceil(delta / 60))
      let days = min / 1440
      let hours = (min / 60) % 24
      return (days > 0 ? tr("{0} 天", days) + " " : "")
        + (hours > 0 ? tr("{0} 小时", hours) + " " : "") + tr("{0} 分", min % 60)
    }

    let platform: String
    let minutes: Int
    let percent: Double
    let origin: String?
    let reset: Double
    let at: Double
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
  var language: String? = nil
  var activeTools: [ActiveTool]? = nil
  func quota(_ platform: String) -> [Limit] {
    windows.filter { $0.platform == platform && $0.origin == "账号" }
  }
  func nextStatusDelay(at now: Date) -> TimeInterval {
    if failed || busy || checking { return 30 }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: zone) ?? .current
    let midnight = calendar.dateInterval(of: .day, for: now)?.end.timeIntervalSince(now) ?? 900
    let earliest = windows.map { $0.reset / 1000 - now.timeIntervalSince1970 }.min() ?? 900
    return max(1, min(900, midnight + 0.1, earliest + 0.1))
  }
  func money(_ n: Double?) -> String {
    guard let value = n else { return "—" }
    let unit = currency == "CNY" ? "¥" : currency == "MYR" ? "RM " : "$"
    return unit + String(format: value > 0 && value < 0.01 ? "%.4f" : "%.2f", value)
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
final class MeterBar: NSObject, ObservableObject, NSPopoverDelegate {
  var languageChanged: (() -> Void)?
  @Published var summary: MeterSummary? {
    didSet {
      guard let summary else { return }
      if AppLanguage.select(summary.language) {
        button?.setAccessibilityLabel(tr("Argus AI Usage 用量"))
        languageChanged?()
      }
      island?.receive(summary)
    }
  }
  weak var island: MeterIsland?
  var islandButton: NSStatusBarButton? { item?.button }
  @Published var islandEnabled: Bool {
    didSet {
      guard oldValue != islandEnabled else { return }
      if !test {
        UserDefaults.standard.set(islandEnabled, forKey: "islandEnabled")
        updateIslandMonitor()
      }
      island?.relocate()
    }
  }
  @Published var failed = false
  @Published var refreshing = false
  @Published var feedback = ""
  @Published var period = 0
  @Published var browsing = false
  @Published var modelFilter = ""
  @Published var mode: Int {
    didSet {
      compacted = false
      UserDefaults.standard.set(mode, forKey: "barMode")
      render()
    }
  }
  @Published var menuOnly: Bool {
    didSet { UserDefaults.standard.set(menuOnly, forKey: "menuOnly") }
  }
  private let item: NSStatusItem?
  // A smoke test must never register, hide or change a real menu bar item.
  private let isolatedButton = NSButton()
  private var button: NSButton? { test ? isolatedButton : item?.button }
  let popover = NSPopover()
  private let server: URL
  private var timer: Timer?
  private var previous: Data?
  private var polling = false
  private var pollAgain = false
  @Published private(set) var savingDisplay = false
  private let quotaChanged: () -> Void
  private let reveal: (String) -> Void
  private let net = URLSession(configuration: .ephemeral)
  private let test: Bool
  var rendered: Bool { summary?.periods.count == 3 && button?.image != nil && !failed }
  init(
    server: URL, test: Bool, quotaChanged: @escaping () -> Void, reveal: @escaping (String) -> Void
  ) {
    self.server = server
    self.islandEnabled =
      test || (UserDefaults.standard.object(forKey: "islandEnabled") as? Bool ?? true)
    self.test = test
    self.reveal = reveal
    self.quotaChanged = quotaChanged
    self.mode = UserDefaults.standard.integer(forKey: "barMode")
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
    #if ISLAND_TESTS
      if test { return }
    #endif
    if let item {
      item.autosaveName = "AIMeterMain"
      item.isVisible = true
    }
    if let button = self.button {
      let mark = NSImage(size: NSSize(width: 19, height: 18), flipped: false) { _ in
        let path = NSBezierPath()
        path.lineWidth = 3.3
        path.lineCapStyle = .round
        for (x, y) in [(2.6, 11.8), (8.0, 15.3), (13.4, 9.3)] {
          path.move(to: NSPoint(x: x, y: 3.2))
          path.line(to: NSPoint(x: x + (y - 3.2) * 0.4, y: y))
        }
        NSColor.black.setStroke()
        path.stroke()
        return true
      }
      mark.isTemplate = true
      button.image = mark
      button.imagePosition = .imageLeading
      button.target = self
      button.action = #selector(toggle)
      button.setAccessibilityLabel(tr("Argus AI Usage 用量"))
    }
    popover.behavior = .transient
    popover.animates = !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    popover.delegate = self
    #if !ARGUS_IDLE_TEST
      if test {
        browsing = ProcessInfo.processInfo.environment["AI_METER_MODEL_TEST"] == "1"
        mountPanel()
      }
    #endif
    render()
    if !test {
      DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.ensureVisible() }
      DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
        guard let self, self.menuOnly, !self.visibleOnScreen else { return }
        self.reveal("")
      }
    }
    if !test {
      NSWorkspace.shared.notificationCenter.addObserver(
        self, selector: #selector(refreshClock), name: NSWorkspace.didWakeNotification, object: nil)
      NotificationCenter.default.addObserver(
        self, selector: #selector(refreshClock), name: .NSSystemClockDidChange, object: nil)
    }
    poll()
  }
  @objc private func refreshClock() {
    poll(afterChange: true)
    if summary?.accounts.contains(where: { $0.linked }) != false {
      net.dataTask(with: request("refresh-linked")).resume()
    }
  }
  // Writes arrive through the service pipe. Keep a single backup deadline for
  // a quota reset, the next ledger day or recovery from missed notifications.
  private func scheduleStatus(_ value: MeterSummary?) {
    timer?.invalidate()
    let delay = value?.nextStatusDelay(at: Date()) ?? 30
    let t = Timer(timeInterval: delay, repeats: false) { [weak self] _ in
      DispatchQueue.main.async { self?.poll() }
    }
    t.tolerance = delay >= 900 ? 30 : min(1, delay / 10)
    RunLoop.main.add(t, forMode: .common)
    timer = t
  }
  private func mountPanel() {
    guard popover.contentViewController == nil else { return }
    let host = NSHostingController(rootView: MeterPanel(model: self))
    host.sizingOptions = [.preferredContentSize, .intrinsicContentSize]
    popover.contentViewController = host
  }
  func popoverDidClose(_ notification: Notification) {
    guard !popover.isShown, !test else { return }
    popover.contentViewController = nil
  }
  func testPanel() {
    guard test, let path = ProcessInfo.processInfo.environment["AI_METER_PANEL_TEST"],
      let view = popover.contentViewController?.view
    else { return }
    let temp = NSWindow(
      contentRect: NSRect(origin: .zero, size: view.fittingSize), styleMask: [.borderless],
      backing: .buffered, defer: false)
    temp.contentView = view
    view.layoutSubtreeIfNeeded()
    if let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
      view.cacheDisplay(in: view.bounds, to: bitmap)
      try? bitmap.representation(using: .png, properties: [:])?.write(
        to: URL(fileURLWithPath: path))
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
    if popover.isShown { popover.performClose(nil) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
      guard let self else { return }
      self.ensureVisible()
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
        guard let self else { return }
        if self.visibleOnScreen {
          self.toggle()
        } else {
          let alert = NSAlert()
          alert.messageText = tr("菜单栏暂时没有可用位置")
          alert.informativeText = tr(
            "已请求系统显示 Argus AI Usage。请在系统设置的「菜单栏」中打开 Argus AI Usage，并检查屏幕顶部是否有足够空间。")
          alert.runModal()
        }
      }
    }
  }
  private var updatingIsland = false
  private func updateIslandMonitor() {
    guard !updatingIsland else { return }
    updatingIsland = true
    let requested = islandEnabled
    var r = request("island")
    r.timeoutInterval = 6
    r.httpBody = try? JSONSerialization.data(withJSONObject: ["enabled": requested])
    net.dataTask(with: r) { [weak self] _, response, _ in
      DispatchQueue.main.async {
        guard let self else { return }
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
    if !islandEnabled { islandEnabled = true }
    if popover.isShown { popover.performClose(nil) }
    if island?.model.phase == .expanded { island?.collapse() } else { island?.expand(manual: true) }
  }
  @objc func toggle() {
    if NSApp.currentEvent?.modifierFlags.contains(.option) == true {
      showIsland()
      return
    }
    island?.collapse()
    guard let button = self.button else { return }
    if popover.isShown {
      popover.performClose(nil)
      return
    }
    browsing = false
    modelFilter = ""
    mountPanel()
    feedback = ""
    if !test { refreshClock() } else { poll() }
    if let v = popover.contentViewController?.view { popover.contentSize = v.fittingSize }
    popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
    popover.contentViewController?.view.window?.makeKey()
  }
  func openWindow(_ target: String = "") {
    island?.collapse()
    popover.performClose(nil)
    reveal(target)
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
    guard !refreshing else { return }
    refreshing = true
    feedback = ""
    net.dataTask(with: request("sync")) { [weak self] data, response, _ in
      let stats = data.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }
      let count = stats?["added"] as? Int
      let claude = stats?["claudeAdded"] as? Int
      let bad = (stats?["issues"] as? Int ?? 0) > 0
      let missing = stats?["claudeMissing"] as? Bool == true
      DispatchQueue.main.async {
        guard let self else { return }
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
    guard !savingDisplay, display != summary?.quotaDisplay else { return }
    savingDisplay = true
    var req = request("quota-display")
    req.timeoutInterval = 8
    req.httpBody = try? JSONSerialization.data(withJSONObject: ["display": display.rawValue])
    net.dataTask(with: req) { [weak self] _, response, _ in
      let saved = (response as? HTTPURLResponse)?.statusCode == 200
      DispatchQueue.main.async {
        guard let self else { return }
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
  func poll(afterChange: Bool = false) {
    if polling {
      pollAgain = pollAgain || afterChange
      return
    }
    polling = true
    net.dataTask(with: request("status")) { [weak self] data, _, _ in
      let value = data.flatMap { try? JSONDecoder().decode(MeterSummary.self, from: $0) }
      DispatchQueue.main.async {
        guard let self else { return }
        self.polling = false
        if self.pollAgain {
          self.pollAgain = false
          self.poll()
          return
        }
        self.scheduleStatus(value)
        if data == self.previous, value != nil, !self.failed { return }
        self.previous = data
        let failed = value == nil || value?.failed == true
        if self.failed != failed { self.failed = failed }
        if let value { self.summary = value }
        self.render()
      }
    }.resume()
  }
  func render() {
    guard let b = self.button else { return }
    var label = ""
    var toolTip = ""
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
      if alert && mode < 3 { label += " •" }
      toolTip =
        tr("Argus AI Usage · 今日 API 等效 ") + s.money(day.amount) + " · "
        + (day.rows > 0 ? MeterSummary.compact(day.tokens) : "—") + " Token"
        + (alert ? tr(" · 额度提醒") : "")
      for w in s.windows.filter({ $0.origin == "账号" }).prefix(4) {
        toolTip +=
          "\n" + w.platform + " · " + w.label + " "
          + s.quotaDisplay.label(w.percent) + " · "
          + tr("{0} 重置", s.clock(w.reset, date: true))
      }
    }
    if failed {
      label = "!"
      toolTip = tr("Argus AI Usage · 同步异常")
    }
    if b.toolTip != toolTip { b.toolTip = toolTip }
    let title = compacted || label.isEmpty ? "" : " " + label
    guard b.attributedTitle.string != title else { return }
    b.attributedTitle = NSAttributedString(
      string: title,
      attributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium)])
  }
}

private enum MeterStyle {
  static let fill = Color(red: 0, green: 113 / 255, blue: 227 / 255)
  static let signal = Color(red: 41 / 255, green: 151 / 255, blue: 1)
  static let surface = Color(nsColor: .controlBackgroundColor)
  static let rule = Color(nsColor: .separatorColor)
}

private struct MenuLimit: View {
  let summary: MeterSummary
  let w: MeterSummary.Limit
  let tint: Color
  let relative: Bool
  let now: Date
  var body: some View {
    let due = w.reset <= now.timeIntervalSince1970 * 1000
    let ink = w.percent >= summary.threshold ? Color.orange : tint
    VStack(spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Text(w.label).font(.callout).lineLimit(1)
        Text(due ? tr("待核实") : summary.quotaDisplay.label(w.percent)).font(
          .callout.weight(.semibold)
        )
        .foregroundStyle(w.percent >= summary.threshold ? ink : .primary)
        Spacer(minLength: 2)
        Text(
          due
            ? tr("已到重置时间")
            : relative
              ? tr("{0}后重置", w.until(now)) : tr("{0} 重置", summary.clock(w.reset, date: true))
        )
        .font(.caption).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.85)
      }
      GeometryReader { box in
        ZStack(alignment: .leading) {
          Capsule().fill(Color.secondary.opacity(0.14))
          Capsule().fill(ink).frame(
            width: due ? 0 : box.size.width * summary.quotaDisplay.amount(w.percent) / 100)
        }
      }.frame(height: 5)
    }.monospacedDigit().help(
      summary.quotaDisplay.label(w.percent) + " · "
        + tr("{0} 重置", summary.clock(w.reset, date: true))
    )
  }
}

private struct ProviderBlock: View {
  let summary: MeterSummary
  let account: MeterSummary.Account
  let period: MeterSummary.Period
  let relative: Bool
  let details: () -> Void
  let open: () -> Void
  var body: some View {
    let claude = account.platform == "Claude Code"
    let rows = summary.quota(account.platform)
    let group = period.groups.first { $0.platform == account.platform }
    let color = MeterStyle.signal
    VStack(alignment: .leading, spacing: 11) {
      Button(action: open) {
        HStack(spacing: 7) {
          if let icon = NSImage(named: claude ? "claude" : "codex") {
            Image(nsImage: icon).resizable().frame(width: 21, height: 21)
          }
          Text(account.platform).font(.system(size: 13, weight: .semibold))
          if let plan = rows.first?.plan {
            Text(plan.lowercased() == "prolite" ? "Pro Lite" : plan.capitalized).font(
              .system(size: 10, weight: .medium)
            ).foregroundStyle(
              .secondary
            )
            .padding(.horizontal, 5).padding(.vertical, 2).background(
              .quaternary, in: Capsule())
          }
          Spacer(minLength: 2)
          if let last = account.checked, !rows.isEmpty {
            Text(tr("{0} 核实", summary.clock(last))).font(.caption).foregroundStyle(.secondary)
              .monospacedDigit()
          } else {
            Text(account.linked ? tr("检查连接") : tr("登录与连接")).font(.caption).foregroundStyle(.blue)
          }
          Image(systemName: "chevron.right").font(.caption2.weight(.medium)).foregroundStyle(
            .secondary)
        }.contentShape(Rectangle())
      }.buttonStyle(.plain).help(claude ? tr("Claude Code 登录与同步") : tr("管理 Codex 账号"))
      if rows.isEmpty {
        if account.linked {
          Text(
            account.verified ? tr("已到重置时间，等待核实") : (account.message.map { tr($0) } ?? tr("暂时无法核实"))
          ).font(.caption)
            .foregroundStyle(.secondary).lineLimit(2)
        }
      } else {
        TimelineView(.periodic(from: .now, by: 15)) { date in
          VStack(spacing: 10) {
            ForEach(Array(rows.prefix(2).enumerated()), id: \.offset) { _, w in
              MenuLimit(summary: summary, w: w, tint: color, relative: relative, now: date.date)
            }
          }
        }
      }
      if let group {
        let usage = tr(
          "{0} · {1} 次 · {2} Token", tr(period.name), group.rows, MeterSummary.compact(group.tokens)
        )
        Button(action: details) {
          HStack(spacing: 5) {
            Text(verbatim: usage)
            Spacer(minLength: 2)
            Text(tr("等效 ") + summary.money(group.amount))
            Image(systemName: "chevron.right").font(.caption2)
          }.lineLimit(1).minimumScaleFactor(0.87).font(.caption).foregroundStyle(.secondary)
            .monospacedDigit().contentShape(Rectangle())
        }.buttonStyle(.plain).help(tr("查看{0}的模型明细", account.platform))
      }
    }.padding(13).background(
      MeterStyle.surface, in: RoundedRectangle(cornerRadius: 8)
    )
    .overlay(
      RoundedRectangle(cornerRadius: 8).stroke(MeterStyle.rule, lineWidth: 0.7))
  }
}

private struct ModelBreakdown: View {
  let summary: MeterSummary
  let period: MeterSummary.Period
  @Binding var platform: String
  let back: () -> Void
  var body: some View {
    let rows = period.models.filter { platform.isEmpty || $0.platform == platform }
    let total = rows.reduce(0) { $0 + $1.tokens }
    let count = rows.reduce(0) { $0 + $1.rows }
    let priced = rows.reduce(0) { $0 + $1.priced }
    let amount = rows.reduce(0.0) { $0 + ($1.amount ?? 0) }
    VStack(alignment: .leading, spacing: 11) {
      HStack {
        Button(action: back) { Label(tr("概览"), systemImage: "chevron.left") }.buttonStyle(
          .borderless)
        Spacer()
        Text(tr("模型明细")).font(.headline)
        Spacer()
        Text(tr("{0} 次", count)).font(.caption).foregroundStyle(.secondary)
      }
      HStack(alignment: .firstTextBaseline) {
        Text(MeterSummary.compact(total) + " Token").fontWeight(.medium)
        Spacer()
        Text(tr("API 等效 ") + summary.money(priced > 0 ? amount : nil)).fontWeight(.semibold)
      }.monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
      if rows.isEmpty {
        Text(tr("这段时间没有用量记录")).foregroundStyle(.secondary).frame(
          maxWidth: .infinity, minHeight: 115)
      } else {
        ScrollView {
          LazyVStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, item in
              let name = item.model?.isEmpty == false ? item.model! : tr("未标明模型")
              VStack(alignment: .leading, spacing: 4) {
                HStack {
                  Text(name).font(.callout.weight(.semibold)).truncationMode(.middle).help(name)
                  Spacer(minLength: 3)
                  Text(summary.money(item.amount)).font(.callout.weight(.medium)).fixedSize()
                }
                HStack {
                  Text(item.platform).truncationMode(.tail)
                  Spacer(minLength: 2)
                  Text(
                    tr("{0} 次", item.rows) + " · " + MeterSummary.compact(item.tokens) + " Token"
                  )
                  .fixedSize()
                }.font(.caption).foregroundStyle(.secondary)
                GeometryReader { bounds in
                  Capsule().fill(Color.secondary.opacity(0.12)).overlay(alignment: .leading) {
                    Capsule().fill(MeterStyle.signal)
                      .frame(width: total > 0 ? bounds.size.width * item.tokens / total : 0)
                  }
                }.frame(height: 3)
              }.monospacedDigit().lineLimit(1).frame(height: 58)
            }
          }.padding(.horizontal, 11)
        }.frame(height: CGFloat(min(rows.count, 5) * 58))
          .background(
            MeterStyle.surface,
            in: RoundedRectangle(cornerRadius: 8))
      }
      if count > priced {
        Text(tr("{0} 条记录缺少价格，未计入费用", count - priced)).font(.caption).foregroundStyle(.secondary)
      }
    }
  }
}

struct MeterPanel: View {
  @ObservedObject var model: MeterBar
  @AppStorage("relativeReset") var relative = true
  let labels = [
    tr("今日等效费用"), tr("今日 Token"), tr("本月等效费用"), tr("仅图标"), tr("Claude 5 小时额度"), tr("Claude 每周额度"),
    tr("Codex 首个窗口额度"),
  ]
  var body: some View {
    VStack(alignment: .leading, spacing: 13) {
      HStack(spacing: 9) {
        Image(systemName: "chart.bar.fill").foregroundStyle(MeterStyle.signal)
        Text("Argus AI Usage").font(.system(size: 16, weight: .semibold)).tracking(-0.4)
        Spacer()
        let updating = model.refreshing || model.summary?.checking == true
        if updating { ProgressView().controlSize(.small) }
        if model.failed { Text(tr("同步异常")).font(.caption).foregroundStyle(.orange) }
        Button {
          model.sync()
        } label: {
          Image(systemName: "arrow.clockwise")
        }
        .buttonStyle(.borderless).help(tr("立即同步用量和账号")).accessibilityLabel(tr("立即同步用量和账号"))
        .disabled(
          updating)
        Button {
          model.showIsland()
        } label: {
          Image(systemName: "capsule.tophalf.filled")
        }.buttonStyle(.borderless).help(tr("打开灵动岛 · ⌥ 点按菜单栏图标"))
          .accessibilityLabel(tr("打开灵动岛"))
        Menu {
          Toggle(tr("启用灵动岛"), isOn: $model.islandEnabled)
          Button(tr("展开灵动岛")) { model.showIsland() }
          Divider()
          Picker(tr("菜单栏显示"), selection: $model.mode) {
            ForEach(0..<labels.count, id: \.self) { i in Text(labels[i]).tag(i) }
          }
          Toggle(tr("显示重置倒计时"), isOn: $relative)
          Toggle(tr("启动时仅显示菜单栏"), isOn: $model.menuOnly)
        } label: {
          Image(systemName: "slider.horizontal.3")
        }
        .menuStyle(.borderlessButton).fixedSize().help(tr("菜单栏偏好")).accessibilityLabel(tr("菜单栏偏好"))
      }
      if let s = model.summary, s.periods.count == 3 {
        HStack(spacing: 10) {
          Picker(tr("时间"), selection: $model.period) {
            ForEach(0..<3, id: \.self) { i in Text(tr(s.periods[i].name)).tag(i) }
          }.labelsHidden().pickerStyle(.segmented)
          Spacer(minLength: 0)
          if model.browsing {
            let names = Set(s.periods.flatMap { $0.groups.map(\.platform) }).sorted()
            Picker(tr("平台"), selection: $model.modelFilter) {
              Text(tr("全部平台")).tag("")
              ForEach(names, id: \.self) { name in Text(name).tag(name) }
            }.labelsHidden().frame(width: 123)
          } else {
            Picker(
              tr("额度显示"),
              selection: Binding(
                get: { model.summary?.quotaDisplay ?? .used }, set: { model.setQuotaDisplay($0) })
            ) {
              ForEach(QuotaDisplay.allCases, id: \.self) { choice in Text(choice.title).tag(choice)
              }
            }.labelsHidden().pickerStyle(.segmented).disabled(model.savingDisplay)
              .accessibilityLabel(tr("额度显示")).help(tr("切换全部账号的已用或剩余额度"))
          }
        }
        let p = s.periods[model.period]
        if model.browsing {
          ModelBreakdown(summary: s, period: p, platform: $model.modelFilter) {
            model.browsing = false
          }
        } else {
          HStack(alignment: .bottom, spacing: 6) {
            VStack(alignment: .leading, spacing: 4) {
              Text(tr("API 等效费用 · ") + s.currency).font(.caption).foregroundStyle(.secondary)
              Text(s.money(p.amount)).font(.system(size: 27, weight: .semibold))
                .minimumScaleFactor(0.6)
            }
            Spacer(minLength: 2)
            VStack(alignment: .trailing, spacing: 5) {
              Text(
                (s.deviceCount ?? 1) > 1 ? tr("{0} 台合计 Token", s.deviceCount ?? 1) : tr("已记录 Token")
              ).font(.caption).foregroundStyle(.secondary)
              Text(p.rows > 0 ? MeterSummary.compact(p.tokens) : "—").font(
                .system(size: 25, weight: .semibold)
              )
              .minimumScaleFactor(0.72)
              .help(
                p.rows > 0
                  ? p.tokens.formatted(.number.precision(.fractionLength(0))) + " Token"
                  : tr("暂无记录"))
            }
          }.lineLimit(1).monospacedDigit().padding(.horizontal, 3)
          VStack(spacing: 9) {
            ForEach(s.accounts, id: \.platform) { a in
              ProviderBlock(
                summary: s, account: a, period: p, relative: relative,
                details: {
                  model.modelFilter = a.platform
                  model.browsing = true
                }
              ) {
                model.openWindow(a.platform == "Claude Code" ? "claude" : "accounts")
              }
            }
          }
          let others = p.groups.filter { group in
            !s.accounts.contains { $0.platform == group.platform }
          }
          if !others.isEmpty {
            HStack {
              Text(others.count == 1 ? others[0].platform : tr("其他 {0} 个平台", others.count))
                .lineLimit(1)
              Spacer()
              Text(MeterSummary.compact(others.reduce(0) { $0 + $1.tokens }) + " Token")
              Text(
                s.money(
                  others.allSatisfy { $0.amount == nil }
                    ? nil : others.reduce(0) { $0 + ($1.amount ?? 0) }))
            }.font(.caption).foregroundStyle(.secondary).monospacedDigit()
          }
          if let w = s.windows.first(where: { $0.origin != "账号" }) {
            let quota = s.quotaDisplay.label(w.percent)
            let origin = w.origin.map { tr($0) } ?? tr("快照")
            Text(verbatim: "\(w.platform) · \(w.label) \(quota) · \(origin)")
              .font(.caption).foregroundStyle(.secondary).lineLimit(1)
          }
          if p.priced < p.rows {
            Text(tr("其中 {0} 条记录缺少价格", p.rows - p.priced)).font(.caption).foregroundStyle(
              .secondary)
          }
        }
        if !model.feedback.isEmpty {
          Text(model.feedback).font(.caption).foregroundStyle(.secondary)
        }
      } else {
        Text(tr("正在读取用量…")).foregroundStyle(.secondary)
      }
      Divider()
      HStack(spacing: 13) {
        Button {
          model.openWindow()
        } label: {
          Text(tr("打开主窗口")).font(.callout.weight(.medium)).foregroundStyle(.white)
            .padding(.horizontal, 14).padding(.vertical, 7).background(
              MeterStyle.fill, in: Capsule())
        }.buttonStyle(.plain)
        if !model.browsing, let s = model.summary, s.periods.indices.contains(model.period) {
          Button {
            model.modelFilter = ""
            model.browsing = true
          } label: {
            HStack(spacing: 4) {
              Text(tr("模型明细 · ") + tr("{0} 次", s.periods[model.period].rows))
              Image(systemName: "chevron.right").font(.caption2)
            }
          }.buttonStyle(.borderless)
        }
        Spacer()
        Button {
          NSApp.terminate(nil)
        } label: {
          Image(systemName: "power")
        }.buttonStyle(.borderless).help(tr("退出 Argus AI Usage")).accessibilityLabel(
          tr("退出 Argus AI Usage"))
      }
    }.padding(18).frame(width: 382).fixedSize(horizontal: true, vertical: true)
      .background(Color(nsColor: .windowBackgroundColor))
  }
}
