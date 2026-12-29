import AppKit
import SwiftUI
import WebKit

/// Only the dashboard opts into the active glass material. Keyboard focus,
/// main-window status, editing and the traffic lights still belong to AppKit.
@MainActor final class DashboardWindow: NSWindow {
  static func make(contentRect: NSRect, styleMask: NSWindow.StyleMask) -> NSWindow {
    // This appearance hook is private. Do not instantiate the subclass if
    // AppKit no longer exposes the expected zero-argument BOOL getter.
    if #available(macOS 26.0, *),
      let getter = class_getInstanceMethod(NSWindow.self, NSSelectorFromString("_hasActiveAppearance")),
      method_getNumberOfArguments(getter) == 2, let type = method_getTypeEncoding(getter),
      type.pointee == CChar(UInt8(ascii: "B")) || type.pointee == CChar(UInt8(ascii: "c"))
    {
      return DashboardWindow(contentRect: contentRect, styleMask: styleMask, backing: .buffered, defer: false)
    }
    return NSWindow(contentRect: contentRect, styleMask: styleMask, backing: .buffered, defer: false)
  }

  @objc(_hasActiveAppearance) private func activeGlassAppearance() -> Bool { true }
}

/// A single clear sampling surface behind both columns. Only the highlight
/// has a mask. A mask on the pane or any ancestor would break sampling.
@MainActor final class DashboardBackdrop: NSView {
  private let pane: NSView
  private let ink = NSView()
  private let wash = CAGradientLayer()
  private let highlight = CAGradientLayer()
  private let rim = CAShapeLayer()

  override init(frame: NSRect) {
    if #available(macOS 26.0, *) {
      let lens = NSGlassEffectView()
      lens.style = .clear
      pane = lens
    } else {
      let effect = NSVisualEffectView()
      effect.blendingMode = .behindWindow
      effect.material = .popover
      effect.state = .active
      pane = effect
    }
    super.init(frame: frame)
    pane.appearance = NSAppearance(named: .darkAqua)
    pane.autoresizingMask = [.width, .height]
    ink.autoresizingMask = [.width, .height]
    ink.wantsLayer = true
    addSubview(pane)
    addSubview(ink)
    for gradient in [wash, highlight] {
      gradient.startPoint = CGPoint(x: 0.5, y: 1)
      gradient.endPoint = CGPoint(x: 0.5, y: 0)
      ink.layer?.addSublayer(gradient)
    }
    wash.colors = [0.936, 0.888, 0.760, 0.456].map { NSColor(white: 0, alpha: $0).cgColor }
    wash.locations = [0, 0.44, 0.76, 1]
    highlight.colors = [
      NSColor(white: 1, alpha: 0), NSColor(white: 1, alpha: 0.22),
      NSColor(srgbRed: 0.68, green: 0.84, blue: 1, alpha: 0.12),
      NSColor(white: 1, alpha: 0.22),
    ].map(\.cgColor)
    highlight.locations = [0, 0.46, 0.95, 1]
    rim.fillColor = nil
    rim.strokeColor = NSColor.white.cgColor
    highlight.mask = rim
    setAccessibilityElement(false)
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(refreshAccessibility),
      name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
    refreshAccessibility()
  }

  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  @objc private func refreshAccessibility() {
    applyReducedTransparency(NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency)
  }

  func applyReducedTransparency(_ reduced: Bool) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    pane.isHidden = reduced
    ink.layer?.backgroundColor = reduced
      ? NSColor(srgbRed: 8 / 255, green: 9 / 255, blue: 13 / 255, alpha: 1).cgColor : nil
    wash.isHidden = reduced
    CATransaction.commit()
  }

  override func viewDidChangeBackingProperties() {
    super.viewDidChangeBackingProperties()
    needsLayout = true
  }

  override func layout() {
    super.layout()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    pane.frame = bounds
    ink.frame = bounds
    wash.frame = bounds
    highlight.frame = bounds
    rim.frame = bounds
    let scale = window?.backingScaleFactor ?? 2
    rim.contentsScale = scale
    rim.lineWidth = 1 / scale
    let inset = rim.lineWidth / 2
    let radius: CGFloat = window?.styleMask.contains(.fullScreen) == true ? 0 : 18
    rim.path = CGPath(roundedRect: bounds.insetBy(dx: inset, dy: inset),
      cornerWidth: radius, cornerHeight: radius, transform: nil)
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

  /// The page draws directly over the window's backdrop.
  static func prepare(_ web: WKWebView) {
    web.appearance = NSAppearance(named: .darkAqua)
    web.underPageBackgroundColor = .clear
    if web.responds(to: Selector(("_setDrawsBackground:"))) {
      web.setValue(false, forKey: "drawsBackground")
    }
  }
}
