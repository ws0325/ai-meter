import AppKit
import SwiftUI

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
  private var pulseTask: DispatchWorkItem?
  private var expiryTask: DispatchWorkItem?
  private var manuallyOpened = false
  private var suspended = false
  private let clock: () -> Date
  private var localClick: Any?
  private var outsideClick: Any?
  private var lastScroll = -Double.infinity
  private var lastTokens: Double?
  private var lastDay: Int?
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
    pulseTask?.cancel()
    expiryTask?.cancel()
    suspended = true
    manuallyOpened = false
    model.active = []
    model.sessions = []
    model.pulse = false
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
    guard let today = value.periods.first else { return }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: value.zone) ?? .current
    let day = calendar.ordinality(of: .day, in: .era, for: now)
    defer {
      lastTokens = today.tokens
      lastDay = day
    }
    guard let previous = lastTokens, previous < today.tokens, lastDay == day,
      !reduceMotion, model.phase == .idle, model.hasCompactPanel, !model.pulse
    else { return }
    model.pulse = true
    let task = DispatchWorkItem { [weak self] in self?.model.pulse = false }
    pulseTask = task
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.1, execute: task)
  }

  func updateTools(_ summary: MeterSummary, now: Date) {
    expiryTask?.cancel()
    let ms = now.timeIntervalSince1970 * 1000
    // The service sends changes on writes. Silence has no notification. Reflect
    // its six-second stopped state locally without hiding and reopening the panel.
    var value = summary
    value.liveSessions = summary.liveSessions?.map { item in
      guard item.state.running, ms >= item.deadline else { return item }
      return .init(
        provider: item.provider, model: item.model, state: .stopped,
        tokensPerSecond: item.tokensPerSecond, sessionTokens: item.sessionTokens,
        elapsedSeconds: item.elapsed(at: now), updatedAt: item.deadline)
    }
    let sessions = (value.liveSessions ?? []).filter { $0.visible(at: now) }.sorted { a, b in
      if a.state.running != b.state.running { return a.state.running }
      return a.updatedAt > b.updatedAt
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
    guard !test, let until = deadlines.filter({ $0 > ms }).min() else {
      return
    }
    let task = DispatchWorkItem { [weak self] in
      guard let self, !self.shuttingDown, !self.suspended, self.bar.islandEnabled,
        let value = self.bar.summary
      else { return }
      self.updateTools(value, now: self.clock())
    }
    expiryTask = task
    DispatchQueue.main.asyncAfter(deadline: .now() + (until - ms) / 1000 + 0.02, execute: task)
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
    manuallyOpened = manual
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
