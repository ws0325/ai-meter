import AppKit
import ScreenCaptureKit
import SwiftUI

@MainActor private final class MotionSamples: NSObject {
  var timestamps: [Double] = []
  @objc func tick(_ link: CADisplayLink) { timestamps.append(CACurrentMediaTime()) }
  func report() {
    guard let start = timestamps.first, let end = timestamps.last, end > start else {
      print("No display link callbacks on the offscreen panel")
      return
    }
    let intervals = zip(timestamps, timestamps.dropFirst()).map { ($1 - $0) * 1000 }.sorted()
    print(
      String(
        format:
          "Main-thread display callbacks during live transitions: %.1f Hz, p95 %.1f ms, max %.1f ms (%d samples)",
        Double(intervals.count) / (end - start), intervals[intervals.count * 95 / 100],
        intervals.last!, timestamps.count))
  }
}

@main @MainActor struct IslandTests {
  static let clock = Date(timeIntervalSince1970: 1_730_000_000)
  static let ms = clock.timeIntervalSince1970 * 1000
  static let screen = CGRect(x: 0, y: 0, width: 1728, height: 1117)
  static let notch = IslandPlacement(
    frame: screen, visible: CGRect(x: 0, y: 60, width: 1728, height: 1024), inset: 32,
    left: CGRect(x: 0, y: 1085, width: 771.5, height: 32),
    right: CGRect(x: 956.5, y: 1085, width: 771.5, height: 32), anchor: nil)
  static let external = IslandPlacement(
    frame: CGRect(x: -1440, y: 220, width: 1440, height: 900),
    visible: CGRect(x: -1440, y: 220, width: 1440, height: 875), inset: 0,
    left: nil, right: nil, anchor: CGRect(x: -89, y: 1095, width: 65, height: 25))

  static func fixture(
    _ sample: Int = 7, verified: Bool = true, linked: Bool = true,
    resetShift: Double = 0, offset: Double = 0, missing: Bool = false, gemini: Bool = false,
    geminiPlan: String? = "AI Pro"
  ) -> MeterSummary {
    let values: [[Double]] = [
      [12, 15, 19, 22, 28, 31, 39, 46], [31, 32, 33, 34, 36, 37, 40, 42],
      [42, 45, 53, 60, 67, 72, 79, 86], [8, 8, 10, 13, 15, 19, 19, 21],
    ]
    let at = ms - Double(7 - sample) * 300000
    let accounts = ([IslandProvider.claude, .codex] + (gemini ? [.gemini] : [])).map {
      MeterSummary.Account(
        platform: $0.displayName, linked: linked, checked: at,
        verified: verified && linked, message: nil)
    }
    var windows: [MeterSummary.Limit] = []
    for i in 0..<4 {
      let name = i < 2 ? "Claude Code" : "Codex"
      let span = i % 2 == 0 ? 300 : 10080
      let resets: [Double] = [5100, 302400, 8640, 198000]
      windows.append(
        .init(
          name: name, plan: i < 2 ? "Max" : "Pro", platform: name, minutes: span,
          percent: values[i][sample] + offset, origin: "账号",
          reset: ms + resets[i] * 1000 + resetShift, at: at))
    }
    if gemini {
      let name = IslandProvider.gemini.displayName
      for minutes in [300, 10080] {
        windows.append(
          .init(
            name: name, plan: geminiPlan, platform: name, minutes: minutes,
            percent: minutes == 300 ? 26 : 54, origin: "账号",
            reset: ms + Double(minutes * 45_000), at: at))
      }
    }
    var periods: [MeterSummary.Period] = []
    for i in 0...2 {
      let a = MeterSummary.Platform(
        platform: "Claude Code", model: nil, rows: 240 * (i + 1),
        priced: 240 * (i + 1), tokens: [240024, 67_312_314, 1_234_567_890][i],
        amount: [6.12, 195.0, 629.64][i])
      let b = MeterSummary.Platform(
        platform: "Codex", model: nil, rows: 314 * (i + 1),
        priced: missing ? 0 : 314 * (i + 1), tokens: [1_030_705, 432_890_123, 12_060_000_000][i],
        amount: missing ? nil : [31.29, 428.0, 1943.21][i])
      periods.append(
        .init(
          name: ["今日", "本周", "本月"][i], amount: (a.amount ?? 0) + (b.amount ?? 0),
          tokens: a.tokens + b.tokens, rows: a.rows + b.rows, priced: a.priced + b.priced,
          groups: [a, b]))
    }
    return MeterSummary(
      quotaDisplay: .used, deviceCount: 2, busy: false, failed: false, currency: "USD",
      zone: "Asia/Kuala_Lumpur", at: at,
      lastClaude: nil, claudeEnabled: true, threshold: 80, periods: periods, windows: windows,
      checking: false, accounts: accounts,
      activeTools: [
        .init(platform: "Codex", until: ms + 20000),
        .init(platform: "Claude Code", until: ms + 30000),
      ])
  }
  static func event(_ type: NSEvent.EventType = .leftMouseDown, command: Bool = false) -> NSEvent {
    NSEvent.mouseEvent(
      with: type, location: .zero, modifierFlags: command ? .command : [],
      timestamp: 2, windowNumber: 0, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
  }
  static func key(_ code: UInt16) -> NSEvent {
    NSEvent.keyEvent(
      with: .keyDown, location: .zero, modifierFlags: [], timestamp: 1, windowNumber: 0,
      context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: code
    )!
  }
  static func render(
    _ name: String, _ bar: MeterBar, _ model: IslandModel, high: Bool = false, at time: Date? = nil
  ) throws {
    guard let path = ProcessInfo.processInfo.environment["AI_METER_ISLAND_RENDERS"] else { return }
    let target = URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent(name + ".png")
    let rep = bitmap(bar, model, high: high, at: time)
    try rep.representation(using: .png, properties: [:])!.write(to: target)
  }
  static func bitmap(
    _ bar: MeterBar, _ model: IslandModel, high: Bool = false, at time: Date? = nil,
    scale: Int? = nil
  ) -> NSBitmapImageRep {
    let rect = CGRect(origin: .zero, size: model.bounds.size)
    let window = NSWindow(
      contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
    window.isOpaque = false
    window.backgroundColor = .clear
    window.appearance = NSAppearance(named: high ? .accessibilityHighContrastDarkAqua : .darkAqua)
    let density = scale.map { CGFloat($0) } ?? window.backingScaleFactor
    let content = IslandView(data: bar, model: model, testTime: time ?? clock)
    let view = NSHostingView(rootView: content.environment(\.displayScale, density))
    view.sizingOptions = []
    window.contentView = view
    view.frame = rect
    view.layoutSubtreeIfNeeded()
    view.displayIfNeeded()
    let rep: NSBitmapImageRep
    if scale != nil {
      rep = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: Int(rect.width * density),
        pixelsHigh: Int(rect.height * density), bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
      rep.size = rect.size
    } else {
      rep = view.bitmapImageRepForCachingDisplay(in: rect)!
    }
    view.cacheDisplay(in: rect, to: rep)
    window.contentView = nil
    return rep
  }
  // A separate, non-interactive panel below the desktop lets Core Animation
  // commit real transactions without ever activating the test app.
  static func exerciseMotion(_ bar: MeterBar, _ model: IslandModel) throws {
    model.placement = notch
    model.active = [.codex]
    model.phase = .idle
    model.page = .quota
    model.chart = .steps
    let window = NSPanel(
      contentRect: model.bounds, styleMask: [.borderless, .nonactivatingPanel],
      backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.ignoresMouseEvents = true
    window.isOpaque = false
    window.backgroundColor = .clear
    window.hasShadow = false
    window.animationBehavior = .none
    window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 1)
    let view = IslandCanvas(frame: CGRect(origin: .zero, size: model.bounds.size))
    window.contentView = view
    var completions = 0
    func morph(_ phase: IslandPhase, animated: Bool = true, hide: Bool = false) {
      model.phase = phase
      view.present(
        hide ? nil : IslandPose(model), panel: window, data: bar, model: model, animate: animated
      ) {
        completions += 1
      }
      CATransaction.flush()
    }
    func advance(_ duration: TimeInterval) {
      let end = Date().addingTimeInterval(duration)
      while end.timeIntervalSinceNow > 0 {
        RunLoop.main.run(until: Date().addingTimeInterval(0.005))
      }
    }
    func save(_ name: String) throws {
      guard let path = ProcessInfo.processInfo.environment["AI_METER_ISLAND_RENDERS"],
        let layer = view.layer?.presentation(),
        let rep = NSBitmapImageRep(
          bitmapDataPlanes: nil,
          pixelsWide: Int(view.bounds.width * 2), pixelsHigh: Int(view.bounds.height * 2),
          bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
          colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
        let ctx = NSGraphicsContext(bitmapImageRep: rep)?.cgContext
      else { return }
      ctx.scaleBy(x: 2, y: 2)
      layer.render(in: ctx)
      // Across the camera's top edge and both shoulders even partially
      // transparent pixels must be black. Catch a one-pixel outline at 2x.
      if ["idle", "peek", "open", "closed"].contains(name) {
        let shoulder = (name == "open" ? 24 : 12)
        let mid = Int(notch.topBand)  // 2x bitmap, halfway down the physical camera band
        let xCenter = rep.pixelsWide / 2
        var checked = 0
        for (x, y) in [
          (shoulder, mid), (rep.pixelsWide - shoulder - 1, mid),
          (xCenter, 0), (xCenter, 1),
        ] {
          guard let pixel = rep.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB) else {
            preconditionFailure("No rendered edge")
          }
          if pixel.alphaComponent > 0.8 {
            checked += 1
            precondition(
              max(pixel.redComponent, pixel.greenComponent, pixel.blueComponent) < 0.015,
              "Visible border on " + name)
          }
        }
        precondition(checked >= 2, "Missing black surface on " + name)
      }
      let url = URL(fileURLWithPath: path).appendingPathComponent("motion-" + name + ".png")
      try rep.representation(using: .png, properties: [:])!.write(to: url)
    }
    morph(.idle, animated: false)
    window.orderBack(nil)
    advance(0.09)
    try save("idle")
    morph(.preview)
    var widths = [CGFloat]()
    for _ in 0..<26 {
      advance(0.012)
      if let box = view.visibleOutline { widths.append(box.width) }
    }
    advance(0.58)
    precondition(!view.isAnimating && view.contentCount == 1 && view.viewport == model.bounds)
    precondition(widths.contains { $0 > 242 && $0 < 500 })
    precondition(zip(widths, widths.dropFirst()).allSatisfy { $0 <= $1 + 0.5 })
    print("Motion hover widths", widths.map { Int($0.rounded()) })
    try save("peek")
    morph(.expanded)
    var heights = [CGFloat]()
    for i in 0..<32 {
      advance(0.012)
      if let box = view.visibleOutline { heights.append(box.height) }
      if [1, 4, 7, 11, 15].contains(i) { try save("expand-\(i)") }
    }
    advance(0.65)
    precondition(heights.contains { $0 > 44 && $0 < 220 })
    precondition(zip(heights, heights.dropFirst()).allSatisfy { $0 <= $1 + 0.5 })
    precondition(!view.isAnimating && view.contentCount == 1 && view.viewport == model.bounds)
    print("Motion expansion heights", heights.map { Int($0.rounded()) })
    try save("open")
    let originalPose = IslandPose(model)
    let originalContent = view.subviews.map(ObjectIdentifier.init)
    for choice in ["cobalt", "rose", "amber"] {
      bar.applyAccent(choice)
      advance(0.08)
      precondition(!view.isAnimating && view.contentCount == 1 && originalPose == IslandPose(model))
      precondition(view.subviews.map(ObjectIdentifier.init) == originalContent)
    }
    // A mask on any common ancestor makes the sampling surface opaque. This
    // must hold even on CI where no compositor screenshot is requested.
    guard let glass = view.subviews.compactMap({ $0 as? IslandGlass }).first else {
      preconditionFailure("Missing glass backdrop")
    }
    precondition(view.layer?.mask == nil && glass.layer?.mask == nil)
    if #available(macOS 26.0, *) {
      let lens = glass.subviews.compactMap { $0 as? NSGlassEffectView }.first
      precondition(lens?.style == .clear && lens?.frame.height == model.bounds.height)
    } else {
      let blur = glass.subviews.compactMap { $0 as? NSVisualEffectView }.first
      precondition(blur?.blendingMode == .behindWindow && blur?.material == .popover)
      precondition(blur?.maskImage != nil)
    }
    let count = completions
    morph(.idle)
    advance(0.06)
    let before = view.visibleOutline
    morph(.preview)
    advance(0.018)
    let after = view.visibleOutline
    morph(.expanded)
    advance(0.055)
    morph(.idle)
    advance(0.8)
    precondition(before != nil && after != nil)
    precondition(completions == count + 1 && view.contentCount == 1)
    precondition(!view.isAnimating && view.viewport == model.bounds && window.frame == model.bounds)
    print("Retargeted", before!.height, after!.height, "single completion", completions - count)
    try save("closed")
    morph(.idle, hide: true)
    advance(0.8)
    precondition(view.contentCount == 0 && !view.isAnimating)
    // Only a real display drives the animation. A panel on the made-up second
    // screen would never move, and this check would pass without testing it.
    let flat = IslandPlacement(
      frame: screen, visible: notch.visible, inset: 0, left: nil, right: nil, anchor: nil)
    model.placement = flat
    model.active = [.codex, .claude]
    morph(.preview, animated: false)
    precondition(view.viewport == flat.rect(.preview))
    morph(.expanded)
    advance(0.095)
    let size = view.visibleOutline?.height ?? 0
    precondition(size > flat.rect(.preview).height + 1 && size < flat.rect(.expanded).height)
    morph(.preview, animated: false)
    advance(0.14)
    precondition(!view.isAnimating && view.contentCount == 1 && view.viewport == model.bounds)
    print("Verified presentation, interruption, teardown, flat panels and reduced motion")
    // Exclude PNG encoding and setup from timing. Measure actual main-thread callbacks
    // with active session animations, not a nominal screen refresh-rate setting.
    if #available(macOS 14.0, *), let screen = window.screen ?? NSScreen.main {
      model.placement = notch
      model.sessions = liveFixture().liveSessions!
      model.page = .live
      morph(.idle, animated: false)
      advance(0.2)
      let samples = MotionSamples()
      let link = screen.displayLink(target: samples, selector: #selector(MotionSamples.tick(_:)))
      link.add(to: .main, forMode: .common)
      for phase in [IslandPhase.preview, .expanded, .idle, .expanded, .idle] {
        morph(phase)
        advance(0.68)
      }
      link.invalidate()
      samples.report()
    }
    view.cancel()
    window.orderOut(nil)
    window.contentView = nil
    window.close()
  }

  static func liveFixture() -> MeterSummary {
    var data = fixture(gemini: true)
    data.liveSessions = [
      .init(
        provider: "Claude Code", model: "claude-opus-4-6", state: .streaming,
        tokensPerSecond: 47.9, sessionTokens: 21056, elapsedSeconds: 36, updatedAt: ms - 500),
      .init(
        provider: "Gemini CLI", model: "gemini-3-pro", state: .thinking,
        tokensPerSecond: 61, sessionTokens: 1280, elapsedSeconds: 2, updatedAt: ms - 1000),
      .init(
        provider: "Codex", model: "gpt-5.4", state: .completed,
        tokensPerSecond: 83, sessionTokens: 7350, elapsedSeconds: 42, updatedAt: ms),
      .init(
        provider: "Qwen Code", model: "qwen3-coder", state: .stopped,
        tokensPerSecond: nil, sessionTokens: 14, elapsedSeconds: 60, updatedAt: ms - 2000),
    ]
    return data
  }

  static func heartbeatTests() {
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    var now = clock
    bar.setIslandPreferences(.init(mode: .live))
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { now })
    defer { owner.stop() }
    let model = owner.model
    var data = fixture()
    // A legacy activeTools entry must never extend a live session's heartbeat.
    data.activeTools = [.init(platform: "Codex", until: ms + 60_000)]
    func session(
      _ tool: IslandProvider, _ state: MeterSummary.SessionState, until: Double? = nil
    ) -> MeterSummary.LiveSession {
      .init(
        provider: tool.rawValue, model: "", state: state, tokensPerSecond: nil,
        sessionTokens: 123, elapsedSeconds: 1, updatedAt: ms, until: until)
    }
    func advance(_ milliseconds: Double) {
      now = Date(timeIntervalSince1970: (ms + milliseconds) / 1000)
      owner.updateTools(data, now: now)
    }
    func check(
      _ item: MeterSummary.LiveSession, _ after: Double, _ final: MeterSummary.SessionState
    ) {
      now = clock
      data.liveSessions = [item]
      bar.summary = data
      precondition(owner.nextExpiry == ms + after)
      advance(after - 1)
      precondition(model.sessions.first?.state == item.state)
      advance(after)
      let ended = model.sessions.first!
      precondition(ended.state == final && ended.updatedAt == ms + after)
      precondition(ended.elapsed(at: now.addingTimeInterval(120)) == 1 + after / 1000)
      let end = after + (final == .completed ? 360_000 : 180_000)
      if final == .completed {
        precondition(owner.nextExpiry == ms + after + 8_000)
        advance(after + 7_999)
        precondition(model.sessions.first?.state == .completed)
        advance(after + 8_000)
        precondition(model.sessions.first?.state == .waiting)
      }
      precondition(owner.nextExpiry == ms + end)
      advance(end - 1)
      precondition(model.hasCompactPanel)
      precondition(model.sessions.first?.state == (final == .completed ? .waiting : .stopped))
      precondition(model.sessions.first?.elapsed(at: now) == 1 + after / 1000)
      advance(end)
      precondition(!model.hasCompactPanel && model.sessions.isEmpty)
      precondition(owner.nextExpiry == nil && !owner.hasAttachedContent)
    }
    for tool in [IslandProvider.gemini, .kimi, .qwen] {
      check(session(tool, .thinking), 25_000, .completed)
      check(session(tool, .streaming, until: ms + 60_000), 3_500, .completed)
    }
    for tool in [IslandProvider.claude, .codex] {
      check(session(tool, .thinking, until: ms + 60_000), 25_000, .stopped)
    }
    for tool in [IslandProvider.claude, .codex, .zcode, .opencode] {
      check(session(tool, .streaming), 3_500, .completed)
    }
    check(session(.claude, .thinking, until: ms + 500), 500, .stopped)
    // A final frame (Esc / turn_duration) wins immediately over the previous timer.
    for end in [MeterSummary.SessionState.stopped, .completed] {
      now = clock
      data.liveSessions = [session(.claude, .thinking)]
      bar.summary = data
      precondition(owner.nextExpiry == ms + 25_000)
      data.liveSessions = [session(.claude, end, until: ms + 6_000)]
      bar.summary = data
      precondition(model.sessions.first?.state == end)
      precondition(owner.nextExpiry == ms + (end == .completed ? 8_000 : 180_000))
      precondition(model.sessions.first?.elapsed(at: now.addingTimeInterval(1)) == 1)
      advance(end == .completed ? 360_000 : 180_000)
      precondition(model.active.isEmpty && owner.nextExpiry == nil)
    }
    // The service knows more than a fixed timer. A tool that is still running
    // keeps its turn at work, however long the log stays silent.
    func work(_ state: MeterSummary.SessionState, _ length: Double) -> MeterSummary.LiveSession {
      .init(
        provider: "Codex", model: "", state: state, tokensPerSecond: 57, sessionTokens: 123,
        elapsedSeconds: 1, updatedAt: ms, activeUntil: ms + length,
        leaseUntil: ms + length + 180_000, sessionKey: "work")
    }
    now = clock
    data.liveSessions = [work(.thinking, 600_000)]
    bar.summary = data
    precondition(owner.nextExpiry == ms + 600_000)
    advance(599_999)
    precondition(model.sessions.first?.state == .thinking)
    advance(600_000)
    precondition(model.sessions.first?.state == .stopped)
    // Codex logs an answer whole, long before its turn is over. Once the text
    // is out the model is thinking about the next step, not completed.
    now = clock
    data.liveSessions = [work(.streaming, 25_000)]
    bar.summary = data
    precondition(owner.nextExpiry == ms + 3_500 && model.sessions.first?.headline == "57 tok/s")
    advance(3_499)
    precondition(model.sessions.first?.state == .streaming)
    advance(3_500)
    precondition(model.sessions.first?.state == .thinking && owner.nextExpiry == ms + 25_000)
    precondition(model.sessions.first?.headline == tr("思考中"))
    precondition(model.sessions.first?.elapsed(at: now) == 4.5)
    advance(25_000)
    precondition(model.sessions.first?.state == .stopped)
    advance(205_000)
    precondition(model.sessions.isEmpty && owner.nextExpiry == nil)
    // The shortest deadline wins even if that provider does not fit on the wings.
    now = clock
    data.liveSessions = [
      session(.claude, .thinking), session(.codex, .streaming), session(.gemini, .streaming),
    ]
    bar.summary = data
    precondition(owner.nextExpiry == ms + 3_500 && !model.active.contains(.gemini))
    let seats = model.active
    let presentations = owner.presentationCount
    advance(3_500)
    precondition(owner.nextExpiry == ms + 11_500)
    precondition(model.session(for: .gemini)?.state == .completed)
    precondition(model.session(for: .codex)?.state == .completed)
    advance(11_500)
    precondition(owner.nextExpiry == ms + 25_000 && model.session(for: .gemini)?.state == .waiting)
    advance(25_000)
    precondition(model.session(for: .claude)?.state == .stopped && owner.nextExpiry == ms + 205_000)
    // The right-hand tool becomes the only one running at 3.5 s. Its rank
    // changes, but neither wing should switch sides or be presented again.
    precondition(model.active == seats && owner.presentationCount == presentations)
    advance(205_000)
    precondition(owner.nextExpiry == ms + 363_500 && model.session(for: .claude) == nil)
    advance(363_500)
    precondition(model.sessions.isEmpty && owner.nextExpiry == nil)
    print("Verified legacy heartbeats, open turns, terminal events and independent leases")
  }

  // One turn from the question to the end of its stay, as the wing words it.
  static func turnTests() throws {
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    var now = clock
    bar.setIslandPreferences(.init(mode: .live))
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { now })
    defer { owner.stop() }
    let model = owner.model
    var data = fixture()
    func sample(_ state: MeterSummary.SessionState, at offset: Double, rate: Double?)
      -> MeterSummary.LiveSession
    {
      let active = ms + offset + (state == .streaming ? 3_500 : 25_000)
      return .init(
        provider: "Codex", model: "gpt-5.4", state: state, tokensPerSecond: rate,
        sessionTokens: 50, elapsedSeconds: offset / 1000, updatedAt: ms + offset, until: active,
        activeUntil: active, leaseUntil: active + 360_000, sessionKey: "turn")
    }
    func at(_ offset: Double, _ rows: [MeterSummary.LiveSession]? = nil) -> (
      MeterSummary.SessionState?, String?
    ) {
      now = Date(timeIntervalSince1970: (ms + offset) / 1000)
      if let rows {
        data.liveSessions = rows
        bar.summary = data
      } else {
        owner.updateTools(data, now: now)
      }
      return (model.sessions.first?.state, model.sessions.first?.headline)
    }
    let thinking = tr("思考中")
    // 57 tok/s is left over from the last answer. It must not hide the state.
    precondition(at(0, [sample(.thinking, at: 0, rate: 57)]) == (.thinking, thinking))
    try render("thinking-wing", bar, model, at: now)
    let frame = owner.currentFrame
    let shown = owner.presentationCount
    // A cloud model can reason for 25 s without touching the disk.
    precondition(at(24_999) == (.thinking, thinking))
    precondition(
      at(24_999, [sample(.streaming, at: 24_999, rate: nil)]) == (.streaming, tr("生成中")))
    precondition(
      at(25_100, [sample(.streaming, at: 25_100, rate: 48)]) == (.streaming, "48 tok/s"))
    try render("streaming-wing", bar, model, at: now)
    precondition(at(28_599) == (.streaming, "48 tok/s"))
    precondition(at(28_600) == (.completed, tr("已完成")))
    precondition(at(36_599) == (.completed, tr("已完成")))
    precondition(at(36_600) == (.waiting, tr("待命中")))
    precondition(at(388_599) == (.waiting, tr("待命中")))
    precondition(owner.currentFrame == frame && owner.presentationCount == shown)
    precondition(at(388_600) == (nil, nil) && !owner.hasAttachedContent)
    print("Verified thinking, streaming, completed for 8 s and standby for the rest of 6 minutes")
  }

  static func silentStates() throws {
    typealias State = MeterSummary.SessionState
    let unknown = try JSONDecoder().decode(State.self, from: Data(#""unrecognized""#.utf8))
    precondition(unknown == .thinking)
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    bar.setIslandPreferences(.init(slotCount: 1, mode: .live, pinned: [.codex]))
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { clock })
    defer { owner.stop() }
    let model = owner.model
    var data = fixture(0)
    func sample(_ state: State, _ name: String = "Codex") -> MeterSummary.LiveSession {
      let end = ms + (state.running ? 25_000 : 0)
      return .init(
        provider: name, model: "", state: state, tokensPerSecond: 57, sessionTokens: 1280,
        elapsedSeconds: 2, updatedAt: ms, activeUntil: end, leaseUntil: end + 360_000,
        sessionKey: name)
    }
    let working: [(State, String, Double)] = [
      (.thinking, "思考中", 1.65), (.planning, "规划中", 1.65), (.executing, "执行中", 1.25),
      (.compacting, "压缩中", 1.65), (.streaming, "生成中", 0.92),
    ]
    data.liveSessions = [sample(.thinking)]
    bar.summary = data
    let frame = owner.currentFrame, shown = owner.presentationCount
    for (state, title, speed) in working {
      let item = sample(state)
      bar.summary?.liveSessions = [item]
      precondition(item.statusText == tr(title) && title.count == 3)
      precondition(item.headline == (state == .streaming ? "57 tok/s" : tr(title)))
      precondition(state.showsRate == (state == .streaming))
      precondition(state.running && state.priority == 2 && state.breath == speed)
      precondition(item.elapsed(at: clock.addingTimeInterval(1)) == 3)
      precondition(owner.currentFrame == frame && owner.presentationCount == shown)
      try render(state.rawValue + "-single", bar, model)
    }
    let compact = sample(.compacting)
    precondition(compact.deadline == ms + 4_000)
    precondition(compact.islandState(at: ms + 3999).state == .compacting)
    precondition(compact.islandState(at: ms + 4000).state == .thinking)
    let wait = sample(.awaiting)
    data.liveSessions = [wait]
    bar.summary = data
    precondition(!wait.state.running && !wait.state.showsRate && wait.state.priority == 2)
    precondition(wait.state.breath == nil && wait.headline == tr("待确认"))
    precondition(owner.currentFrame == frame && owner.presentationCount == shown)
    try render("awaiting-single", bar, model)
    for offset in [0.0, 8, 359.999] {
      owner.updateTools(data, now: clock.addingTimeInterval(offset))
      precondition(model.running == nil && model.sessions == [wait])
      precondition(wait.elapsed(at: clock.addingTimeInterval(offset)) == 2)
      precondition(owner.nextExpiry == ms + 360_000)
    }
    for mode in 0...6 {
      bar.mode = mode
      bar.render(at: clock)
      precondition(bar.testMenuTitle.contains("•") == (mode < 3))
      precondition(bar.testMenuHint.contains("Codex " + tr("待确认")))
      bar.render(at: clock.addingTimeInterval(360))
      precondition(!bar.testMenuTitle.contains("•") && !bar.testMenuHint.contains(tr("待确认")))
    }
    owner.updateTools(data, now: clock.addingTimeInterval(360))
    precondition(model.sessions.isEmpty && owner.nextExpiry == nil)
    data.liveSessions = [sample(.completed), sample(.awaiting, "Claude Code")]
    bar.summary = data
    precondition(model.active == [.claude])
    precondition(model.sessionSummary == tr("{0} 运行中 · {1} 待确认", 0, 1))
    data.liveSessions = [sample(.executing), sample(.awaiting, "Claude Code"), sample(.planning, "Gemini CLI")]
    bar.summary = data
    precondition(model.sessionSummary == tr("{0} 运行中 · {1} 待确认", 2, 1))
    bar.render(at: clock)
    precondition(bar.testMenuHint.contains("Codex " + tr("执行中")))
    owner.expand(manual: true)
    model.page = .live
    try render("session-approvals", bar, model)
    print("Verified silent approval, pause/resume, status priority, menu hints and frozen dimensions")
  }

  // Measure the drawn pixels. Reading the constants back would not notice a
  // ring that is only mounted while a tool is idle.
  static func markTests(placement: IslandPlacement, scale: Int) {
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    let owner = MeterIsland(bar: bar, placement: placement, test: true, clock: { clock })
    defer { owner.stop() }
    let model = owner.model
    var data = fixture(gemini: true)
    let states: [MeterSummary.SessionState] = [
      .thinking, .planning, .executing, .streaming, .compacting, .awaiting, .completed, .waiting, .stopped,
    ]
    for tool in IslandProvider.allCases {
      bar.setIslandPreferences(.init(slotCount: 1, mode: .pinned, pinned: [tool]))
      for state in states.map(Optional.some) + [nil] {
        data.liveSessions = state.map {
          [
            .init(
              provider: tool.rawValue, model: "", state: $0, tokensPerSecond: 57,
              sessionTokens: 50, elapsedSeconds: 3, updatedAt: ms, until: ms + 900_000,
              sessionKey: "mark")
          ]
        }
        bar.summary = data
        // The mark ends 8 pt before the camera, independently of screen scale.
        let rep = bitmap(bar, model, scale: scale)
        let camera = placement.center - placement.cutout / 2 - owner.currentFrame.minX
        let end = Int((camera - 8) * CGFloat(scale))
        let center = (x: end - 12 * scale, y: rep.pixelsHigh / 2)
        var ring = (min: Int.max, max: Int.min)
        var reach = 0.0
        var knotPixels = 0
        for x in (end - 26 * scale)..<(end + 4 * scale) {
          for y in (4 * scale)..<(rep.pixelsHigh - 4 * scale) {
            guard let pixel = rep.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB),
              max(pixel.redComponent, pixel.greenComponent, pixel.blueComponent)
                * pixel.alphaComponent > 0.1
            else { continue }
            ring = (min(ring.min, x), max(ring.max, x))
            let distance = hypot(Double(x - center.x) + 0.5, Double(y - center.y) + 0.5) / Double(scale)
            if distance < 9.5 { reach = max(reach, distance) }
            if tool == .codex && distance < 7 {
              let channels = [pixel.redComponent, pixel.greenComponent, pixel.blueComponent]
              precondition(channels.max()! - channels.min()! < 0.025, "Tinted Codex artwork")
              knotPixels += 1
            }
          }
        }
        let label = "\(tool.name) \(state?.rawValue ?? "idle") @\(scale)x"
        if tool == .codex {
          precondition(knotPixels >= 30 * scale * scale && knotPixels < 106 * scale * scale,
            "Missing or solid Blossom mark: \(label) \(knotPixels)")
        }
        precondition(ring == (end - 24 * scale, end - 1), "The ring moved: \(label) \(ring)")
        precondition(
          reach > 3 && reach <= 6.5, "The mark crowds its ring: \(label) \(reach)")
      }
    }
    print("Verified a constant 24 pt ring and at least 3.5 pt around every mark at \(scale)x")
  }

  static func residencyTests() throws {
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    var now = clock
    bar.setIslandPreferences(.init(mode: .live))
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { now })
    defer { owner.stop() }
    let model = owner.model
    var data = fixture()
    typealias Session = MeterSummary.LiveSession
    func sample(
      _ state: MeterSummary.SessionState, at offset: Double, key: String = "a",
      tokens: Double = 12_345, lease: Double? = nil
    ) -> Session {
      let at = ms + offset
      let active = at + (state == .thinking ? 25_000 : state == .streaming ? 3_500 : 0)
      let expiry = active + (lease ?? (state == .thinking || state == .stopped ? 180_000 : 360_000))
      return Session(
        provider: "Codex", model: "gpt-5.4", state: state, tokensPerSecond: 57.2,
        sessionTokens: tokens, elapsedSeconds: 17, updatedAt: at,
        until: state.running ? active : expiry, activeUntil: active, leaseUntil: expiry,
        sessionKey: key)
    }
    func advance(_ offset: Double, _ rows: [Session]? = nil) {
      now = Date(timeIntervalSince1970: (ms + offset) / 1000)
      if let rows {
        data.liveSessions = rows
        bar.summary = data
      } else {
        // Re-evaluate a stale server snapshot exactly as the local expiry timer would.
        owner.updateTools(data, now: now)
      }
    }
    advance(0, [sample(.streaming, at: 0, tokens: 12_000)])
    let frame = owner.currentFrame
    let presentations = owner.presentationCount
    func assertStill() {
      precondition(model.phase == .idle && model.active == [.codex])
      precondition(owner.hasAttachedContent && owner.currentFrame == frame)
      precondition(owner.presentationCount == presentations)
    }
    // A burst of token increments and both cooling boundaries must leave the
    // displayed panel in place, including its backing content.
    var updates = 0
    let observation = model.objectWillChange.sink { updates += 1 }
    for n in 1...8 {
      let offset = Double(n * 100)
      advance(offset, [sample(.streaming, at: offset, tokens: 12_000 + Double(n))])
      precondition(owner.nextExpiry == ms + offset + 3_500)
      assertStill()
    }
    observation.cancel()
    precondition(updates == 8, "Each new sample should only publish its session data")
    let finished = sample(.completed, at: 900)
    advance(900, [finished])
    precondition(owner.nextExpiry == ms + 8_900)
    precondition(model.sessions.first?.state == .completed)
    try render("completed-wing", bar, model, at: now)
    advance(8_899)
    precondition(model.sessions.first?.state == .completed)
    advance(8_900)
    let waiting = model.sessions[0]
    precondition(waiting.state == .waiting && owner.nextExpiry == ms + 360_900)
    precondition(waiting.elapsed(at: now) == 17 && waiting.sessionTokens == 12_345)
    precondition(waiting.tokensPerSecond == 57.2 && waiting.model == finished.model)
    precondition(waiting.sessionKey == finished.sessionKey)
    try render("waiting-wing", bar, model, at: now)
    assertStill()
    advance(360_899)
    assertStill()
    // A new turn supersedes the old lease even one millisecond before expiry.
    advance(360_899, [sample(.thinking, at: 360_899)])
    advance(360_900)
    precondition(model.sessions.first?.state == .thinking && owner.nextExpiry == ms + 385_899)
    assertStill()
    advance(361_000, [sample(.stopped, at: 361_000)])
    precondition(model.sessions.first?.state == .stopped && owner.nextExpiry == ms + 541_000)
    try render("paused-wing", bar, model, at: now)
    advance(540_999)
    precondition(model.sessions.first?.state == .stopped)
    assertStill()
    advance(541_000)
    precondition(model.sessions.isEmpty && !owner.hasAttachedContent && owner.nextExpiry == nil)

    // Process exit bypasses the 45 s anti-flash lock. A later empty snapshot
    // must not turn it back into an ordinary user interruption.
    advance(550_000, [sample(.thinking, at: 550_000)])
    advance(551_000, [sample(.stopped, at: 551_000, lease: 12_000)])
    precondition(model.sessions.first?.state == .stopped && owner.nextExpiry == ms + 563_000)
    advance(562_999)
    precondition(owner.hasAttachedContent)
    advance(563_000, [])
    precondition(!owner.hasAttachedContent && owner.nextExpiry == nil)
    // A process can disappear while the Mac sleeps. The first snapshot
    // after wake already contains an expired exit, not an absent record.
    advance(565_000, [sample(.thinking, at: 565_000)])
    advance(579_000, [sample(.stopped, at: 566_000, lease: 12_000)])
    precondition(!owner.hasAttachedContent && owner.nextExpiry == nil)

    // A transient omission must not make a freshly revealed session flicker.
    advance(600_000, [sample(.streaming, at: 600_000, key: "b")])
    let first = owner.presentationCount
    advance(600_100, [])
    advance(644_999, [])
    precondition(owner.hasAttachedContent && owner.presentationCount == first)
    precondition(model.sessions.first?.state == .waiting && owner.nextExpiry == ms + 645_000)
    advance(645_000)
    precondition(model.sessions.isEmpty && !owner.hasAttachedContent && owner.nextExpiry == nil)

    // A sample first seen just before the end of its lease still receives 45 s,
    // measured from the reveal, not the backend timestamp or the latest poll.
    let late = sample(.waiting, at: 287_000, key: "late")
    advance(646_000, [late])
    precondition(model.sessions.first?.state == .waiting && owner.nextExpiry == ms + 691_000)
    advance(690_999, [late])
    precondition(owner.hasAttachedContent && owner.nextExpiry == ms + 691_000)
    advance(691_000)
    precondition(!owner.hasAttachedContent && owner.nextExpiry == nil)

    // Two identical providers/models remain independently dismissible. An
    // old status replay cannot resurrect a removed card. Fresh activity can.
    let pair = [sample(.completed, at: 700_000), sample(.completed, at: 700_000, key: "b")]
    advance(700_000, pair)
    owner.expand()
    model.dismiss(model.sessions[0])
    precondition(model.sessions.count == 2, "Only waiting cards can be dismissed")
    model.page = .live
    try render("completed-sessions", bar, model, at: now)
    advance(708_000)
    precondition(model.sessions.count == 2 && model.sessions.allSatisfy { $0.state == .waiting })
    try render("waiting-sessions", bar, model, at: now)
    let remove = model.sessions.first { $0.sessionKey == "a" }!
    model.dismiss(remove)
    precondition(model.sessions.map(\.sessionKey) == ["b"])
    advance(708_100, pair)
    precondition(model.sessions.map(\.sessionKey) == ["b"])
    model.dismiss(model.sessions[0])
    precondition(model.sessions.isEmpty && model.active.isEmpty && model.phase == .expanded)
    owner.collapse()
    advance(708_200, pair)
    precondition(!owner.hasAttachedContent)
    advance(708_300, [sample(.thinking, at: 708_300), pair[1]])
    precondition(model.sessions.map(\.sessionKey) == ["a"] && owner.hasAttachedContent)
    precondition(model.sessions.first?.state == .thinking)
    // Alternating writes from two sessions must not swap the two rows.
    let left = sample(.streaming, at: 709_000)
    let right = sample(.streaming, at: 709_100, key: "b")
    advance(709_100, [right, left])
    precondition(model.sessions.map(\.sessionKey) == ["a", "b"])
    let nextLeft = sample(.streaming, at: 709_200)
    advance(709_200, [nextLeft, right])
    advance(709_300, [sample(.streaming, at: 709_300, key: "b"), nextLeft])
    precondition(model.sessions.map(\.sessionKey) == ["a", "b"])
    print(
      "Verified cooling without re-presentation, renewal, process exit, 45 s lock and dismissal")
  }

  static func smartTests() throws {
    let smart = IslandPreferences()
    precondition(smart.mode == .smart && smart.pinned == [.claude, .codex])
    precondition(smart.slots(for: []) == smart.pinned)
    precondition(smart.slots(for: [.codex]) == smart.pinned)
    precondition(smart.slots(for: [.gemini]) == [.claude, .gemini])
    precondition(smart.slots(for: [.gemini, .gemini, .codex, .claude]) == [.gemini, .codex])
    precondition(smart.slots(for: [.kimi, .opencode, .claude]) == [.kimi, .opencode])
    let suite = "local.argus.smart." + UUID().uuidString
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    precondition(IslandPreferences.saved(in: defaults) == nil)
    defaults.set("live", forKey: "islandMode")
    precondition(IslandPreferences.saved(in: defaults)?.mode == .live)
    let fallback = try JSONDecoder().decode(IslandPreferences.self, from: Data("{}".utf8))
    precondition(fallback == smart)
    for mode in IslandMode.allCases {
      let sample = IslandPreferences(mode: mode, pinned: [.codex, .gemini])
      sample.save(in: defaults)
      precondition(IslandPreferences.saved(in: defaults) == sample)
      let payload = try JSONEncoder().encode(sample)
      let restored = try JSONDecoder().decode(IslandPreferences.self, from: payload)
      precondition(restored == sample)
    }
    // Exercise the same defaults observer the settings page uses, without
    // reopening the panel, touching the real status bar or polling a server.
    let settingsBar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, displayDefaults: defaults,
      quotaChanged: {}, reveal: { _ in })
    let local = MeterIsland(bar: settingsBar, placement: notch, test: true, clock: { clock })
    precondition(settingsBar.accent == .amber && DashboardAccent.presets.count == 6)
    let idleFrame = local.currentFrame
    let idleCount = local.presentationCount
    settingsBar.applyAccent("iris")
    settingsBar.applyAccent("unknown")
    precondition(defaults.string(forKey: "accentColor") == "iris")
    let reopened = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, displayDefaults: defaults,
      quotaChanged: {}, reveal: { _ in })
    precondition(reopened.accent == DashboardAccent.presets["iris"])
    precondition(local.currentFrame == idleFrame && local.presentationCount == idleCount)
    precondition(local.model.chart == .steps && settingsBar.mode == 0)
    defaults.set("ring", forKey: "islandChart")
    defaults.set(3, forKey: "barMode")
    let timeout = Date().addingTimeInterval(0.5)
    while (local.model.chart != .ring || settingsBar.mode != 3) && Date() < timeout {
      RunLoop.main.run(until: Date().addingTimeInterval(0.005))
    }
    precondition(local.model.phase == .idle && local.model.chart == .ring && settingsBar.mode == 3)
    local.model.chart = .history
    settingsBar.mode = 1
    precondition(defaults.string(forKey: "islandChart") == "history")
    precondition(defaults.integer(forKey: "barMode") == 1)
    local.stop()
    precondition(DashboardTheme.health(usedPercent: 64.99) == DashboardTheme.healthy)
    precondition(DashboardTheme.health(usedPercent: 65) == DashboardTheme.warning)
    precondition(DashboardTheme.health(usedPercent: 84.99) == DashboardTheme.warning)
    precondition(DashboardTheme.health(usedPercent: 85) == DashboardTheme.critical)

    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    var now = clock
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { now })
    defer { owner.stop() }
    let model = owner.model
    var data = fixture(gemini: true)
    data.liveSessions = []
    bar.summary = data
    precondition(model.pages == [.quota, .usage, .live] && model.active == smart.pinned)
    precondition(owner.nextExpiry == nil && model.hasCompactPanel && model.page == .quota)
    try render("smart-idle", bar, model)
    owner.expand()
    try render("smart-quota", bar, model)
    let opened = owner.presentationCount
    let pose = IslandPose(model)
    var fills = Set<String>()
    for id in DashboardAccent.presets.keys.sorted() {
      bar.applyAccent(id)
      precondition(owner.presentationCount == opened && IslandPose(model) == pose)
      precondition(model.phase == .expanded && model.page == .quota)
      let rep = bitmap(bar, model, scale: 2)
      let x = Int(model.placement.inset + 8) * 2
      let y = Int(model.placement.topBand + IslandMetrics.gap + IslandMetrics.bar / 2) * 2
      let chip = rep.colorAt(x: x, y: y)!.usingColorSpace(.sRGB)!
      fills.insert([chip.redComponent, chip.greenComponent, chip.blueComponent]
        .map { String(Int($0 * 255)) }.joined(separator: ","))
      try render("accent-" + id, bar, model)
    }
    precondition(fills.count == 6, "An accent is missing from the selected chip")
    print("Verified six accent fills, persisted selection and stable island geometry")
    bar.applyAccent("amber")
    // Sample only the title mark. Other controls can legitimately use the orange accent.
    for scale in [1, 2] {
      let image = bitmap(bar, model, scale: scale)
      let left = Int(model.placement.inset) * scale
      let middle = Int(model.placement.topBand / 2) * scale
      var blue = 0
      var white = 0
      for x in left..<(left + 16 * scale) {
        for y in (middle - 8 * scale)..<(middle + 8 * scale) {
          guard let p = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { continue }
          if p.blueComponent > 0.75 && p.redComponent < 0.3 && p.greenComponent < 0.6 { blue += 1 }
          if min(p.redComponent, p.greenComponent, p.blueComponent) > 0.8 { white += 1 }
        }
      }
      precondition(blue > 60 * scale * scale && white > 8 * scale * scale,
        "Expected the blue and white Argus mark at \(scale)x, got \(blue) blue and \(white) white pixels")
    }
    model.page = .live
    try render("smart-empty", bar, model)
    owner.collapse()
    let guest = MeterSummary.LiveSession(
      provider: "Gemini · Antigravity", model: "gemini-3-pro", state: .streaming,
      tokensPerSecond: 83, sessionTokens: 12_500, elapsedSeconds: 42, updatedAt: ms)
    data.liveSessions = [guest]
    bar.summary = data
    precondition(model.active == [.claude, .gemini] && model.session(for: .gemini) == guest)
    precondition(bar.islandPreferences == smart && owner.nextExpiry == ms + 3_500)
    try render("smart-takeover", bar, model)
    owner.expand()
    owner.togglePin()
    precondition(model.panelPinned && bar.islandPreferences == smart,
      "Pinning the panel must not change the tool mode")
    precondition(model.active == [.claude, .gemini] && model.sessions == [guest])
    precondition(owner.liveActivity.sessions == [guest])
    owner.togglePin()
    precondition(!model.panelPinned && bar.islandPreferences == smart && model.active == [.claude, .gemini])
    owner.collapse()
    // A running session never takes the place of the gauges. It has its own
    // tab, and the panel always opens on quota, wherever it was closed.
    owner.expand()
    precondition(model.page == .quota && model.quotaProviders == [.claude, .codex, .gemini])
    precondition(owner.handle(key(8)) && model.chart == .history)
    try render("smart-details", bar, model)
    precondition(owner.handle(key(123)) && model.page == .quota)
    precondition(owner.handle(key(124)) && model.page == .usage && !owner.handle(key(8)))
    precondition(owner.handle(key(124)) && model.page == .live && !owner.handle(key(8)))
    precondition(owner.handle(key(124)) && model.page == .live)
    owner.collapse()
    owner.expand()
    precondition(model.page == .quota)
    model.page = .live
    now = clock.addingTimeInterval(3.5)
    owner.updateTools(data, now: now)
    precondition(model.session(for: .gemini)?.state == .completed && model.page == .live)
    let expandedFrame = owner.currentFrame
    let presentations = owner.presentationCount
    for page in model.pages {
      model.page = page
      precondition(owner.currentFrame == expandedFrame)
    }
    now = clock.addingTimeInterval(11.5)
    owner.updateTools(data, now: now)
    precondition(model.session(for: .gemini)?.state == .waiting && model.page == .live)
    precondition(owner.nextExpiry == ms + 363_500)
    now = clock.addingTimeInterval(363.499)
    owner.updateTools(data, now: now)
    precondition(model.active == [.claude, .gemini])
    precondition(owner.currentFrame == expandedFrame && owner.presentationCount == presentations)
    now = clock.addingTimeInterval(363.5)
    owner.updateTools(data, now: now)
    precondition(model.active == smart.pinned && owner.nextExpiry == nil)
    // The last session is gone, but the reader stays on the tab they chose.
    precondition(model.page == .live && model.running == nil)
    precondition(owner.liveActivity.sessions.isEmpty)
    precondition(model.phase == .expanded && model.sessions.isEmpty)
    model.page = .usage
    try render("smart-usage", bar, model)
    owner.collapse()
    owner.expand()
    precondition(model.page == .quota)
    owner.collapse()

    // A tool without an account quota takes a wing, never a row of gauges. The
    // favorites lead the list in the order in which they were chosen.
    now = clock
    data.liveSessions = [
      .init(
        provider: "Qwen Code", model: "qwen3-coder", state: .thinking, tokensPerSecond: nil,
        sessionTokens: 14, elapsedSeconds: 2, updatedAt: ms)
    ]
    bar.summary = data
    precondition(
      model.active == [.claude, .qwen] && model.quotaProviders == [.claude, .codex, .gemini])
    bar.setIslandPreferences(.init(mode: .smart, pinned: [.codex, .claude]))
    data.liveSessions! += [
      .init(
        provider: "Claude Code", model: "", state: .thinking, tokensPerSecond: nil,
        sessionTokens: 14, elapsedSeconds: 2, updatedAt: ms)
    ]
    bar.summary = data
    precondition(
      model.active == [.qwen, .claude] && model.quotaProviders == [.codex, .claude, .gemini])
    bar.setIslandPreferences(.init(mode: .pinned, pinned: [.opencode, .claude]))
    precondition(model.quotaProviders == [.claude, .codex, .gemini])
    bar.setIslandPreferences(.init(mode: .live))
    data.liveSessions!.removeLast()
    bar.summary = data
    precondition(model.active == [.qwen] && model.quotaProviders == [.claude, .codex, .gemini])

    now = clock
    bar.setIslandPreferences(.init(slotCount: 1, mode: .smart, pinned: [.codex]))
    data.liveSessions = [guest]
    bar.summary = data
    precondition(model.active == [.gemini])
    data.liveSessions = [
      .init(
        provider: guest.provider, model: guest.model, state: .stopped,
        tokensPerSecond: nil, sessionTokens: guest.sessionTokens, elapsedSeconds: 42, updatedAt: ms)
    ]
    bar.summary = data
    precondition(model.active == [.gemini] && owner.nextExpiry == ms + 180_000)
    now = clock.addingTimeInterval(180)
    owner.updateTools(data, now: now)
    precondition(model.active == [.codex] && model.phase == .idle && owner.nextExpiry == nil)
    precondition(owner.currentFrame == notch.rect(.idle, count: 1))
    print("Verified smart slot takeover, restoration, old preferences, three tabs and quota colors")
  }

  // The wings hold one or two tools. The open panel lists all of them, is as
  // tall as that list, and keeps every row in place while tools come and go.
  static func listTests() throws {
    var now = clock
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { now })
    defer { owner.stop() }
    let model = owner.model
    func working(_ tools: [IslandProvider]) -> [MeterSummary.LiveSession] {
      tools.map {
        .init(
          provider: $0.rawValue, model: "", state: .thinking, tokensPerSecond: nil,
          sessionTokens: 50, elapsedSeconds: 3, updatedAt: ms, until: ms + 900_000,
          sessionKey: $0.key)
      }
    }
    // Two accounts keep the height of two session cards.
    bar.summary = fixture()
    owner.expand()
    precondition(model.quotaProviders == [.claude, .codex] && model.rows == 2)
    precondition(owner.currentFrame == notch.rect(.expanded) && owner.currentFrame.height == 240)
    // A third account adds one card to the open panel, and does so once.
    let before = owner.presentationCount
    var data = fixture(gemini: true)
    bar.summary = data
    precondition(model.quotaProviders == [.claude, .codex, .gemini] && model.rows == 3)
    // The live page can shorten the visible label, but not its VoiceOver
    // description, reset time, or risk colour when showing remaining quota.
    var remaining = data
    remaining.quotaDisplay = .remaining
    let chips = model.quotaProviders.compactMap { IslandQuotaChip($0, summary: data, at: now) }
    precondition(chips.map(\.id) == model.quotaProviders)
    precondition(chips.map(\.compactLabel) == ["46%", "86%", "26%"])
    let codex = IslandQuotaChip(.codex, summary: remaining, at: now)!
    precondition(codex.compactLabel == "14%" && codex.label == tr("剩余") + " 14%")
    precondition(codex.usedPercent == 86 && codex.accessibilityLabel == "Codex " + codex.label)
    let reset = tr("{0} 重置", data.clock(data.windows[2].reset, date: true))
    precondition(codex.help == "Codex · " + tr("5 小时") + " · " + reset)
    precondition(codex.help == chips[1].help)
    precondition(IslandQuotaChip(.codex, summary: fixture(verified: false), at: now) == nil)
    precondition(IslandQuotaChip(.codex, summary: data, at: now.addingTimeInterval(200_000)) == nil)
    precondition(owner.currentFrame == notch.rect(.expanded, rows: 3))
    precondition(owner.currentFrame.height == 240 + IslandMetrics.card + IslandMetrics.group)
    precondition(owner.currentFrame.maxY == screen.maxY && owner.presentationCount == before + 1)
    // Whoever is working, no row moves, and the panel is never presented again.
    for tools in [[IslandProvider.gemini], [.qwen, .gemini], [.opencode], [.codex, .claude], []] {
      data.liveSessions = working(tools)
      bar.summary = data
      precondition(model.active.count == 2)
      precondition(model.quotaProviders == [.claude, .codex, .gemini])
      for page in model.pages {
        model.page = page
        precondition(owner.currentFrame == notch.rect(.expanded, rows: 3))
      }
    }
    precondition(owner.presentationCount == before + 1)
    model.page = .quota
    data.liveSessions = working([.claude, .gemini])
    bar.summary = data
    for style in IslandChart.allCases {
      model.chart = style
      try render("list-" + style.rawValue, bar, model)
    }
    model.chart = .steps
    model.relative = false
    try render("list-clock", bar, model)
    model.relative = true
    model.page = .live
    data.liveSessions = working([.claude, .gemini, .codex])
    bar.summary = data
    try render("list-live", bar, model)
    // Closing goes back to one or two tools. A new account does not touch them.
    owner.collapse()
    let closed = owner.presentationCount
    precondition(owner.currentFrame == notch.rect(.idle) && model.active.count == 2)
    bar.summary = fixture()
    data.liveSessions = []
    bar.summary = data
    precondition(owner.currentFrame == notch.rect(.idle) && model.rows == 3)
    precondition(owner.presentationCount <= closed + 1)
    // With the island turned off, the menu still opens the complete list.
    bar.islandEnabled = false
    bar.summary = fixture()
    bar.summary = data
    bar.toggle()
    precondition(model.phase == .expanded && model.quotaProviders.count == 3)
    precondition(owner.currentFrame == notch.rect(.expanded, rows: 3))
    bar.toggle()
    bar.islandEnabled = true
    // Plans use the provider's own names. A missing one is left out, never guessed.
    precondition(IslandProvider.claude.plan(data, at: clock) == "Max")
    precondition(IslandProvider.codex.plan(data, at: clock) == "Pro")
    let named: [(String?, String?)] = [
      ("pro", "Pro"), ("max", "Max"), ("prolite", "Pro Lite"), ("plus", "Plus"),
      ("AI Pro", "AI Pro"), ("education", "Edu"), ("unknown", nil), (" ", nil), (nil, nil),
    ]
    for (raw, name) in named { precondition(IslandProvider.planName(raw) == name) }
    var recorded = MeterSummary.Account(
      platform: "Gemini · Antigravity", linked: true, checked: ms, verified: true, message: nil)
    let silent = { (account: MeterSummary.Account) -> String? in
      var base = fixture()
      base = MeterSummary(
        quotaDisplay: base.quotaDisplay, deviceCount: nil, busy: false, failed: false,
        currency: base.currency, zone: base.zone, at: base.at, lastClaude: nil, claudeEnabled: nil,
        threshold: base.threshold, periods: base.periods, windows: base.windows, checking: false,
        accounts: [account])
      return IslandProvider.gemini.plan(base, at: clock)
    }
    precondition(silent(recorded) == nil)
    recorded.plan = "AI Pro"
    precondition(silent(recorded) == nil) // an old ledger fallback is not a verified plan
    for tier in ["AI Pro", "AI Ultra", "campus beta"] {
      let sample = fixture(gemini: true, geminiPlan: tier)
      precondition(IslandProvider.gemini.plan(sample, at: clock) == tier)
    }
    precondition(IslandProvider.gemini.plan(fixture(verified: false, gemini: true), at: clock) == nil)
    // A working tool without an account appears with a way to connect it.
    var guest = fixture()
    guest.liveSessions = working([.gemini])
    bar.summary = guest
    owner.expand()
    precondition(model.quotaProviders == [.claude, .codex, .gemini])
    try render("list-unlinked", bar, model)
    owner.collapse()
    // Monthly totals decide usage order independently of pinned tools.
    let extra: [(IslandProvider, Double)] = [
      (.kimi, 4_000_000), (.opencode, 88_000_000), (.gemini, 31_000_000), (.zcode, 1_200_000),
    ]
    func usage(_ count: Int, openTokens: Double = 88_000_000) -> MeterSummary {
      let base = fixture(gemini: true)
      let periods = base.periods.enumerated().map { index, period in
        MeterSummary.Period(
          name: period.name, amount: period.amount, tokens: period.tokens, rows: period.rows,
          priced: period.priced,
          groups: period.groups
            + extra.prefix(count).filter { index > 0 || $0.0 != .kimi }.map {
              MeterSummary.Platform(
                platform: $0.0.rawValue, model: nil, rows: 10, priced: $0.0 == .opencode ? 0 : 10,
                tokens: $0.0 == .opencode ? openTokens : $0.1,
                amount: $0.0 == .opencode ? nil : $0.1 / 1_000_000)
            })
      }
      return MeterSummary(
        quotaDisplay: base.quotaDisplay, deviceCount: 1, busy: false, failed: false,
        currency: base.currency, zone: base.zone, at: base.at, lastClaude: nil, claudeEnabled: true,
        threshold: 80, periods: periods, windows: base.windows, checking: false,
        accounts: base.accounts, activeTools: [])
    }
    model.active = [.claude, .codex]
    precondition(model.usageRanking(usage(0)).recent == [.codex, .claude])
    precondition(
      model.usageRanking(usage(4)).recent == [.codex, .claude, .opencode, .gemini, .kimi, .zcode])
    precondition(model.usageRanking(usage(4)).older.isEmpty)
    var sample = usage(4)
    sample.usageActivity = .init(since: "2027-02-09", today: "2027-02-15", tools: [
      .init(platform: "Codex", lastUsed: "2027-02-09"),
      .init(platform: "Claude Code", lastUsed: "2027-02-15"),
      .init(platform: "OpenCode", lastUsed: "2027-02-08", primaryModel: "DeepSeek"),
      .init(platform: "Gemini CLI", lastUsed: "2027-02-11"),
      .init(platform: "Kimi Code", lastUsed: "2027-02-10"),
      .init(platform: "ZCode", lastUsed: "2027-02-02", primaryModel: "GLM"),
    ])
    let rank = model.usageRanking(sample)
    precondition(rank.recent == [.codex, .claude, .gemini, .kimi])
    precondition(rank.older == [.opencode, .zcode] && rank.olderTokens == 89_200_000)
    precondition(IslandProvider.opencode.usageModel(sample) == "DeepSeek")
    precondition(IslandProvider.claude.usageModel(sample) == nil)
    // Freeze when the panel opens, even before the user switches to usage.
    bar.summary = sample
    owner.expand(manual: true)
    var newer = usage(4, openTokens: 13_000_000_000)
    newer.usageActivity = .init(since: "2027-02-09", today: "2027-02-15", tools:
      sample.usageActivity!.tools.filter { $0.platform != "OpenCode" }
        + [.init(platform: "OpenCode", lastUsed: "2027-02-15", primaryModel: "DeepSeek")])
    bar.summary = newer
    model.page = .usage
    let held = model.usageRanking(newer)
    precondition(held.recent == rank.recent && held.older == rank.older)
    precondition(held.olderTokens == 13_001_200_000)
    model.showOlderUsage = true
    owner.collapse()
    owner.expand(manual: true)
    let refreshed = model.usageRanking(newer)
    precondition(!model.showOlderUsage && refreshed.older == [.zcode])
    precondition(refreshed.recent == [.opencode, .codex, .claude, .gemini, .kimi])
    owner.collapse()
    for count in [0, 1, 2, 3, 4] {
      bar.summary = usage(count)
      owner.expand()
      model.page = .usage
      try render("list-usage-\(count + 2)", bar, model)
      owner.collapse()
    }
    now = clock.addingTimeInterval(1)
    print(
      "Verified the complete account list, fixed rows, panel height and one or two closed tools")
  }

  static func usageDisclosureTests() throws {
    let sample = fixture(gemini: true)
    let periods = sample.periods.enumerated().map { index, period in
      let today = MeterSummary.Platform(platform: "Qwen Code", model: nil, rows: 2,
        priced: 2, tokens: 14_000_000_000, amount: 11792.16)
      let earlier = ["OpenCode", "ZCode"].map {
        MeterSummary.Platform(platform: $0, model: nil, rows: 1, priced: 1,
          tokens: 160_000_000, amount: 32)
      }
      let groups = period.groups + [today] + (index == 2 ? earlier : [])
      return MeterSummary.Period(name: period.name,
        amount: groups.reduce(0) { $0 + ($1.amount ?? 0) },
        tokens: groups.reduce(0) { $0 + $1.tokens }, rows: groups.reduce(0) { $0 + $1.rows },
        priced: groups.reduce(0) { $0 + $1.priced }, groups: groups)
    }
    var data = MeterSummary(quotaDisplay: .used, deviceCount: 1, busy: false, failed: false,
      currency: "CNY", zone: sample.zone, at: ms, lastClaude: nil, claudeEnabled: true,
      threshold: 80, periods: periods, windows: sample.windows, checking: false,
      accounts: sample.accounts)
    data.usageActivity = .init(since: "2026-12-21", today: "2026-12-27", tools: [
      .init(platform: "Codex", lastUsed: "2026-12-25"),
      .init(platform: "Claude Code", lastUsed: "2026-12-26"),
      .init(platform: "Qwen Code", lastUsed: "2026-12-27", primaryModel: "DeepSeek"),
      .init(platform: "OpenCode", lastUsed: "2026-12-10", primaryModel: "GPT"),
      .init(platform: "ZCode", lastUsed: "2026-12-01", primaryModel: "GLM"),
    ])
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    bar.summary = data
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { clock })
    owner.expand(manual: true)
    let model = owner.model
    model.page = .usage
    let order = model.usageRanking(data)
    precondition(order.recent == [.qwen, .codex, .claude] && order.older == [.opencode, .zcode])
    precondition(order.olderCaption?.contains("{") == false)
    if AppLanguage.language == "zh-Hans" {
      precondition(order.olderCaption == "另外 2 个工具 · 本月 3.2 亿")
    }
    precondition(IslandUsageRanking(sample).olderCaption == nil)
    let bounds = model.bounds
    try render("usage-recent", bar, model)
    model.showOlderUsage = true
    try render("usage-older", bar, model)
    precondition(model.bounds == bounds)
    owner.collapse()
    precondition(!model.showOlderUsage)
  }

  static func panelPinTests() throws {
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    let fixed = IslandPreferences(slotCount: 1, mode: .pinned, pinned: [.codex])
    bar.setIslandPreferences(fixed)
    var edits = 0
    bar.islandPreferencesChanged = { _ in edits += 1 }
    bar.summary = fixture()
    var escapeDown = false
    var reads = 0
    var location = NSPoint.zero
    let owner = MeterIsland(
      bar: bar, placement: notch, test: true, clock: { clock },
      readEscape: { reads += 1; return escapeDown }, pointerLocation: { location })
    let model = owner.model
    func pin() {
      owner.expand(manual: true)
      precondition(!model.panelPinned && owner.testPanel.canBecomeKey)
      owner.togglePin()
      precondition(model.panelPinned && model.phase == .expanded && !owner.monitoringClicks)
      precondition(!owner.testPanel.canBecomeKey && !owner.testPanel.canBecomeMain)
    }
    owner.togglePin()
    precondition(!model.panelPinned)
    pin()
    model.page = .usage
    let frame = owner.currentFrame
    owner.collapseUnlessPinned()
    owner.workspaceChanged(Notification(name: NSWorkspace.activeSpaceDidChangeNotification))
    bar.showIsland()
    bar.openWindow("accounts")
    bar.summary = fixture(6)
    precondition(model.panelPinned && model.phase == .expanded && model.page == .usage)
    precondition(owner.currentFrame == frame && model.active == [.codex])
    try render("panel-pinned", bar, model)
    owner.togglePin()
    precondition(!model.panelPinned && !owner.watchingEscape)
    precondition(model.phase == .expanded && model.page == .usage)
    owner.collapseUnlessPinned()
    precondition(model.phase == .idle)
    func pointer(_ inside: Bool) {
      location = inside ? NSPoint(x: owner.currentFrame.midX, y: owner.currentFrame.midY) : .zero
      let e = NSEvent.enterExitEvent(with: inside ? .mouseEntered : .mouseExited,
        location: inside ? CGPoint(x: 24, y: 24) : CGPoint(x: -5, y: -5),
        modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: owner.testPanel.windowNumber, context: nil, eventNumber: 1,
        trackingNumber: 0, userData: nil)!
      if inside { owner.mouseEntered(with: e) } else { owner.mouseExited(with: e) }
    }
    func tick() { RunLoop.main.run(until: Date().addingTimeInterval(0.1)) }
    pin()
    precondition(!owner.watchingEscape && reads == 0)
    pointer(true)
    precondition(owner.watchingEscape)
    pointer(false)
    precondition(!owner.watchingEscape)
    let count = reads
    escapeDown = true // The editor, not Argus, has the keyboard.
    tick()
    precondition(model.panelPinned && !owner.watchingEscape && reads == count,
      "Escape outside should not be checked and must leave the panel pinned")
    precondition(!owner.handle(key(53)) && model.panelPinned)
    pointer(true)
    tick()
    precondition(owner.watchingEscape && model.panelPinned, "Ignore Escape held across entry")
    precondition(!owner.handle(key(53)) && model.panelPinned)
    escapeDown = false
    tick()
    escapeDown = true
    let timeout = Date().addingTimeInterval(1)
    while model.panelPinned && Date() < timeout {
      RunLoop.main.run(until: Date().addingTimeInterval(0.01))
    }
    precondition(model.phase == .idle && !model.panelPinned && !owner.watchingEscape)
    escapeDown = false
    pin()
    precondition(owner.watchingEscape)
    // Simulate a delayed mouseExited event. Check position before sampling.
    let beforeExit = reads
    location = .zero
    tick()
    precondition(!owner.watchingEscape && model.panelPinned && reads == beforeExit)
    pointer(true)
    precondition(owner.handle(key(53)) && model.phase == .idle && !model.panelPinned)
    pin()
    owner.collapse() // Both the title and the up arrow use this path.
    precondition(model.phase == .idle && !model.panelPinned)
    pin()
    owner.displayChanged(disconnected: false)
    precondition(model.panelPinned && model.phase == .expanded)
    owner.displayChanged(disconnected: true)
    precondition(model.phase == .idle && !model.panelPinned)
    for (hide, show) in [
      (NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.sessionDidBecomeActiveNotification),
      (NSWorkspace.willSleepNotification, NSWorkspace.didWakeNotification),
      (NSWorkspace.screensDidSleepNotification, NSWorkspace.screensDidWakeNotification),
      (Notification.Name("com.apple.screenIsLocked"), Notification.Name("com.apple.screenIsUnlocked")),
    ] {
      pin()
      owner.workspaceChanged(Notification(name: hide))
      owner.relocate() // A display change while asleep must not revive the panel.
      owner.expand(manual: true)
      precondition(!model.panelPinned && !owner.watchingEscape)
      precondition(model.phase == .idle && !owner.hasAttachedContent)
      owner.workspaceChanged(Notification(name: show))
      precondition(!model.panelPinned && model.phase == .idle)
    }
    pin()
    owner.workspaceChanged(Notification(name: NSWorkspace.willSleepNotification))
    owner.workspaceChanged(Notification(name: Notification.Name("com.apple.screenIsLocked")))
    owner.workspaceChanged(Notification(name: NSWorkspace.didWakeNotification))
    precondition(!owner.hasAttachedContent)
    owner.workspaceChanged(Notification(name: Notification.Name("com.apple.screenIsUnlocked")))
    precondition(owner.hasAttachedContent && model.phase == .idle && !model.panelPinned)
    bar.islandEnabled = false
    pin() // The menu can open a panel without enabling the wings.
    precondition(!bar.islandEnabled && !owner.monitoringClicks)
    owner.collapse()
    bar.islandEnabled = true
    precondition(edits == 0 && bar.islandPreferences == fixed)
    pin()
    owner.stop()
    precondition(!owner.watchingEscape)
    let reopened = MeterIsland(bar: bar, placement: notch, test: true, clock: { clock })
    precondition(!reopened.model.panelPinned && !model.panelPinned && reopened.model.preferencesConfig == fixed)
    reopened.stop()
    print("Verified panel pin, outside click, app/space changes, pointer-scoped Escape, sleep, lock and display removal")
  }

  /// Reports focus to its views without ever taking the keyboard.
  private final class FocusedPanel: NSPanel {
    override var isKeyWindow: Bool { true }
    override var isMainWindow: Bool { true }
    // Clear glass blurs in the background and turns clear with focus, which
    // AppKit asks for here rather than through the two properties above.
    @objc(_hasActiveAppearance) func activeAppearance() -> Bool { true }
    @objc(_hasKeyAppearance) func keyAppearance() -> Bool { true }
  }
  /// Sharp stripes, so that any frosting in front of them shows.
  private final class StripedView: NSView {
    override func draw(_ dirtyRect: NSRect) {
      NSColor.white.setFill()
      bounds.fill()
      NSColor.black.setFill()
      for x in stride(from: 0, to: bounds.width, by: 24) {
        CGRect(x: x, y: 0, width: 12, height: bounds.height).fill()
      }
    }
  }
  // Glass samples what is behind a window, which an offscreen bitmap cannot
  // show, and it looks different once the panel has focus. Both windows stay
  // below the desktop picture. Only windows of this process are captured.
  @available(macOS 26.0, *)
  static func glassTests() async throws {
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    guard let display = NSScreen.screens.first else { return }
    let area = CGRect(origin: display.frame.origin, size: CGSize(width: 1200, height: 700))
    let placement = IslandPlacement(
      frame: area, visible: area, inset: 32,
      left: CGRect(x: area.minX, y: area.maxY - 32, width: 507.5, height: 32),
      right: CGRect(x: area.minX + 692.5, y: area.maxY - 32, width: 507.5, height: 32), anchor: nil)
    let model = IslandModel(placement: placement, preferences: nil)
    // This panel shows the real time, so move the sample resets to today.
    let base = fixture(gemini: true)
    let now = Date().timeIntervalSince1970 * 1000
    bar.summary = MeterSummary(
      quotaDisplay: .used, deviceCount: 1, busy: false, failed: false, currency: base.currency,
      zone: base.zone, at: now, lastClaude: nil, claudeEnabled: true, threshold: 80,
      periods: base.periods,
      windows: base.windows.map {
        .init(
          name: $0.name, plan: $0.plan, platform: $0.platform, minutes: $0.minutes,
          percent: $0.percent, origin: $0.origin, reset: $0.reset - ms + now, at: now - 1000)
      }, checking: false, accounts: base.accounts, activeTools: [])
    model.active = [.claude, .codex]
    model.linked = [.claude, .codex, .gemini]
    model.sessions = liveFixture().liveSessions!
    model.phase = .expanded
    model.relative = false
    func window(_ frame: CGRect, _ view: NSView, _ level: Int) -> NSPanel {
      let window = FocusedPanel(
        contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered,
        defer: false)
      window.isReleasedWhenClosed = false
      window.ignoresMouseEvents = true
      window.hasShadow = false
      window.isOpaque = false
      window.backgroundColor = .clear
      window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 4 + level)
      window.contentView = view
      window.orderBack(nil)
      return window
    }
    let paper = window(model.bounds.insetBy(dx: -24, dy: -16), StripedView(), 0)
    let canvas = IslandCanvas(frame: CGRect(origin: .zero, size: model.bounds.size))
    let panel = window(model.bounds, canvas, 1)
    canvas.present(IslandPose(model), panel: panel, data: bar, model: model, animate: false) {}
    defer {
      canvas.cancel()
      panel.orderOut(nil)
      paper.orderOut(nil)
    }
    // Bare glass between the first two rows, where nothing else is drawn.
    let gap =
      placement.topBand + IslandMetrics.gap + IslandMetrics.bar + IslandMetrics.group
      + IslandMetrics.card
    func sharpness(_ name: String, on panel: NSPanel) async throws -> Double {
      try await Task.sleep(for: .milliseconds(400))
      let content = try await SCShareableContent.currentProcess
      let own = content.windows.filter {
        [panel.windowNumber, paper.windowNumber].contains(Int($0.windowID))
      }
      guard own.count == 2, let screen = content.displays.first else {
        fatalError("The glass is not on a display")
      }
      let setup = SCStreamConfiguration()
      setup.sourceRect = CGRect(
        x: panel.frame.minX - display.frame.minX, y: display.frame.maxY - panel.frame.maxY,
        width: panel.frame.width, height: panel.frame.height)
      setup.width = Int(panel.frame.width) * 2
      setup.height = Int(panel.frame.height) * 2
      setup.showsCursor = false
      setup.ignoreShadowsDisplay = true
      let shot = NSBitmapImageRep(
        cgImage: try await SCScreenshotManager.captureImage(
          contentFilter: SCContentFilter(display: screen, including: own), configuration: setup))
      // Sample the same spot inside the first chip before and after changing the
      // preset. A model-only update could otherwise pass while the panel stayed amber.
      if name == "glass" || name == "glass-cobalt" {
        let x = Int(placement.inset + 8) * 2
        let y = Int(placement.topBand + IslandMetrics.gap + IslandMetrics.bar / 2) * 2
        let fill = shot.colorAt(x: x, y: y)!.usingColorSpace(.sRGB)!
        let warmth = fill.redComponent - fill.blueComponent
        precondition(name == "glass" ? warmth > 0.06 : warmth < -0.06, "Stale glass chip: " + name)
      }
      if let path = ProcessInfo.processInfo.environment["AI_METER_ISLAND_RENDERS"] {
        try shot.representation(using: .png, properties: [:])!.write(
          to: URL(fileURLWithPath: path).appendingPathComponent(name + ".png"))
      }
      if name == "glass-idle" {
        let center = shot.pixelsWide / 2
        precondition(shot.pixelsHigh == Int(placement.topBand * 2))
        for y in [0, shot.pixelsHigh / 2, shot.pixelsHigh - 1] {
          let pixel = shot.colorAt(x: center, y: y)!.usingColorSpace(.sRGB)!
          precondition(max(pixel.redComponent, pixel.greenComponent, pixel.blueComponent) < 0.015,
            "Folded island must not leave a bright bottom edge")
        }
        return 0
      }
      var edges = [Double]()
      for y in Int((gap + 2) * 2)..<Int((gap + IslandMetrics.group - 2) * 2) {
        // Use the same unprinted strip between the provider and the first
        // numeric column, once with bare glass and once with the usage well.
        let line = (320..<448).compactMap { x in
          shot.colorAt(x: x, y: y).map {
            0.2126 * $0.redComponent + 0.7152 * $0.greenComponent + 0.0722 * $0.blueComponent
          }
        }
        edges += zip(line, line.dropFirst()).map { abs($0 - $1) }
      }
      edges.sort()
      return edges[edges.count * 98 / 100]
    }
    guard
      let glass = canvas.subviews.compactMap({ $0 as? IslandGlass }).first,
      let lens = glass.subviews.compactMap({ $0 as? NSGlassEffectView }).first
    else { fatalError("Missing glass") }
    let clear = try await sharpness("glass", on: panel)
    let currentFrame = panel.frame
    bar.applyAccent("cobalt")
    _ = try await sharpness("glass-cobalt", on: panel)
    precondition(panel.frame == currentFrame && !canvas.isAnimating && canvas.contentCount == 1)
    let unmodified = bar.summary
    bar.summary?.planValue = .init(multiple: 5.3, saved: 11792.16)
    model.page = .usage
    let shielded = try await sharpness("glass-usage", on: panel)
    precondition(shielded < clear * 0.72, "The usage well lets the page through")
    print("Foreground stripe contrast through usage well", shielded, "vs bare glass", clear)
    bar.summary = unmodified
    model.page = .quota
    // The same panel with the frosted variant tells what a blur measures here.
    lens.style = .regular
    let frosted = try await sharpness("glass-frosted", on: panel)
    precondition(clear > 3 * frosted, "The page behind is a blur: \(clear), frosted \(frosted)")
    print("Verified clear glass in a focused panel", clear, "against frosted", frosted)
    lens.style = .clear
    model.phase = .idle
    canvas.present(IslandPose(model), panel: panel, data: bar, model: model, animate: false) {}
    _ = try await sharpness("glass-idle", on: panel)
    panel.orderOut(nil)
    // The pinned panel must use its production NSPanel subclass, with real
    // focus state, not the simulated foreground window used for the baseline.
    let owner = MeterIsland(bar: bar, placement: placement, test: true)
    defer { owner.stop() }
    owner.expand(manual: true)
    let pinned = owner.testPanel
    pinned.ignoresMouseEvents = true
    pinned.level = panel.level
    pinned.orderBack(nil)
    owner.togglePin()
    let pinnedClear = try await sharpness("glass-pinned", on: pinned)
    precondition(!pinned.isKeyWindow && !pinned.canBecomeKey && !pinned.isMainWindow)
    precondition(pinnedClear >= clear * 0.90, "Pinned glass turned gray without focus: \(pinnedClear)")
    print("Verified pinned glass without keyboard focus", pinnedClear)
  }

  static func liveTests() throws {
    let single = IslandPreferences(slotCount: 1, mode: .pinned, pinned: [.gemini, .gemini])
    let double = IslandPreferences(mode: .pinned, pinned: [.gemini, .gemini])
    precondition(single.pinned == [.gemini] && double.pinned == [.gemini, .claude])
    let payload = try JSONEncoder().encode(double)
    let decoded = try JSONDecoder().decode(IslandPreferences.self, from: payload)
    precondition(decoded == double && String(decoding: payload, as: UTF8.self).contains("gemini"))
    for tool in IslandProvider.allCases { precondition(IslandProvider.resolve(tool.key) == tool) }
    let suite = "local.argus.test." + UUID().uuidString
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    single.save(in: defaults)
    precondition(IslandPreferences.saved(in: defaults) == single)
    let data = liveFixture()
    let rows = IslandProvider.gemini.limits(data, at: clock)
    precondition(rows.map(\.minutes) == [300, 10080])
    precondition(
      IslandProvider.gemini.limits(fixture(verified: false, gemini: true), at: clock).isEmpty)
    var history = IslandHistory()
    history.observe(data, now: clock)
    precondition(history.points(for: rows[1]).first?.used == 54)
    precondition(IslandProvider.top(data, at: clock) == [.claude, .gemini])
    precondition(IslandProvider.top(data, at: clock, preferences: .init(slotCount: 1)) == [.claude])
    precondition(
      IslandProvider.top(data, at: clock.addingTimeInterval(62), preferences: .init(mode: .live))
        .count == 2)
    precondition(
      IslandProvider.top(data, at: clock.addingTimeInterval(385), preferences: .init(mode: .live))
        .isEmpty)
    precondition(
      IslandProvider.top(data, at: clock.addingTimeInterval(62), preferences: single) == [.gemini])
    var target = ""
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {},
      reveal: { target = $0 })
    var liveTime = clock
    bar.setIslandPreferences(.init(mode: .live))
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { liveTime })
    defer { owner.stop() }
    bar.summary = data
    let model = owner.model
    precondition(
      model.sessions.count == 4 && model.session(for: .claude)?.elapsed(at: clock) == 36.5)
    precondition(model.session(for: .codex)?.elapsed(at: clock.addingTimeInterval(2)) == 42)
    try render("live-idle", bar, model)
    owner.preview()
    try render("live-preview", bar, model)
    owner.expand()
    precondition(model.page == .quota)
    try render("live-quota", bar, model)
    model.page = .live
    try render("live-sessions", bar, model)
    owner.togglePin()
    precondition(model.panelPinned && model.preferencesConfig == IslandPreferences(mode: .live))
    precondition(model.page == .live && model.sessions.count == 4)
    model.page = .quota
    precondition(model.quotaProviders == [.claude, .codex, .gemini])
    try render("gemini-quota", bar, model)
    var idle = data
    idle.liveSessions = []
    bar.summary = idle
    precondition(model.panelPinned && model.phase == .expanded && model.active.isEmpty)
    owner.togglePin()
    precondition(!model.panelPinned && model.phase == .expanded && model.active.isEmpty)
    bar.openIslandSettings()
    precondition(target == "island-settings" && !owner.hasAttachedContent)
    bar.setIslandPreferences(single)
    precondition(model.active == [.gemini] && owner.hasAttachedContent)
    try render("pinned-solo", bar, model)
    let preferencesMenu = bar.makeMenu()
    let master = preferencesMenu.indexOfItem(withTitle: tr("启用灵动岛"))
    precondition(master >= 0)
    preferencesMenu.performActionForItem(at: master)
    precondition(!bar.islandEnabled && !owner.hasAttachedContent)
    precondition(owner.liveActivity.sessions.isEmpty)
    preferencesMenu.performActionForItem(at: master)
    precondition(bar.islandEnabled && model.active == [.gemini] && owner.hasAttachedContent)
    bar.setIslandPreferences(.init(mode: .live))
    precondition(model.active.isEmpty && !owner.hasAttachedContent)
    var same = data
    same.liveSessions = [data.liveSessions![0], data.liveSessions![0], data.liveSessions![2]]
    bar.summary = same
    precondition(model.active == [.claude, .codex] && model.sessions.count == 3)
    var only = data
    only.liveSessions = [data.liveSessions![0]]
    bar.summary = only
    precondition(owner.handle(event()))
    model.page = .live
    try render("live-single", bar, model)
    liveTime = clock.addingTimeInterval(3)
    owner.updateTools(only, now: liveTime)
    precondition(model.phase == .expanded && model.sessions.first?.state == .completed)
    liveTime = clock.addingTimeInterval(11)
    owner.updateTools(only, now: liveTime)
    precondition(model.phase == .expanded && model.sessions.first?.state == .waiting)
    precondition(model.sessions.first?.elapsed(at: clock.addingTimeInterval(80)) == 39.5)
    liveTime = clock.addingTimeInterval(363)
    owner.updateTools(only, now: liveTime)
    precondition(model.phase == .expanded && model.active.isEmpty && owner.nextExpiry == nil)
    bar.summary = idle
    precondition(model.sessions.isEmpty)
    owner.collapse()
    precondition(model.sessions.isEmpty)
    precondition(model.phase == .idle && !owner.hasAttachedContent)
    liveTime = clock
    model.placement = external
    bar.summary = data
    precondition(model.hasCompactPanel && owner.currentFrame == external.rect(.idle))
    bar.setIslandPreferences(.init(slotCount: 1, mode: .pinned, pinned: [.opencode]))
    bar.summary = idle
    precondition(
      model.active == [.opencode] && owner.currentFrame == external.rect(.idle, count: 1))
    print(
      "Verified slot limits, pin/unpin, settings, simultaneous sessions, state ranking, expiry and Gemini quotas"
    )
  }

  static func dashboardLifecycle() {
    var state = DashboardLifecycle()
    precondition(!state.takeRefresh(ready: true, visible: true))
    for _ in 0..<100 {
      state.changed()
      precondition(!state.takeRefresh(ready: true, visible: false))
    }
    precondition(!state.takeRefresh(ready: false, visible: true))
    precondition(state.takeRefresh(ready: true, visible: true))
    precondition(!state.takeRefresh(ready: true, visible: true))

    let first = state.beginClose()
    state.changed()
    state.opened()
    precondition(state.takeRefresh(ready: true, visible: true))
    let second = state.beginClose()
    precondition(!state.canRelease(first, visible: false))
    precondition(!state.canRelease(second, visible: true))
    precondition(state.canRelease(second, visible: false))
    state.opened()
    precondition(!state.canRelease(second, visible: false))
    print("Verified coalesced dashboard updates and stale close callbacks")
  }

  static func resetMenu() throws {
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/#fixture")!, test: true, quotaChanged: {},
      reveal: { _ in preconditionFailure("reset action opened dashboard") })
    var sent: [URLRequest] = []
    bar.resetProbe = { sent.append($0) }
    func entry() -> NSMenuItem {
      let items = bar.makeMenu().items.filter { $0.identifier?.rawValue == "OneReset" }
      precondition(items.count == 1 && items[0].submenu == nil && items[0].action != nil)
      return items[0]
    }
    func load(_ json: String) throws {
      var state = fixture()
      state.oneReset = try JSONDecoder().decode(OneResetState.self, from: Data(json.utf8))
      bar.summary = state
    }
    let off = #"{"enabled":false,"failed":false,"unread":false}"#
    precondition(entry().title == "One Reset")
    bar.setResetFeed(.codex, enabled: true)
    precondition(sent.isEmpty)
    try load(
      """
      {"unread":false,"feeds":{"codex":\(off),"claude":\(off),"gemini":\(off)}}
      """)
    for provider in ResetProvider.allCases {
      bar.setResetFeed(provider, enabled: false)
      bar.setResetFeed(provider, enabled: true)
      let req = sent.last!
      precondition(req.httpMethod == "POST" && req.url?.fragment == nil)
      precondition(req.url?.path == "/api/reset-feed")
      let body = try JSONSerialization.jsonObject(with: req.httpBody!) as! [String: Any]
      precondition(
        body["provider"] as? String == provider.rawValue && body["enabled"] as? Bool == true)
    }
    precondition(sent.count == 3)
    try load(
      """
      {"unread":true,"feeds":{
      "codex":{"enabled":true,"failed":false,"unread":false,
        "latest":{"id":"123","url":"https://x.com/thsottiaux/status/123","announcedAt":1730000000000,"confirmed":true}},
      "claude":{"enabled":true,"failed":false,"unread":true,
        "latest":{"id":"bonus-1","url":"https://support.claude.com/en/articles/456","announcedOn":"2026-01-01",
        "banked":true,"expiresAt":1730000000000,"confirmed":true}},
      "gemini":{"enabled":true,"failed":true,"unread":true,
        "latest":{"id":"789","url":"https://x.com/_mohansolo/status/789","announcedAt":1730000000000,"confirmed":false}}
      }}
      """)
    let active = bar.summary!.oneReset!
    precondition(active.firstUnread == .claude && entry().title == "● One Reset")
    precondition(sent.count == 3)
    for provider in ResetProvider.allCases {
      let post = active[provider]!.latest!
      precondition(provider.original(post)?.absoluteString == post.url)
      for another in ResetProvider.allCases where another != provider {
        precondition(another.original(post) == nil)
      }
      let malicious = ResetPost(
        id: post.id, url: post.url.replacingOccurrences(of: ".com/", with: ".com.invalid/"),
        announcedAt: nil, announcedOn: nil, effectiveAt: nil, expiresAt: nil, confirmed: true,
        banked: nil)
      precondition(provider.original(malicious) == nil)
      bar.markResetRead(provider, id: "stale")
      bar.markResetRead(provider, id: post.id)
      if provider != .codex {
        precondition(sent.last?.url?.path == "/api/reset-read")
        let body = try JSONDecoder().decode([String: String].self, from: sent.last!.httpBody!)
        precondition(body == ["provider": provider.rawValue, "id": post.id])
      }
    }
    let claude = active[.claude]!.latest!
    let asia = claude.announcement(zone: TimeZone(identifier: "Asia/Shanghai")!)
    let us = claude.announcement(zone: TimeZone(identifier: "America/Los_Angeles")!)
    precondition(asia.day == us.day && asia.time == nil && us.time == nil)
    precondition(claude.status(clock) == tr("Claude 重置券") + " · " + tr("已过期"))
    precondition(
      claude.status(clock.addingTimeInterval(-1)) == tr("Claude 重置券") + " · " + tr("需手动使用"))
    precondition(active[.codex]!.latest!.announcement(zone: .current).time != nil)
    let schedule = """
      {"enabled":true,"failed":false,"unread":true,"nextCheckAt":1730000005000,
       "previous":{"id":"123","url":"https://x.com/thsottiaux/status/123","announcedAt":1729999999000,"confirmed":true},
       "next":{"id":"124","url":"https://x.com/thsottiaux/status/124","announcedAt":1729999999000,
         "effectiveAt":1730003600000,"confirmed":true}}
      """
    var times = try JSONDecoder().decode(OneResetState.Feed.self, from: Data(schedule.utf8))
    let pair = times.times(at: clock)
    precondition(pair.previous?.id == "123" && pair.next?.id == "124")
    let zone = TimeZone(identifier: "Asia/Shanghai")!
    precondition(
      pair.previous?.announcement(zone: zone).time == String(fixture().clock(ms - 1000).prefix(5)))
    precondition(
      pair.next?.announcement(zone: zone, preferEffective: true).time
        == String(fixture().clock(ms + 3_600_000).prefix(5)))
    let rolled = times.times(at: clock.addingTimeInterval(3600))
    precondition(rolled.previous?.id == "123" && rolled.next == nil)
    var deadline = pair.next!
    deadline.byTime = true
    precondition(
      deadline.announcement(zone: zone, preferEffective: true).time
        == tr("{0} 前", String(fixture().clock(ms + 3_600_000).prefix(5))))
    let later = clock.addingTimeInterval(3601)
    precondition(deadline.status(later) == tr("重置尚未确认"))
    times.previous = deadline
    times.next = deadline
    precondition(times.times(at: later).previous == nil && times.times(at: later).next == nil)
    times.next = pair.previous
    precondition(times.times(at: clock).next == nil)
    times.previous = claude
    times.next = active[.gemini]?.latest
    precondition(times.times(at: clock).previous == nil && times.times(at: clock).next == nil)
    times.previous = active[.gemini]?.latest
    precondition(times.times(at: clock).previous == nil)
    precondition(active[.claude]?.times(at: clock).previous == nil)
    precondition(!ResetProvider.claude.validID("-123") && !ResetProvider.gemini.validID("123x"))
    precondition(sent.count == 5)
    bar.setResetFeed(.gemini, enabled: false)
    let disabled = try JSONSerialization.jsonObject(with: sent.last!.httpBody!) as! [String: Any]
    precondition(
      disabled["provider"] as? String == "gemini" && disabled["enabled"] as? Bool == false)
    precondition(sent.count == 6)
    print(
      "Verified One Reset menu, three feeds, date precision, expiry, stale reads and source links")
  }

  private static func findScroll(in view: NSView) -> NSScrollView? {
    if let scroll = view as? NSScrollView { return scroll }
    for child in view.subviews {
      if let found = findScroll(in: child) { return found }
    }
    return nil
  }

  private static func columns(_ view: NSView) -> [IslandColumnProbe.Marker] {
    if let marker = view as? IslandColumnProbe.Marker { return [marker] }
    return view.subviews.flatMap { columns($0) }
  }

  // Drive the actual SwiftUI disclosure with local mouse events. Assigning the
  // binding before mounting the host misses the first-click transition from
  // a fixed stack to a newly created scroll view.
  static func usageExpansionTests() {
    var issues = [String]()
    for accounts in 2...3 {
      for recent in 1...3 {
        for older in [false, true] {
          let all = IslandProvider.allCases
          let tools = older ? all : Array(all.prefix(recent))
          let sample = fixture(gemini: accounts == 3)
          let groups = tools.map {
            MeterSummary.Platform(platform: $0.rawValue, model: nil, rows: 1, priced: 1, tokens: 32, amount: 1)
          }
          let periods = sample.periods.map {
            MeterSummary.Period(name: $0.name, amount: Double(tools.count), tokens: Double(tools.count * 32),
              rows: tools.count, priced: tools.count, groups: groups)
          }
          var data = MeterSummary(
            quotaDisplay: .used, deviceCount: 1, busy: false, failed: false, currency: "USD",
            zone: "UTC", at: ms, lastClaude: nil, claudeEnabled: nil, threshold: 80, periods: periods,
            windows: sample.windows, checking: false, accounts: sample.accounts)
          data.usageActivity = .init(since: "2026-12-21", today: "2026-12-27", tools:
            tools.enumerated().map { i, tool in
              .init(platform: tool.rawValue, lastUsed: i < recent ? "2026-12-27" : "2026-12-10")
            })
          let bar = MeterBar(
            server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
          bar.summary = data
          let model = IslandModel(placement: notch, preferences: nil)
          model.linked = accounts == 3 ? [.claude, .codex, .gemini] : [.claude, .codex]
          model.phase = .expanded
          model.page = .usage
          precondition(model.rows == accounts && model.usageRanking(data).recent.count == recent)
          let rect = CGRect(origin: .zero, size: model.bounds.size)
          let window = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
          let host = NSHostingView(rootView: IslandView(data: bar, model: model, testTime: clock))
          host.sizingOptions = []
          window.contentView = host
          host.frame = rect
          window.setFrameOrigin(CGPoint(x: -20000, y: -20000))
          window.orderBack(nil)
          defer { window.orderOut(nil); window.contentView = nil }
          func settle() {
            host.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.06))
            host.layoutSubtreeIfNeeded()
          }
          func cells() -> [IslandColumnProbe.Marker] {
            columns(host).filter { $0.period == periods[0].name }
          }
          settle()
          let tag = "\(accounts) accounts, \(recent) recent, older=\(older)"
          let header = cells().first { $0.header }!
          let headerY = header.convert(header.bounds, to: host).midY
          let top = notch.topBand + IslandMetrics.gap + IslandMetrics.bar + IslandMetrics.group
          if abs(headerY - top - 12) > 0.5 { issues.append("Header at \(headerY) instead of \(top + 12): \(tag)") }
          guard older else { continue }
          // With many recent tools scroll to the button first, like the user.
          if let scroll = findScroll(in: host), let document = scroll.documentView {
            document.scrollToVisible(CGRect(x: 0, y: document.bounds.maxY - 1, width: 1, height: 1))
            settle()
          }
          let lastY = cells().filter { !$0.header }.map { $0.convert($0.bounds, to: host).midY }.max()!
          let point = host.convert(CGPoint(x: rect.midX, y: lastY + 42), to: nil)
          for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
            window.sendEvent(NSEvent.mouseEvent(with: type, location: point, modifierFlags: [],
              timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
              context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!)
          }
          settle()
          guard model.showOlderUsage, let scroll = findScroll(in: host) else {
            issues.append("Disclosure failed to open: \(tag), lastY \(lastY), point \(point)")
            continue
          }
          let rows = cells().filter { !$0.header }
            .map { $0.convert($0.bounds, to: host).midY }.sorted()
          guard rows.count == tools.count else { issues.append("Missing rows: \(tag)"); continue }
          let visible = scroll.contentView.convert(scroll.contentView.bounds, to: host)
          // Each row is 42 pt. The last 12 pt of the viewport fade out.
          let center = rows[recent]
          if center - 21 < visible.minY - 0.5 || center + 21 > visible.maxY - 12 + 0.5 {
            issues.append("First older row at \(center) clipped in \(visible) after first click: \(tag)")
          }
        }
      }
    }
    precondition(issues.isEmpty, issues.joined(separator: "\n"))
    print("Verified stable usage header and first disclosure click in six live panel configurations")
  }

  static func scrollLayoutTests() {
    if ProcessInfo.processInfo.environment["ARGUS_EXPECT_LEGACY"] == "1" {
      precondition(NSScroller.preferredScrollerStyle == .legacy,
        "Expected macOS to use legacy scrollers with Show scroll bars set to Always")
      print("Verified macOS prefers legacy scrollers before applying list overrides")
    }
    // Test the two real tabs rather than a blank SwiftUI ScrollView. Using
    // AppKit's legacy style here needs no global preference change on CI.
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
    let model = IslandModel(placement: notch, preferences: nil)
    let tools = IslandProvider.allCases.map {
      MeterSummary.Platform(platform: $0.rawValue, model: nil, rows: 1, priced: 1, tokens: 32, amount: 1)
    }
    let periods = fixture().periods.map {
      MeterSummary.Period(name: $0.name, amount: 7, tokens: 224, rows: 7, priced: 7, groups: tools)
    }
    bar.summary = MeterSummary(
      quotaDisplay: .used, deviceCount: 1, busy: false, failed: false, currency: "USD", zone: "UTC",
      at: ms, lastClaude: nil, claudeEnabled: nil, threshold: 80, periods: periods,
      windows: [], checking: false, accounts: [])
    model.phase = .expanded
    model.sessions = liveFixture().liveSessions!
    let rect = CGRect(origin: .zero, size: model.bounds.size)
    let window = NSWindow(contentRect: rect, styleMask: .borderless, backing: .buffered, defer: false)
    for page in [IslandPage.usage, .live] {
      model.page = page
      let host = NSHostingView(rootView: IslandView(data: bar, model: model, testTime: clock))
      host.sizingOptions = []
      window.contentView = host
      host.frame = rect
      host.layoutSubtreeIfNeeded()
      guard let scroll = findScroll(in: host), let document = scroll.documentView else {
        preconditionFailure("The long \(page) list did not mount")
      }
      scroll.scrollerStyle = .legacy
      scroll.tile()
      host.layoutSubtreeIfNeeded()
      let expected = rect.width - 2 * (notch.inset + (page == .usage ? 12 : 0))
      let loss = expected - scroll.contentSize.width
      precondition(abs(loss) <= 0.5, "\(page) system scrollbar took \(loss) pt from the rows")
      precondition(!scroll.hasVerticalScroller, "System indicator is still enabled on \(page)")
      precondition(abs(document.frame.width - expected) <= 0.5 && document.frame.height > scroll.contentSize.height)
      if page == .usage {
        let cells = columns(host)
        for period in periods {
          let column = cells.filter { $0.period == period.name }
          let rightEdges = column.map { $0.convert($0.bounds, to: host).maxX }
          precondition(column.contains { $0.header } && column.contains { !$0.header })
          precondition(rightEdges.max()! - rightEdges.min()! <= 0.5,
            "Header and row misaligned for \(period.name): \(rightEdges)")
        }
      }
      let viewport = scroll.contentSize
      let usage = page == .usage
      func thumb(_ y: CGFloat) -> CGRect? {
        let bounds = CGRect(x: 0, y: y, width: expected, height: viewport.height * 20)
        return IslandScrollIndicator.thumb(in: viewport, bounds: bounds, usage: usage)
      }
      let first = thumb(0)!
      let last = thumb(-19 * viewport.height)!
      precondition(first.width == 3 && first.height == 24)
      precondition(first.maxX == expected + (usage ? 12 : 0) - 3)
      precondition(first.midY < last.midY && first.minY == viewport.height - last.maxY)
      precondition(thumb(3) == first && thumb(-20 * viewport.height) == last)
      precondition(IslandScrollIndicator.thumb(in: viewport, bounds: .zero, usage: usage) == nil)
      window.contentView = nil
    }
    print("Verified 3 pt overlay indicators, legacy scroller widths and all usage column edges")
  }

  static func main() throws {
    for inset: CGFloat in [24, 27.5, 32, 37.25] {
      let fullScreen = IslandPlacement(frame: screen, visible: screen, inset: inset,
        left: CGRect(x: 0, y: 0, width: 771.5, height: inset),
        right: CGRect(x: 956.5, y: 0, width: 771.5, height: inset), anchor: nil)
      for count in [1, 2] {
        let idle = fullScreen.rect(.idle, count: count)
        precondition(idle.height == inset && idle.minY == screen.maxY - inset,
          "Folded panel protrudes below the hardware band")
      }
    }
    precondition(notch.rect(.idle).height == 32 && external.rect(.idle).height == 36)
    dashboardLifecycle()
    _ = NSApplication.shared
    NSApp.setActivationPolicy(.accessory)
    scrollLayoutTests()
    usageExpansionTests()
    let glassModel = IslandModel(placement: notch, preferences: nil)
    let glassView = IslandGlass(frame: .zero)
    let closed = glassView.appearance(for: IslandPose(glassModel))
    precondition(closed.hidden && closed.rim == 0 && closed.black == 1)
    glassModel.phase = .preview
    let hover = glassView.appearance(for: IslandPose(glassModel))
    precondition(!hover.hidden && hover.rim > 0 && hover.rim < 1)
    glassModel.phase = .expanded
    let open = glassView.appearance(for: IslandPose(glassModel))
    precondition(!open.hidden && open.rim == 1 && (0.52...0.58).contains(open.floor))
    let oldSummary = #"""
      {"quotaDisplay":"used","busy":false,"failed":false,"currency":"CNY","zone":"UTC","at":1,
       "threshold":80,"periods":[],"windows":[],"checking":false,"accounts":[]}
      """#
    let old = try JSONDecoder().decode(MeterSummary.self, from: Data(oldSummary.utf8))
    precondition(old.planValue == nil && old.planCaption == nil)
    let updated = oldSummary.replacingOccurrences(of: #""accounts":[]"#,
      with: #""accounts":[], "planValue":{"multiple":2,"saved":11792.16}"#)
    var valueSample = try JSONDecoder().decode(MeterSummary.self, from: Data(updated.utf8))
    precondition(valueSample.planCaption?.contains("¥11,792") == true)
    precondition(valueSample.compactMoney(11792.16).hasSuffix("11,792"))
    precondition(valueSample.compactMoney(-1000.45).hasSuffix("-1,000"))
    precondition(valueSample.compactMoney(12.34).hasSuffix("12.34"))
    valueSample.planValue = .init(multiple: 0.5, saved: 0)
    precondition(valueSample.planCaption?.contains("50%") == true)
    valueSample.planValue = .init(multiple: 2, saved: 3200)
    precondition(valueSample.planCaption?.contains("3,200") == true)
    glassModel.active = [.qwen]
    glassModel.preferencesConfig = .init(mode: .live, pinned: [.qwen])
    precondition(!glassModel.usageRanking(valueSample).recent.contains(.qwen))
    glassModel.preferencesConfig = .init(slotCount: 1, mode: .smart, pinned: [.qwen])
    precondition(glassModel.usageRanking(valueSample).recent.isEmpty)
    // On Monday the first of the month, last week's tools have no period
    // totals. The activity dates, in the ledger's timezone, still include them.
    let monthStartJSON = oldSummary.replacingOccurrences(of: #""accounts":[]"#, with: #"""
      "accounts":[], "usageActivity":{"since":"2027-01-26","today":"2027-02-01","tools":[
        {"platform":"Qwen Code","lastUsed":"2027-01-26","primaryModel":"DeepSeek"},
        {"platform":"Kimi Code","lastUsed":"2027-01-25"},
        {"platform":"Gemini CLI","lastUsed":"2027-02-02"}]}
      """#)
    let monthStart = try JSONDecoder().decode(MeterSummary.self, from: Data(monthStartJSON.utf8))
    precondition(glassModel.usageRanking(monthStart).recent == [.qwen])
    precondition(glassModel.usageRanking(monthStart).older.isEmpty)
    precondition(IslandProvider.qwen.usageModel(monthStart) == "DeepSeek")
    try resetMenu()
    let iconFolder =
      ProcessInfo.processInfo.environment["ARGUS_TEST_RESOURCES"]
      ?? "release/Argus AI Usage.app/Contents/Resources"
    let appIcon = NSImage(contentsOfFile: "\(iconFolder)/AppIcon.icns")
      ?? NSImage(contentsOfFile: "public/mark.svg")
    appIcon?.setName("AppIcon")
    for icon in ["claude", "gemini", "kimi", "qwen", "opencode"] {
      if let image = NSImage(contentsOfFile: "\(iconFolder)/\(icon).png") {
        image.setName(icon)
      }
    }
    try usageDisclosureTests()
    try panelPinTests()
    heartbeatTests()
    try turnTests()
    try silentStates()
    // Keep the physical edges on pixel boundaries at 1x. At 2x also check
    // the original half-point camera edges. Run both on every host.
    let wholePixelNotch = IslandPlacement(
      frame: screen, visible: notch.visible, inset: 32,
      left: CGRect(x: 0, y: 1085, width: 771, height: 32),
      right: CGRect(x: 957, y: 1085, width: 771, height: 32), anchor: nil)
    markTests(placement: wholePixelNotch, scale: 1)
    markTests(placement: notch, scale: 2)
    try residencyTests()
    try smartTests()
    try listTests()
    try liveTests()
    precondition(notch.cutout == 185 && notch.center == 864)
    precondition(external.statusAnchored && !external.hasNotch)
    for phase in [IslandPhase.idle, .preview, .expanded] {
      let slot = notch.rect(phase)
      precondition(slot.maxY == 1117 && slot.midX == 864 && slot.width > 185 && slot.height >= 32)
      let flat = external.rect(phase)
      precondition(flat.maxY == 1091 && external.frame.contains(flat))
    }
    let autoHide = IslandPlacement(
      frame: screen, visible: screen, inset: 0, left: nil, right: nil, anchor: nil)
    precondition(autoHide.rect(.idle).maxY < screen.maxY && !autoHide.statusAnchored)
    print("Verified physical notch, negative-origin secondary display, hidden menu and safe bounds")
    let data = fixture()
    let claude = IslandProvider.claude
    let limits = claude.limits(data, at: clock)
    precondition(limits.count == 2 && limits[0].minutes == 300 && limits[1].minutes == 10080)
    let expected = ["zh-Hans": "120亿", "en": "12B", "ja": "120億", "ko": "120억"]
    precondition(MeterSummary.compact(12_000_000_000) == expected[AppLanguage.language])
    precondition(limits[0].shortReset(clock) == tr("{0}时", 1) + tr("{0}分", 25))
    precondition(
      AppLanguage.language == "zh-Hans" || tr("今日") != "今日" || AppLanguage.language == "ja")

    precondition(claude.limits(data, at: clock.addingTimeInterval(5100)).map(\.minutes) == [10080])
    precondition(claude.limits(data, at: clock.addingTimeInterval(400000)).isEmpty)
    precondition(claude.limits(fixture(verified: false), at: clock).isEmpty)
    precondition(claude.limits(fixture(linked: false), at: clock).isEmpty)
    precondition(QuotaDisplay.remaining.amount(86) == 14 && QuotaDisplay.used.amount(86) == 86)
    var past = IslandHistory()
    for i in 0...7 { past.observe(fixture(i), now: clock) }
    past.observe(data, now: clock)
    precondition(past.points(for: limits[0]).count == 8)
    past.observe(fixture(offset: 1), now: clock)
    precondition(
      past.points(for: limits[0]).last?.used == 47 && past.points(for: limits[0]).count == 8)
    past.observe(fixture(3), now: clock)
    precondition(past.points(for: limits[0]).last?.used == 47)
    past.observe(fixture(resetShift: 1000), now: clock)
    precondition(past.points(for: limits[0]).isEmpty)
    past.observe(fixture(linked: false), now: clock)
    precondition(past.points(for: fixture(resetShift: 1000).windows[0]).isEmpty)
    print(
      "Verified exact resets, remaining/used values, rejected accounts, duplicate/corrected samples and cycle clearing"
    )

    var target: String?
    let bar = MeterBar(
      server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {},
      reveal: { target = $0 })
    bar.setIslandPreferences(.init(mode: .live))
    let owner = MeterIsland(bar: bar, placement: notch, test: true, clock: { clock })
    let model = owner.model
    var sample = data
    sample.activeTools = []
    bar.summary = sample
    owner.preview()
    owner.expand()
    precondition(model.active.isEmpty && !model.hasCompactPanel && model.phase == .idle)
    precondition(!owner.hasAttachedContent)
    bar.toggle()
    precondition(model.phase == .expanded && model.providers.count == 2)
    bar.toggle()
    precondition(model.phase == .idle && !owner.hasAttachedContent)
    bar.showIsland()
    precondition(model.phase == .expanded)
    bar.toggle()
    precondition(model.phase == .idle && !owner.hasAttachedContent)
    sample.activeTools = [.init(platform: "Claude Code", until: ms + 30000)]
    bar.summary = sample
    precondition(model.active == [.claude] && model.hasCompactPanel)
    precondition(owner.hasAttachedContent)
    precondition(model.bounds.minX == 651 && model.bounds.maxX > 956.5)
    try render("solo", bar, model)
    owner.preview()
    try render("solo-hover", bar, model)
    owner.expand()
    try render("solo-expanded", bar, model)
    owner.updateTools(sample, now: clock.addingTimeInterval(31))
    precondition(model.active.isEmpty && model.phase == .idle && !model.hasCompactPanel)
    precondition(!owner.hasAttachedContent)
    sample.activeTools = [.init(platform: "Gemini CLI", until: ms + 60000)]
    bar.summary = sample
    precondition(model.active == [.gemini])
    owner.preview()
    try render("solo-gemini", bar, model)
    owner.collapse()
    sample.activeTools! += [
      .init(platform: "Qwen Code", until: ms + 50000), .init(platform: "Codex", until: ms + 20000),
      .init(platform: "Claude Code", until: ms + 30000),
      .init(platform: "Codex", until: ms + 20000),
    ]
    bar.summary = sample
    precondition(model.active == [.codex, .claude])
    owner.updateTools(sample, now: clock.addingTimeInterval(21))
    precondition(model.active == [.claude, .gemini])
    owner.updateTools(sample, now: clock.addingTimeInterval(52))
    precondition(model.active == [.gemini])
    sample.activeTools = [.init(platform: "Qwen Code", until: ms + 30000)]
    precondition(IslandProvider.top(sample, at: clock, preferences: .init(mode: .live)) == [.qwen])
    print("Verified zero, one, two, four, duplicate sessions, daily ranking and expiry")
    bar.summary = data
    model.history = IslandHistory()
    for i in 0...7 { model.history.observe(fixture(i), now: clock) }
    try render("compact", bar, model)
    owner.preview()
    precondition(model.phase == .preview && owner.currentFrame == notch.rect(.preview))
    try render("hover", bar, model)
    precondition(
      owner.handle(event()) && model.phase == .expanded
        && owner.currentFrame == notch.rect(.expanded))
    let original = model.chart
    for _ in IslandChart.allCases { precondition(owner.handle(event(command: true))) }
    precondition(model.chart == original)
    for style in IslandChart.allCases {
      model.chart = style
      try render(style.rawValue, bar, model)
    }
    precondition(owner.handle(key(124)) && model.page == .usage)
    try render("usage-cost", bar, model)
    bar.summary = fixture(missing: true)
    try render("missing-price", bar, model)
    precondition(owner.handle(key(123)) && model.page == .quota)
    bar.summary = fixture(linked: false)
    try render("unlinked", bar, model)
    bar.summary = data
    bar.summary?.quotaDisplay = .remaining
    model.chart = .ring
    model.relative = false
    try render("remaining", bar, model, high: true)
    precondition(owner.handle(key(53)) && model.phase == .idle && !owner.monitoringClicks)
    model.placement = external
    owner.preview()
    try render("flat-hover", bar, model)
    bar.toggle()
    precondition(owner.currentFrame == external.rect(.expanded))
    try render("flat-expanded", bar, model)
    bar.openWindow("accounts")
    precondition(target == "accounts" && model.phase == .idle)
    bar.islandEnabled = false
    owner.preview()
    owner.expand()
    precondition(model.phase == .idle && !owner.hasAttachedContent)
    bar.toggle()
    precondition(model.phase == .expanded && !bar.islandEnabled)
    let menu = bar.makeMenu()
    menu.performActionForItem(at: menu.indexOfItem(withTitle: tr("模型明细")))
    precondition(target == "models" && model.phase == .idle && !owner.hasAttachedContent)
    let modes = menu.item(withTitle: tr("菜单栏显示"))!.submenu!
    precondition(modes.items.count == 7)
    modes.performActionForItem(at: 3)
    precondition(bar.mode == 3)
    owner.orderOut()
    bar.toggle()
    precondition(model.phase == .idle)
    owner.stop()
    if ProcessInfo.processInfo.environment["ARGUS_TEST_MOTION"] == "1" {
      try exerciseMotion(bar, model)
    }
    if ProcessInfo.processInfo.environment["ARGUS_TEST_GLASS"] == "1", #available(macOS 26.0, *) {
      var result: Result<Void, Error>?
      Task { @MainActor in
        do { result = .success(try await glassTests()) } catch { result = .failure(error) }
      }
      while result == nil { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
      try result?.get()
    }
    precondition(bar.island == nil && !owner.hasAttachedContent)
    let quit = menu.item(withTitle: tr("退出 Argus AI Usage"))
    precondition(quit?.target === NSApp && quit?.action == #selector(NSApplication.terminate(_:)))
    precondition(bar.rendered)
    bar.refreshing = true
    bar.serviceStopped()
    bar.serviceStopped()
    bar.sync()
    bar.poll(afterChange: true)
    bar.setQuotaDisplay(.used)
    precondition(bar.failed && !bar.rendered && !bar.refreshing && !bar.savingDisplay)
    menu.performActionForItem(at: menu.indexOfItem(withTitle: tr("打开主窗口")))
    precondition(target == "")
    print("Verified Quit target, service shutdown and menu access")
    print(
      "Verified hover, click, chart cycle, keyboard pages, Escape, account navigation, disabling and teardown"
    )
  }
}
