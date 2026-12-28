import AppKit
import ScreenCaptureKit
import SwiftUI
import WebKit

// Shows the real window, the real pages and synthetic data above a drawn
// desktop, then takes pictures of these two windows only. It has no updater,
// service, status item or access to a profile, and it never takes the focus.

/// Glass is see-through only in a window that looks active.
private final class ActiveWindow: NSWindow {
  override var isKeyWindow: Bool { true }
  override var isMainWindow: Bool { true }
  @objc(_hasActiveAppearance) func activeAppearance() -> Bool { true }
  @objc(_hasKeyAppearance) func keyAppearance() -> Bool { true }
}

private final class Desktop: NSView {
  var picture: NSImage?
  override func draw(_ rect: NSRect) {
    if let picture, picture.size.width > 0 {
      let scale = max(bounds.width / picture.size.width, bounds.height / picture.size.height)
      let size = NSSize(width: picture.size.width * scale, height: picture.size.height * scale)
      picture.draw(
        in: NSRect(
          x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2, width: size.width,
          height: size.height))
      return
    }
    NSGradient(colors: [
      NSColor(srgbRed: 0.05, green: 0.16, blue: 0.42, alpha: 1),
      NSColor(srgbRed: 0.20, green: 0.45, blue: 0.62, alpha: 1),
      NSColor(srgbRed: 0.86, green: 0.55, blue: 0.36, alpha: 1),
      NSColor(srgbRed: 0.42, green: 0.14, blue: 0.30, alpha: 1),
    ])?.draw(in: bounds, angle: 38)
  }
}

struct PreviewShot: Decodable {
  let name, route: String
  var width: CGFloat?
  var height: CGFloat?
  var scroll: Double?
  /// Runs in the page before the picture, for hover states and dialogs.
  var script: String?
  /// Saves only the window, without the drawn desktop around it.
  var bare: Bool?
  var updateVersion: String?
  var accent: String?
}

@MainActor private final class Bridge: NSObject, WKScriptMessageHandler,
  WKScriptMessageHandlerWithReply
{
  weak var model: DashboardModel?
  var settings: [String: Any] = [
    "permission": "allowed", "reset": true, "early": 10, "threshold": false, "notices": false,
    "muted": [String](),
  ]
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    if message.name == "nativeDashboard", let text = message.body as? String {
      model?.update(text)
    }
  }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping @MainActor (Any?, String?) -> Void
  ) {
    if message.name == "dashboardPreferences" {
      replyHandler(["islandEnabled": true, "menuOnly": true], nil)
      return
    }
    var reply = settings
    reply["ok"] = true
    let data = try? JSONSerialization.data(withJSONObject: reply)
    replyHandler(data.map { String(decoding: $0, as: UTF8.self) }, nil)
  }
}

@main @MainActor struct DashboardPreview {
  static func main() async throws {
    let arguments = CommandLine.arguments
    let server = URL(string: arguments[1])!
    let folder = URL(fileURLWithPath: arguments[2], isDirectory: true)
    let start = Double(arguments[3])!
    let language = arguments[4]
    let shots = try JSONDecoder().decode([PreviewShot].self, from: Data(arguments[5].utf8))
    let app = NSApplication.shared
    app.appearance = NSAppearance(named: .darkAqua)
    app.setActivationPolicy(.prohibited)
    _ = AppLanguage.select(language)
    // Strictly below the desktop picture: never visible, frontmost or key.
    let base = Int(CGWindowLevelForKey(.desktopWindow)) - 8
    let screen = NSScreen.screens[0]
    let paper = NSWindow(
      contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: false)
    let desktop = Desktop()
    if arguments.count > 6 { desktop.picture = NSImage(contentsOfFile: arguments[6]) }
    paper.contentView = desktop
    paper.level = .init(rawValue: base)
    paper.isReleasedWhenClosed = false

    let bridge = Bridge()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.preferences.inactiveSchedulingPolicy = .none
    DashboardContainer.prepare(config)
    config.userContentController.add(bridge, name: "nativeDashboard")
    config.userContentController.addScriptMessageHandler(
      bridge, contentWorld: .page, name: "reminders")
    config.userContentController.addScriptMessageHandler(
      bridge, contentWorld: .page, name: "dashboardPreferences")
    // The fixture describes one moment. Its clock runs on from there.
    config.userContentController.addUserScript(
      WKUserScript(
        source: """
          (() => {
            const Real = Date, begin = Real.now()
            const now = () => \(start) + Real.now() - begin
            window.Date = new Proxy(Real, {
              construct: (target, args) => args.length ? new target(...args) : new target(now()),
              apply: () => new Real(now()).toString(),
              get: (target, key) => key === 'now' ? now : target[key],
            })
            Object.defineProperty(document, 'hidden', { get: () => false })
            window.problems = []
            addEventListener('error', (e) => problems.push(e.message))
            addEventListener('unhandledrejection', (e) => problems.push(String(e.reason)))
          })()
          """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let web = WKWebView(frame: .zero, configuration: config)
    DashboardContainer.prepare(web)
    // WebKit pauses animations in a covered window, and this one always is.
    if web.responds(to: Selector(("_setWindowOcclusionDetectionEnabled:"))) {
      web.setValue(false, forKey: "windowOcclusionDetectionEnabled")
    }
    let model = DashboardModel()
    bridge.model = model
    model.attach(web)

    let window = ActiveWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    DashboardContainer.prepare(window)
    window.contentViewController = DashboardContainer(DashboardView(model: model, web: web))
    window.level = .init(rawValue: base + 1)
    window.ignoresMouseEvents = true
    window.animationBehavior = .none
    web.load(URLRequest(url: server))

    var problems = [String]()
    var size = NSSize.zero
    for shot in shots {
      let next = NSSize(width: shot.width ?? 1240, height: shot.height ?? 820)
      if next != size {
        size = next
        let frame = NSRect(
          x: screen.frame.minX + 60, y: screen.frame.maxY - next.height - 70, width: next.width,
          height: next.height)
        window.setFrame(frame, display: true)
        paper.setFrame(frame.insetBy(dx: -46, dy: -40), display: true)
        paper.orderFrontRegardless()
        window.order(.above, relativeTo: paper.windowNumber)
      }
      for _ in 0..<200 where !model.connected { try await Task.sleep(for: .milliseconds(30)) }
      guard model.connected, let place = DashboardPage.resolve(shot.route) else {
        let detail = try? await web.evaluateJavaScript(
          "location.href.split('#')[0] + ' ' + JSON.stringify(window.problems) + ' ' + document.body?.innerText.slice(0, 300)")
        problems.append(shot.name + ": the page did not load. " + String(describing: detail ?? ""))
        break
      }
      model.open(place)
      for _ in 0..<200 where model.shared.route != shot.route {
        try await Task.sleep(for: .milliseconds(30))
      }
      if model.shared.route != shot.route { problems.append(shot.name + ": wrong route") }
      model.updateOffer = shot.updateVersion.map { .init(version: $0, build: "preview") }
      _ = try? await web.evaluateJavaScript("scrollTo(0, \(shot.scroll ?? 0))")
      if let script = shot.script {
        try await Task.sleep(for: .milliseconds(700))
        _ = try? await web.callAsyncJavaScript(script, arguments: [:], in: nil, contentWorld: .page)
      }
      try await Task.sleep(for: .milliseconds(650))
      if let expected = shot.accent {
        if model.shared.accentColor != expected {
          problems.append(shot.name + ": selected accent did not reach the native sidebar")
        }
        let center = try await web.callAsyncJavaScript(
          """
          const box = document.querySelector('input[name=accentColor]:checked').getBoundingClientRect()
          return [(box.x + box.width/2) / innerWidth, (box.y + box.height/2) / innerHeight]
          """, arguments: [:], in: nil, contentWorld: .page) as! [Double]
        let point = NSPoint(x: web.bounds.width * center[0],
          y: web.bounds.height * (web.isFlipped ? center[1] : 1 - center[1]))
        let hit = await DashboardContainer.hitsAccentPicker(web, at: web.convert(point, to: nil))
        let miss = await DashboardContainer.hitsAccentPicker(web, at: web.convert(NSPoint(x: 2, y: 2), to: nil))
        if !hit || miss { problems.append(shot.name + ": wrong island dismissal target") }
      }
      if let version = shot.updateVersion, model.visibleOffer?.version != version {
        problems.append(shot.name + ": update reminder hidden or stale")
      }
      // Between two ticks of the countdown, so no digit is caught on its way.
      let report = try await web.callAsyncJavaScript(
        """
        if(document.querySelector('.m-countdown')) await new Promise((resolve) => setTimeout(resolve, (1450 - Date.now() % 1000) % 1000))
        const wide = document.documentElement.scrollWidth - innerWidth
        const cut = [...document.querySelectorAll('main button, main h1, main h2, main b, main strong, main time, dialog[open] button, dialog[open] h2')]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1 && !el.closest('[data-clip]'))
          .map((el) => el.textContent.trim().slice(0, 40))
        return JSON.stringify({ wide, cut, viewport: [innerWidth, innerHeight], glass: CSS.supports('-apple-visual-effect', '-apple-system-glass-material') })
        """, arguments: [:], in: nil, contentWorld: .page)
      print(shot.name, report as? String ?? "no report")
      if let text = report as? String,
        let result = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
        let wide = result["wide"] as? Int, let cut = result["cut"] as? [String] {
        if wide > 0 || !cut.isEmpty { problems.append(shot.name + ": " + text) }
      } else { problems.append(shot.name + ": missing layout result") }
      if let errors = try? await web.evaluateJavaScript("window.problems") as? [String], !errors.isEmpty {
        problems.append(shot.name + ": " + errors.joined(separator: ", "))
      }
      // ScreenCaptureKit occasionally fails to start a stream during a resize.
      // Retry only that transient error, keeping the same shot and layout checks.
      for attempt in 0...2 {
        do {
          try await capture(
            shot.bare == true ? [window] : [paper, window],
            frame: shot.bare == true ? window.frame : paper.frame, screen: screen,
            to: folder.appendingPathComponent(shot.name + ".png"))
          break
        } catch let error as NSError where attempt < 2
          && error.domain == "com.apple.ScreenCaptureKit.SCStreamErrorDomain" && error.code == -3811 {
          try await Task.sleep(for: .milliseconds(350))
        }
      }
    }
    for problem in problems { print("FAILED", problem) }
    exit(problems.isEmpty ? 0 : 1)
  }

  private static func capture(_ windows: [NSWindow], frame: NSRect, screen: NSScreen, to file: URL)
    async throws
  {
    let content = try await SCShareableContent.currentProcess
    let ids = Set(windows.map { CGWindowID($0.windowNumber) })
    let own = content.windows.filter {
      ids.contains($0.windowID) && $0.owningApplication?.processID == getpid()
    }
    guard own.count == windows.count, let display = content.displays.first else {
      throw CocoaError(.fileReadNoPermission)
    }
    let options = SCStreamConfiguration()
    options.sourceRect = CGRect(
      x: frame.minX - screen.frame.minX, y: screen.frame.maxY - frame.maxY, width: frame.width,
      height: frame.height)
    options.width = Int(frame.width * 2)
    options.height = Int(frame.height * 2)
    options.showsCursor = false
    let image = try await SCScreenshotManager.captureImage(
      contentFilter: SCContentFilter(display: display, including: own), configuration: options)
    guard let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
    else { throw CocoaError(.fileWriteUnknown) }
    try png.write(to: file, options: .atomic)
  }
}
