import AppKit
import SwiftUI

@MainActor private class IslandPanel: NSPanel {
  weak var owner: MeterIsland?
  private var pressedAt: CGFloat?
  private var dragged = false
  override var canBecomeKey: Bool {
    guard let model = owner?.model else { return false }
    return model.phase == .expanded && !model.panelPinned
  }
  override var canBecomeMain: Bool { false }
  override func becomeKey() {
    super.becomeKey()
    // Opening via mouse or shortcut must not leave a keyboard focus ring
    // around the first tab. The first Tab press enters the normal key loop.
    makeFirstResponder(nil)
  }
  override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
    frameRect
  }
  override func sendEvent(_ event: NSEvent) {
    if owner?.handle(event) == true { return }
    // AppKit can lose SwiftUI's focus proxies when glass wells are inserted
    // or replaced on a tab change. Refresh the loop before Tab / Shift-Tab.
    if event.type == .keyDown && event.keyCode == 48 { recalculateKeyViewLoop() }
    // SwiftUI still clicks a wide button when a drag ends inside the same
    // row. End that press outside the controls, even if the pointer returned.
    if event.type == .leftMouseDown {
      pressedAt = event.locationInWindow.x
      dragged = false
    } else if event.type == .leftMouseDragged, let pressedAt {
      if abs(event.locationInWindow.x - pressedAt) > 6 { dragged = true }
    } else if event.type == .leftMouseUp {
      pressedAt = nil
      if dragged, let cancelled = NSEvent.mouseEvent(
        with: .leftMouseUp, location: CGPoint(x: -40, y: -40), modifierFlags: event.modifierFlags,
        timestamp: event.timestamp, windowNumber: windowNumber, context: nil,
        eventNumber: event.eventNumber, clickCount: event.clickCount, pressure: 0)
      {
        dragged = false
        super.sendEvent(cancelled)
        return
      }
    }
    super.sendEvent(event)
    if event.type == .leftMouseUp && firstResponder !== self { makeFirstResponder(nil) }
  }

  static func make(_ rect: CGRect) -> IslandPanel {
    let mask: NSWindow.StyleMask = [.borderless, .nonactivatingPanel]
    // As in DashboardWindow, use only the appearance hook, never pretend
    // to have input focus. Fall back if AppKit changes the private getter.
    if #available(macOS 26.0, *),
      let getter = class_getInstanceMethod(NSPanel.self, NSSelectorFromString("_hasActiveAppearance")),
      method_getNumberOfArguments(getter) == 2, let type = method_getTypeEncoding(getter),
      type.pointee == CChar(UInt8(ascii: "B")) || type.pointee == CChar(UInt8(ascii: "c"))
    {
      return ClearIslandPanel(contentRect: rect, styleMask: mask, backing: .buffered, defer: false)
    }
    return IslandPanel(contentRect: rect, styleMask: mask, backing: .buffered, defer: false)
  }
}

@MainActor private final class ClearIslandPanel: IslandPanel {
  @objc(_hasActiveAppearance) private func activeGlassAppearance() -> Bool { true }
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
  private var trackingHotZone = false
  private var buttonEdge: NSTrackingArea?
  private var hoverTask: DispatchWorkItem?
  private var expiryTask: DispatchSourceTimer?
  private(set) var nextExpiry: Double?
  #if ISLAND_TESTS
    private(set) var presentationCount = 0
    var testPanel: NSPanel { panel }
    var watchingEscape: Bool { escapeCheck != nil }
    var testDisplays: (() -> IslandPlacement?)?
    var testRunEffects = false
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
  private var waitingFor = Set<Notification.Name>()
  private var displays = Set<NSNumber>()
  private let clock: () -> Date
  private let readEscape: (() -> Bool)?
  private let pointerPressed: () -> Bool
  private let pointerLocation: () -> NSPoint
  private var pointerInside: Bool { panel.frame.contains(pointerLocation()) }
  private var escapeWasDown = false
  private var localClick: Any?
  private var outsideClick: Any?
  private var escapeCheck: DispatchSourceTimer?
  var isAccentClick: ((NSEvent) async -> Bool)?
  private var suppressed = false
  private var shuttingDown = false
  private let test: Bool
  private var effectsEnabled: Bool {
    #if ISLAND_TESTS
      if testRunEffects { return true }
    #endif
    return !test
  }
  private var reduceMotion: Bool {
    NSWorkspace.shared.accessibilityDisplayShouldReduceMotion || !effectsEnabled
  }

  static func placement(for bar: MeterBar) -> IslandPlacement? {
    let screens = NSScreen.screens
    let status = bar.islandButton?.window
    let settings = bar.islandPreferences
    let placements = screens.map { screen in
      let anchor = status?.screen == screen && bar.visibleOnScreen ? status?.frame : nil
      return IslandPlacement(
        frame: screen.frame, visible: screen.visibleFrame, inset: screen.safeAreaInsets.top,
        left: screen.auxiliaryTopLeftArea, right: screen.auxiliaryTopRightArea,
        anchor: anchor, position: settings.noNotch)
    }
    return IslandPlacement.select(
      placements, main: NSScreen.main.flatMap { screens.firstIndex(of: $0) },
      status: status?.screen.flatMap { screens.firstIndex(of: $0) }, target: settings.display)
  }

  private func placement() -> IslandPlacement? {
    #if ISLAND_TESTS
      if let testDisplays { return testDisplays() }
    #endif
    return test ? model.placement : Self.placement(for: bar)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("Use init(bar:placement:)") }

  init(
    bar: MeterBar, placement: IslandPlacement, test: Bool = false,
    clock: @escaping () -> Date = Date.init, readEscape: (() -> Bool)? = nil,
    pointerPressed: @escaping () -> Bool = { NSEvent.pressedMouseButtons != 0 },
    pointerLocation: @escaping () -> NSPoint = { NSEvent.mouseLocation }
  ) {
    self.clock = clock
    self.pointerPressed = pointerPressed
    self.pointerLocation = pointerLocation
    self.readEscape = test ? readEscape : { CGEventSource.keyState(.combinedSessionState, key: 53) }
    self.bar = bar
    self.test = test
    let state = IslandModel(placement: placement, preferences: bar.displayDefaults)
    state.preferencesConfig = bar.islandPreferences
    model = state
    panel = IslandPanel.make(placement.hoverZone)
    super.init()
    model.onDismiss = { [weak self] in self?.dismiss($0) }
    panel.owner = self
    panel.title = tr("QuotaWink 灵动岛")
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
      relocate()
      return
    }
    displays = Self.displayNumbers
    NotificationCenter.default.addObserver(
      self, selector: #selector(screenParametersChanged),
      name: NSApplication.didChangeScreenParametersNotification, object: nil)
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(workspaceChanged(_:)),
      name: NSWorkspace.activeSpaceDidChangeNotification, object: nil)
    for (pause, resume) in Self.sessionEvents {
      let center = pause == Self.screenLocked
        ? DistributedNotificationCenter.default() : NSWorkspace.shared.notificationCenter
      for name in [pause, resume] {
        center.addObserver(self, selector: #selector(workspaceChanged(_:)), name: name, object: nil)
      }
    }
    relocate()
  }

  private static let screenLocked = Notification.Name("com.apple.screenIsLocked")
  private static let sessionEvents: [Notification.Name: Notification.Name] = [
    screenLocked: Notification.Name("com.apple.screenIsUnlocked"),
    NSWorkspace.willSleepNotification: NSWorkspace.didWakeNotification,
    NSWorkspace.screensDidSleepNotification: NSWorkspace.screensDidWakeNotification,
    NSWorkspace.sessionDidResignActiveNotification: NSWorkspace.sessionDidBecomeActiveNotification,
  ]
  @objc func workspaceChanged(_ note: Notification) {
    if let wake = Self.sessionEvents[note.name] {
      waitingFor.insert(wake)
      orderOut()
    } else if note.name == NSWorkspace.activeSpaceDidChangeNotification {
      if !model.panelPinned { relocate() }
    } else if waitingFor.remove(note.name) != nil {
      relocate()
    }
  }

  private static var displayNumbers: Set<NSNumber> {
    Set(NSScreen.screens.compactMap { $0.deviceDescription[.init("NSScreenNumber")] as? NSNumber })
  }
  @objc private func screenParametersChanged() {
    let next = Self.displayNumbers
    let disconnected = !displays.isSubset(of: next)
    displays = next
    displayChanged(disconnected: disconnected)
  }
  func displayChanged(disconnected: Bool) {
    // Switching into a full-screen app can also change the visible frame.
    if disconnected || !model.panelPinned || placement()?.frame != model.placement.frame {
      relocate()
    }
  }

  // The same panel alternates between a transparent tracking area and the
  // visible canvas. It never keeps an offscreen SwiftUI tree or a global
  // mouse monitor. The tracking area receives enter/exit even in click-through
  // windows; do not set the window's alpha to zero.
  private func track(_ view: NSView) {
    if let edge { panel.contentView?.removeTrackingArea(edge) }
    panel.contentView = view
    view.autoresizingMask = [.width, .height]
    let tracking = makeTracking()
    view.addTrackingArea(tracking)
    edge = tracking
  }
  private func attachContent() {
    guard host == nil else { return }
    let host = IslandCanvas(frame: CGRect(origin: .zero, size: panel.frame.size))
    self.host = host
    trackingHotZone = false
    track(host)
  }
  private func releaseContent() {
    host?.cancel()
    host = nil
    trackingHotZone = false
    if let edge { panel.contentView?.removeTrackingArea(edge) }
    edge = nil
    panel.contentView = nil
  }
  private func rest() {
    cancelHover()
    scheduleExpiry(at: nil)
    if !bar.islandEnabled || suspended || shuttingDown {
      panel.orderOut(nil)
      releaseContent()
      return
    }
    panel.ignoresMouseEvents = true
    panel.hasShadow = false
    if panel.isKeyWindow { panel.resignKey() }
    if !trackingHotZone {
      releaseContent()
      track(NSView(frame: CGRect(origin: .zero, size: model.placement.hoverZone.size)))
      trackingHotZone = true
    }
    panel.setFrame(model.placement.hoverZone, display: false)
    if !test && !panel.isVisible { panel.orderFrontRegardless() }
  }
  var hasAttachedContent: Bool { host != nil }
  var hasScheduledWork: Bool {
    hoverTask != nil || expiryTask != nil || escapeCheck != nil || host?.isAnimating == true
  }
  private func makeTracking() -> NSTrackingArea {
    NSTrackingArea(
      rect: .zero, options: [.activeAlways, .mouseEnteredAndExited, .inVisibleRect],
      owner: self, userInfo: nil)
  }
  func stop() {
    shuttingDown = true
    orderOut()
    if let buttonEdge { bar.islandButton?.removeTrackingArea(buttonEdge) }
    DistributedNotificationCenter.default().removeObserver(self)
    NSWorkspace.shared.notificationCenter.removeObserver(self)
    NotificationCenter.default.removeObserver(self)
    panel.owner = nil
    bar.island = nil
    panel.close()
  }
  @objc func orderOut() {
    cancelHover()
    clearPin()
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
    guard !shuttingDown, waitingFor.isEmpty else { return }
    cancelHover()
    if let buttonEdge {
      bar.islandButton?.removeTrackingArea(buttonEdge)
      self.buttonEdge = nil
    }
    guard let layout = placement() else {
      orderOut()
      return
    }
    if model.placement != layout { model.placement = layout }
    model.preferencesConfig = bar.islandPreferences
    if !test { IslandHaloView.prepare(size: layout.mark) }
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
    let previous = model.preferencesConfig
    if previous != bar.islandPreferences {
      model.preferencesConfig = bar.islandPreferences
      if previous.display != bar.islandPreferences.display
        || previous.noNotch != bar.islandPreferences.noNotch {
        relocate()
        return
      }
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
    if model.phase == .expanded { model.holdUsageOrder(value) }
    // The menu can open the panel even while the island itself is turned off.
    guard bar.islandEnabled, !suspended else { return list(value) }
    let title = tr("QuotaWink 灵动岛")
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
    if model.phase == .expanded && summary.liveSessions != nil { manuallyOpened = true }
    let lostLastTool = !model.active.isEmpty && tools.isEmpty
    if tools != model.active { model.active = tools }
    if (lostLastTool && !manuallyOpened && !model.panelPinned)
      || (model.phase == .preview && !model.canPreview) {
      collapseToHidden()
    } else if model.phase != .expanded {
      // A change of words can grow a wing without changing its occupant.
      // Keep the existing view (and its lamp) when the geometry is identical.
      let hidden = model.phase == .idle && !model.hasCompactPanel
      if hidden ? !trackingHotZone : host?.pose != IslandPose(model) {
        transition(model.phase)
      }
    }
    list(summary)
    // Waiting and stopped items can still be read on the live page. At rest
    // there is no timer: recompute the deadlines before the next reveal.
    let deadlines = value.liveSessions?.map(\.deadline) ?? value.activeTools?.map(\.until) ?? []
    let next = deadlines.filter { $0 > ms }.min()
    scheduleExpiry(at: model.phase != .idle || model.hasCompactPanel ? next : nil)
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
    guard effectsEnabled, let until = deadline else { return }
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
    // Replacing the view under a stationary pointer can send a second
    // mouseEntered. A dismiss must last until the pointer really leaves.
    suppressed = model.placement.hoverZone.contains(pointerLocation())
    transition(.idle)
  }

  private func cancelHover() {
    hoverTask?.cancel()
    hoverTask = nil
  }
  private var hovering: Bool {
    let point = pointerLocation()
    return panel.frame.contains(point) || model.placement.anchor?.contains(point) == true
  }
  override func mouseEntered(with event: NSEvent) {
    cancelHover()
    if model.panelPinned { watchEscape() }
    guard !suppressed, model.canPreview, bar.islandEnabled, !suspended,
      model.phase == .idle else { return }
    let task = DispatchWorkItem { [weak self] in
      guard let self else { return }
      self.hoverTask = nil
      if self.hovering && !self.pointerPressed() { self.preview() }
    }
    hoverTask = task
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.075, execute: task)
  }
  override func mouseExited(with event: NSEvent) {
    if escapeCheck != nil, event.window === panel || !pointerInside { stopWatchingEscape() }
    guard !hovering else { return }
    suppressed = false
    cancelHover()
    guard model.phase == .preview else { return }
    let task = DispatchWorkItem { [weak self] in
      guard let self else { return }
      self.hoverTask = nil
      if self.model.phase == .preview && !self.hovering { self.collapse() }
    }
    hoverTask = task
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: task)
  }
  func preview() {
    guard !shuttingDown, !suspended, model.phase == .idle, bar.islandEnabled else { return }
    if trackingHotZone, let summary = bar.summary { updateTools(summary, now: clock()) }
    guard model.canPreview else { return }
    if model.placement.statusAnchored, let placement = placement() { model.placement = placement }
    transition(.preview)
    if let summary = bar.summary { updateTools(summary, now: clock()) }
  }
  func expand(manual: Bool = false) {
    guard !shuttingDown, !suspended,
      manual || (bar.islandEnabled && (model.phase == .preview || model.hasCompactPanel))
    else { return }
    // A click on a wing is just as intentional as the menu or keyboard shortcut.
    manuallyOpened = manual || bar.summary?.liveSessions != nil || model.active.isEmpty
    if let placement = placement(), model.placement != placement { model.placement = placement }
    model.page = .quota
    transition(.expanded)
    if bar.islandEnabled, let summary = bar.summary { updateTools(summary, now: clock()) }
    if !test { bar.refreshForIsland() }
  }
  func togglePin() {
    guard !shuttingDown, !suspended, model.phase == .expanded else { return }
    if model.panelPinned {
      clearPin()
      if !test {
        panel.makeKey()
        monitorOutsideClicks()
      }
    } else {
      model.panelPinned = true
      removeMonitors()
      if panel.isKeyWindow { panel.resignKey() }
      watchEscape()
    }
  }
  private func clearPin() {
    stopWatchingEscape()
    if model.panelPinned { model.panelPinned = false }
  }
  private func stopWatchingEscape() {
    escapeCheck?.cancel()
    escapeCheck = nil
  }
  // The editor retains keyboard focus. Arm only over the panel, and only
  // for a fresh press: Escape may already be held when the pointer arrives.
  private func watchEscape() {
    guard escapeCheck == nil, pointerInside, let readEscape else { return }
    escapeWasDown = readEscape()
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.setEventHandler { [weak self] in
      guard let self, self.model.panelPinned, self.model.phase == .expanded else { return }
      // A pending exit notification must not leak even one key check.
      guard self.pointerInside else { return self.stopWatchingEscape() }
      let down = readEscape()
      if down && !self.escapeWasDown { self.collapse() }
      self.escapeWasDown = down
    }
    timer.schedule(deadline: .now() + .milliseconds(32), repeating: .milliseconds(32), leeway: .milliseconds(5))
    escapeCheck = timer
    timer.activate()
  }
  func collapseUnlessPinned() {
    if !model.panelPinned { collapse() }
  }
  func collapse() {
    guard !shuttingDown else { return }
    cancelHover()
    if model.phase == .idle { return }
    if model.phase == .expanded {
      let now = clock()
      let current = model.sessions.filter { $0.visible(at: now) }
      if current != model.sessions { model.sessions = current }
    }
    let target = model.hasCompactPanel
      ? model.placement.rect(.idle, wings: model.wings) : model.placement.hoverZone
    suppressed = target.contains(pointerLocation())
    transition(.idle)
  }
  private func transition(_ phase: IslandPhase, animate: Bool = true) {
    #if ISLAND_TESTS
      presentationCount += 1
    #endif
    // A width update can arrive during either hover delay. Keep the original
    // deadline and let the callback check the pointer against the new frame.
    if phase != model.phase { cancelHover() }
    let animated = animate && !reduceMotion
    if phase != .expanded {
      manuallyOpened = false
      clearPin()
      removeMonitors()
    }
    if !test, phase != .idle { model.reloadDisplayPreferences() }
    if phase == .expanded, let value = bar.summary { model.holdUsageOrder(value) }
    if model.phase != phase { model.phase = phase }
    if phase == .idle && !model.hasCompactPanel { return rest() }
    attachContent()
    panel.ignoresMouseEvents = false
    panel.hasShadow = !animated && (phase != .idle || !model.placement.hasNotch)
    host?.present(
      IslandPose(model), panel: panel, data: bar, model: model, animate: animated
    ) { [weak self] in
      guard let self else { return }
      self.panel.hasShadow = phase != .idle || !self.model.placement.hasNotch
      self.panel.invalidateShadow()
    }
    guard !test else { return }
    panel.orderFrontRegardless()
    if phase == .expanded && !model.panelPinned {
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
      self?.collapseUnlessPinned()
    }
    localClick = NSEvent.addLocalMonitorForEvents(matching: types) { [weak self] event in
      // Let the status button decide on mouse-up. Closing on mouse-down would reopen it.
      if let self, event.window !== self.panel, event.window !== self.bar.islandButton?.window {
        // WebKit receives mouse-down before the swatch change reaches the native bridge.
        Task { @MainActor [weak self] in
          guard let self, self.model.phase == .expanded else { return }
          if await self.isAccentClick?(event) != true { self.collapseUnlessPinned() }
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
    if event.type == .keyDown {
      switch event.keyCode {
      case 53:
        if model.panelPinned && (escapeCheck == nil || !pointerInside || escapeWasDown || event.isARepeat) {
          return false
        }
        collapse()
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
