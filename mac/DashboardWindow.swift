import AppKit
import SwiftUI
import WebKit

/// The pane of glass that the whole window is made of. It lies below the
/// SwiftUI tree, so the sidebar, toolbar and cards share a single surface.
@MainActor final class DashboardBackdrop: NSView {
  static let preference = "dashboardClearGlass"
  private let pane: NSView
  private let wash = CAGradientLayer()
  private let ink = NSView()

  override init(frame: NSRect) {
    if #available(macOS 26.0, *) {
      pane = NSGlassEffectView()
    } else {
      let effect = NSVisualEffectView()
      effect.blendingMode = .behindWindow
      effect.material = .underWindowBackground
      effect.state = .active
      pane = effect
    }
    super.init(frame: frame)
    pane.appearance = NSAppearance(named: .darkAqua)
    pane.autoresizingMask = [.width, .height]
    ink.autoresizingMask = [.width, .height]
    ink.wantsLayer = true
    // Darkest under the toolbar and lighter towards the bottom, like the island.
    wash.startPoint = CGPoint(x: 0.5, y: 1)
    wash.endPoint = CGPoint(x: 0.5, y: 0)
    ink.layer?.addSublayer(wash)
    addSubview(pane)
    addSubview(ink)
    setAccessibilityElement(false)
    clear = UserDefaults.standard.bool(forKey: Self.preference)
    refresh()
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

  var clear = false {
    didSet { if clear != oldValue { refresh() } }
  }
  private func refresh() {
    if #available(macOS 26.0, *), let lens = pane as? NSGlassEffectView {
      lens.style = clear ? .clear : .regular
    }
    // See-through glass shows sharp shapes, so it needs a little more shade.
    wash.colors = (clear ? [0.66, 0.56, 0.48] : [0.46, 0.36, 0.28]).map {
      NSColor(white: 0, alpha: $0).cgColor
    }
  }
  override func layout() {
    super.layout()
    pane.frame = bounds
    ink.frame = bounds
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    wash.frame = bounds
    CATransaction.commit()
  }
}

/// Puts the SwiftUI tree on the glass.
@MainActor final class DashboardContainer: NSViewController {
  let backdrop = DashboardBackdrop(frame: .zero)

  // Test the live DOM, since the picker moves with scrolling, zoom and localization.
  // Only a boolean leaves WebKit. This runs on a click, never on mouse movement.
  static func hitsAccentPicker(_ web: WKWebView, at windowPoint: NSPoint) async -> Bool {
    let point = web.convert(windowPoint, from: nil)
    let rect = web.bounds
    guard rect.contains(point) else { return false }
    let x = (point.x - rect.minX) / rect.width
    let y = (point.y - rect.minY) / rect.height
    let hit = try? await web.callAsyncJavaScript(
      "return !!document.elementFromPoint(x * innerWidth, y * innerHeight)?.closest('.accent-swatches label')",
      arguments: ["x": x, "y": web.isFlipped ? y : 1 - y], in: nil, contentWorld: .page)
    return hit as? Bool == true
  }
  private let content: NSHostingController<DashboardView>
  init(_ root: DashboardView) {
    content = NSHostingController(rootView: root)
    content.sizingOptions = []
    content.sceneBridgingOptions = [.toolbars]
    super.init(nibName: nil, bundle: nil)
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
  override func loadView() {
    let root = NSView(frame: CGRect(x: 0, y: 0, width: 1200, height: 800))
    addChild(content)
    for item in [backdrop, content.view] {
      item.frame = root.bounds
      item.autoresizingMask = [.width, .height]
      root.addSubview(item)
    }
    view = root
  }
  static func prepare(_ window: NSWindow) {
    window.appearance = NSAppearance(named: .darkAqua)
    window.isOpaque = false
    window.backgroundColor = .clear
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.titlebarSeparatorStyle = .none
    window.toolbarStyle = .unified
  }

  /// Pages draw on the window's glass, and their buttons may use the system's
  /// own glass. Both switches are missing from the public interface, so an
  /// older WebKit simply keeps its plain look.
  static func prepare(_ config: WKWebViewConfiguration) {
    let preferences = config.preferences
    if preferences.responds(to: Selector(("_setUseSystemAppearance:"))) {
      preferences.setValue(true, forKey: "useSystemAppearance")
    }
  }
  static func prepare(_ web: WKWebView) {
    web.appearance = NSAppearance(named: .darkAqua)
    web.underPageBackgroundColor = .clear
    if web.responds(to: Selector(("_setDrawsBackground:"))) {
      web.setValue(false, forKey: "drawsBackground")
    }
  }
}
