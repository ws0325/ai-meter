import Foundation

// Synthetic data only. No notification center, running service, profile or network.
@main @MainActor struct DashboardTests {
  static func main() {
    testUpdates()
    let model = DashboardModel()
    var destinations: [String] = []
    model.deliver = { if $0 == "goto" { destinations.append($1) } }
    model.update(#"{"route":"0"}"#)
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
    testPlan()
  }

  static func testUpdates() {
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

  static func testPlan() {
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    let at = now.timeIntervalSince1970 * 1000
    let limit = MeterSummary.Limit(
      name: "Codex", plan: nil, platform: "Codex", minutes: 300, percent: 87,
      origin: "账号", reset: at + 3600000, at: at)
    let meter = MeterSummary(
      quotaDisplay: .remaining, deviceCount: 1, busy: false, failed: false, currency: "USD",
      zone: "Asia/Kuala_Lumpur", at: at, lastClaude: nil, claudeEnabled: false, threshold: 85,
      periods: [], windows: [limit, limit], checking: false,
      accounts: [.init(platform: "Codex", linked: true, checked: at, verified: true, message: nil)], activeTools: [])
    var settings = ReminderSettings(reset: true, early: 10, threshold: true)
    let plan = ReminderPlan.make(meter, settings: settings, delivered: [], at: now)
    precondition(plan.scheduled.compactMap { $0.at?.timeIntervalSince(now) }.sorted() == [3000, 3605])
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
