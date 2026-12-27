import AppKit
import ScreenCaptureKit
import SwiftUI
import WebKit

// Exercise the exact SwiftUI trees from the synthetic desktop fixture, without
// starting the packaged service, joining the status bar or showing a window.
@main @MainActor struct DashboardPreview {
  // AppKit cacheDisplay omits the compositor-backed glass on macOS 26+.
  // Capture only the synthetic window in this process. Never ask for broader
  // access, inspect other windows or fall back to a display screenshot.
  private static func render(_ window: NSWindow, to file: URL) async throws {
    // WindowServer can miss the first frame after resizing or replacing
    // the hosting controller. Retry only this window with a fresh filter.
    for attempt in 0...2 {
      window.contentView?.layoutSubtreeIfNeeded()
      window.display()
      do {
        try await capture(window, to: file)
        return
      } catch let error as NSError
        where error.code == -3811 && error.domain.contains("SCStreamErrorDomain")
      {
        if attempt == 2 {
          print("Using AppKit view rendering for", file.lastPathComponent)
          try renderOwnView(window, to: file)
          return
        }
        print("Retrying preview", file.lastPathComponent, error.domain, error.code)
        try await Task.sleep(for: .milliseconds(450 * (attempt + 1)))
      }
    }
  }

  // Last resort for a stalled compositor. This draws the fixture's AppKit
  // view hierarchy in memory. Glass highlights may differ from WindowServer.
  private static func renderOwnView(_ window: NSWindow, to file: URL) throws {
    guard let content = window.contentView else { throw CocoaError(.fileReadUnknown) }
    let view = window.toolbar == nil ? content : (content.superview ?? content)
    guard view.window === window, !view.bounds.isEmpty,
      let buffer = view.bitmapImageRepForCachingDisplay(in: view.bounds)
    else { throw CocoaError(.fileReadUnknown) }
    view.cacheDisplay(in: view.bounds, to: buffer)
    guard let png = buffer.representation(using: .png, properties: [:]) else {
      throw CocoaError(.fileWriteUnknown)
    }
    try png.write(to: file, options: .atomic)
  }

  private static func capture(_ window: NSWindow, to file: URL) async throws {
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

  static func main() async throws {
    let app = NSApplication.shared
    if let logo = NSImage(named: "preview-icon") { app.applicationIconImage = logo }
    app.appearance = NSAppearance(named: .darkAqua)
    app.setActivationPolicy(.prohibited)
    let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    let pages = [
      "0", "1", "2", "3", "4", "5", "6", "accounts", "general", "island", "privacy", "sources",
      "backup", "sync", "api", "prices", "rates", "budgets",
    ]
    precondition(Set(pages) == DashboardSnapshot.expectedRoutes)
    precondition(DashboardTheme.health(usedPercent: 64.99) == DashboardTheme.healthy)
    precondition(DashboardTheme.health(usedPercent: 65) == DashboardTheme.warning)
    precondition(DashboardTheme.health(usedPercent: 84.99) == DashboardTheme.warning)
    precondition(DashboardTheme.health(usedPercent: 85) == DashboardTheme.critical)
    var count = 0
    for locale in ["", "ja", "ko", "en"] {
      let base = folder.appendingPathComponent(locale, isDirectory: true)
      let language = locale.isEmpty ? "zh-Hans" : locale
      _ = AppLanguage.select(language)
      // Keep the four language runs independent, including search and navigation state.
      let config = WKWebViewConfiguration()
      config.websiteDataStore = .nonPersistent()
      let store = DashboardModel(web: WKWebView(frame: .zero, configuration: config), zoom: 1)
      let root = NSHostingController(
        rootView: NativeDashboard(model: store, openOneReset: {}).preferredColorScheme(.dark))
      root.sizingOptions = []
      let frame = NSRect(x: 0, y: 0, width: 1380, height: 992)
      let window = NSWindow(
        contentRect: frame,
        styleMask: [.fullSizeContentView, .titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false)
      window.titlebarAppearsTransparent = true
      window.titlebarSeparatorStyle = .none
      window.backgroundColor = NSColor(DashboardTheme.canvas)
      window.titleVisibility = .hidden
      window.appearance = NSAppearance(named: .darkAqua)
      window.contentViewController = root
      window.setFrame(frame, display: false)
      window.ignoresMouseEvents = true
      window.animationBehavior = .none
      window.collectionBehavior = [.transient, .ignoresCycle]
      // Windows positioned fully offscreen do not get a compositor surface.
      // Keep this one strictly below the desktop, never frontmost or key.
      let desktop = Int(CGWindowLevelForKey(.desktopWindow))
      window.level = NSWindow.Level(rawValue: desktop - 1)
      guard window.level.rawValue < desktop, app.activationPolicy() == .prohibited else { exit(2) }
      window.orderBack(nil)
      defer {
        window.orderOut(nil)
        window.contentViewController = nil
      }
      for page in pages {
        let capture = locale.isEmpty || ["0", "2", "island", "4", "general"].contains(page)
        let data = try Data(contentsOf: base.appendingPathComponent(page + ".json"))
        do {
          let content = try JSONDecoder().decode(DashboardSnapshot.self, from: data)
          guard content.native, content.route == page, content.theme == "dark",
            window.effectiveAppearance.name == .darkAqua,
            content.sections.map(\.id) == [
              "overview", "live", "accounts", "platforms", "billing", "island", "sources",
            ],
            content.sections.map({ $0.items.map(\.id) }) == DashboardSnapshot.routesBySection
          else {
            print("No SwiftUI page", page)
            exit(1)
          }
          if capture { store.snapshot = content }
        } catch {
          print(language, page, error)
          exit(1)
        }
        count += 1
        if !capture { continue }
        try await Task.sleep(for: .milliseconds(page == "0" ? 420 : 285))
        window.contentView?.layoutSubtreeIfNeeded()
        window.displayIfNeeded()
        if locale.isEmpty || ["0", "island"].contains(page) {
          try await render(window, to: base.appendingPathComponent(page + ".png"))
        }
        if ["0", "2", "4", "general", "island"].contains(page) {
          window.setFrame(NSRect(x: 0, y: 0, width: 1024, height: 740), display: true)
          try await Task.sleep(for: .milliseconds(320))
          let name =
            page == "0"
            ? "compact.png" : page == "2" ? "compact-table.png" : "compact-" + page + ".png"
          try await render(window, to: base.appendingPathComponent(name))
          if ["2", "4", "general", "island"].contains(page) {
            window.setFrame(NSRect(x: 0, y: 0, width: 760, height: 560), display: true)
            try await Task.sleep(for: .milliseconds(300))
            try await render(
              window,
              to: base.appendingPathComponent(
                page == "2" ? "minimum.png" : "minimum-" + page + ".png"))
          }
          window.setFrame(frame, display: true)
        }
      }
      // Preview the actual first-run content without presenting a modal window.
      window.toolbar = nil
      window.styleMask = .borderless
      let tours: [(String, Int, IslandPreferences)] = [
        ("welcome", 0, IslandPreferences()),
        ("welcome-smart", 1, IslandPreferences()),
        ("welcome-live", 1, IslandPreferences(mode: .live)),
        ("welcome-pinned", 1, IslandPreferences(mode: .pinned, pinned: [.gemini, .claude])),
      ]
      for (name, page, preferences) in tours {
        let welcome = DashboardWelcome(
          language: language, busy: false, message: "", changeLanguage: { _ in }, finish: { _ in },
          islandEnabled: .constant(true), islandPreferences: .constant(preferences), page: page)
        let sheet = NSHostingController(rootView: welcome.preferredColorScheme(.dark))
        window.contentViewController = sheet
        window.setContentSize(sheet.view.fittingSize)
        try await Task.sleep(for: .milliseconds(300))
        // A new sheet in the same borderless window may have no fresh compositor
        // surface. Draw the static, opaque tour content directly from its own view.
        if page == 1 {
          try renderOwnView(window, to: base.appendingPathComponent(name + ".png"))
        } else {
          try await render(window, to: base.appendingPathComponent(name + ".png"))
        }
      }
    }
    print(
      "Decoded", count,
      "SwiftUI dashboards. Saved 24 full-width, 36 narrow and 16 guide previews in dark mode.")
  }
}
