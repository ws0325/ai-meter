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
    app.setActivationPolicy(.prohibited)
    let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    let pages = [
      "0", "1", "2", "3", "4", "5", "6", "accounts", "general", "monitoring", "privacy", "sources",
      "backup", "sync", "api", "prices", "rates", "gateway",
    ]
    var count = 0
    for locale in ["", "ja", "ko", "en"] {
      let base = folder.appendingPathComponent(locale, isDirectory: true)
      let language = locale.isEmpty ? "zh-Hans" : locale
      _ = AppLanguage.select(language)
      // A fresh native toolbar prevents stale segmented labels and material
      // transitions when switching appearance or language.
      let config = WKWebViewConfiguration()
      config.websiteDataStore = .nonPersistent()
      let store = DashboardModel(web: WKWebView(frame: .zero, configuration: config), zoom: 1)
      let root = NSHostingController(rootView: NativeDashboard(model: store))
      root.sizingOptions = []
      let frame = NSRect(x: 0, y: 0, width: 1380, height: 992)
      let window = NSWindow(
        contentRect: frame,
        styleMask: [.fullSizeContentView, .titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false)
      window.titlebarAppearsTransparent = true
      window.titlebarSeparatorStyle = .none
      window.toolbarStyle = .unified
      window.titleVisibility = .hidden
      window.appearance = NSAppearance(named: locale == "en" ? .darkAqua : .aqua)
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
        let data = try Data(contentsOf: base.appendingPathComponent(page + ".json"))
        do {
          let content = try JSONDecoder().decode(DashboardSnapshot.self, from: data)
          guard content.native, content.route == page else {
            print("No SwiftUI page", page)
            exit(1)
          }
          if locale.isEmpty || page == "0" { store.snapshot = content }
        } catch {
          print(language, page, error)
          exit(1)
        }
        count += 1
        if !locale.isEmpty && page != "0" { continue }
        try await Task.sleep(for: .milliseconds(page == "0" ? 420 : 285))
        window.contentView?.layoutSubtreeIfNeeded()
        window.displayIfNeeded()
        try await render(window, to: base.appendingPathComponent(page + ".png"))
        if page == "0" {
          window.setFrame(NSRect(x: 0, y: 0, width: 1024, height: 740), display: true)
          try await Task.sleep(for: .milliseconds(320))
          try await render(window, to: base.appendingPathComponent("compact.png"))
          window.setFrame(frame, display: true)
        }
      }
    }
    print("Decoded", count, "SwiftUI dashboards. Saved 21 full-width and 4 compact previews.")
  }
}
