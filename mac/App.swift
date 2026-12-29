import AppKit
import Carbon.HIToolbox
import Combine
import Sparkle
import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// A visible smoke window uses the installed application, but never the
/// installed profile. Validate the disposable profile before AppKit starts.
private enum SmokeProfile {
  static let enabled = CommandLine.arguments.contains("--smoke-test")
  static let interactive = CommandLine.arguments.contains("--interactive")

  static func check(_ env: [String: String], interactive: Bool) -> Bool {
    guard let dir = env["AI_METER_HOME"], dir.hasPrefix("/"), env["HOME"] == dir else { return false }
    let files = FileManager.default
    let url = URL(fileURLWithPath: dir, isDirectory: true)
    let temporary = files.temporaryDirectory.resolvingSymlinksInPath().path
    let parent = url.deletingLastPathComponent().resolvingSymlinksInPath().path
    guard parent == URL(fileURLWithPath: "/private/tmp").resolvingSymlinksInPath().path || parent == temporary,
      let info = try? files.attributesOfItem(atPath: dir),
      info[.type] as? FileAttributeType == .typeDirectory,
      info[.ownerAccountID] as? UInt32 == geteuid(), info[.posixPermissions] as? Int == 0o700
    else { return false }
    if !interactive { return url.lastPathComponent.hasPrefix("argus-ai-usage-smoke-") }
    guard dir.range(of: #"^/private/tmp/argus-ai-usage-interactive-[A-Za-z0-9]{6}$"#,
      options: .regularExpression) != nil,
      let entries = try? files.contentsOfDirectory(atPath: dir),
      entries.sorted() == [".argus-ui-fixture", "usage.sqlite"]
    else { return false }
    for name in entries {
      guard let item = try? files.attributesOfItem(atPath: dir + "/" + name),
        item[.type] as? FileAttributeType == .typeRegular, item[.referenceCount] as? Int == 1,
        item[.ownerAccountID] as? UInt32 == geteuid()
      else { return false }
    }
    // Claim once. Never reopen a profile changed during a previous UI test.
    guard (try? String(contentsOf: url.appendingPathComponent(".argus-ui-fixture"), encoding: .utf8))
      == url.lastPathComponent else { return false }
    return (try? files.createDirectory(atPath: dir + "/in-use", withIntermediateDirectories: false)) != nil
  }
}

@MainActor
final class MeterApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
  WKScriptMessageHandler, WKScriptMessageHandlerWithReply, NSWindowDelegate, NSMenuItemValidation
{
  private var updater: SPUUpdater?
  private var updateDriver: DashboardUpdates?
  private var checkSchedule = DashboardSchedule()
  private var checkTimer: Timer?
  private var clockObservers = Set<AnyCancellable>()
  private var bar: MeterBar?
  private var island: MeterIsland?
  private var window: NSWindow!
  private var web: WKWebView!
  private let model = DashboardModel()
  private var reminders = DashboardReminders(defaults: nil, center: nil)
  private var summaryObserver: AnyCancellable?
  private var reminderQueue: Task<Void, Never>?
  private var ready = false
  private var dashboard = DashboardLifecycle()
  private var pendingTarget = CommandLine.arguments.contains("--show-welcome") ? "guide" : ""
  private var syncPreview: String?
  private var channel = Data()
  private var service: Process?
  private var address: URL?
  private let smoke = SmokeProfile.enabled
  private var closing = false
  private var verifiedDownload = false

  func applicationDidFinishLaunching(_ notification: Notification) {
    if !smoke, let identifier = Bundle.main.bundleIdentifier,
      NSRunningApplication.runningApplications(withBundleIdentifier: identifier)
        .contains(where: {
          $0.processIdentifier != ProcessInfo.processInfo.processIdentifier && !$0.isTerminated
        })
    {
      error(tr("另一个版本正在运行。请先保存并退出旧版，然后再打开 QuotaWink。"))
      NSApp.terminate(nil)
      return
    }
    if !smoke {
      let driver = DashboardUpdates(hostBundle: .main, delegate: nil)
      do {
        updater = try driver.start(for: model)
        updateDriver = driver
      } catch {
        model.say(tr("更新服务不可用，请重新打开应用。"))
      }
      reminders = DashboardReminders(
        defaults: .standard,
        center: SystemReminders { [weak self] in
          self?.pendingTarget = "one-reset"
          self?.reopen()
        })
    }
    configureMenu()
    setupWindow()
  }
  private func addUpdateItems(_ menu: NSMenu) {
    guard let updater else { return }
    let check = menu.addItem(
      withTitle: tr("检查更新…"), action: #selector(checkUpdates), keyEquivalent: "")
    check.target = self
    check.isEnabled = updater.canCheckForUpdates
    let automatic = menu.addItem(
      withTitle: tr("打开时和每天 9:00 自动检查更新"),
      action: #selector(toggleUpdates(_:)), keyEquivalent: "")
    automatic.target = self
    automatic.state = updater.automaticallyChecksForUpdates ? .on : .off
  }
  func validateMenuItem(_ item: NSMenuItem) -> Bool {
    if item.action == #selector(checkUpdates) {
      return updater?.canCheckForUpdates == true
    }
    switch item.action {
    case #selector(dashboardShortcut(_:)), #selector(searchDashboard), #selector(openSettings),
      #selector(toggleDashboardSidebar):
      return !model.shared.modal
    case #selector(previousPage):
      return model.connected && !model.shared.modal && model.shared.back
    case #selector(nextPage):
      return model.connected && !model.shared.modal && model.shared.forward
    case #selector(syncDashboard):
      return model.connected && !model.shared.modal && !model.shared.busy
    default: return true
    }
  }
  @objc private func dashboardShortcut(_ item: NSMenuItem) {
    guard DashboardPage.shortcuts.indices.contains(item.tag) else { return }
    let page = DashboardPage.shortcuts[item.tag]
    if !window.isKeyWindow { reopen() }
    model.open(page)
  }
  @objc private func searchDashboard() {
    if !window.isKeyWindow { reopen() }
    model.search()
  }
  @objc private func previousPage() { model.back() }
  @objc private func toggleDashboardSidebar() {
    if !window.isKeyWindow { reopen() }
    model.sidebarVisible.toggle()
  }
  @objc private func nextPage() { model.forward() }
  @objc private func syncDashboard() { model.act("sync") }
  @objc private func checkUpdates() {
    guard updater?.canCheckForUpdates == true else { return }
    island?.collapseUnlessPinned()
    updater?.checkForUpdates()
  }
  @objc private func toggleUpdates(_ item: NSMenuItem) {
    guard let updater else { return }
    let enable = item.state != .on
    updater.automaticallyChecksForUpdates = enable
    if !enable { updateDriver?.clearNotice() }
    configureMenu()
  }
  private func configureMenu() {
    let main = NSMenu()
    let app = NSMenu()
    app.addItem(
      withTitle: tr("关于 QuotaWink"),
      action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
      keyEquivalent: "")
    addUpdateItems(app)
    app.addItem(.separator())
    app.addItem(withTitle: tr("设置…"), action: #selector(openSettings), keyEquivalent: ",").target =
      self
    app.addItem(.separator())
    app.addItem(
      withTitle: tr("隐藏 QuotaWink"), action: #selector(NSApplication.hide(_:)),
      keyEquivalent: "h")
    app.addItem(
      withTitle: tr("退出 QuotaWink"), action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q")
    main.addItem(withTitle: "QuotaWink", action: nil, keyEquivalent: "").submenu = app
    let edit = NSMenu(title: tr("编辑"))
    for (name, selector, key) in [
      (tr("撤销"), "undo:", "z"), (tr("重做"), "redo:", "Z"), (tr("剪切"), "cut:", "x"),
      (tr("复制"), "copy:", "c"),
      (tr("粘贴"), "paste:", "v"), (tr("全选"), "selectAll:", "a"),
    ] {
      edit.addItem(withTitle: name, action: Selector(selector), keyEquivalent: key)
    }
    main.addItem(withTitle: edit.title, action: nil, keyEquivalent: "").submenu = edit
    let view = NSMenu(title: tr("显示"))
    let sidebar = view.addItem(
      withTitle: tr("切换侧边栏"), action: #selector(toggleDashboardSidebar),
      keyEquivalent: "s")
    sidebar.target = self
    sidebar.keyEquivalentModifierMask = [.command, .control]
    view.addItem(.separator())
    view.addItem(withTitle: tr("放大"), action: #selector(larger), keyEquivalent: "=").target = self
    view.addItem(withTitle: tr("缩小"), action: #selector(smaller), keyEquivalent: "-").target = self
    let original = view.addItem(
      withTitle: tr("实际大小"), action: #selector(resetZoom), keyEquivalent: "0")
    original.keyEquivalentModifierMask = [.command, .option]
    original.target = self
    view.addItem(.separator())
    let islandItem = view.addItem(
      withTitle: tr("切换灵动岛"), action: #selector(toggleIsland), keyEquivalent: "i")
    islandItem.keyEquivalentModifierMask = [.option, .command]
    islandItem.target = self
    main.addItem(withTitle: view.title, action: nil, keyEquivalent: "").submenu = view
    let go = NSMenu(title: tr("前往"))
    for (title, action, key) in [
      (tr("返回"), #selector(previousPage), "["),
      (tr("前进"), #selector(nextPage), "]"),
      (tr("搜索功能"), #selector(searchDashboard), "f"),
      (tr("搜索功能"), #selector(searchDashboard), "k"),
      (tr("立即同步"), #selector(syncDashboard), "r"),
    ] {
      let item = go.addItem(withTitle: title, action: action, keyEquivalent: key)
      item.target = self
      if key == "k" {
        item.isHidden = true
        item.allowsKeyEquivalentWhenHidden = true
      }
    }
    go.addItem(.separator())
    for (index, page) in DashboardPage.shortcuts.enumerated() {
      let item = go.addItem(
        withTitle: page.title, action: #selector(dashboardShortcut(_:)),
        keyEquivalent: String(index + 1))
      item.tag = index
      item.target = self
    }
    main.addItem(withTitle: go.title, action: nil, keyEquivalent: "").submenu = go
    let windows = NSMenu(title: tr("窗口"))
    windows.addItem(
      withTitle: tr("显示 QuotaWink"), action: #selector(reopen), keyEquivalent: "0"
    )
    .target = self
    windows.addItem(withTitle: tr("定位菜单栏图标"), action: #selector(locateBar), keyEquivalent: "M")
      .target =
      self
    windows.addItem(
      withTitle: tr("最小化"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    windows.addItem(
      withTitle: tr("关闭窗口"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    main.addItem(withTitle: windows.title, action: nil, keyEquivalent: "").submenu = windows
    NSApp.mainMenu = main
  }
  private func setupWindow() {
    let bounds = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1440, height: 960)
    window = DashboardWindow.make(
      contentRect: NSRect(
        x: 0, y: 0, width: min(1440, bounds.width * 0.93), height: min(980, bounds.height * 0.91)),
      styleMask: [.closable, .miniaturizable, .titled, .resizable, .fullSizeContentView]
    )
    window.title = "QuotaWink"
    DashboardContainer.prepare(window)
    window.isReleasedWhenClosed = false
    window.delegate = self
    window.minSize = NSSize(width: 760, height: 560)
    window.center()
    if !smoke { window.setFrameAutosaveName("AI Meter main") }
    if SmokeProfile.interactive || (!smoke && !UserDefaults.standard.bool(forKey: "menuOnly")) { reopen() }
    start()
  }
  private var zoomPercent: Int {
    let saved = UserDefaults.standard.integer(forKey: "dashboardZoom")
    return !smoke && (80...200).contains(saved) ? saved : 100
  }
  private func setZoom(_ percent: Int) {
    guard !smoke else { return }
    let next = min(200, max(80, percent))
    UserDefaults.standard.set(next, forKey: "dashboardZoom")
    web?.pageZoom = CGFloat(next) / 100
  }
  @objc private func larger() { setZoom(zoomPercent + 10) }
  @objc private func smaller() { setZoom(zoomPercent - 10) }
  @objc private func resetZoom() { setZoom(100) }
  private func loadDashboard() {
    guard web == nil, service != nil, let url = address else { return }
    ready = false
    let config = WKWebViewConfiguration()
    if smoke && !SmokeProfile.interactive { config.preferences.inactiveSchedulingPolicy = .none }
    if SmokeProfile.interactive {
      // The visible fixture is read-only. In particular, a click cannot
      // connect an account, scan a custom folder or start a device exchange.
      config.userContentController.addUserScript(WKUserScript(source: """
        (() => {
          const read = window.fetch.bind(window)
          window.fetch = (path, options) => path === '/api/state'
            ? read(path, options) : Promise.resolve(new Response('', {status: 403}))
        })()
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    config.userContentController.addUserScript(WKUserScript(
      source: "document.documentElement.dataset.hasNotch = '\(hasNotch)'; \(screenInventory)",
      injectionTime: .atDocumentStart, forMainFrameOnly: true))
    for name in ["icloudStatus", "reminders", "dashboardPreferences", "shareImage", "tourFolder"] {
      config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: name)
    }
    config.userContentController.add(self, name: "dashboardReady")
    config.userContentController.add(self, name: "nativeDashboard")
    config.websiteDataStore = .nonPersistent()
    config.userContentController.add(self, name: "download")
    config.userContentController.add(self, name: "locateMeter")
    config.userContentController.add(self, name: "quotaChanged")
    config.userContentController.add(self, name: "claudeDesktop")
    config.userContentController.add(self, name: "claudeCLI")
    config.userContentController.add(self, name: "accountLogin")
    web = WKWebView(frame: .zero, configuration: config)
    DashboardContainer.prepare(web)
    web.pageZoom = CGFloat(zoomPercent) / 100
    web.uiDelegate = self
    web.navigationDelegate = self
    let frame = window.frame
    model.attach(web)
    window.contentViewController = DashboardContainer(DashboardView(model: model, web: web))
    window.setFrame(frame, display: false)
    web.load(URLRequest(url: url))
  }
  private func deliverTarget() {
    if pendingTarget == "guide" {
      guard ready, model.connected else { return }
      pendingTarget = ""
      if !model.shared.modal { model.act("guide") }
      return
    }
    if pendingTarget.hasPrefix("session:") {
      guard ready, model.connected, !model.shared.modal else { return }
      let provider = String(pendingTarget.dropFirst("session:".count))
      pendingTarget = ""
      syncPreview = nil
      model.focusSession(provider)
      return
    }
    if pendingTarget == "claude" {
      // The dashboard routes multiple profiles to Accounts, single logins to the sheet.
      guard model.connected, !model.shared.modal else { return }
      pendingTarget = ""
      model.act("claude")
    }
    if !pendingTarget.isEmpty {
      guard !model.shared.modal else { return }
      let target = pendingTarget
      pendingTarget = ""
      syncPreview = nil
      // Before the page is ready the model remembers where to go on connection.
      if let place = DashboardPage.resolve(target) { model.open(place) }
    }
    guard ready, model.connected, model.shared.route == "sync", let web,
      let service = syncPreview
    else { return }
    syncPreview = nil
    web.callAsyncJavaScript(
      "window.dispatchEvent(new CustomEvent('meter-restore', {detail: snapshot}))",
      arguments: ["snapshot": ["pane": "sync", "service": service]],
      in: nil, in: .page, completionHandler: nil)
  }
  private func flushDashboardChanges() {
    guard !closing, let web,
      dashboard.takeRefresh(
        ready: ready,
        visible: window.isVisible && !window.isMiniaturized
          && window.occlusionState.contains(.visible))
    else { return }
    web.evaluateJavaScript("window.dispatchEvent(new Event('meter-data'))")
  }
  private var hasNotch: Bool {
    NSScreen.screens.contains {
      $0.safeAreaInsets.top > 0 && $0.auxiliaryTopLeftArea != nil && $0.auxiliaryTopRightArea != nil
    }
  }
  private var screenInventory: String {
    let screens = NSScreen.screens
    let flat = screens.contains {
      $0.safeAreaInsets.top <= 0 || $0.auxiliaryTopLeftArea == nil || $0.auxiliaryTopRightArea == nil
    }
    return "window.__argusScreens = {count: \(screens.count), hasFlat: \(flat)};"
  }
  private func updateTourEnvironment() {
    guard ready, let web else { return }
    let visible = window.isVisible && !window.isMiniaturized && window.occlusionState.contains(.visible)
    web.evaluateJavaScript("""
      document.documentElement.dataset.hasNotch = '\(hasNotch)'
      document.documentElement.dataset.windowVisible = '\(visible)'
      window.dispatchEvent(new Event('argus-tour-environment'))
      """)
  }
  // WebKit can remain visible behind another app. Only present reset alerts
  // when the dashboard actually owns keyboard focus.
  private func updateDashboardFocus() {
    guard ready, let web else { return }
    web.evaluateJavaScript("""
      document.documentElement.dataset.windowKey = '\(window.isKeyWindow)'
      window.dispatchEvent(new Event('argus-window-focus'))
      """)
  }
  func windowDidBecomeKey(_ notification: Notification) { updateDashboardFocus() }
  func windowDidResignKey(_ notification: Notification) { updateDashboardFocus() }
  func windowDidChangeScreen(_ notification: Notification) {
    updateTourEnvironment()
  }
  func windowDidChangeOcclusionState(_ notification: Notification) {
    updateTourEnvironment()
    flushDashboardChanges()
  }
  private func releaseDashboard() {
    guard let page = web else { return }
    let token = dashboard.beginClose()
    // Keep real edits and import previews alive. An unconfirmed choice of
    // storage provider needs only two fixed identifiers, never form content.
    page.evaluateJavaScript(
      """
      (() => {
        if (document.querySelector('dialog[open], [data-draft]')) return null
        return {pane: document.querySelector('main')?.dataset.settings ?? '',
                service: document.querySelector('[data-device-preview]')?.value ?? ''}
      })()
      """
    ) { [weak self, weak page] value, error in
      guard let self, !self.closing, let page, self.web === page,
        self.dashboard.canRelease(token, visible: self.window.isVisible), error == nil,
        let snapshot = value as? [String: String], let pane = snapshot["pane"]
      else { return }
      self.syncPreview = nil
      if pane == "sync", let service = snapshot["service"],
        ["onedrive", "icloud", "gdrive", "github", "custom"].contains(service)
      {
        self.syncPreview = service
      }
      page.navigationDelegate = nil
      page.uiDelegate = nil
      page.configuration.userContentController.removeAllScriptMessageHandlers()
      page.stopLoading()
      self.model.detach()
      self.window.contentViewController = nil
      self.web = nil
      self.ready = false
      self.pendingTarget = ""
    }
  }
  @objc private func openSettings() {
    pendingTarget = "settings"
    reopen()
  }
  @objc func toggleIsland() { bar?.showIsland() }
  @objc func locateBar() { bar?.locate() }
  func applicationDidChangeScreenParameters(_ notification: Notification) {
    if ready && !closing {
      web?.evaluateJavaScript(screenInventory + "window.dispatchEvent(new Event('meter-screens'))")
      updateTourEnvironment()
    }
    // A disconnected display can take the only menu item with it. Give macOS
    // time to relocate the item before falling back to a reachable Dock icon.
    guard !smoke, !closing else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.75) { [weak self] in
      guard let self, !self.closing, let bar = self.bar, self.window?.isVisible == false,
        NSApp.activationPolicy() == .accessory
      else { return }
      bar.ensureVisible()
      if !bar.visibleOnScreen { NSApp.setActivationPolicy(.regular) }
    }
  }
  func applicationDidBecomeActive(_ notification: Notification) {
    guard !smoke, !closing, web != nil else { return }
    flushDashboardChanges()
    web.evaluateJavaScript("window.dispatchEvent(new Event('meter-active'))")
  }
  func windowWillClose(_ notification: Notification) {
    bar?.ensureVisible()
    guard !closing, !smoke else { return }
    if bar?.visibleOnScreen == true { NSApp.setActivationPolicy(.accessory) }
    releaseDashboard()
  }
  // Keep a single wall-clock deadline even when the WebView has been released.
  private func startDailyChecks() {
    guard !smoke else { return }
    let center = NotificationCenter.default
    Publishers.Merge3(
      NSWorkspace.shared.notificationCenter.publisher(for: NSWorkspace.didWakeNotification),
      center.publisher(for: .NSSystemClockDidChange),
      center.publisher(for: .NSSystemTimeZoneDidChange)
    ).receive(on: RunLoop.main).sink { [weak self] _ in
      self?.scheduleChecks()
    }.store(in: &clockObservers)
    // Sparkle already checked at launch. The service is now ready for FX.
    bar?.refreshRates(daily: false)
    scheduleChecks()
  }
  private func scheduleChecks(opening: Bool = false) {
    guard !smoke, !closing, bar != nil else { return }
    let now = Date()
    let daily = checkSchedule.next.map { $0 <= now } ?? false
    if checkSchedule.advance(at: now, opening: opening) {
      bar?.refreshRates(daily: daily)
      updateDriver?.checkInBackground()
    }
    checkTimer?.invalidate()
    guard let next = checkSchedule.next else { return }
    let timer = Timer(fire: next, interval: 0, repeats: false) { [weak self] _ in
      Task { @MainActor in self?.scheduleChecks() }
    }
    checkTimer = timer
    RunLoop.main.add(timer, forMode: .common)
  }
  func windowDidDeminiaturize(_ notification: Notification) {
    scheduleChecks(opening: true)
  }
  @objc func reopen() {
    guard !closing, let window else { return }
    if service == nil, bar != nil, web == nil {
      error(tr("本地服务已停止，请退出后重新打开应用。"))
      return
    }
    if !window.isVisible && !window.isMiniaturized { scheduleChecks(opening: true) }
    dashboard.opened()
    island?.collapseUnlessPinned()
    NSApp.setActivationPolicy(.regular)
    bar?.refreshForIsland()
    loadDashboard()
    deliverTarget()
    if window.isMiniaturized { window.deminiaturize(nil) }
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    flushDashboardChanges()
  }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    if window?.isVisible == true && !window.isMiniaturized { scheduleChecks(opening: true) }
    reopen()
    return true
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    SmokeProfile.interactive
  }
  func applicationWillTerminate(_ notification: Notification) {
    closing = true
    checkTimer?.invalidate()
    clockObservers.removeAll()
    summaryObserver = nil
    reminderQueue?.cancel()
    island?.stop()
    island = nil
    bar?.serviceStopped()
    if let child = service, child.isRunning { child.terminate() }
  }
  private func error(_ text: String) {
    if smoke {
      print("FAILED: " + text)
      NSApp.terminate(nil)
      return
    }
    let alert = NSAlert()
    alert.messageText = "QuotaWink"
    alert.informativeText = text
    alert.runModal()
  }
  private func start() {
    guard let resources = Bundle.main.resourceURL, let executable = Bundle.main.executableURL else {
      error(tr("无法启动随附的本地服务。"))
      if !smoke { NSApp.terminate(nil) }
      return
    }
    let proc = Process()
    let pipe = Pipe()
    proc.executableURL = executable.deletingLastPathComponent().appendingPathComponent("node")
    proc.currentDirectoryURL = resources
    proc.arguments = [
      "--optimize-for-size", resources.appendingPathComponent("dist/server.mjs").path,
    ]
    var env = [
      "HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
      "AIMETER_PARENT": String(ProcessInfo.processInfo.processIdentifier),
    ]
    if !smoke {
      env["AIMETER_DESKTOP"] = "1"
      env["AIMETER_LOCALE"] = Locale.preferredLanguages.first
      let enabled = UserDefaults.standard.object(forKey: "islandEnabled") as? Bool ?? true
      env["AIMETER_ISLAND"] = enabled ? "1" : "0"
      if let config = IslandPreferences.saved(), let data = try? JSONEncoder().encode(config) {
        env["AIMETER_ISLAND_PREFERENCES"] = String(decoding: data, as: UTF8.self)
      }
    }
    if smoke, let dir = ProcessInfo.processInfo.environment["AI_METER_HOME"] {
      env["HOME"] = dir
      env["AI_METER_HOME"] = dir
      env["ARGUS_OFFLINE_PRICES"] = "1"
    }
    proc.environment = env
    proc.standardOutput = pipe
    proc.standardInput = Pipe()
    proc.standardError = FileHandle.nullDevice
    proc.terminationHandler = { [weak self] child in
      DispatchQueue.main.async { [weak self] in
        guard let self, !self.closing, self.service === child else { return }
        self.service = nil
        self.bar?.serviceStopped()
        self.dashboard.changed()
        self.flushDashboardChanges()
        if !self.smoke { NSApp.setActivationPolicy(.regular) }
        self.error(tr("本地服务已停止，请退出后重新打开应用。"))
      }
    }
    service = proc
    do { try proc.run() } catch {
      service = nil
      self.error(tr("无法启动随附的本地服务。"))
      if !smoke { NSApp.terminate(nil) }
      return
    }
    pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let bytes = handle.availableData
      if bytes.isEmpty {
        handle.readabilityHandler = nil
        return
      }
      DispatchQueue.main.async { self?.receive(bytes) }
    }
  }
  // The first line carries the private loopback URL. Later lines are local UI events.
  private func receive(_ bytes: Data) {
    guard !closing, service != nil else { return }
    channel.append(bytes)
    while let end = channel.firstIndex(of: 10) {
      let raw = String(decoding: channel[..<end], as: UTF8.self)
      channel.removeSubrange(...end)
      if address != nil {
        let prefix = "island-preferences "
        if raw.hasPrefix(prefix),
          let prefs = try? JSONDecoder().decode(
            IslandPreferences.self, from: Data(raw.utf8.dropFirst(prefix.utf8.count)))
        {
          bar?.receiveIslandPreferences(prefs)
          continue
        }
        if raw == "first-scan" && !smoke { reopen() }
        if raw == "changed" || raw == "island-changed" {
          bar?.poll(afterChange: true)
          if web != nil {
            dashboard.changed()
            flushDashboardChanges()
          }
        }
        continue
      }
      guard let url = URL(string: raw), url.host == "127.0.0.1", url.fragment?.count == 64 else {
        self.error(tr("本地地址不可用"))
        return
      }
      self.address = url
      self.bar = MeterBar(
        server: url, test: self.smoke,
        quotaChanged: { [weak self] in
          self?.web?.evaluateJavaScript("window.dispatchEvent(new Event('meter-quota'))")
        },
        reveal: { [weak self] target in
          self?.pendingTarget = target
          self?.reopen()
        })
      self.bar?.addUpdateItems = { [weak self] menu in self?.addUpdateItems(menu) }
      self.bar?.languageChanged = { [weak self] in self?.configureMenu() }
      self.startDailyChecks()
      // The interactive fixture uses the real panel and an isolated MeterBar.
      // The unattended navigation smoke test never puts an island on screen.
      if !self.smoke || SmokeProfile.interactive,
        let meter = self.bar, let placement = MeterIsland.placement(for: meter)
      {
        self.island = MeterIsland(bar: meter, placement: placement)
        self.island?.isAccentClick = { [weak self] event in
          guard let self, event.type == .leftMouseDown, event.window === self.window,
            self.model.place.route == "general", !self.model.shared.modal, let web = self.web
          else { return false }
          return await DashboardContainer.hitsAccentPicker(web, at: event.locationInWindow)
        }
      }
      if !smoke, let bar {
        // Reminders keep following the meter even after the web view is released.
        summaryObserver = bar.$summary.compactMap { $0 }.sink { [weak self] summary in
          self?.enqueueReminder { reminders in await reminders.update(summary) }
        }
      }
      if self.pendingTarget == "guide" { self.reopen() }
      else if self.smoke || self.window.isVisible {
        self.bar?.refreshForIsland()
        self.loadDashboard()
      }
    }
  }
  private func local(_ url: URL?) -> Bool {
    guard let u = url, let server = address else { return false }
    return u.scheme == "http" && u.host == "127.0.0.1" && u.port == server.port
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    let u = action.request.url
    if local(u) {
      decisionHandler(.allow)
      return
    }
    if !smoke, action.navigationType == .linkActivated, let u = u, u.scheme == "https" {
      NSWorkspace.shared.open(u)
    }
    decisionHandler(.cancel)
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    if !closing, service != nil, let url = address, webView === web {
      if smoke {
        error("Web content process stopped during navigation")
        return
      }
      ready = false
      model.attach(webView)
      webView.load(URLRequest(url: url))
    }
  }
  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    guard !smoke, local(frame.request.url) else {
      completionHandler(nil)
      return
    }
    let panel = NSOpenPanel()
    panel.canChooseDirectories = false
    panel.allowsMultipleSelection = false
    panel.allowedContentTypes = [
      .json, .commaSeparatedText, UTType(filenameExtension: "jsonl") ?? .plainText,
    ]
    panel.beginSheetModal(for: window) { result in
      completionHandler(result == .OK ? panel.urls : nil)
    }
  }

  // The notification center is asynchronous. Serialize updates with user edits so a slow
  // permission response can't undo a later edit or reinstate a cancelled notification.
  private func enqueueReminder(
    _ operation: @escaping @MainActor (DashboardReminders) async -> Void
  ) {
    let previous = reminderQueue
    reminderQueue = Task { [reminders] in
      await previous?.value
      await operation(reminders)
    }
  }

  private struct ReminderRequest: Decodable {
    enum Operation: String, Decodable { case read, change, test, settings }
    let op: Operation
    let reset, threshold, notices: Bool?
    let early: Int?
    let mute, unmute: String?

    var valid: Bool {
      if let early, !ReminderSettings.earlyChoices.contains(early) { return false }
      return [mute, unmute].compactMap { $0 }.allSatisfy(ReminderSettings.validWindowKey)
    }
    func apply(_ settings: inout ReminderSettings) {
      if let reset { settings.reset = reset }
      if let threshold { settings.threshold = threshold }
      if let notices { settings.notices = notices }
      if let early { settings.early = early }
      if let mute { settings.muted.insert(mute) }
      if let unmute { settings.muted.remove(unmute) }
    }
  }

  private func handleReminder(
    _ body: Any, reply: @escaping @MainActor (Any?, String?) -> Void
  ) {
    guard let text = body as? String, text.utf8.count <= 4096,
      let request = try? JSONDecoder().decode(ReminderRequest.self, from: Data(text.utf8)),
      request.valid, !smoke || request.op == .read
    else {
      reply(nil, "Unavailable")
      return
    }
    enqueueReminder { [weak self] reminders in
      guard let self, !self.closing else {
        reply(nil, "Unavailable")
        return
      }
      var ok = true
      switch request.op {
      case .read:
        await reminders.refreshPermission()
      case .change:
        ok = await reminders.change(self.bar?.summary, request.apply)
      case .test:
        ok = await reminders.test()
      case .settings:
        if let id = Bundle.main.bundleIdentifier,
          let url = URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=\(id)")
        {
          ok = NSWorkspace.shared.open(url)
        } else { ok = false }
      }
      let settings = reminders.settings
      let result: [String: Any] = [
        "ok": ok, "permission": String(describing: reminders.permission),
        "reset": settings.reset, "early": settings.early,
        "threshold": settings.threshold, "notices": settings.notices, "muted": settings.muted.sorted(),
      ]
      guard let data = try? JSONSerialization.data(withJSONObject: result) else {
        reply(nil, "Unavailable")
        return
      }
      reply(String(decoding: data, as: UTF8.self), nil)
    }
  }

  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping @MainActor (Any?, String?) -> Void
  ) {
    guard !closing, message.frameInfo.isMainFrame, let web, message.webView === web,
      local(message.frameInfo.request.url)
    else {
      replyHandler(nil, "Unavailable")
      return
    }
    if message.name == "tourFolder" {
      guard !smoke, model.shared.modal, message.body as? String == "choose",
        window.attachedSheet == nil else {
        replyHandler(nil, "Unavailable")
        return
      }
      let panel = NSOpenPanel()
      panel.canChooseFiles = false
      panel.canChooseDirectories = true
      panel.allowsMultipleSelection = false
      panel.beginSheetModal(for: window) { result in
        if result == .OK, let url = panel.url, url.isFileURL {
          replyHandler(url.path, nil)
        } else {
          replyHandler(NSNull(), nil)
        }
      }
      return
    }
    if message.name == "shareImage" {
      guard !smoke, let request = message.body as? [String: String],
        let op = request["op"], op == "copy" || op == "save",
        let base64 = request["png"], let data = DashboardShareImage.png(base64)
      else {
        replyHandler(nil, "Invalid share image")
        return
      }
      if op == "copy" {
        if DashboardShareImage.copy(data, to: .general) {
          replyHandler(true, nil)
        } else {
          replyHandler(nil, "Copy failed")
        }
        return
      }
      let save = NSSavePanel()
      save.nameFieldStringValue = "QuotaWink.png"
      save.allowedContentTypes = [.png]
      save.beginSheetModal(for: window) { result in
        guard result == .OK, let url = save.url else {
          replyHandler(false, nil)
          return
        }
        do {
          try data.write(to: url, options: .atomic)
          replyHandler(true, nil)
        } catch {
          replyHandler(nil, "Save failed")
        }
      }
      return
    }
    if message.name == "dashboardPreferences", let request = message.body as? [String: Any],
      let operation = request["op"] as? String, let bar
    {
      switch operation {
      case "read": break
      case "islandEnabled", "menuOnly":
        guard !smoke, let value = request["value"] as? Bool else {
          replyHandler(nil, "Unavailable")
          return
        }
        if operation == "islandEnabled" { bar.islandEnabled = value } else { bar.menuOnly = value }
      case "update" where !smoke && updater?.canCheckForUpdates == true:
        checkUpdates()
      default:
        replyHandler(nil, "Unavailable")
        return
      }
      replyHandler(["islandEnabled": bar.islandEnabled, "menuOnly": bar.menuOnly], nil)
      return
    }
    if message.name == "reminders" {
      handleReminder(message.body, reply: replyHandler)
      return
    }
    guard message.name == "icloudStatus", !smoke,
      let fields = message.body as? [String: String],
      let device = fields["device"], let name = fields["name"]
    else {
      replyHandler(nil, "Unavailable")
      return
    }
    let home = FileManager.default.homeDirectoryForCurrentUser
    Task {
      let status = await Task.detached(priority: .utility) {
        DriveStatus.read(home: home, name: name, device: device)
      }.value
      replyHandler(status.result, nil)
    }
  }
  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard !closing, let web, message.webView === web, message.frameInfo.isMainFrame,
      local(message.frameInfo.request.url)
    else { return }
    if message.name == "nativeDashboard", let text = message.body as? String {
      model.update(text)
      if model.connected {
        bar?.applyLanguage(model.shared.language)
        bar?.applyAccent(model.shared.accentColor)
        deliverTarget()
      }
      return
    }
    if message.name == "dashboardReady" {
      ready = true
      updateDashboardFocus()
      updateTourEnvironment()
      deliverTarget()
      flushDashboardChanges()
      return
    }
    if message.name == "quotaChanged" {
      bar?.poll(afterChange: true)
      return
    }
    if message.name == "locateMeter" {
      locateBar()
      return
    }
    if message.name == "accountLogin" {
      guard !smoke, let fields = message.body as? [String: String] else { return }
      let failed = { [weak web] in
        web?.callAsyncJavaScript(
          "window.dispatchEvent(new CustomEvent('argus-login-failed',{detail:{provider,slotId}}))",
          arguments: ["provider": fields["provider"] ?? "", "slotId": fields["slotId"] ?? "default"],
          in: nil, in: .page, completionHandler: nil)
      }
      guard let login = DashboardAccountLogin(fields),
        let terminal = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Terminal"),
        let command = Bundle.main.url(forResource: login.resource, withExtension: "command"),
        let url = try? login.launcher(for: command) else {
        failed()
        return
      }
      NSWorkspace.shared.open(
        [url], withApplicationAt: terminal, configuration: NSWorkspace.OpenConfiguration()
      ) { _, error in
        if error != nil {
          if url != command { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
          DispatchQueue.main.async { failed() }
        }
      }
      return
    }
    if message.name == "claudeCLI" {
      let tasks = [
        "login": "ClaudeLogin", "teleport": "ClaudeTeleport", "codex-login": "CodexLogin",
        "github-login": "GitHubLogin", "gemini-login": "GeminiLogin",
      ]
      guard !smoke, let op = message.body as? String, let task = tasks[op] else { return }
      guard let command = Bundle.main.url(forResource: task, withExtension: "command"),
        let terminal = NSWorkspace.shared.urlForApplication(
          withBundleIdentifier: "com.apple.Terminal")
      else {
        loginFailed(op, message: tr("未找到终端或登录脚本。"))
        return
      }
      NSWorkspace.shared.open(
        [command], withApplicationAt: terminal, configuration: NSWorkspace.OpenConfiguration()
      ) { _, err in
        if err != nil {
          DispatchQueue.main.async { self.loginFailed(op, message: tr("未能打开终端，请检查客户端安装。")) }
        }
      }
      return
    }
    if message.name == "claudeDesktop" {
      if !smoke {
        if let app = NSWorkspace.shared.urlForApplication(
          withBundleIdentifier: "com.anthropic.claudefordesktop")
        {
          NSWorkspace.shared.openApplication(
            at: app, configuration: NSWorkspace.OpenConfiguration())
        } else if let url = URL(string: "https://claude.com/download") {
          NSWorkspace.shared.open(url)
        }
      }
      return
    }
    guard message.name == "download",
      let obj = message.body as? [String: String], let filename = obj["filename"],
      let body = obj["body"]
    else { return }
    if smoke {
      verifiedDownload = filename == "probe.csv" && body == "test"
      return
    }
    let save = NSSavePanel()
    save.nameFieldStringValue = (filename as NSString).lastPathComponent
    save.allowedContentTypes = filename.hasSuffix(".csv") ? [.commaSeparatedText] : [.json]
    save.beginSheetModal(for: window) { res in
      guard res == .OK, let url = save.url else { return }
      do { try body.write(to: url, atomically: true, encoding: .utf8) } catch {
        self.error(tr("写入失败，请选择其他位置。"))
      }
    }
  }
  private func loginFailed(_ op: String, message: String) {
    guard !closing else { return }
    guard model.shared.tour, let web else { error(message); return }
    web.callAsyncJavaScript(
      "window.dispatchEvent(new CustomEvent('argus-login-failed', {detail: op}))",
      arguments: ["op": op], in: nil, in: .page, completionHandler: nil)
  }

  private func smokeTrace(_ stage: String) {
    FileHandle.standardError.write(Data("[smoke] \(stage)\n".utf8))
  }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard smoke else { return }
    if SmokeProfile.interactive {
      if CommandLine.arguments.contains("--island-sequence") {
        Task {
          guard await verifyIslandSequence() else {
            smokeTrace("Island sequence failed")
            exit(1)
          }
          smokeTrace("Island sequence complete")
          NSApp.terminate(nil)
        }
      }
      return
    }
    smokeTrace("Web view loaded")
    Task {
      do { try await verifyDashboard(webView) }
      catch { self.error("WebKit navigation failed") }
    }
  }

  // Installed-binary check, reachable only with the one-use synthetic
  // profile validated at startup. Drive the normal panel and its expiry clock.
  private func verifyIslandSequence() async -> Bool {
    for _ in 0..<250 where !ready || bar?.summary == nil {
      try? await Task.sleep(for: .milliseconds(40))
    }
    guard ready, let bar, let island, var summary = bar.summary, let screen = NSScreen.screens.first,
      let pointer = CGEvent(source: nil)?.location else { return false }
    let area = island.model.placement.hoverZone
    defer { CGWarpMouseCursorPosition(pointer) }
    CGWarpMouseCursorPosition(CGPoint(x: area.midX, y: screen.frame.maxY - area.minY + 120))
    func session(_ name: String, _ state: MeterSummary.SessionState) -> MeterSummary.LiveSession {
      let ms = Date().timeIntervalSince1970 * 1000
      return .init(provider: name, model: "", state: state, tokensPerSecond: nil, sessionTokens: 10,
        elapsedSeconds: 1, updatedAt: ms, activeUntil: state.running ? ms + 60_000 : ms,
        sessionKey: name)
    }
    func send(_ sessions: [MeterSummary.LiveSession]) {
      summary.liveSessions = sessions
      bar.summary = summary
    }
    send([])
    try? await Task.sleep(for: .milliseconds(700))
    guard !island.hasAttachedContent, !island.hasScheduledWork else { return false }
    smokeTrace("Rest")
    let a = session("Codex", .thinking)
    let b = session("Claude Code", .executing)
    send([a])
    try? await Task.sleep(for: .milliseconds(750))
    guard island.model.active == [.codex], island.hasAttachedContent else { return false }
    smokeTrace("One")
    send([b,a])
    try? await Task.sleep(for: .milliseconds(750))
    guard island.model.active == [.codex,.claude] else { return false }
    smokeTrace("Two")
    send([b,session("Codex",.completed)])
    try? await Task.sleep(for: .seconds(7))
    guard island.model.active == [.codex,.claude] else { return false }
    try? await Task.sleep(for: .seconds(2))
    guard island.model.active == [.claude] else { return false }
    smokeTrace("First retired")
    CGWarpMouseCursorPosition(CGPoint(x: area.midX, y: screen.frame.maxY - area.midY))
    try? await Task.sleep(for: .milliseconds(900))
    guard island.model.phase == .preview else { return false }
    smokeTrace("Hover")
    bar.showIsland()
    try? await Task.sleep(for: .milliseconds(900))
    guard island.model.phase == .expanded else { return false }
    smokeTrace("Open")
    bar.showIsland()
    send([session("Claude Code",.stopped)])
    try? await Task.sleep(for: .milliseconds(900))
    guard island.model.phase == .idle, !island.hasAttachedContent, !island.hasScheduledWork else { return false }
    smokeTrace("Closed without reopening under the pointer")
    // Invoke the shortcut only in this application's menu. Never send keys
    // to the user's foreground app or request global event permissions.
    guard let key = NSEvent.keyEvent(
      with: .keyDown, location: .zero, modifierFlags: [.option, .command],
      timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
      context: nil, characters: "i", charactersIgnoringModifiers: "i",
      isARepeat: false, keyCode: UInt16(kVK_ANSI_I)),
      NSApp.mainMenu?.performKeyEquivalent(with: key) == true,
      island.model.phase == .expanded else { return false }
    smokeTrace("Shortcut opened the empty panel")
    try? await Task.sleep(for: .milliseconds(700))
    bar.showIsland()
    try? await Task.sleep(for: .milliseconds(300))
    return island.model.phase == .idle && !island.hasAttachedContent && !island.hasScheduledWork
  }

  // Optional on-device smoke check. A drag event alone does not prove that
  // the window moved or that the embedded page resized with its native view.
  private func verifyWindowLayout(_ web: WKWebView) async throws -> [String] {
    guard smoke, window.styleMask.contains(.resizable) else { return [] }
    let initial = window.frame
    window.makeKeyAndOrderFront(nil)
    defer { window.setFrame(initial, display: true) }
    var verified = [String]()
    for (label, target) in [
      ("moved", initial.offsetBy(dx: 16, dy: -12)),
      ("760x560", NSRect(origin: initial.origin, size: NSSize(width: 760, height: 560))),
      ("1024x740", NSRect(origin: initial.origin, size: NSSize(width: 1024, height: 740))),
      ("restored", initial),
    ] {
      window.setFrame(target, display: true)
      for _ in 0..<50 {
        try await Task.sleep(for: .milliseconds(30))
        guard window.isVisible, window.frame == target, web.window === window,
          abs(web.bounds.width - (target.width - 220)) < 1 else { continue }
        let ok = try await web.callAsyncJavaScript("""
          const page = document.querySelector('main.m-page')
          return page?.dataset.page === '0' && Math.abs(innerWidth - width) < 1 &&
            Math.abs(innerHeight - height) < 1 && page.scrollWidth <= page.clientWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth + 1
          """, arguments: ["width": web.bounds.width, "height": web.bounds.height],
          in: nil, contentWorld: .page)
        if ok as? Bool == true { verified.append(label); break }
      }
      guard verified.last == label else { break }
    }
    return verified
  }

  private func verifyDashboard(_ web: WKWebView) async throws {
    for _ in 0..<500 where !ready || !model.connected || bar?.rendered != true {
      try await Task.sleep(for: .milliseconds(30))
    }
    guard ready, model.connected, model.shared.route == "0", bar?.rendered == true,
      window.effectiveAppearance.name == .darkAqua,
      window.contentViewController is DashboardContainer
    else {
      error("The dashboard or meter did not start")
      return
    }
    let probe = try await web.callAsyncJavaScript(
      """
      const handlers = window.webkit.messageHandlers
      handlers.download.postMessage({filename: 'probe.csv', body: 'test'})
      const reminders = JSON.parse(await handlers.reminders.postMessage(JSON.stringify({op:'read'})))
      return {
        theme: document.documentElement.dataset.theme,
        cards: document.querySelectorAll('main.m-page .m-stats > button').length,
        bridge: !!handlers.download && !!handlers.nativeDashboard && !handlers.nativeGuide,
        claudeBridge: !!handlers.claudeCLI && !!handlers.claudeDesktop,
        locator: !!handlers.locateMeter,
        reminders: reminders.ok && reminders.permission === 'unknown' &&
          !reminders.reset && !reminders.threshold && !reminders.notices &&
          reminders.early === 0 && reminders.muted.length === 0
      }
      """, arguments: [:], in: nil, contentWorld: .page)
    guard var result = probe as? [String: Any], verifiedDownload else {
      error("The native dashboard bridge did not respond")
      return
    }
    let sections = DashboardPage.allCases
    if ProcessInfo.processInfo.environment["ARGUS_SMOKE_WINDOW"] == "1" {
      result["window"] = try await verifyWindowLayout(web)
    }
    result["sections"] = sections.map(\.id)
    result["search"] = DashboardSearch.find("reset", terms: model.shared.terms).contains {
      $0.place.page == .reset
    }
    var pages = [String]()
    // Exercise real sidebar and toolbar destinations. A native selection alone doesn't
    // prove React actually mounted the requested page.
    for section in sections {
      for tab in section.destinations {
        let place = DashboardPlace(page: section, tab: tab.id)
        model.open(place)
        for _ in 0..<200 where model.shared.route != place.route {
          try await Task.sleep(for: .milliseconds(20))
        }
        let route = try await web.evaluateJavaScript(
          """
          (() => {
            const page = document.querySelector('main.m-page')
            if (!page?.childElementCount) return ''
            return page.dataset.settings || page.dataset.page
          })()
          """)
        guard let current = route as? String, current == place.route, current == model.shared.route,
          model.place == place
        else {
          error("Could not display dashboard route \(place.route)")
          return
        }
        if current == "general", ProcessInfo.processInfo.environment["ARGUS_SMOKE_ACCENT"] == "1" {
          // The smoke profile is isolated. Exercise the actual WKWebView →
          // native bridge, including the palette and SVG in the signed app.
          guard DashboardAccent.presets.count == 6,
            let artwork = Bundle.main.url(forResource: "openai-blossom", withExtension: "svg"),
            NSImage(contentsOf: artwork)?.isValid == true
          else {
            error("Missing bundled accent palette or OpenAI Blossom")
            return
          }
          let target = model.shared.accentColor == "cobalt" ? "iris" : "cobalt"
          _ = try await web.callAsyncJavaScript(
            "document.querySelector('input[name=accentColor][value=' + target + ']').click()",
            arguments: ["target": target], in: nil, contentWorld: .page)
          for _ in 0..<100 where model.shared.accentColor != target {
            try await Task.sleep(for: .milliseconds(20))
          }
          guard model.shared.accentColor == target, bar?.accent == model.shared.accent else {
            error("Accent did not reach both the dashboard and the island")
            return
          }
          result["accent"] = true
        }
        pages.append(current)
      }
    }
    guard Set(pages) == DashboardPage.expectedRoutes else {
      error("Incomplete dashboard navigation")
      return
    }
    result["pages"] = pages
    let output = try JSONSerialization.data(withJSONObject: result)
    smokeTrace("Navigation complete")
    print(String(decoding: output, as: UTF8.self))
    NSApp.terminate(nil)
  }
}
@main struct Entry {
  @MainActor static func main() {
    if SmokeProfile.enabled || SmokeProfile.interactive {
      guard SmokeProfile.enabled, SmokeProfile.check(ProcessInfo.processInfo.environment,
        interactive: SmokeProfile.interactive) else {
        print("FAILED: isolated temporary smoke profile required")
        exit(1)
      }
    }
    UserDefaults.standard.register(defaults: ["menuOnly": true])
    let app = NSApplication.shared
    app.appearance = NSAppearance(named: .darkAqua)
    let delegate = MeterApp()
    app.setActivationPolicy(
      CommandLine.arguments.contains("--smoke-test")
        || UserDefaults.standard.bool(forKey: "menuOnly") ? .accessory : .regular)
    app.delegate = delegate
    app.run()
  }
}
