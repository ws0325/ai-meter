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
    let owner = IdleProbe()
    app.setActivationPolicy(.prohibited)
    app.delegate = owner
    withExtendedLifetime(owner) { app.run() }
  }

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
      "HOME": home.path, "AI_METER_HOME": base.appendingPathComponent("data").path,
      "PATH": "/usr/bin:/bin", "AIMETER_PARENT": String(getpid()), "AIMETER_DESKTOP": "1",
      "AIMETER_ISLAND": "1",
      // This fixture measures the hidden, live-only idle baseline. Smart
      // mode intentionally keeps the selected providers visible at rest.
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
          self.island?.hasAttachedContent == false
        else { exit(1) }
        print("ready")
        fflush(stdout)
      }
    }
  }
}
