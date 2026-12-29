// Developer-only, synthetic profile. The menu button is detached from the real
// status bar and there is no dashboard or foreground activation.
import AppKit

@main @MainActor
final class IdleProbe: NSObject, NSApplicationDelegate {
  private let service = Process()
  private let pipe = Pipe()
  private var channel = Data()
  private var bar: MeterBar?
  private var island: MeterIsland?

  static func main() {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    #if ISLAND_TESTS
      // Standalone, service-free check. The ordinary script also samples
      // the real service below against its isolated 1,000-record fixture.
      verifyRest()
    #else
      let owner = IdleProbe()
      app.delegate = owner
      withExtendedLifetime(owner) { app.run() }
    #endif
  }

  #if ISLAND_TESTS
    static func verifyRest() {
      let screen = NSScreen.screens.first!.frame
      let frame = CGRect(x: screen.minX, y: screen.minY, width: 640, height: 360)
      let visible = CGRect(x: frame.minX, y: frame.minY, width: frame.width, height: frame.height - 24)
      let placement = IslandPlacement(
        frame: frame, visible: visible,
        inset: 0, left: nil, right: nil, anchor: nil)
      let now = Date().timeIntervalSince1970 * 1000
      var islands = [MeterIsland]()
      for style in IslandStyle.allCases {
        let menu = MeterBar(
          server: URL(string: "http://127.0.0.1:1/")!, test: true, quotaChanged: {}, reveal: { _ in })
        menu.setIslandPreferences(.init(style: style))
        let island = MeterIsland(bar: menu, placement: placement, test: true)
        island.testRunEffects = true
        let panel = island.testPanel
        panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 3)
        panel.orderBack(nil)
        let session = MeterSummary.LiveSession(
          provider: "Codex", model: "", state: .thinking, tokensPerSecond: nil,
          sessionTokens: 12, elapsedSeconds: 1, updatedAt: now, activeUntil: now + 600_000)
        var sample = MeterSummary(
          quotaDisplay: .used, deviceCount: 1, busy: false, failed: false,
          currency: "USD", zone: "UTC", at: now, lastClaude: nil, claudeEnabled: false,
          threshold: 85, periods: [], windows: [], checking: false, accounts: [],
          liveSessions: [session])
        menu.summary = sample
        precondition(island.hasAttachedContent == (style != .pure))
        island.preview()
        precondition(island.hasAttachedContent && island.hasScheduledWork)
        // Exercise real deadlines and display callbacks before the teardown.
        RunLoop.main.run(until: Date().addingTimeInterval(0.25))
        island.collapse()
        sample.liveSessions = []
        menu.summary = sample
        islands.append(island)
      }
      func verify() {
        for island in islands {
          precondition(!island.hasAttachedContent && !island.hasScheduledWork && island.nextExpiry == nil)
          let panel = island.testPanel
          let view = panel.contentView!
          precondition(panel.ignoresMouseEvents && view.trackingAreas.count == 1)
          precondition(view.subviews.isEmpty && (view.layer?.sublayers ?? []).isEmpty)
          precondition((view.layer?.animationKeys() ?? []).isEmpty)
        }
      }
      verify()
      let before = IslandCanvas.frameCallbacks
      print("Callbacks before idle:", before)
      let start = ProcessInfo.processInfo.systemUptime
      let until = Date().addingTimeInterval(60)
      while Date() < until {
        RunLoop.main.run(until: min(until, Date().addingTimeInterval(1)))
        verify()
      }
      precondition(ProcessInfo.processInfo.systemUptime - start >= 59.99)
      precondition(IslandCanvas.frameCallbacks == before)
      islands.forEach { $0.stop() }
      print("Idle, 60 s, icon/status/pure: 0 hosting views, timers, light layers and display callbacks")
    }
  #endif

  func applicationDidFinishLaunching(_ notification: Notification) {
    // A pending approval never schedules a breath or a ticking timer.
    let now = Date()
    let ms = now.timeIntervalSince1970 * 1000
    let pending = MeterSummary.LiveSession(
      provider: "Codex", model: "", state: .awaiting, tokensPerSecond: 27,
      sessionTokens: 10, elapsedSeconds: 5, updatedAt: ms, activeUntil: ms,
      leaseUntil: ms + 360_000)
    precondition(!pending.state.running && pending.state.breath == nil)
    precondition(pending.deadline == ms + 360_000)
    precondition(pending.islandState(at: ms + 359_999) == pending)
    precondition(pending.elapsed(at: now.addingTimeInterval(180)) == 5)
    precondition(!pending.visible(at: now.addingTimeInterval(361)))
    let base = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    let home = base.appendingPathComponent("home", isDirectory: true)
    precondition(
      FileManager.default.fileExists(atPath: home.appendingPathComponent("fixture").path))
    service.executableURL = Bundle.main.executableURL!.deletingLastPathComponent()
      .appendingPathComponent("node")
    service.currentDirectoryURL = base
    service.arguments = ["--optimize-for-size", base.appendingPathComponent("server.mjs").path]
    service.environment = [
      "HOME": home.path, "ARGUS_OFFLINE_PRICES": "1", "AI_METER_HOME": base.appendingPathComponent("data").path,
      "PATH": "/usr/bin:/bin", "AIMETER_PARENT": String(getpid()), "AIMETER_DESKTOP": "1",
      "AIMETER_ISLAND": "1",
      // Keep the live-only baseline for comparisons with previous versions.
      "AIMETER_ISLAND_PREFERENCES":
        #"{"islandSlotCount":2,"islandMode":"live","islandPinnedProviders":["claude","codex"]}"#,
    ]
    service.standardInput = Pipe()
    service.standardOutput = pipe
    pipe.fileHandleForReading.readabilityHandler = { [weak self] source in
      let bytes = source.availableData
      if bytes.isEmpty {
        source.readabilityHandler = nil
        return
      }
      DispatchQueue.main.async { self?.receive(bytes) }
    }
    service.terminationHandler = { _ in exit(1) }
    try! service.run()
  }

  private func receive(_ bytes: Data) {
    channel.append(bytes)
    while let end = channel.firstIndex(of: 10) {
      let line = String(decoding: channel[..<end], as: UTF8.self)
      channel.removeSubrange(...end)
      if let bar {
        if line == "changed" || line == "island-changed" { bar.poll(afterChange: true) }
        continue
      }
      guard let url = URL(string: line), url.host == "127.0.0.1", url.fragment?.count == 64 else {
        exit(1)
      }
      let menu = MeterBar(server: url, test: true, quotaChanged: {}, reveal: { _ in exit(1) })
      menu.setIslandPreferences(.init(mode: .live))
      bar = menu
      if let placement = MeterIsland.placement(for: menu) {
        island = MeterIsland(bar: menu, placement: placement, test: true)
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
        guard menu.rendered, menu.summary?.activeTools?.isEmpty == true,
          menu.summary?.liveSessions?.isEmpty == true,
          self.island?.hasAttachedContent == false, self.island?.hasScheduledWork == false
        else { exit(1) }
        print("ready")
        fflush(stdout)
      }
    }
  }
}
