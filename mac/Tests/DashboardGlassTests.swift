import AppKit
import ScreenCaptureKit

// Capture only this process's window and its striped test paper. The test
// makes a real key window, then gives focus back before measuring it again.
private final class StripePaper: NSView {
  override func draw(_ rect: NSRect) {
    NSColor.black.setFill()
    bounds.fill()
    NSColor.white.setFill()
    for x in stride(from: 0, to: Int(bounds.width), by: 48) {
      NSRect(x: x, y: 0, width: 24, height: Int(bounds.height)).fill()
    }
  }
}

@main @MainActor struct DashboardGlassTests {
  static func main() {
    guard #available(macOS 26.0, *) else { print("Clear glass requires macOS 26"); return }
    let app = NSApplication.shared
    let previous = NSWorkspace.shared.frontmostApplication
    app.setActivationPolicy(.accessory)
    Task { @MainActor in
      do {
        let passed = try await test(previous)
        exit(passed ? 0 : 1)
      } catch { print("Glass capture failed", error); exit(1) }
    }
    app.run()
  }

  static func test(_ previous: NSRunningApplication?) async throws -> Bool {
    guard let screen = NSScreen.screens.first else { return false }
    let frame = NSRect(x: screen.frame.minX + 72, y: screen.frame.minY + 90, width: 600, height: 400)
    let paper = NSWindow(contentRect: frame.insetBy(dx: -32, dy: -32), styleMask: .borderless,
      backing: .buffered, defer: false)
    paper.contentView = StripePaper()
    paper.ignoresMouseEvents = true
    let panel = DashboardWindow.make(contentRect: frame, styleMask: [.titled, .fullSizeContentView, .resizable])
    DashboardContainer.prepare(panel)
    let glass = DashboardBackdrop(frame: NSRect(origin: .zero, size: frame.size))
    panel.contentView = glass
    let level = Int(CGWindowLevelForKey(.desktopWindow)) - 20
    paper.level = .init(rawValue: level)
    panel.level = .init(rawValue: level + 1)
    paper.orderFrontRegardless()
    panel.orderFrontRegardless()
    defer {
      panel.orderOut(nil)
      paper.orderOut(nil)
      if NSApp.isActive { previous?.activate(options: []) }
    }

    func measure(_ focused: Bool, reduced: Bool = false) async throws -> (middle: Double, bottom: Double) {
      for attempt in 0..<70 {
        if panel.isKeyWindow == focused && panel.isMainWindow == focused && NSApp.isActive == focused { break }
        // An accessory app may still be registering when first activated.
        // Retry the real activation; never override AppKit's focus flags.
        if focused && (attempt == 20 || attempt == 45) {
          NSApp.activate(ignoringOtherApps: true)
          panel.makeKey()
        }
        try await Task.sleep(for: .milliseconds(35))
      }
      try await Task.sleep(for: .milliseconds(650))
      print("Window focus", panel.isKeyWindow, "main", panel.isMainWindow, "app active", NSApp.isActive)
      guard panel.isKeyWindow == focused, panel.isMainWindow == focused, NSApp.isActive == focused else {
        throw CocoaError(.userCancelled)
      }
      let content = try await SCShareableContent.currentProcess
      let own = content.windows.filter { [panel.windowNumber, paper.windowNumber].contains(Int($0.windowID)) }
      guard own.count == 2, let display = content.displays.first else { throw CocoaError(.fileReadUnknown) }
      let options = SCStreamConfiguration()
      let box = panel.frame
      options.sourceRect = NSRect(x: box.minX - screen.frame.minX, y: screen.frame.maxY - box.maxY,
        width: box.width, height: box.height)
      options.width = Int(box.width)
      options.height = Int(box.height)
      options.showsCursor = false
      options.ignoreShadowsDisplay = true
      let image = NSBitmapImageRep(cgImage: try await SCScreenshotManager.captureImage(
        contentFilter: SCContentFilter(display: display, including: own), configuration: options))
      if let directory = ProcessInfo.processInfo.environment["ARGUS_GLASS_OUTPUT"] {
        let file = URL(fileURLWithPath: directory)
          .appendingPathComponent(reduced ? "opaque.png" : focused ? "active.png" : "inactive.png")
        try image.representation(using: .png, properties: [:])?.write(to: file)
      }
      func difference(at y: Int) throws -> Double {
        var samples: [Double] = []
        for x in 250..<520 {
          if let c = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) {
            samples.append(Double(c.brightnessComponent))
          }
        }
        guard samples.count == 270 else { throw CocoaError(.fileReadUnknown) }
        samples.sort()
        return samples[256] - samples[13]
      }
      return try (difference(at: Int(Double(image.pixelsHigh) * 0.44)), difference(at: image.pixelsHigh - 30))
    }

    NSApp.activate(ignoringOtherApps: true)
    panel.makeKey()
    let active = try await measure(true)
    if let previous { previous.activate(options: []) }
    NSApp.deactivate()
    let inactive = try await measure(false)
    func check(_ name: String, _ on: Double, _ off: Double, _ expected: ClosedRange<Double>) -> Bool {
      let change = abs(on - off) / max(on, 0.0001)
      print(String(format: "Dashboard %@ active %.3f inactive %.3f difference %.2f%%",
        name, on, off, change * 100))
      return expected.contains(on) && expected.contains(off) && change <= 0.1
    }
    // Darken the background by 20% of the light that previously passed
    // through each stop. Keep the edge highlight out of this comparison.
    let gradients = glass.subviews.flatMap { $0.layer?.sublayers ?? [] }.compactMap { $0 as? CAGradientLayer }
    guard let wash = gradients.first(where: { $0.mask == nil }),
      let colors = wash.colors as? [CGColor], colors.count == 4
    else { return false }
    let previousAlpha: [CGFloat] = [0.92, 0.86, 0.70, 0.32]
    let ratios = zip(colors, previousAlpha).map { (1 - $0.alpha) / (1 - $1) }
    print("Dashboard transmission ratios", ratios.map { String(format: "%.3f", $0) })
    let middle = check("44%", active.middle, inactive.middle, 0.072...0.144)
    let bottom = check("bottom", active.bottom, inactive.bottom, 0.40...0.80)
    glass.applyReducedTransparency(true)
    let opaque = try await measure(false, reduced: true)
    print(String(format: "Reduced transparency stripe differences %.3f and %.3f", opaque.middle, opaque.bottom))
    return ratios.allSatisfy { abs($0 - 0.8) < 0.0001 }
      && middle && bottom && max(opaque.middle, opaque.bottom) < 0.02
  }
}
