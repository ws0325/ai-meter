import AppKit
import SwiftUI

/// A face keeps its final layout while the boundary moves. In particular the
/// numbers and charts don't wrap or stretch as the panel grows around them.
struct IslandPose: Equatable {
  let placement: IslandPlacement
  let phase: IslandPhase
  let active: [IslandProvider]
  var frame: CGRect { placement.rect(phase, count: active.isEmpty ? 2 : active.count) }
  var hiddenFrame: CGRect {
    let r = frame
    let width = placement.hasNotch ? placement.cutout + 12 : min(48, r.width)
    let height = placement.hasNotch ? placement.topBand : 6
    let x = min(max(placement.center - width / 2, r.minX), r.maxX - width)
    return CGRect(x: x, y: r.maxY - height, width: width, height: height)
  }
  @MainActor init(_ model: IslandModel) {
    placement = model.placement
    phase = model.phase
    active = model.active
  }

  func outline(in canvas: CGRect, hidden: Bool = false) -> CGPath {
    let box = (hidden ? hiddenFrame : frame).offsetBy(dx: -canvas.minX, dy: -canvas.minY)
    // SwiftUI lays the lip out downwards. The unflipped AppKit layer uses +Y up.
    let shape = IslandSurface(attached: placement.hasNotch, expanded: !hidden && phase == .expanded)
    var flip = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: box.minY + box.maxY)
    let path = shape.path(in: box).cgPath
    return path.copy(using: &flip) ?? path
  }
}

@MainActor private final class IslandFace: NSView {
  let pose: IslandPose
  private let host: NSHostingView<IslandView>
  init(_ pose: IslandPose, data: MeterBar, model: IslandModel) {
    self.pose = pose
    host = NSHostingView(rootView: IslandView(data: data, model: model, fixedPose: pose))
    super.init(frame: CGRect(origin: .zero, size: pose.frame.size))
    wantsLayer = true
    host.sizingOptions = []
    host.frame = bounds
    addSubview(host)
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

  func place(in canvas: CGRect) {
    frame = pose.frame.offsetBy(dx: -canvas.minX, dy: -canvas.minY)
  }
  func enter(from previous: IslandPhase?) {
    guard let layer else { return }
    let expanding = pose.phase == .expanded
    let duration = expanding ? 0.32 : 0.24
    let fade = CABasicAnimation(keyPath: "opacity")
    fade.fromValue = 0
    fade.toValue = 1
    fade.duration = duration
    fade.beginTime =
      layer.convertTime(CACurrentMediaTime(), from: nil) + (expanding ? 0.035 : 0.018)
    fade.fillMode = .backwards
    fade.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    layer.add(fade, forKey: "content")
    if expanding || previous == .expanded {
      let slide = CASpringAnimation(perceptualDuration: expanding ? 0.43 : 0.29, bounce: 0)
      slide.keyPath = "transform.translation.y"
      slide.fromValue = expanding ? 10 : -3
      slide.toValue = 0
      slide.duration = slide.settlingDuration
      layer.add(slide, forKey: "lift")
    }
  }
  func leave() {
    guard let layer else { return }
    // Continuing from the presentation is important when a click follows a
    // hover immediately, or Escape arrives during the expansion.
    let value = layer.presentation()?.opacity ?? layer.opacity
    layer.opacity = 0
    let fade = CABasicAnimation(keyPath: "opacity")
    fade.fromValue = value
    fade.toValue = 0
    fade.duration = pose.phase == .expanded ? 0.17 : 0.145
    fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
    layer.add(fade, forKey: "content")
    setAccessibilityHidden(true)
  }
}

/// One backdrop stays attached while the outgoing and incoming faces crossfade.
/// All paths share the unflipped coordinate space of the canvas.
@MainActor final class IslandGlass: NSView {
  private let blur = NSVisualEffectView()
  private let overlay = NSView()
  private let wash = CAGradientLayer()
  private let highlight = CAGradientLayer()
  let rim = CAShapeLayer()

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    blur.blendingMode = .behindWindow
    blur.material = .hudWindow
    blur.appearance = NSAppearance(named: .darkAqua)
    blur.state = .active
    addSubview(blur)
    // Keep the tint in a sibling above the effect view. AppKit owns and
    // reorders the backing sublayers of views with native children.
    overlay.wantsLayer = true
    addSubview(overlay)
    for gradient in [wash, highlight] {
      gradient.startPoint = CGPoint(x: 0.5, y: 1)
      gradient.endPoint = CGPoint(x: 0.5, y: 0)
      overlay.layer?.addSublayer(gradient)
    }
    rim.fillColor = nil
    rim.strokeColor = NSColor.white.cgColor
    highlight.mask = rim
    setAccessibilityElement(false)
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
  override func viewDidChangeBackingProperties() {
    super.viewDidChangeBackingProperties()
    updatePixel()
  }
  private func updatePixel() {
    let scale = window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 2
    rim.contentsScale = scale
    // The outer mask clips away half of this centered stroke.
    rim.lineWidth = 2 / scale
  }
  func fit(_ area: CGRect, placement: IslandPlacement, path: CGPath) {
    frame = area
    blur.frame = bounds
    overlay.frame = bounds
    wash.frame = bounds
    highlight.frame = bounds
    rim.frame = bounds
    rim.path = path
    updatePixel()
    let band = placement.hasNotch ? min(1, placement.topBand / max(1, area.height)) : 0
    func stop(_ t: CGFloat) -> NSNumber { NSNumber(value: Double(band + (1 - band) * t)) }
    wash.colors = [placement.hasNotch ? 1.0 : 0.76, 0.70, 0.42].map {
      NSColor(white: 0, alpha: $0).cgColor
    }
    // Extend solid black through the entire camera housing, including during springs.
    wash.locations = [stop(0), stop(0.19), stop(0.82)]
    highlight.colors = [
      NSColor(white: 1, alpha: 0),
      NSColor(srgbRed: 0.91, green: 0.97, blue: 1, alpha: 0.16),
      NSColor(srgbRed: 0.49, green: 0.91, blue: 1, alpha: 0.08),
      NSColor(srgbRed: 0.81, green: 0.76, blue: 1, alpha: 0.13),
    ].map(\.cgColor)
    highlight.locations = [stop(0), stop(0.18), stop(0.65), stop(1)]
  }
}

/// Only the clipping path and composited content layers animate. The window
/// changes bounds at the endpoints, never on every display refresh.
@MainActor final class IslandCanvas: NSView {
  private let maskShape = CAShapeLayer()
  private let glass = IslandGlass(frame: .zero)
  private var face: IslandFace?
  private var leaving: IslandFace?
  private var generation = 0
  private(set) var isAnimating = false
  private(set) var pose: IslandPose?
  private(set) var viewport: CGRect = .zero
  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    addSubview(glass)
    maskShape.fillColor = NSColor.black.cgColor
    layer?.mask = maskShape
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

  private func position(_ frame: CGRect, in panel: NSPanel) {
    viewport = frame
    if panel.frame != frame { panel.setFrame(frame, display: false) }
    self.frame = CGRect(origin: .zero, size: frame.size)
    maskShape.frame = bounds
    face?.place(in: frame)
    leaving?.place(in: frame)
  }
  func cancel() {
    generation += 1
    isAnimating = false
    maskShape.removeAllAnimations()
    glass.rim.removeAllAnimations()
    leaving?.removeFromSuperview()
    leaving = nil
    face?.removeFromSuperview()
    face = nil
    pose = nil
  }
  func present(
    _ next: IslandPose?, panel: NSPanel, data: MeterBar, model: IslandModel,
    animate: Bool, completion: @escaping () -> Void
  ) {
    guard let layout = next ?? pose ?? leaving?.pose else {
      completion()
      return
    }
    if animate && next == pose && next != nil {
      if !isAnimating { completion() }
      return
    }
    let previous = pose
    let destination = next?.frame ?? layout.hiddenFrame
    // A display change is a relocation, not a flight across multiple monitors.
    let moving = animate && (previous?.placement ?? layout.placement) == layout.placement
    let stage = moving && !viewport.isEmpty ? viewport.union(destination) : destination
    let startPath: CGPath
    if !viewport.isEmpty, let current = maskShape.presentation()?.path ?? maskShape.path {
      var delta = CGAffineTransform(
        translationX: viewport.minX - stage.minX, y: viewport.minY - stage.minY)
      startPath = current.copy(using: &delta) ?? current
    } else {
      startPath = layout.outline(in: stage, hidden: true)
    }
    let endPath = layout.outline(in: stage, hidden: next == nil)
    generation += 1
    let ticket = generation
    isAnimating = moving
    pose = next

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    leaving?.removeFromSuperview()
    leaving = face
    face = next.map { IslandFace($0, data: data, model: model) }
    if let face { addSubview(face) }
    position(stage, in: panel)
    maskShape.path = endPath
    glass.fit(bounds, placement: layout.placement, path: endPath)
    face?.layoutSubtreeIfNeeded()
    if moving {
      let expand = next?.phase == .expanded
      // A prompt start and a long, quiet settle. These are perceptual times,
      // independent of both the hover recognition delay and display refresh rate.
      let duration = expand ? 0.46 : (next?.phase == .preview ? 0.34 : 0.36)
      let spring = CASpringAnimation(perceptualDuration: duration, bounce: expand ? 0.03 : 0)
      spring.keyPath = "path"
      spring.fromValue = startPath
      spring.toValue = endPath
      spring.duration = spring.settlingDuration
      CATransaction.setCompletionBlock { [weak self, weak panel] in
        DispatchQueue.main.async {
          guard let self, let panel, self.generation == ticket else { return }
          CATransaction.begin()
          CATransaction.setDisableActions(true)
          self.isAnimating = false
          self.leaving?.removeFromSuperview()
          self.leaving = nil
          if let next {
            self.position(next.frame, in: panel)
            let final = next.outline(in: next.frame)
            self.maskShape.path = final
            self.glass.fit(self.bounds, placement: next.placement, path: final)
          }
          CATransaction.commit()
          completion()
        }
      }
      maskShape.add(spring, forKey: "surface")
      glass.rim.add(spring, forKey: "surface")
      leaving?.leave()
      face?.enter(from: previous?.phase)
    } else {
      maskShape.removeAllAnimations()
      glass.rim.removeAllAnimations()
      leaving?.removeFromSuperview()
      leaving = nil
    }
    CATransaction.commit()
    if !moving { completion() }
  }
  #if ISLAND_TESTS
    var visibleOutline: CGRect? {
      (maskShape.presentation()?.path ?? maskShape.path)?.boundingBoxOfPath
    }
    var contentCount: Int { subviews.filter { $0 is IslandFace }.count }
  #endif
}

/// Keep the independent SwiftUI preview on the same glass and rim as the panel.
struct IslandStillGlass: NSViewRepresentable {
  let pose: IslandPose
  func makeNSView(context: Context) -> IslandGlass { IslandGlass(frame: .zero) }
  func updateNSView(_ view: IslandGlass, context: Context) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    view.fit(
      CGRect(origin: view.frame.origin, size: pose.frame.size), placement: pose.placement,
      path: pose.outline(in: pose.frame))
    CATransaction.commit()
  }
}

/// Core Animation composites a repeating two-tile gradient. Neither the session
/// list nor the SwiftUI host needs a display-rate timer for the breathing light.
struct IslandAura: NSViewRepresentable {
  enum Style { case lip, card, thinking, streaming }
  let style: Style
  @Environment(\.accessibilityReduceMotion) private var reduced
  func makeNSView(context: Context) -> Light { Light(frame: .zero) }
  func updateNSView(_ view: Light, context: Context) {
    view.configure(style, moving: !reduced)
  }
  static func dismantleNSView(_ view: Light, coordinator: ()) { view.stop() }

  final class Light: NSView {
    private let strip = CAGradientLayer()
    private let aperture = CAShapeLayer()
    private var style: Style = .lip
    private var moving = false
    private var drawnSize = CGSize.zero
    override init(frame: NSRect) {
      super.init(frame: frame)
      wantsLayer = true
      strip.startPoint = CGPoint(x: 0, y: 0.5)
      strip.endPoint = CGPoint(x: 1, y: 0.5)
      layer?.addSublayer(strip)
      layer?.mask = aperture
      aperture.shadowColor = NSColor.white.cgColor
      setAccessibilityElement(false)
    }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    func configure(_ kind: Style, moving: Bool) {
      if kind != style || moving != self.moving {
        style = kind
        self.moving = moving
        drawnSize = .zero
        needsLayout = true
      }
    }
    func stop() {
      strip.removeAllAnimations()
      drawnSize = .zero
    }
    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      stop()
      if window != nil { needsLayout = true }
    }
    override func layout() {
      super.layout()
      guard !bounds.isEmpty, drawnSize != bounds.size, window != nil else { return }
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      stop()
      drawnSize = bounds.size
      let purple = NSColor(srgbRed: 168 / 255, green: 85 / 255, blue: 247 / 255, alpha: 1)
      let blue = NSColor(srgbRed: 59 / 255, green: 130 / 255, blue: 246 / 255, alpha: 1)
      let cyan = NSColor(srgbRed: 34 / 255, green: 211 / 255, blue: 238 / 255, alpha: 1)
      let orange = NSColor(srgbRed: 249 / 255, green: 115 / 255, blue: 22 / 255, alpha: 1)
      let palette: [NSColor]
      switch style {
      case .thinking: palette = [purple, blue]
      case .streaming: palette = [cyan, blue]
      case .lip, .card: palette = [purple, blue, cyan, orange]
      }
      strip.colors = (palette + palette + [palette[0]]).map(\.cgColor)
      strip.frame = CGRect(x: 0, y: 0, width: 2 * bounds.width, height: bounds.height)
      aperture.contentsScale = window?.backingScaleFactor ?? 2
      aperture.frame = bounds
      aperture.fillColor = NSColor.white.cgColor
      aperture.strokeColor = nil
      aperture.shadowOffset = .zero
      aperture.shadowOpacity = 0.85
      aperture.shadowRadius = style == .card ? 4 : 2
      switch style {
      case .lip:
        aperture.path = CGPath(
          rect: CGRect(x: 0, y: 0, width: bounds.width, height: 1.2), transform: nil)
      case .card:
        aperture.fillColor = nil
        aperture.strokeColor = NSColor.white.cgColor
        aperture.lineWidth = 1
        aperture.path = CGPath(
          roundedRect: bounds.insetBy(dx: 1, dy: 1),
          cornerWidth: 12, cornerHeight: 12, transform: nil)
      case .thinking, .streaming:
        aperture.path = CGPath(ellipseIn: bounds.insetBy(dx: 2.5, dy: 2.5), transform: nil)
      }
      if moving {
        let flow = CABasicAnimation(keyPath: "transform.translation.x")
        flow.fromValue = 0
        flow.toValue = -bounds.width
        flow.duration = style == .card || style == .lip ? 7.8 : 2.8
        flow.repeatCount = .infinity
        strip.add(flow, forKey: "flow")
        let breath = CABasicAnimation(keyPath: "opacity")
        breath.fromValue = style == .card ? 0.42 : 0.6
        breath.toValue = 1
        breath.duration = style == .streaming ? 0.51 : 1.65
        breath.autoreverses = true
        breath.repeatCount = .infinity
        breath.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        strip.add(breath, forKey: "pulse")
      }
      CATransaction.commit()
    }
  }
}
