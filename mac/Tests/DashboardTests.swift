import AppKit

@MainActor private final class ReminderQueue: ReminderCenter {
  private(set) var pending: [ReminderPlan.Item] = []
  private(set) var sent: [ReminderPlan.Item] = []
  func permission() async -> DashboardReminders.Permission { .allowed }
  func ask() async -> Bool { true }
  func replace(_ items: [ReminderPlan.Item]) async { pending = items }
  func deliver(_ item: ReminderPlan.Item) async { sent.append(item) }
  func advance(to time: Date) {
    func due(_ item: ReminderPlan.Item) -> Bool { (item.at ?? time) <= time }
    sent += pending.filter(due)
    pending.removeAll(where: due)
  }
}

// Synthetic data only. No notification center, running service, profile or network.
@main @MainActor struct DashboardTests {
  static func main() async {
    testDestinations()
    testShare()
    testCaptureAlignment()
    testUpdates()
    let model = DashboardModel()
    var destinations: [String] = []
    model.deliver = { if $0 == "goto" { destinations.append($1) } }
    model.update(#"{"route":"0"}"#)
    model.sidebarVisible = false
    model.search()
    precondition(model.sidebarVisible && model.searching == 1 && destinations.isEmpty)
    precondition(model.shared.accent == .amber)
    for (key, palette) in DashboardAccent.presets {
      model.update(#"{"route":"0","accentColor":"\#(key)"}"#)
      precondition(model.shared.accent == palette && destinations.isEmpty)
    }
    model.update(#"{"route":"0","accentColor":"unknown"}"#)
    precondition(model.shared.accent == .amber)
    model.open(.overview)
    // The page does not repeat an identical snapshot when reselected.
    model.update(#"{"route":"reset","back":true}"#)
    guard model.page == .reset else {
      print("FAILED: reselecting Overview blocked the next in-page navigation")
      exit(1)
    }
    model.detach()
    model.open(.billing, tab: "budgets")
    destinations.removeAll()
    model.deliver = { if $0 == "goto" { destinations.append($1) } }
    model.update(#"{"route":"0","modal":true}"#)
    guard destinations.isEmpty else {
      print("FAILED: attempted to navigate underneath the welcome dialog")
      exit(1)
    }
    model.update(#"{"route":"0","modal":false}"#)
    precondition(destinations == ["budgets"])
    model.update(#"{"route":"budgets"}"#)
    precondition(model.place.route == "budgets")
    precondition(DashboardPage.resolve("monitoring")?.page == .general)
    precondition(DashboardSearch.find("扫描间隔", terms: [:]).first?.place.page == .general)
    precondition(DashboardSearch.find("界面强调色", terms: [:]).first?.place.page == .general)
    precondition(DashboardPage.resolve("one-reset")?.page == .reset)
    precondition(DashboardPage.resolve("gateway")?.page == .sources)
    precondition(DashboardPage.expectedRoutes.count == 19)
    print("Dashboard navigation, pending destination and search OK")
    try! testAccountLogin()
    await testReminderQueue()
    testPlan()
  }

  static func testCaptureAlignment() {
    // Replay the 16-pixel shift seen with parallel 1024 x 740 previews.
    // No gear is needed: a dark or missing icon must still reach the contrast test.
    let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 400, pixelsHigh: 400,
      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    for (x, y) in [(92, 80), (76, 80), (108, 80), (92, 64), (92, 96)] {
      NSGraphicsContext.saveGraphicsState()
      NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: image)
      NSColor.white.setFill()
      NSRect(x: 0, y: 0, width: 400, height: 400).fill()
      NSColor.black.setFill()
      NSRect(x: x, y: 0, width: 400 - x, height: 400 - y).fill()
      NSGraphicsContext.restoreGraphicsState()
      precondition(PreviewAlignment.matches(image, left: 92, top: 80) == (x == 92 && y == 80))
    }
    print("Verified preview alignment independent of control contrast")
  }

  static func testReminderQueue() async {
    let start = Date(timeIntervalSince1970: 1_800_000_000)
    let at = start.timeIntervalSince1970 * 1000
    let limit = MeterSummary.Limit(
      name: "Codex", plan: nil, platform: "Codex", minutes: 300, percent: 72,
      origin: "账号", reset: at + 3_600_000, at: at)
    func snapshot(_ windows: [MeterSummary.Limit], linked: Bool = true) -> MeterSummary {
      MeterSummary(
        quotaDisplay: .remaining, deviceCount: 1, busy: false, failed: false, currency: "USD",
        zone: "UTC", at: at, lastClaude: nil, claudeEnabled: false, threshold: 85,
        periods: [], windows: windows, checking: false,
        accounts: [.init(platform: limit.platform, linked: linked, checked: at, verified: linked, message: nil)])
    }
    for scenario in ["control", "refresh", "off", "mute", "disconnect"] {
      let queue = ReminderQueue()
      let reminders = DashboardReminders(defaults: nil, center: queue)
      let current = snapshot([limit])
      _ = await reminders.change(current, now: start) { $0.reset = true }
      let before = start.addingTimeInterval(3599)
      await reminders.update(current, now: before)
      queue.advance(to: before)
      precondition(queue.sent.isEmpty && queue.pending.count == 1)
      switch scenario {
      case "off": _ = await reminders.change(current, now: before) { $0.reset = false }
      case "mute": _ = await reminders.change(current, now: before) { $0.muted.insert(limit.reminderKey) }
      case "disconnect": await reminders.update(snapshot([], linked: false), now: before)
      default: break
      }
      if scenario == "refresh" {
        for second in [3601, 3602, 3603] {
          let time = start.addingTimeInterval(Double(second))
          queue.advance(to: time)
          await reminders.update(snapshot([]), now: time)
        }
      }
      queue.advance(to: start.addingTimeInterval(3606))
      let expected = ["control", "refresh"].contains(scenario) ? 1 : 0
      guard queue.sent.count == expected, queue.pending.isEmpty else {
        print("FAILED reminder queue", scenario, "expected", expected, "sent", queue.sent.count)
        exit(1)
      }
    }
    let queue = ReminderQueue()
    let reminders = DashboardReminders(defaults: nil, center: queue)
    func account(_ percent: Double, _ id: String?) -> MeterSummary {
      snapshot([.init(
        name: limit.name, plan: nil, platform: limit.platform, minutes: limit.minutes,
        percent: percent, origin: "账号", reset: limit.reset, at: at, account: id)])
    }
    let second = "123456abcdef"
    _ = await reminders.change(account(5, second), now: start) { $0.threshold = true }
    for value in [account(87, nil), account(87, nil), account(6, second)] {
      await reminders.update(value, now: start)
    }
    guard queue.sent.isEmpty else {
      print("FAILED default account switch triggered a threshold notification")
      exit(1)
    }
    await reminders.update(account(91, second), now: start)
    await reminders.update(account(93, second), now: start)
    precondition(queue.sent.count == 1)
    let first = ReminderQueue()
    let fresh = DashboardReminders(defaults: nil, center: first)
    _ = await fresh.change(snapshot([], linked: false), now: start) { $0.threshold = true }
    await fresh.update(account(93, nil), now: start)
    precondition(first.sent.count == 1)
    print("Verified one delivery across expiry refreshes and cancellation on disable, mute or disconnect")
  }

  static func testDestinations() {
    let pages: [DashboardPage] = [.overview, .reset, .live, .billing, .accounts, .sources, .general]
    guard DashboardPage.allCases == pages, DashboardPage.shortcuts == Array(pages.prefix(6)) else {
      print("FAILED: expected seven sidebar destinations with six numbered shortcuts")
      exit(1)
    }
    precondition(pages.map(\.title) == ["总览", "One Reset", "实时会话", "花费", "账号", "数据", "设置"])
    precondition(DashboardPage.overview.tabs.isEmpty)
    precondition(DashboardPage.billing.tabs.map(\.label) == ["账单", "项目预算", "API 对账", "价格"])
    precondition(DashboardPage.sources.tabs.map(\.label) == ["来源", "同步", "备份"])
    precondition(DashboardPage.general.tabs.map(\.label) == ["通用", "灵动岛", "隐私"])
    let routes: [(DashboardPage, [String])] = [
      (.overview, ["0", "1", "2", "3", "6"]), (.reset, ["reset"]), (.live, ["5"]),
      (.billing, ["4", "budgets", "api", "prices", "rates"]), (.accounts, ["accounts"]),
      (.sources, ["sources", "sync", "backup"]), (.general, ["general", "island", "privacy"]),
    ]
    let expected = routes.flatMap { $0.1 }
    precondition(DashboardPage.expectedRoutes == Set(expected))
    for (page, keys) in routes {
      for key in keys {
        let place = DashboardPage.resolve(key)
        precondition(place?.page == page && place?.route == key, "Broken dashboard route: \(key)")
      }
    }
    for (alias, key) in [
      "models": "2", "usage": "2", "billing": "4", "overview": "0", "live": "5",
      "island-settings": "island", "settings": "general", "monitoring": "general",
      "one-reset": "reset", "gateway": "sources", "claude": "accounts",
    ] {
      precondition(DashboardPage.resolve(alias)?.route == key, "Lost alias: \(alias)")
    }
    precondition(DashboardPage.resolve("no-such-page") == nil)
    let rates = DashboardSearch.find("汇率", terms: ["prices": ["汇率"]]).first
    precondition(rates?.place.route == "rates" && rates?.title == "汇率" && rates?.detail == "花费")
    let share = DashboardSearch.find("生成分享卡", terms: ["0": ["生成分享卡"]]).first
    guard share?.title == "生成分享卡", share?.detail == "总览", share?.place.route == "0" else {
      print("FAILED: an alias match should show its name and the owning sidebar entry")
      exit(1)
    }
    precondition(rates?.place.toolbarTab == "prices" && rates?.place.dated == false)
    precondition(DashboardPage.resolve("prices")?.dated == false)
    precondition(DashboardPage.resolve("budgets")?.dated == true)
    for (query, key) in [
      "模型价格": "prices", "用量分析": "2", "项目预算": "budgets", "账单与预算": "4",
      "设备同步": "sync", "导入与备份": "backup", "API 网关": "sources",
      "灵动岛与菜单栏": "island", "隐私": "privacy", "界面强调色": "general",
    ] {
      let results = DashboardSearch.find(query, terms: [:])
      precondition(results.first?.place.route == key, "Could not search for \(query)")
    }
    let model = DashboardModel()
    var events: [String] = []
    model.deliver = { key, target in events.append(key + target) }
    model.update(#"{"route":"0"}"#)
    for provider in ["Claude Code", "Codex", "Gemini CLI", "Gemini · Antigravity", "Qwen Code",
                     "Kimi Code", "ZCode", "OpenCode"] {
      model.focusSession(provider)
      precondition(events == ["focusSession" + provider] && model.page == .live)
      model.update(#"{"route":"5"}"#)
      events.removeAll()
    }
    model.update(#"{"route":"0"}"#)
    model.openSearchResult(share!)
    guard events == ["focusActivity"] else {
      print("FAILED: searching for the share card on Overview should reveal it")
      exit(1)
    }
    events.removeAll()
    model.open(rates!.place)
    model.update(#"{"route":"rates","back":true}"#)
    model.back()
    model.update(#"{"route":"0","forward":true}"#)
    precondition(model.page == .overview)
    model.forward()
    model.update(#"{"route":"rates","back":true}"#)
    precondition(model.place == rates?.place && events == ["gotorates", "back", "forward"])
    events.removeAll()
    model.openSearchResult(share!)
    precondition(events == ["goto0"])
    model.update(#"{"route":"0","back":true}"#)
    precondition(events == ["goto0", "focusActivity"])
    for (language, spending, data) in [
      ("en", "Spending", "Data"), ("ja", "支出", "データ"), ("ko", "지출", "데이터"),
    ] {
      _ = AppLanguage.select(language)
      precondition(DashboardPage.billing.title == spending && DashboardPage.sources.title == data)
      precondition(DashboardSearch.find(tr("账单与预算"), terms: [:]).first?.place.route == "4")
      let result = DashboardSearch.find(tr("汇率"), terms: [:]).first
      precondition(result?.place.route == "rates" && result?.detail == spending)
      precondition(DashboardSearch.find(tr("灵动岛"), terms: [:]).first?.place.route == "island")
    }
    _ = AppLanguage.select("zh-Hans")
    // An already selected grouping may have scrolled out of sight when
    // reopened from the island or sidebar. It must not add a history entry.
    for key in ["1", "2", "3", "6"] {
      let detail = DashboardPage.resolve(key)!
      model.open(detail)
      model.update(#"{"route":"\#(key)","back":true}"#)
      events.removeAll()
      model.open(detail)
      guard events == ["focusDetails" + key] else {
        print("FAILED: repeating a detail route should reveal its table without navigation")
        exit(1)
      }
      model.update(#"{"route":"reset","back":true}"#)
      precondition(model.page == .reset)
      model.open(.overview)
      precondition(model.place.route == "0")
      model.update(#"{"route":"0","back":true}"#)
    }
    print("Sidebar shortcuts, nineteen routes, search, redirects and history OK")
  }

  static func testShare() {
    func fixture(_ width: Int, _ height: Int, _ type: NSBitmapImageRep.FileType) -> Data {
      let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height,
        bitsPerSample: 8, samplesPerPixel: 3, hasAlpha: false, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
      return bitmap.representation(using: type, properties: [:])!
    }
    precondition(DashboardShareImage.png("not a png") == nil)
    precondition(DashboardShareImage.png(fixture(12, 12, .png).base64EncodedString()) == nil)
    precondition(DashboardShareImage.png(fixture(2400, 1350, .jpeg).base64EncodedString()) == nil)
    let png = fixture(2400, 1350, .png)
    precondition(DashboardShareImage.png(png.base64EncodedString()) == png)
    precondition(DashboardShareImage.png(png.prefix(32).base64EncodedString()) == nil)
    let board = NSPasteboard.withUniqueName()
    defer { board.releaseGlobally() }
    precondition(DashboardShareImage.copy(png, to: board))
    precondition(board.data(forType: .png) == png)
    precondition(board.string(forType: .string) == nil)
    print("Verified share image bounds and isolated PNG pasteboard round trip")
  }

  static func testUpdates() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
    let start = calendar.date(from: DateComponents(year: 2026, month: 3, day: 7, hour: 8, minute: 58))!
    var clock = DashboardSchedule()
    precondition(clock.advance(at: start, opening: true, calendar: calendar))
    precondition(clock.next == start.addingTimeInterval(120))
    precondition(!clock.advance(at: start.addingTimeInterval(60), opening: false, calendar: calendar))
    precondition(clock.advance(at: start.addingTimeInterval(120), opening: false, calendar: calendar))
    // The next 09:00 crosses spring DST and is only 23 hours later.
    precondition(clock.next == start.addingTimeInterval(120 + 23 * 3600))
    precondition(!clock.advance(at: start.addingTimeInterval(125), opening: false, calendar: calendar))
    precondition(clock.advance(at: start.addingTimeInterval(200), opening: true, calendar: calendar))
    let wake = start.addingTimeInterval(72 * 3600)
    precondition(clock.advance(at: wake, opening: false, calendar: calendar))
    precondition(!clock.advance(at: wake, opening: false, calendar: calendar))
    print("09:00, reopen, sleep catchup and DST OK")
    let info = try! PropertyListSerialization.propertyList(
      from: Data(contentsOf: URL(fileURLWithPath: "mac/Info.plist")), format: nil
    ) as! [String: Any]
    precondition(info["SUScheduledCheckInterval"] as? Int == 24 * 60 * 60)
    precondition(info["SUEnableAutomaticChecks"] as? Bool == true)
    precondition(info["SUAllowsAutomaticUpdates"] as? Bool == false)
    precondition(info["SURequireSignedFeed"] as? Bool == true)
    let model = DashboardModel()
    let first = DashboardModel.UpdateOffer(version: "2.0.0", build: "101")
    let second = DashboardModel.UpdateOffer(version: "2.0.1", build: "102")
    var choices: [Bool] = []
    model.updateChoice = { [weak model] _, accepted in
      choices.append(accepted)
      model?.updateOffer = nil
    }
    model.updateOffer = first
    precondition(model.visibleOffer == nil)
    model.update(#"{"route":"0","modal":true}"#)
    precondition(model.visibleOffer == nil)
    model.update(#"{"route":"0"}"#)
    precondition(model.visibleOffer == first)
    model.say("Testing")
    precondition(model.visibleOffer == nil)
    model.dismissToast()
    model.chooseUpdate(first, install: false)
    precondition(model.visibleOffer == nil && choices == [false])
    model.updateOffer = second
    model.chooseUpdate(first, install: true)
    model.detach()
    precondition(model.visibleOffer == nil)
    model.update(#"{"loading":true}"#)
    model.update(#"{"route":"0"}"#)
    precondition(model.visibleOffer == second)
    model.chooseUpdate(second, install: true)
    model.chooseUpdate(second, install: true)
    precondition(choices == [false, true])
    print("Daily update reminder, dismissal, modal priority, reopen and stale buttons OK")
  }

  static func testAccountLogin() throws {
    let file = FileManager.default
    let home = file.temporaryDirectory.appendingPathComponent("Synthetic ' " + UUID().uuidString)
      .resolvingSymlinksInPath()
    let id = "abcdef123456"
    let folder = home.appendingPathComponent("Library/Application Support/Argus AI Usage/profiles/codex/" + id)
    try file.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    defer { try? file.removeItem(at: home) }
    func profile(_ id: String) -> DashboardAccountLogin? {
      DashboardAccountLogin(["provider": "codex", "slotId": id], home: home)
    }
    precondition(profile("default")?.directory == nil && profile("default") != nil)
    precondition(profile("../" + id) == nil && profile(id.uppercased()) == nil && profile("") == nil)
    precondition(DashboardAccountLogin(["provider": "codex", "path": "/tmp"], home: home) == nil)
    let target = profile(id)!
    precondition(target.directory?.path == folder.path)
    let script = home.appendingPathComponent("Test ' command")
    try Data("#!/bin/sh\n[ \"$ARGUS_PROFILE_DIR\" = \"$EXPECTED\" ]\n".utf8).write(to: script)
    try file.setAttributes([.posixPermissions: 0o700], ofItemAtPath: script.path)
    let process = Process()
    process.executableURL = try target.launcher(for: script)
    process.environment = ["EXPECTED": folder.path, "HOME": home.path]
    try process.run()
    process.waitUntilExit()
    precondition(process.terminationStatus == 0 && !file.fileExists(atPath: process.executableURL!.path))
    try file.setAttributes([.posixPermissions: 0o755], ofItemAtPath: folder.path)
    precondition(profile(id) == nil)
    try file.removeItem(at: folder)
    try file.createSymbolicLink(at: folder, withDestinationURL: home)
    precondition(profile(id) == nil)
    print("Controlled sign-in, quoting, cleanup, invalid and linked folders OK")
  }

  static func testPlan() {
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    let at = now.timeIntervalSince1970 * 1000
    let limit = MeterSummary.Limit(
      name: "Codex", plan: nil, platform: "Codex", minutes: 300, percent: 87,
      origin: "账号", reset: at + 3600000, at: at)
    var other = limit
    other.account = "abcdef123456"
    precondition(other.reminderKey == "Codex|abcdef123456|Codex|300")
    precondition(ReminderSettings.validWindowKey(other.reminderKey))
    precondition(ReminderSettings.validWindowKey(limit.reminderKey))
    for bad in ["Codex|ABCDEF123456|Codex|300", "Codex|foo|Codex|300",
      "Codex|abcdef123456|Codex|300|extra", "Codex|C\nodex|300"] {
      precondition(!ReminderSettings.validWindowKey(bad))
    }
    other.account = "default"
    precondition(other.reminderKey == limit.reminderKey)
    let meter = MeterSummary(
      quotaDisplay: .remaining, deviceCount: 1, busy: false, failed: false, currency: "USD",
      zone: "Asia/Kuala_Lumpur", at: at, lastClaude: nil, claudeEnabled: false, threshold: 85,
      periods: [], windows: [limit, limit], checking: false,
      accounts: [.init(platform: "Codex", linked: true, checked: at, verified: true, message: nil)], activeTools: [])
    var settings = ReminderSettings(reset: true, early: 10, threshold: true)
    let plan = ReminderPlan.make(meter, settings: settings, delivered: [], at: now)
    precondition(plan.scheduled.compactMap { $0.at?.timeIntervalSince(now) }.sorted() == [3000, 3600])
    precondition(plan.immediate.count == 1)
    let baseline = ReminderPlan.baseline(meter, at: now)
    precondition(ReminderPlan.make(meter, settings: settings, delivered: baseline, at: now).immediate.isEmpty)
    settings.muted.insert(limit.reminderKey)
    precondition(ReminderPlan.make(meter, settings: settings, delivered: [], at: now) == ReminderPlan())
    settings.muted.removeAll()
    let expired = now.addingTimeInterval(3601)
    precondition(ReminderPlan.make(meter, settings: settings, delivered: [], at: expired) == ReminderPlan())
    print("Reminder plan timing, deduplication, mute and expiry OK")
    testTibo(meter, now: now)
  }

  static func testTibo(_ sample: MeterSummary, now: Date) {
    let at = now.timeIntervalSince1970 * 1000
    let deadline = at + 2 * 3600000
    let settings = ReminderSettings(notices: true)
    func post(_ id: String = "12", confirmed: Bool = false, time: Double? = nil, by: Bool = false)
      -> ResetPost
    {
      ResetPost(
        id: id, url: "https://x.com/thsottiaux/status/" + id, announcedAt: at - 1000,
        announcedOn: nil, effectiveAt: time, expiresAt: nil, confirmed: confirmed, banked: nil,
        byTime: by)
    }
    func sampleFeed(
      _ latest: ResetPost, next: ResetPost? = nil, unread: Bool = true, enabled: Bool = true
    ) -> MeterSummary {
      var data = sample
      data.oneReset = OneResetState(feeds: [
        "codex": .init(
          enabled: enabled, unread: unread, failed: false, checkedAt: at, nextCheckAt: nil,
          latest: latest, next: next)
      ])
      return data
    }
    func notices(
      _ data: MeterSummary, delivered: Set<String> = [], time: Date? = nil
    ) -> [ReminderPlan.Item] {
      let result = ReminderPlan.make(data, settings: settings, delivered: delivered, at: time ?? now)
      precondition(result.scheduled.isEmpty)
      return result.immediate
    }

    // Tibo's post may still be unconfirmed even though a firm "by" time was extracted.
    let by = post(confirmed: true, time: deadline, by: true)
    var combined = OneResetState.Feed(
      enabled: true, unread: true, failed: false, checkedAt: at, nextCheckAt: nil,
      latest: by, next: by)
    combined.previous = post("11", confirmed: true, time: at - 3600000)
    let pair = combined.times(at: now)
    precondition(pair.previous?.id == "11" && pair.next?.id == "12")
    precondition(combined.times(at: now.addingTimeInterval(7201)).previous?.id == "11")
    let forecast = sampleFeed(post(), next: by)
    let stamp = sample.clock(deadline, date: true)
    guard let notice = notices(forecast).first, notice.body.contains(tr("{0} 前", stamp)),
      notice.title.contains("Tibo")
    else {
      print("FAILED: Tibo's public deadline did not reach the reminder")
      exit(1)
    }
    precondition(notice.body.contains(tr("公开公告不代表个人额度已重置。")))
    precondition(notices(forecast, delivered: [notice.id]).isEmpty)
    precondition(notices(sampleFeed(post(), next: by, unread: false)).isEmpty)
    precondition(notices(sampleFeed(post(), next: by, enabled: false)).isEmpty)
    precondition(ReminderPlan.make(forecast, settings: .init(), delivered: [], at: now) == ReminderPlan())

    // The first MCP copy may lack details. The same unread post can gain one actionable
    // update, but an unrelated schedule or a later incomplete copy can't ping again.
    let pending = sampleFeed(post(), next: post("11", confirmed: true, time: deadline))
    let first = notices(pending)
    precondition(first.count == 1 && first[0].body.contains(tr("重置尚未确认")))
    precondition(!first[0].body.contains(stamp))
    let heard = Set(first.map(\.id))
    precondition(notices(pending, delivered: heard).isEmpty)
    precondition(notices(forecast, delivered: heard) == [notice])
    let exact = post(confirmed: true, time: deadline)
    let precise = notices(sampleFeed(exact, next: exact), delivered: heard)
    precondition(precise.count == 1 && precise[0].body.contains(stamp))
    precondition(!precise[0].body.contains(tr("{0} 前", stamp)))
    let confirmed = notices(sampleFeed(post(confirmed: true)), delivered: heard)
    precondition(confirmed.count == 1 && confirmed[0].body.contains(tr("重置已公告")))
    let done = heard.union([notice.id])
    precondition(notices(sampleFeed(exact, next: exact), delivered: done).isEmpty)
    precondition(notices(pending, delivered: done).isEmpty)
    let end = Date(timeIntervalSince1970: deadline / 1000)
    precondition(notices(forecast, delivered: [notice.id], time: end).isEmpty)
    for stale in [forecast, sampleFeed(by), sampleFeed(exact, next: exact)] {
      let event = notices(stale, time: end)
      precondition(event.count == 1 && event[0].body.contains(tr("重置尚未确认")))
      precondition(!event[0].body.contains(stamp))
    }
    let baseline = ReminderPlan.baseline(pending, at: now)
    precondition(notices(forecast, delivered: baseline).isEmpty)
    // Turning on account alerts must not consume a pending Tibo follow-up.
    let quotaOnly = ReminderPlan.baseline(pending, at: now, notices: false)
    precondition(notices(forecast, delivered: heard.union(quotaOnly)) == [notice])
    print("Tibo deadline, exact time, confirmation, expiry and quiet baseline OK")
  }
}
