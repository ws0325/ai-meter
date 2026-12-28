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

// Shares the island's deadline timer. The dashboard must not inherit the
// island's pinned-provider filter or its manually expanded final frame.
@MainActor final class LiveSessionFeed: ObservableObject {
  @Published fileprivate(set) var sessions: [MeterSummary.LiveSession] = []
}

// The panel has the bounds of the current presentation only. An idle island never
// owns a transparent dashboard-sized hit area or an always-on pointer monitor.
@MainActor final class MeterIsland: NSResponder {
  let model: IslandModel
  let liveActivity = LiveSessionFeed()
  private let bar: MeterBar
  private let panel: IslandPanel
  private var host: IslandCanvas?
  private var edge: NSTrackingArea?
  private var buttonEdge: NSTrackingArea?
  private var hoverTask: DispatchWorkItem?
  private var expiryTask: DispatchSourceTimer?
  private(set) var nextExpiry: Double?
  #if ISLAND_TESTS
    private(set) var presentationCount = 0
  #endif
  private typealias Session = MeterSummary.LiveSession
  private struct Occupancy {
    let minimumUntil: Double
    var sample: Session
  }
  private var occupied: [String: Occupancy] = [:]
  private var dismissed: [String: (workEnd: Double, leaseEnd: Double)] = [:]
  private var manuallyOpened = false
  private var suspended = false
  private let clock: () -> Date
  private var localClick: Any?
  private var outsideClick: Any?
  var isAccentClick: ((NSEvent) async -> Bool)?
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
    let state = IslandModel(placement: placement, preferences: bar.displayDefaults)
    state.preferencesConfig = bar.islandPreferences
    model = state
    panel = IslandPanel(
      contentRect: placement.rect(.idle),
      styleMask: [.borderless, .nonactivatingPanel],
      backing: .buffered, defer: false)
    super.init()
    model.onDismiss = { [weak self] in self?.dismiss($0) }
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
    occupied.removeAll()
    if shuttingDown || !bar.islandEnabled { dismissed.removeAll() }
    model.active = []
    model.sessions = []
    liveActivity.sessions = []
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
    guard bar.islandEnabled, !suspended, !shuttingDown else { return }
    // Keep the controls under the pointer when unpinning the last idle provider.
    if model.phase == .expanded { manuallyOpened = true }
    if let value = bar.summary {
      receive(value)
    } else {
      model.active = bar.islandPreferences.slots(for: [])
      transition(model.phase)
    }
  }

  func receive(_ value: MeterSummary) {
    guard !shuttingDown else { return }
    // The menu can open the panel even while the island itself is turned off.
    guard bar.islandEnabled, !suspended else { return list(value) }
    let title = tr("Argus AI Usage 灵动岛")
    if panel.title != title { panel.title = title }
    let now = clock()
    updateTools(value, now: now)
    var nextHistory = model.history
    nextHistory.observe(value, now: now)
    if model.history != nextHistory { model.history = nextHistory }
  }

  // Only suppress this turn, on this Mac, until its lease expires. A fresh
  // turn on the same session is eligible immediately. Nothing is persisted.
  private func identity(_ sample: Session) -> String {
    sample.sessionKey ?? "legacy|\(sample.provider)|\(sample.model)|\(sample.workEnd)"
  }

  private func dismiss(_ sample: Session) {
    guard let summary = bar.summary, !shuttingDown, bar.islandEnabled else { return }
    let key = identity(sample)
    dismissed[key] = (sample.workEnd, sample.leaseEnd)
    occupied.removeValue(forKey: key)
    updateTools(summary, now: clock())
  }

  private func residents(_ input: [Session], now: Date) -> [Session] {
    let ms = now.timeIntervalSince1970 * 1000
    dismissed = dismissed.filter { $0.value.leaseEnd > ms }
    var next = [String: Occupancy]()
    var missing = occupied
    var result = [Session]()
    for raw in input {
      var sample = raw.islandState(at: ms)
      let key = identity(sample)
      let previous = missing.removeValue(forKey: key)
      if let hidden = dismissed[key] {
        if sample.workEnd <= hidden.workEnd || sample.exited { continue }
        dismissed.removeValue(forKey: key)
      }
      guard sample.visible(at: now) || previous != nil else { continue }
      // Start this floor once, never on a poll, heartbeat or visual change.
      // Never prolong an expired approval after wake, or a confirmed CLI exit.
      var floor = previous?.minimumUntil ?? ms + Session.minimumLease
      if sample.exited || sample.state == .awaiting { floor = min(floor, sample.leaseEnd) }
      if sample.leaseEnd < floor { sample.leaseUntil = floor }
      guard sample.visible(at: now) else { continue }
      next[key] = Occupancy(minimumUntil: floor, sample: sample)
      result.append(sample)
    }
    // A transient gap in the service snapshot must not bounce the notch.
    // Skip this fallback for old payloads that cannot identify separate turns.
    for (key, seat) in missing where seat.sample.sessionKey != nil && seat.minimumUntil > ms {
      var sample = seat.sample.islandState(at: ms)
      sample.leaseUntil = seat.minimumUntil
      next[key] = seat
      result.append(sample)
    }
    occupied = next
    return result
  }

  func updateTools(_ summary: MeterSummary, now: Date) {
    let ms = now.timeIntervalSince1970 * 1000
    var value = summary
    if let samples = summary.liveSessions {
      value.liveSessions = residents(samples, now: now)
    } else {
      occupied.removeAll()
    }
    let config = model.preferencesConfig
    // Concurrent writers alternate timestamps on every flush. Keep existing
    // running cards in place, even if the service sends them in reverse order.
    var order: [String: Int] = [:]
    for (index, item) in liveActivity.sessions.enumerated() where item.state.priority == 2 {
      if let key = item.sessionKey { order[key] = index }
    }
    var sessions = (value.liveSessions ?? []).sorted { a, b in
      if a.state.priority != b.state.priority { return a.state.priority > b.state.priority }
      if a.state.priority == 2 {
        let left = a.sessionKey.flatMap { order[$0] } ?? Int.max
        let right = b.sessionKey.flatMap { order[$0] } ?? Int.max
        if left != right { return left < right }
      }
      return a.updatedAt > b.updatedAt
    }
    if sessions != liveActivity.sessions { liveActivity.sessions = sessions }
    if config.mode == .pinned {
      sessions = sessions.filter { item in item.tool.map(config.pinned.contains) == true }
    }
    // An intentional expansion stays open, but expired cards never keep
    // a seat, a timer, or an outdated session alive.
    if sessions != model.sessions { model.sessions = sessions }
    let tools = IslandProvider.top(
      value, at: now, preferences: config, keeping: model.active)
    if tools != model.active {
      let wasEmpty = model.active.isEmpty
      model.active = tools
      if !wasEmpty && tools.isEmpty && !manuallyOpened {
        collapseToHidden()
      } else if model.phase != .expanded {
        // Expanded content observes the model directly. Replacing its view
        // tree on a slot change would discard scroll and keyboard focus.
        transition(model.phase)
      }
    }
    list(summary)
    // One deadline for the next change. No extra periodic work when idle.
    let deadlines = value.liveSessions?.map(\.deadline) ?? value.activeTools?.map(\.until) ?? []
    scheduleExpiry(at: deadlines.filter { $0 > ms }.min())
  }

  // Follow the accounts on this Mac. The first reading or a new account can add
  // a row to an open panel. Nothing else ever resizes it.
  private func list(_ summary: MeterSummary) {
    let linked = IslandProvider.allCases.filter { $0.account(summary)?.linked == true }
    if linked != model.linked { model.linked = linked }
    if model.phase == .expanded, let shown = host?.pose, shown.rows != model.rows {
      transition(.expanded)
    }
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
      let now = self.clock()
      self.updateTools(value, now: now)
      self.bar.render(at: now)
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
    model.page = .quota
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
    #if ISLAND_TESTS
      presentationCount += 1
    #endif
    hoverTask?.cancel()
    let animated = animate && !reduceMotion
    if phase != .expanded {
      manuallyOpened = false
      removeMonitors()
    }
    if !test, phase != .idle { model.reloadDisplayPreferences() }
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
        // WebKit receives mouse-down before the swatch change reaches the native bridge.
        Task { @MainActor [weak self] in
          guard let self, self.model.phase == .expanded else { return }
          if await self.isAccentClick?(event) != true { self.collapse() }
        }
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
