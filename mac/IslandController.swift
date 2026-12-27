import AppKit
import SwiftUI

extension MeterSummary.LiveSession {
  // Project a service snapshot onto the local wall clock. The legacy 60 s
  // activity window is never a heartbeat, even if an older service sent it.
  fileprivate func islandState(at ms: Double) -> Self {
    let hold: Double = 2_200
    let quiet: Double
    let final: MeterSummary.SessionState
    switch tool {
    case .gemini, .kimi, .qwen:
      quiet = 3_200
      final = .completed
    default:
      quiet = state == .streaming ? 4_000 : 18_000
      final = state == .streaming ? .completed : .stopped
    }
    let limit = updatedAt + (state.running ? quiet : hold)
    let end = min(until ?? limit, limit)
    guard state.running, ms >= end else {
      var current = self
      current.until = end
      return current
    }
    // Freeze at the actual deadline even if the app resumed from sleep later.
    return .init(
      provider: provider, model: model, state: final,
      tokensPerSecond: tokensPerSecond, sessionTokens: sessionTokens,
      elapsedSeconds: elapsedSeconds + max(0, end - updatedAt) / 1000,
      updatedAt: end, until: end + hold)
  }
}

@MainActor private final class IslandPanel: NSPanel {
  weak var owner: MeterIsland?
  override var canBecomeKey: Bool { owner?.model.phase == .expanded }
  override var canBecomeMain: Bool { false }
  override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
    frameRect
  }
  override func sendEvent(_ event: NSEvent) {
    if owner?.handle(event) == true { return }
    super.sendEvent(event)
  }
}

// The panel has the bounds of the current presentation only. An idle island never
// owns a transparent dashboard-sized hit area or an always-on pointer monitor.
@MainActor final class MeterIsland: NSResponder {
  let model: IslandModel
  private let bar: MeterBar
  private let panel: IslandPanel
  private var host: IslandCanvas?
  private var edge: NSTrackingArea?
  private var buttonEdge: NSTrackingArea?
  private var hoverTask: DispatchWorkItem?
  private var expiryTask: DispatchSourceTimer?
  private(set) var nextExpiry: Double?
  private var manuallyOpened = false
  private var suspended = false
  private let clock: () -> Date
  private var localClick: Any?
  private var outsideClick: Any?
  private var lastScroll = -Double.infinity
  private var suppressed = false
  private var shuttingDown = false
  private let test: Bool
  private var reduceMotion: Bool {
    NSWorkspace.shared.accessibilityDisplayShouldReduceMotion || test
  }

  static func placement(for bar: MeterBar) -> IslandPlacement? {
    let screens = NSScreen.screens
    if let screen = screens.first(where: {
      $0.safeAreaInsets.top > 0 && $0.auxiliaryTopLeftArea != nil && $0.auxiliaryTopRightArea != nil
    }) {
      return IslandPlacement(
        frame: screen.frame, visible: screen.visibleFrame,
        inset: screen.safeAreaInsets.top, left: screen.auxiliaryTopLeftArea,
        right: screen.auxiliaryTopRightArea, anchor: nil)
    }
    let status = bar.islandButton?.window
    guard let screen = status?.screen ?? NSScreen.main ?? screens.first else { return nil }
    let anchor = bar.visibleOnScreen ? status?.frame : nil
    return IslandPlacement(
      frame: screen.frame, visible: screen.visibleFrame,
      inset: 0, left: nil, right: nil, anchor: anchor)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("Use init(bar:placement:)") }

  init(
    bar: MeterBar, placement: IslandPlacement, test: Bool = false,
    clock: @escaping () -> Date = Date.init
  ) {
    self.clock = clock
    self.bar = bar
    self.test = test
    let state = IslandModel(placement: placement, preferences: test ? nil : .standard)
    state.preferencesConfig = bar.islandPreferences
    model = state
    panel = IslandPanel(
      contentRect: placement.rect(.idle),
      styleMask: [.borderless, .nonactivatingPanel],
      backing: .buffered, defer: false)
    super.init()
    panel.owner = self
    panel.title = tr("Argus AI Usage 灵动岛")
    panel.level = NSWindow.Level(rawValue: NSWindow.Level.statusBar.rawValue + 1)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = false
    panel.animationBehavior = .none
    panel.hidesOnDeactivate = false
    panel.isReleasedWhenClosed = false
    panel.acceptsMouseMovedEvents = false
    panel.isMovable = false
    panel.collectionBehavior = [
      .canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle,
    ]
    bar.island = self
    if test {
      preferencesChanged()
      return
    }
    NotificationCenter.default.addObserver(
      self, selector: #selector(relocate),
      name: NSApplication.didChangeScreenParametersNotification, object: nil)
    for name in [
      NSWorkspace.didWakeNotification, NSWorkspace.activeSpaceDidChangeNotification,
      NSWorkspace.sessionDidBecomeActiveNotification,
    ] {
      NSWorkspace.shared.notificationCenter.addObserver(
        self, selector: #selector(relocate), name: name, object: nil)
    }
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(orderOut),
      name: NSWorkspace.sessionDidResignActiveNotification, object: nil)
    relocate()
  }

  // Don't retain a SwiftUI view tree while the island is hidden. Menu-bar-only
  // launches and Macs without a notch pay for a view only after an actual reveal.
  private func attachContent() {
    guard host == nil else { return }
    let host = IslandCanvas(frame: CGRect(origin: .zero, size: panel.frame.size))
    self.host = host
    host.autoresizingMask = [.width, .height]
    panel.contentView = host
    let tracking = makeTracking()
    host.addTrackingArea(tracking)
    edge = tracking
  }
  private func releaseContent() {
    guard let host else { return }
    host.cancel()
    if let edge { host.removeTrackingArea(edge) }
    self.edge = nil
    self.host = nil
    panel.contentView = nil
  }
  var hasAttachedContent: Bool { host != nil }
  private func makeTracking() -> NSTrackingArea {
    NSTrackingArea(
      rect: .zero, options: [.activeAlways, .mouseEnteredAndExited, .inVisibleRect],
      owner: self, userInfo: nil)
  }
  func stop() {
    shuttingDown = true
    orderOut()
    if let buttonEdge { bar.islandButton?.removeTrackingArea(buttonEdge) }
    NSWorkspace.shared.notificationCenter.removeObserver(self)
    NotificationCenter.default.removeObserver(self)
    panel.owner = nil
    bar.island = nil
    panel.close()
  }
  @objc func orderOut() {
    hoverTask?.cancel()
    scheduleExpiry(at: nil)
    suspended = true
    manuallyOpened = false
    model.active = []
    model.sessions = []
    model.phase = .idle
    removeMonitors()
    panel.orderOut(nil)
    releaseContent()
  }
  @objc func relocate() {
    guard !shuttingDown else { return }
    if let buttonEdge {
      bar.islandButton?.removeTrackingArea(buttonEdge)
      self.buttonEdge = nil
    }
    guard let layout = test ? model.placement : Self.placement(for: bar) else {
      orderOut()
      return
    }
    if model.placement != layout { model.placement = layout }
    if !bar.islandEnabled {
      orderOut()
      model.history = IslandHistory()
      // Disabling activity tracking must not disable the menu bar shortcut.
      suspended = false
      return
    }
    suspended = false
    if layout.statusAnchored, let button = bar.islandButton {
      let tracking = makeTracking()
      button.addTrackingArea(tracking)
      buttonEdge = tracking
    }
    suppressed = false
    transition(.idle, animate: false)
    preferencesChanged()
  }

  func preferencesChanged() {
    if model.preferencesConfig != bar.islandPreferences {
      model.preferencesConfig = bar.islandPreferences
    }
    if !model.pages.contains(model.page) { model.page = .tokens }
    guard bar.islandEnabled, !suspended, !shuttingDown else { return }
    // Keep the controls under the pointer when unpinning the last idle provider.
    if model.phase == .expanded { manuallyOpened = true }
    if let value = bar.summary {
      receive(value)
    } else {
      model.active = bar.islandPreferences.mode == .pinned ? bar.islandPreferences.pinned : []
      transition(model.phase)
    }
  }

  func receive(_ value: MeterSummary) {
    guard bar.islandEnabled, !suspended, !shuttingDown else { return }
    let title = tr("Argus AI Usage 灵动岛")
    if panel.title != title { panel.title = title }
    let now = clock()
    updateTools(value, now: now)
    var nextHistory = model.history
    nextHistory.observe(value, now: now)
    if model.history != nextHistory { model.history = nextHistory }
  }

  func updateTools(_ summary: MeterSummary, now: Date) {
    let ms = now.timeIntervalSince1970 * 1000
    var value = summary
    value.liveSessions = summary.liveSessions?.map { $0.islandState(at: ms) }
    var sessions = (value.liveSessions ?? []).filter { $0.visible(at: now) }.sorted { a, b in
      if a.state.running != b.state.running { return a.state.running }
      return a.updatedAt > b.updatedAt
    }
    // Keep the last result readable while the user is looking at the panel.
    // It must not keep a wing, an elapsed timer or a deadline alive.
    if sessions.isEmpty, model.phase == .expanded, model.page == .live {
      let last = model.sessions.map { $0.islandState(at: ms) }
      if last.allSatisfy({ !$0.state.running }) { sessions = last }
    }
    if sessions != model.sessions { model.sessions = sessions }
    let list = IslandProvider.top(value, at: now, preferences: model.preferencesConfig)
    if list != model.active {
      let wasEmpty = model.active.isEmpty
      let hadQuota = model.pages.contains(.quota)
      model.active = list
      if !hadQuota && model.pages.contains(.quota) && model.page == .tokens { model.page = .quota }
      if !model.pages.contains(model.page) { model.page = .tokens }
      if !wasEmpty && list.isEmpty && !manuallyOpened {
        collapseToHidden()
      } else {
        transition(model.phase)
      }
    }
    // One deadline for the next change. No extra periodic work when idle.
    let deadlines = value.liveSessions?.map(\.deadline) ?? value.activeTools?.map(\.until) ?? []
    scheduleExpiry(at: deadlines.filter { $0 > ms }.min())
  }

  private func scheduleExpiry(at deadline: Double?) {
    guard deadline != nextExpiry else { return }
    expiryTask?.cancel()
    expiryTask = nil
    nextExpiry = deadline
    guard !test, let until = deadline else { return }
    let timer = DispatchSource.makeTimerSource(flags: .strict, queue: .main)
    timer.setEventHandler { [weak self] in
      guard let self, self.nextExpiry == until else { return }
      self.scheduleExpiry(at: nil)
      guard !self.shuttingDown, !self.suspended, self.bar.islandEnabled,
        let value = self.bar.summary
      else { return }
      self.updateTools(value, now: self.clock())
    }
    // Account for layout work done since receipt instead of adding it to the timeout.
    let delay = max(0, until / 1000 - clock().timeIntervalSince1970)
    timer.schedule(deadline: .now() + delay, leeway: .milliseconds(1))
    expiryTask = timer
    timer.activate()
  }
  private func collapseToHidden() {
    suppressed = false
    transition(.idle)
  }

  override func mouseEntered(with event: NSEvent) {
    hoverTask?.cancel()
    guard !suppressed, !model.active.isEmpty, bar.islandEnabled,
      model.phase == .idle
    else { return }
    let task = DispatchWorkItem { [weak self] in self?.preview() }
    hoverTask = task
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.075, execute: task)
  }
  override func mouseExited(with event: NSEvent) {
    suppressed = false
    hoverTask?.cancel()
    guard model.phase == .preview else { return }
    let task = DispatchWorkItem { [weak self] in
      guard let self, self.model.phase == .preview else { return }
      let point = NSEvent.mouseLocation
      if self.panel.frame.contains(point) || self.model.placement.anchor?.contains(point) == true {
        return
      }
      self.collapse()
    }
    hoverTask = task
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: task)
  }
  func preview() {
    guard !model.active.isEmpty, !suspended, model.phase == .idle,
      bar.islandEnabled
    else { return }
    if model.placement.statusAnchored, let placement = Self.placement(for: bar), !test {
      model.placement = placement
    }
    transition(.preview)
  }
  func expand(manual: Bool = false) {
    guard !shuttingDown, !suspended, manual || (bar.islandEnabled && !model.active.isEmpty) else {
      return
    }
    // A click on a wing is just as intentional as the menu or keyboard shortcut.
    manuallyOpened = manual || bar.summary?.liveSessions != nil
    if !test, let placement = Self.placement(for: bar), model.placement != placement {
      model.placement = placement
    }
    if !model.pages.contains(model.page) { model.page = .tokens }
    if model.sessions.contains(where: { $0.state.running }) { model.page = .live }
    transition(.expanded)
    if !test { bar.refreshForIsland() }
  }
  func collapse() {
    guard !shuttingDown else { return }
    hoverTask?.cancel()
    if model.phase == .idle { return }
    if model.phase == .expanded {
      let now = clock()
      let current = model.sessions.filter { $0.visible(at: now) }
      if current != model.sessions { model.sessions = current }
    }
    suppressed =
      !test
      && model.placement.rect(.idle, count: model.providers.count).contains(NSEvent.mouseLocation)
    transition(.idle)
  }
  private func transition(_ phase: IslandPhase, animate: Bool = true) {
    hoverTask?.cancel()
    let animated = animate && !reduceMotion
    if phase != .expanded {
      manuallyOpened = false
      removeMonitors()
    }
    if !test, phase != .idle {
      let relative = UserDefaults.standard.object(forKey: "relativeReset") as? Bool ?? true
      if relative != model.relative { model.relative = relative }
    }
    if model.phase != phase { model.phase = phase }
    let hidden = phase == .idle && !model.hasCompactPanel
    if hidden && (host == nil || !animated) {
      panel.orderOut(nil)
      releaseContent()
      return
    }
    attachContent()
    panel.ignoresMouseEvents = hidden
    panel.hasShadow = !animated && (phase != .idle || !model.placement.hasNotch)
    host?.present(
      hidden ? nil : IslandPose(model), panel: panel, data: bar, model: model, animate: animated
    ) { [weak self] in
      guard let self else { return }
      if hidden {
        self.panel.orderOut(nil)
        self.releaseContent()
      } else {
        self.panel.hasShadow = phase != .idle || !self.model.placement.hasNotch
        self.panel.invalidateShadow()
      }
    }
    if hidden { return }
    guard !test else { return }
    panel.orderFrontRegardless()
    if phase == .expanded {
      panel.makeKey()
      monitorOutsideClicks()
    } else if panel.isKeyWindow {
      panel.resignKey()
    }
  }
  private func monitorOutsideClicks() {
    guard outsideClick == nil else { return }
    let types: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown]
    outsideClick = NSEvent.addGlobalMonitorForEvents(matching: types) { [weak self] _ in
      self?.collapse()
    }
    localClick = NSEvent.addLocalMonitorForEvents(matching: types) { [weak self] event in
      // Let the status button decide on mouse-up. Closing on mouse-down would reopen it.
      if let self, event.window !== self.panel, event.window !== self.bar.islandButton?.window {
        self.collapse()
      }
      return event
    }
  }
  private func removeMonitors() {
    if let outsideClick { NSEvent.removeMonitor(outsideClick) }
    if let localClick { NSEvent.removeMonitor(localClick) }
    outsideClick = nil
    localClick = nil
  }
  func handle(_ event: NSEvent) -> Bool {
    if event.type == .leftMouseDown {
      if model.phase != .expanded {
        expand()
        return true
      }
      if event.modifierFlags.contains(.command), model.page == .quota {
        model.cycleChart()
        return true
      }
    }
    guard model.phase == .expanded else { return false }
    if event.type == .scrollWheel {
      guard event.momentumPhase.isEmpty,
        abs(event.scrollingDeltaX) > max(1.2, abs(event.scrollingDeltaY)),
        event.timestamp - lastScroll > 0.48
      else { return false }
      lastScroll = event.timestamp
      model.movePage(event.scrollingDeltaX < 0 ? 1 : -1)
      return true
    }
    if event.type == .keyDown {
      switch event.keyCode {
      case 53:
        collapse()
        return true
      case 123:
        model.movePage(-1)
        return true
      case 124:
        model.movePage(1)
        return true
      case 8
      where model.page == .quota
        && event.modifierFlags.intersection([.command, .option, .control]).isEmpty:
        model.cycleChart()
        return true
      default: break
      }
    }
    return false
  }

  var currentFrame: CGRect { panel.frame }
  var monitoringClicks: Bool { outsideClick != nil || localClick != nil }
}
