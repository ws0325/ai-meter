import AppKit
import ScreenCaptureKit
import SwiftUI

// Exercise only a synthetic One Reset window, without
// starting the packaged service, joining the status bar or showing a window.
@main @MainActor struct ResetPreview {
  // AppKit cacheDisplay omits the compositor-backed glass on macOS 26+.
  // Capture only the synthetic window in this process. Never ask for broader
  // access, inspect other windows or fall back to a display screenshot.
  private static func render(_ window: NSWindow, to file: URL) async throws {
    guard window.windowNumber > 0 else { throw CocoaError(.fileReadUnknown) }
    let id = CGWindowID(window.windowNumber)
    let content = try await SCShareableContent.currentProcess
    guard
      let own = content.windows.first(where: {
        $0.windowID == id && $0.owningApplication?.processID == getpid()
      })
    else {
      throw CocoaError(.fileReadNoPermission)
    }
    let filter = SCContentFilter(desktopIndependentWindow: own)
    let options = SCStreamConfiguration()
    options.showsCursor = false
    options.ignoreShadowsSingleWindow = true
    options.ignoreGlobalClipSingleWindow = true
    options.width = Int(window.frame.width * 2)
    options.height = Int(window.frame.height * 2)
    let image = try await SCScreenshotManager.captureImage(
      contentFilter: filter, configuration: options)
    guard let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
    else {
      throw CocoaError(.fileWriteUnknown)
    }
    try png.write(to: file, options: .atomic)
  }

  private static func state(_ sample: Int) -> OneResetState {
    let today = floor(Date().timeIntervalSince1970 / 86400) * 86400_000
    let stamp = today - 86400_000 + 3600_000
    let scheduled = ResetPost(
      id: "125", url: "https://x.com/thsottiaux/status/125",
      announcedAt: stamp + 7200_000, announcedOn: nil,
      effectiveAt: today + 86400_000, expiresAt: nil, confirmed: true, banked: nil, byTime: true)
    let priorClaude = ResetPost(
      id: "claude-1", url: "https://x.com/ClaudeDevs/status/345",
      announcedAt: nil, announcedOn: "2026-09-22", effectiveAt: nil,
      expiresAt: nil, confirmed: true, banked: false)
    let priorGemini = ResetPost(
      id: "502", url: "https://x.com/_mohansolo/status/502",
      announcedAt: stamp - 86400_000, announcedOn: nil, effectiveAt: nil,
      expiresAt: nil, confirmed: true, banked: false)
    let posts: [ResetPost] = [
      .init(
        id: "123", url: "https://x.com/thsottiaux/status/123", announcedAt: stamp,
        announcedOn: nil, effectiveAt: stamp + 3600_000, expiresAt: nil, confirmed: true,
        banked: false),
      .init(
        id: "bonus-2026", url: "https://support.claude.com/en/articles/123", announcedAt: nil,
        announcedOn: "2026-10-14", effectiveAt: nil, expiresAt: today - 86400_000, confirmed: true,
        banked: true),
      .init(
        id: "321", url: "https://x.com/_mohansolo/status/321", announcedAt: stamp,
        announcedOn: nil, effectiveAt: nil, expiresAt: nil, confirmed: false, banked: nil),
    ]
    var feeds: [String: OneResetState.Feed] = [:]
    for (index, provider) in ResetProvider.allCases.enumerated() {
      let last = [posts[0], priorClaude, priorGemini][index]
      feeds[provider.rawValue] = .init(
        enabled: sample != 3, unread: (sample == 4 ? 0 : sample) == index,
        failed: false, checkedAt: stamp + 750_000, nextCheckAt: nil,
        latest: sample == 3 ? nil : (index == 0 && sample != 4 ? scheduled : posts[index]),
        previous: sample == 3 ? nil : last, next: sample >= 3 || index != 0 ? nil : scheduled)
    }
    return OneResetState(feeds: feeds)
  }

  static func main() async throws {
    let app = NSApplication.shared
    app.appearance = NSAppearance(named: .darkAqua)
    app.setActivationPolicy(.prohibited)
    let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    for (index, language) in ["zh-Hans", "en", "ja", "ko"].enumerated() {
      _ = AppLanguage.select(language)
      let examples =
        [(false, index, language), (true, (index + 1) % 4, language + "-narrow")]
        + (index == 0
          ? [
            (false, 1, "claude-zh"), (false, 2, "gemini-zh"), (false, 3, "disabled-zh"),
            (false, 4, "unknown-zh"),
          ] : [(false, 0, "codex-" + language)])
      for (compact, sample, name) in examples {
        let bar = MeterBar(
          server: URL(string: "http://127.0.0.1:1/#fixture")!,
          test: true, quotaChanged: {}, reveal: { _ in preconditionFailure() })
        bar.summary = MeterSummary(
          quotaDisplay: .used, deviceCount: nil, busy: false, failed: false,
          currency: "USD", zone: "Asia/Shanghai", at: 0, lastClaude: nil, claudeEnabled: nil,
          threshold: 80, periods: [], windows: [], checking: false, accounts: [],
          oneReset: state(sample), language: language)
        let window = OneResetPanel.window(bar: bar)
        window.appearance = NSAppearance(named: .darkAqua)
        precondition(window.effectiveAppearance.name == .darkAqua)
        if compact { window.setFrame(NSRect(x: 0, y: 0, width: 516, height: 552), display: false) }
        window.ignoresMouseEvents = true
        window.animationBehavior = .none
        window.collectionBehavior = [.transient, .ignoresCycle]
        let desktop = Int(CGWindowLevelForKey(.desktopWindow))
        window.level = NSWindow.Level(rawValue: desktop - 1)
        guard window.level.rawValue < desktop, app.activationPolicy() == .prohibited else {
          exit(2)
        }
        window.orderBack(nil)
        defer {
          window.orderOut(nil)
          window.contentViewController = nil
        }
        try await Task.sleep(for: .milliseconds(420))
        window.contentView?.layoutSubtreeIfNeeded()
        window.displayIfNeeded()
        let file = name + ".png"
        let output = folder.appendingPathComponent(file)
        do {
          try await render(window, to: output)
        } catch {
          // A sleeping display can prevent an isolated compositor capture. Still check
          // layout using the synthetic view, without sampling any other process.
          guard let view = window.contentView,
            let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds)
          else { throw error }
          view.cacheDisplay(in: view.bounds, to: bitmap)
          guard let png = bitmap.representation(using: .png, properties: [:]) else { throw error }
          try png.write(to: output, options: .atomic)
          print("AppKit layout only (glass unavailable)", file)
        }
        print("Rendered", file)
      }
    }
  }
}
