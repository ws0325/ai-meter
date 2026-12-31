import AppKit
import ScreenCaptureKit
import SwiftUI
import WebKit

// Shows the real window, the real pages and synthetic data above a drawn
// desktop, then takes pictures of these two windows only. It has no updater,
// service, status item or access to a profile, and it never takes the focus.

private final class Desktop: NSView {
  var picture: NSImage?
  var textPage = false
  override func draw(_ rect: NSRect) {
    if textPage {
      NSColor.white.setFill()
      bounds.fill()
      let sample = "这是一段放在窗口背后的示例文字，用来检查玻璃会不会让后面的字和前面的内容混在一起。"
      let text = String(repeating: sample, count: 4) as NSString
      let attributes: [NSAttributedString.Key: Any] = [
        .font: NSFont.systemFont(ofSize: 14), .foregroundColor: NSColor.black,
      ]
      for y in stride(from: bounds.height - 28, through: -16, by: -36) {
        text.draw(at: NSPoint(x: 0, y: y), withAttributes: attributes)
      }
      return
    }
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
  var tourStep: Int?
  /// Saves only the window, without the drawn desktop around it.
  var bare: Bool?
  var updateVersion: String?
  var accent: String?
  var wallpaper: String?
  var checkContrast: Bool?
}

@MainActor private final class Bridge: NSObject, WKScriptMessageHandler,
  WKScriptMessageHandlerWithReply
{
  weak var model: DashboardModel?
  var copiedPNG: Data?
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
    if message.name == "shareImage" {
      guard message.frameInfo.isMainFrame, let body = message.body as? [String: String],
        body["op"] == "copy", let png = body["png"], let data = DashboardShareImage.png(png)
      else {
        replyHandler(nil, "Invalid test PNG")
        return
      }
      let board = NSPasteboard.withUniqueName()
      defer { board.releaseGlobally() }
      if DashboardShareImage.copy(data, to: board) {
        copiedPNG = board.data(forType: .png)
      }
      replyHandler(copiedPNG == data, nil)
      return
    }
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
    let fallback = arguments.count > 6 ? arguments[6] : nil
    var wallpaper: String?
    paper.contentView = desktop
    paper.level = .init(rawValue: base)
    paper.isReleasedWhenClosed = false

    let bridge = Bridge()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.preferences.inactiveSchedulingPolicy = .none
    config.userContentController.add(bridge, name: "nativeDashboard")
    config.userContentController.addScriptMessageHandler(
      bridge, contentWorld: .page, name: "reminders")
    config.userContentController.addScriptMessageHandler(
      bridge, contentWorld: .page, name: "dashboardPreferences")
    config.userContentController.addScriptMessageHandler(
      bridge, contentWorld: .page, name: "shareImage")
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
            // The preview must never touch the user's clipboard.
            Object.defineProperty(navigator, 'clipboard', {value:undefined})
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

    let window = DashboardWindow.make(
      contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView])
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
      let path = shot.wallpaper ?? fallback
      if wallpaper != path {
        wallpaper = path
        desktop.textPage = path == "text-page"
        desktop.picture = desktop.textPage ? nil : path.flatMap(NSImage.init(contentsOfFile:))
        if !desktop.textPage && path != nil && desktop.picture == nil { throw CocoaError(.fileReadNoSuchFile) }
        desktop.needsDisplay = true
      }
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
      // Inspect the actual grouping reached from the old analysis routes.
      if shot.scroll == nil && ["1", "2", "3", "6"].contains(shot.route) {
        _ = try await web.evaluateJavaScript("window.scrollTo(0, document.querySelector('.m-detail').offsetTop - 62)")
      } else {
        _ = try await web.evaluateJavaScript("scrollTo(0, \(shot.scroll ?? 0))")
      }
      if let script = shot.script {
        try await Task.sleep(for: .milliseconds(700))
        _ = try? await web.callAsyncJavaScript(script, arguments: [:], in: nil, contentWorld: .page)
      }
      if let step = shot.tourStep {
        let ok = try await web.callAsyncJavaScript(
          """
          if (step === 1) window.dispatchEvent(new Event('meter-guide'))
          else document.querySelector('dialog.m-tour[open] .m-tour-footer button:last-child')?.click()
          for (let n = 0; n < 60; n++) {
            if (document.querySelector('dialog.m-tour[open]')?.dataset.step === String(step)) return true
            await new Promise(r => setTimeout(r, 30))
          }
          return false
          """, arguments: ["step": step], in: nil, contentWorld: .page)
        if ok as? Bool != true { problems.append(shot.name + ": wrong tour step") }
      }
      try await Task.sleep(for: .milliseconds(shot.tourStep == nil ? 650 : 1150))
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
        if(!document.querySelector('dialog.m-tour[open]') && document.querySelector('.m-countdown')) await new Promise((resolve) => setTimeout(resolve, (1450 - Date.now() % 1000) % 1000))
        const wide = document.documentElement.scrollWidth - innerWidth
        const cut = [...document.querySelectorAll('main button, main h1, main h2, main b, main strong, main time, dialog[open] button, dialog[open] h2')]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1 && !el.closest('[data-clip]'))
          .map((el) => el.textContent.trim().slice(0, 40))
        for (const el of document.querySelectorAll('main .scroll')) {
          if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) cut.push('inner horizontal scrolling')
        }
        if (document.querySelector("main[data-settings='prices']")) {
          const main = document.querySelector('main')
          const style = getComputedStyle(main)
          const width = main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          const headers = main.querySelector('thead')
          if ((width >= 780) !== (headers.offsetWidth > 1)) cut.push('price header breakpoint')
          for (const el of main.querySelectorAll('td, .brand, .ell')) {
            if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) cut.push('price cell overflow')
          }
          if (!main.querySelector('.m-card > .m-price-note:last-child')) cut.push('price note outside card')
        }
        const tour = document.querySelector('dialog.m-tour[open]')
        if (tour) {
          const frame = tour.getBoundingClientRect()
          const actions = tour.querySelector('.m-tour-footer').getBoundingClientRect()
          const scroll = tour.querySelector('.m-tour-content')
          if (frame.width !== Math.min(innerWidth-32, 640) ||
              frame.height !== Math.min(innerHeight-32, 520) ||
              tour.querySelector('.m-tour-stage').offsetHeight !== 196 ||
              actions.bottom > frame.bottom + 1 || scroll.scrollWidth > scroll.clientWidth + 1)
            cut.push('tour frame, stage or footer')
          for (const el of tour.querySelectorAll('.m-tour-content :is(p, b, small, button, select, h2), .m-tour-footer button')) {
            if (!el.clientWidth || el.closest('[aria-hidden=true]')) continue
            const rect = el.getBoundingClientRect()
            if (rect.left < frame.left || rect.right > frame.right ||
                el.scrollWidth > el.clientWidth+1 ||
                (scroll.contains(el) && rect.bottom > actions.top + 1)) cut.push(el.tagName + ' tour overflow')
          }
        }
        const grid = document.querySelector('.m-heatmap')
        if (document.querySelector('main[data-overview]') && !grid) cut.push('missing usage history')
        if (grid) {
          const days = [...grid.children]
          const cells = days.map(el => el.getBoundingClientRect())
          const bounds = grid.getBoundingClientRect()
          const card = grid.closest('.m-card').getBoundingClientRect()
          const available = grid.closest('figure').getBoundingClientRect().width
          const columns = Math.min(53, Math.floor((available - 28 + 3) / 14))
          const date = (el) => new Date(el?.dataset.day)
          const weekday = (date(days.at(-1)).getUTCDay() + 6) % 7
          if (card.height > 260 || bounds.right > card.right || date(days[0]).getUTCDay() !== 1 ||
              cells.length !== columns * 7 - (6 - weekday) ||
              cells.some(cell => cell.right > bounds.right+1 || cell.width !== cell.height ||
                cell.width < 11 || cell.width > 13) ||
              new Set(cells.map(cell => cell.x)).size !== columns ||
              new Set(cells.map(cell => cell.y)).size !== 7) cut.push('activity weeks or cell size')
          const facts = [...grid.closest('.m-card').querySelectorAll('dl > div')]
          if (facts.some(el=>el.scrollWidth>el.clientWidth+1)) cut.push('activity facts')
        }
        const blur = [...document.querySelectorAll('main *')].filter(el => {
          const style = getComputedStyle(el)
          return (style.backdropFilter || style.webkitBackdropFilter || 'none') !== 'none'
            && !el.closest('.m-edge, .m-rhythm .m-tip, dialog')
        }).map(el => el.className)
        return JSON.stringify({ wide, cut, blur, viewport: [innerWidth, innerHeight] })
        """, arguments: [:], in: nil, contentWorld: .page)
      print(shot.name, report as? String ?? "no report")
      if let text = report as? String,
        let result = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
        let wide = result["wide"] as? Int, let cut = result["cut"] as? [String] {
        if wide > 0 || !cut.isEmpty || !(result["blur"] as? [String] ?? []).isEmpty {
          problems.append(shot.name + ": " + text)
        }
      } else { problems.append(shot.name + ": missing layout result") }
      if let errors = try? await web.evaluateJavaScript("window.problems") as? [String], !errors.isEmpty {
        problems.append(shot.name + ": " + errors.joined(separator: ", "))
      }
      guard !window.isKeyWindow, !window.isMainWindow, !NSApp.isActive else {
        throw CocoaError(.userCancelled)
      }
      if shot.tourStep != nil, next.height < 632,
        let toolbar = window.toolbar, toolbar.isVisible,
        toolbar.visibleItems?.contains(where: { $0.isEnabled || $0.view != nil }) == true {
        problems.append(shot.name + ": toolbar overlaps tour stage")
      }
      if let toolbar = window.toolbar, let items = toolbar.visibleItems {
        let hidden = toolbar.items.filter { !items.contains($0) && $0.itemIdentifier != .flexibleSpace }
        if !hidden.isEmpty {
          problems.append(shot.name + ": toolbar overflow " + hidden.map(\.label).joined(separator: ", "))
        }
      }
      let rendered = try await capture(
        shot.bare == true ? [window] : [paper, window],
        frame: shot.bare == true ? window.frame : paper.frame, screen: screen,
        to: folder.appendingPathComponent(shot.name + ".png"))
      if let accent = shot.accent {
        // Gear at x=30, 66pt above the bottom, within the selected Settings row.
        // Sample solid strokes against neighboring fill, not antialiased edges.
        let x = Int((window.frame.minX - paper.frame.minX + 30) * 2)
        let y = Int((paper.frame.maxY - window.frame.minY - 66) * 2)
        func light(_ dx: Int, _ dy: Int) throws -> Double {
          guard let c = rendered.colorAt(x: x + dx, y: y + dy)?.usingColorSpace(.sRGB)
            else { throw CocoaError(.fileReadUnknown) }
          return luminance(c, 0)
        }
        var stroke = 0.0, background = 0.0
        for dy in -16...16 {
          for dx in -16...16 { stroke = max(stroke, try light(dx, dy)) }
          for dx in [-22, 22] { background = max(background, try light(dx, dy)) }
        }
        let contrast = (stroke + 0.05) / (background + 0.05)
        print("Settings", accent, String(format: "%.2f:1", contrast))
        if contrast < 3 { problems.append(shot.name + ": settings gear below 3:1") }
      }
      if shot.tourStep == 3 {
        _ = try await web.evaluateJavaScript(
          "document.querySelector('dialog.m-tour[open] .m-tour-footer button:last-child').click()")
        for _ in 0..<60 where model.shared.modal { try await Task.sleep(for: .milliseconds(30)) }
        if model.shared.modal { problems.append(shot.name + ": tour did not dismiss") }
      }
      if shot.name == "share" {
        bridge.copiedPNG = nil
        let valid = try await web.callAsyncJavaScript(
          """
          const canvas = document.querySelector('dialog[open] .m-share canvas')
          if (!canvas || navigator.clipboard) return false
          const dialog = canvas.closest('dialog')
          dialog.querySelector('.m-share-actions button.main').click()
          for (let n = 0; n < 100 && !dialog.querySelector('[role=status]'); ++n)
            await new Promise(resolve => setTimeout(resolve, 25))
          const ok = canvas.width === 2400 && canvas.height === 1350 &&
            canvas.getContext('2d').getImageData(10,10,1,1).data[3] === 255 &&
            !!dialog.querySelector('[role=status]')
          dialog.querySelector('.panelhead button').click()
          return ok
          """, arguments: [:], in: nil, contentWorld: .page)
        if valid as? Bool == true, let png = bridge.copiedPNG {
          try png.write(to: folder.appendingPathComponent("share-card.png"), options: .atomic)
          print("Verified WKWebView 2x share card through private PNG pasteboard")
        } else {
          problems.append("Missing 2x share card or clipboard round trip")
        }
        try await Task.sleep(for: .milliseconds(100))
      }
      if shot.checkContrast == true {
        let minimum = try await checkContrast(web, window: window, paper: paper, screen: screen)
        print(shot.name, String(format: "neutral text minimum %.2f:1", minimum))
        if minimum < 4.5 { problems.append(shot.name + ": low text contrast") }
      }
    }
    for problem in problems { print("FAILED", problem) }
    exit(problems.isEmpty ? 0 : 1)
  }

  // Use actual composited pixels under each visible text run. Remove glyph
  // paint for the second capture without changing layout or panel backgrounds.
  private static func checkContrast(_ web: WKWebView, window: NSWindow, paper: NSWindow, screen: NSScreen)
    async throws -> Double
  {
    let boxes = try await web.callAsyncJavaScript(
      """
      const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT)
      const range = document.createRange(), boxes = []
      for (let node; node = walker.nextNode();) {
        if (!node.textContent.trim() || node.parentElement.closest('svg')) continue
        // A compact table keeps its accessible headings in a 1pt clipped
        // element. Measuring those invisible glyphs would sample the icons
        // painted in their place. Measure the visible row labels below.
        const accessibleOnly = node.parentElement.closest('thead, .m-platform-full')
        if (accessibleOnly && accessibleOnly.getBoundingClientRect().width <= 1 &&
            getComputedStyle(accessibleOnly).clipPath === 'inset(50%)') continue
        const style = getComputedStyle(node.parentElement)
        const color = style.color.match(/[0-9.]+/g)?.map(Number)
        if (!color || !color.slice(0,3).every(c => c === 255) || style.visibility !== 'visible') continue
        range.selectNodeContents(node)
        for (const r of range.getClientRects()) {
          if (r.width > 0 && r.top >= 62 && r.bottom <= innerHeight) {
            boxes.push([r.x, r.y, r.width, r.height, color[3] ?? 1,
              node.parentElement.closest('.m-price-note') ? 1 : 0])
          }
        }
      }
      for (const cell of document.querySelectorAll('main td[data-price]')) {
        const style = getComputedStyle(cell, '::before')
        const box = cell.getBoundingClientRect(), h = parseFloat(style.lineHeight)
        if (style.display !== 'block' || style.content === 'none' || box.top < 62 ||
            !h || box.top+h > innerHeight) continue
        const color = style.color.match(/[0-9.]+/g)?.map(Number)
        if (color?.slice(0,3).every(c => c === 255)) boxes.push([box.x, box.y, box.width, h, color[3] ?? 1])
      }
      const sheet = document.createElement('style')
      sheet.id = 'hide-test-text'
      sheet.textContent = 'main, main * { -webkit-text-fill-color: transparent !important }'
      document.head.append(sheet)
      return boxes
      """, arguments: [:], in: nil, contentWorld: .page)
    guard let runs = boxes as? [[Double]], !runs.isEmpty else { throw CocoaError(.coderInvalidValue) }
    try await Task.sleep(for: .milliseconds(180))
    let image = try await capture([paper, window], frame: window.frame, screen: screen)
    _ = try await web.evaluateJavaScript("document.getElementById('hide-test-text').remove()")
    let box = web.convert(web.bounds, to: nil)
    // The empty margins on both sides of the native status row must keep the
    // sidebar wash. A detached footer used to expose an unshaded rectangle.
    var minimum = Double.infinity
    for x in [12, box.minX - 12] {
      for bottom in [18, 25, 32] {
        guard let c = image.colorAt(x: Int(x * 2), y: image.pixelsHigh - bottom * 2)?
          .usingColorSpace(.sRGB) else { throw CocoaError(.fileReadUnknown) }
        minimum = min(minimum, (luminance(c, 0.82) + 0.05) / (luminance(c, 0) + 0.05))
      }
    }
    print(String(format: "Sidebar footer %.2f:1", minimum))
    var note = Double.infinity
    for r in runs {
      let left = box.minX + r[0]
      let top = window.frame.height - box.maxY + r[1]
      for x in stride(from: left + min(1, r[2] / 2), to: left + r[2], by: 3) {
        for f in [0.25, 0.5, 0.75] {
          guard let c = image.colorAt(x: Int(x * 2), y: Int((top + r[3] * f) * 2))?
            .usingColorSpace(.sRGB) else { throw CocoaError(.fileReadUnknown) }
          let ratio = (luminance(c, r[4]) + 0.05) / (luminance(c, 0) + 0.05)
          if r.count > 5, r[5] == 1 { note = min(note, ratio) }
          if ratio < minimum, ratio < 4.5 { print("Low contrast at", r, ratio) }
          minimum = min(minimum, ratio)
        }
      }
    }
    if note.isFinite { print(String(format: "Price footer %.2f:1", note)) }
    return minimum
  }

  private static func luminance(_ color: NSColor, _ ink: Double) -> Double {
    func linear(_ component: CGFloat) -> Double {
      let c = component * (1 - ink) + ink
      return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * linear(color.redComponent) + 0.7152 * linear(color.greenComponent)
      + 0.0722 * linear(color.blueComponent)
  }

  @discardableResult private static func capture(
    _ windows: [NSWindow], frame: NSRect, screen: NSScreen, to file: URL? = nil
  ) async throws -> NSBitmapImageRep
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
    let checkFrame = (windows.first?.contentView as? Desktop)?.textPage == true
      && windows.first?.frame == frame && windows.count == 2
    // Concurrent locale previews can briefly exhaust ScreenCaptureKit streams.
    // Back off on -3811 only. Never skip a required frame or a contrast check.
    let retries = 6
    for attempt in 0...retries {
      if attempt > 0 { try await Task.sleep(for: .milliseconds(250 * attempt)) }
      let image: CGImage
      do {
        let filter = SCContentFilter(display: display, including: own)
        image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: options)
      } catch let error as NSError where attempt < retries
        && error.domain == "com.apple.ScreenCaptureKit.SCStreamErrorDomain" && error.code == -3811 {
        continue
      }
      let pixels = NSBitmapImageRep(cgImage: image)
      // The simulated desktop is opaque. ScreenCaptureKit can deliver an
      // incomplete frame on resize even when the DOM checks passed.
      if windows.count > 1 {
        let complete = (1...9).allSatisfy { x in
          (1...9).allSatisfy { y in
            pixels.colorAt(x: x * pixels.pixelsWide / 10, y: y * pixels.pixelsHigh / 10)?.alphaComponent == 1
          }
        }
        if !complete { print("Retrying incomplete frame", file?.lastPathComponent ?? "contrast"); continue }
        if checkFrame {
          let left = Int((windows[1].frame.minX - frame.minX) * 2)
          let top = Int((frame.maxY - windows[1].frame.maxY) * 2)
          if !PreviewAlignment.matches(pixels, left: left, top: top) {
            let name = file?.lastPathComponent ?? "contrast"
            if attempt == retries {
              throw NSError(domain: "QuotaWinkPreview", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Misaligned capture: \(name), expected window at \(left),\(top) px"
              ])
            }
            print("Retrying misaligned capture", name)
            continue
          }
        }
      }
      if let file {
        guard let png = pixels.representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: file, options: .atomic)
      }
      return pixels
    }
    throw CocoaError(.fileReadCorruptFile)
  }
}
