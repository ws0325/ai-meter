import AppKit
import SwiftUI

/// A face keeps its final layout while the boundary moves. In particular the
/// numbers and charts don't wrap or stretch as the panel grows around them.
struct IslandPose: Equatable {
  let placement: IslandPlacement
  let phase: IslandPhase
  let active: [IslandProvider]
  let rows: Int
  let style: IslandStyle
  let wings: [CGFloat]
  let lines: Int
  var frame: CGRect {
    placement.rect(phase, wings: wings, lines: lines, rows: rows)
  }
  var hiddenFrame: CGRect {
    let r = frame
    if placement.hasNotch { return placement.hoverZone }
    let width = min(48, r.width)
    let height: CGFloat = 6
    let x = min(max(placement.center - width / 2, r.minX), r.maxX - width)
    return CGRect(x: x, y: r.maxY - height, width: width, height: height)
  }
  @MainActor init(_ model: IslandModel) {
    placement = model.placement
    phase = model.phase
    active = model.shown
    wings = model.wings
    lines = model.lines
    // Closed poses do not depend on the list, so a new account moves nothing.
    rows = model.phase == .expanded ? model.rows : 2
    style = model.preferencesConfig.style
  }

  fileprivate func outline(hidden: Bool = false) -> IslandOutline {
    IslandOutline(
      rect: hidden ? hiddenFrame : frame,
      expansion: hidden ? 0 : phase == .expanded ? 1 : phase == .preview ? 0.5 : 0,
      // The tray is part of the black camera shape. Only the open panel is glass.
      reveal: !hidden && phase == .expanded ? 1 : 0,
      leaning: placement.hasNotch && phase != .expanded && active.count <= 1)
  }
}

/// Global coordinates keep an interrupted spring continuous when the panel resizes.
private struct IslandOutline {
  let rect: CGRect
  let expansion: CGFloat
  let reveal: CGFloat
  let leaning: Bool

  func toward(_ end: Self, at t: CGFloat) -> Self {
    func mix(_ a: CGFloat, _ b: CGFloat) -> CGFloat { a + (b - a) * t }
    return Self(
      rect: CGRect(
        x: mix(rect.minX, end.rect.minX), y: mix(rect.minY, end.rect.minY),
        width: mix(rect.width, end.rect.width), height: mix(rect.height, end.rect.height)),
      expansion: mix(expansion, end.expansion), reveal: mix(reveal, end.reveal),
      leaning: end.leaning)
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
  func enter(from previous: IslandPhase?, shifting: Bool) {
    guard let layer else { return }
    let expanding = pose.phase == .expanded
    let duration = shifting ? 0.18 : expanding ? 0.32 : 0.24
    let fade = CABasicAnimation(keyPath: "opacity")
    fade.fromValue = 0
    fade.toValue = 1
    fade.duration = duration
    fade.beginTime =
      layer.convertTime(CACurrentMediaTime(), from: nil) + (shifting ? 0.12 : expanding ? 0.035 : 0.018)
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
  func leave(shifting: Bool) {
    guard let layer else { return }
    // Continuing from the presentation is important when a click follows a
    // hover immediately, or Escape arrives during the expansion.
    let value = layer.presentation()?.opacity ?? layer.opacity
    layer.opacity = 0
    let fade = CABasicAnimation(keyPath: "opacity")
    fade.fromValue = value
    fade.toValue = 0
    fade.duration = shifting ? 0.12 : pose.phase == .expanded ? 0.17 : 0.145
    fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
    layer.add(fade, forKey: "content")
    setAccessibilityHidden(true)
  }
}

/// The native effect owns its contour. No ancestor of the sampling view has a
/// layer mask, group opacity, drawingGroup or a rasterized backing store.
@MainActor final class IslandGlass: NSView {
  private let backdrop: NSView
  private let overlay = NSView()
  private let tintClip = CAShapeLayer()
  private let wash = CAGradientLayer()
  private let highlight = CAGradientLayer()
  private let rim = CAShapeLayer()

  override init(frame: NSRect) {
    if #available(macOS 26.0, *) {
      let lens = NSGlassEffectView()
      lens.style = .clear
      backdrop = lens
    } else {
      let effect = NSVisualEffectView()
      effect.blendingMode = .behindWindow
      effect.material = .popover
      effect.state = .active
      backdrop = effect
    }
    super.init(frame: frame)
    wantsLayer = true
    backdrop.appearance = NSAppearance(named: .darkAqua)
    addSubview(backdrop)
    // The wash and rim are siblings of the sampling surface. Clip just their ink.
    overlay.wantsLayer = true
    overlay.layer?.mask = tintClip
    addSubview(overlay)
    for gradient in [wash, highlight] {
      gradient.startPoint = CGPoint(x: 0.5, y: 1)
      gradient.endPoint = CGPoint(x: 0.5, y: 0)
      overlay.layer?.addSublayer(gradient)
    }
    wash.colors = [1.0, 0.70, 0.58, 0.54].map { NSColor(white: 0, alpha: $0).cgColor }
    highlight.colors = [
      NSColor(white: 1, alpha: 0), NSColor(white: 1, alpha: 0.22),
      NSColor(srgbRed: 0.68, green: 0.84, blue: 1, alpha: 0.12),
      NSColor(white: 1, alpha: 0.22),
    ].map(\.cgColor)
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
    tintClip.contentsScale = scale
    rim.contentsScale = scale
    // The tint clip takes the inner half of this centered stroke.
    rim.lineWidth = 2 / scale
  }

  #if ISLAND_TESTS
    func appearance(for pose: IslandPose) -> (hidden: Bool, rim: Float, black: CGFloat, floor: CGFloat) {
      frame.size = pose.frame.size
      _ = fit(pose.outline(), in: pose.frame, placement: pose.placement)
      return (backdrop.isHidden, highlight.opacity, wash.backgroundColor?.alpha ?? 0,
        (wash.colors!.last! as! CGColor).alpha)
    }
  #endif
  @discardableResult
  fileprivate func fit(_ outline: IslandOutline, in canvas: CGRect, placement: IslandPlacement)
    -> CGPath
  {
    let box = outline.rect.offsetBy(dx: -canvas.minX, dy: -canvas.minY)
    let shape = IslandSurface(
      attached: placement.hasNotch, expansion: outline.expansion, reveal: outline.reveal,
      leaning: outline.leaning)
    let topDown = shape.path(
      in: CGRect(
        x: box.minX, y: canvas.height - box.maxY,
        width: box.width, height: box.height))
    let path = topDown.applying(
      CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: canvas.height)
    ).cgPath
    if #available(macOS 26.0, *), let lens = backdrop as? NSGlassEffectView {
      // Hide the upper corners behind the solid camera band. The rounded lens
      // follows the body of the island without drawing under the shoulders.
      lens.frame = box.insetBy(dx: shape.shoulder, dy: 0)
      lens.cornerRadius = shape.radius(in: box)
    } else if let effect = backdrop as? NSVisualEffectView {
      effect.frame = bounds
      // maskImage is part of the AppKit backdrop API, not a mask on its parent.
      effect.maskImage = NSImage(size: bounds.size, flipped: false) { _ in
        guard let context = NSGraphicsContext.current?.cgContext else { return false }
        context.addPath(path)
        context.setFillColor(NSColor.white.cgColor)
        context.fillPath()
        return true
      }
    }
    overlay.frame = bounds
    tintClip.frame = bounds
    tintClip.path = path
    wash.frame = bounds
    highlight.frame = bounds
    rim.frame = bounds
    rim.path = path
    updatePixel()
    // Locations are relative to the *moving* silhouette, not the union of the
    // two windows. The first stop extends solid #000 through the entire notch.
    let band = min(box.height, placement.topBand)
    func stop(_ t: CGFloat) -> NSNumber {
      let y = canvas.height - box.maxY + band + (box.height - band) * t
      return NSNumber(value: Double(y / max(1, canvas.height)))
    }
    // A compact wing has only a few exposed pixels. Keep it neutral even
    // above a saturated wallpaper, and reveal the clear lens on expansion.
    let expansion = min(1, max(0, outline.reveal))
    backdrop.isHidden = expansion == 0
    wash.backgroundColor = NSColor(white: 0, alpha: 1 - expansion).cgColor
    // The rim is the highlight's mask. Fade both without changing the contour.
    highlight.opacity = Float(min(1, expansion / 0.24))
    wash.locations = [stop(0), stop(0.36), stop(0.78), stop(1)]
    highlight.locations = [stop(0), stop(0.46), stop(0.95), stop(1)]
    return path
  }
}

/// One display-linked spring drives the sampling contour, rim, tint and text
/// clip in the same transaction. Nothing ticks once the transition settles.
@MainActor final class IslandCanvas: NSView {
  private let glass = IslandGlass(frame: .zero)
  private let foreground = NSView()
  private let textClip = CAShapeLayer()
  private var face: IslandFace?
  private var leaving: IslandFace?
  private var current: IslandOutline?
  private var link: CADisplayLink?
  private var step: ((CFTimeInterval) -> Void)?
  private var fallback: DispatchWorkItem?
  var isAnimating: Bool { link != nil }
  private(set) var pose: IslandPose?
  private(set) var viewport: CGRect = .zero
  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    addSubview(glass)
    foreground.wantsLayer = true
    foreground.layer?.mask = textClip
    addSubview(foreground)
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

  private func position(_ frame: CGRect, in panel: NSPanel) {
    viewport = frame
    if panel.frame != frame { panel.setFrame(frame, display: false) }
    self.frame = CGRect(origin: .zero, size: frame.size)
    glass.frame = bounds
    foreground.frame = bounds
    textClip.frame = bounds
    face?.place(in: frame)
    leaving?.place(in: frame)
  }
  private func draw(_ outline: IslandOutline, placement: IslandPlacement) {
    current = outline
    textClip.path = glass.fit(outline, in: viewport, placement: placement)
  }
  #if ISLAND_TESTS
    static private(set) var frameCallbacks = 0
  #endif
  @objc private func tick(_ sender: CADisplayLink) {
    #if ISLAND_TESTS
      Self.frameCallbacks += 1
    #endif
    step?(sender.targetTimestamp)
  }
  private func stopSpring() {
    link?.invalidate()
    link = nil
    step = nil
    fallback?.cancel()
    fallback = nil
  }
  func cancel() {
    stopSpring()
    foreground.layer?.removeAnimation(forKey: "slots")
    current = nil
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
    stopSpring()
    let previous = pose
    let end = layout.outline(hidden: next == nil)
    let start = current ?? layout.outline(hidden: true)
    // Change sides by dissolving two stationary marks. Never carry a mark
    // across the camera, even when a third tool immediately fills the right.
    let shifting = previous?.phase == next?.phase && next?.phase != .expanded
      && previous?.active.count == 2 && previous?.active.last == next?.active.first
    let moving =
      animate && (previous?.placement ?? layout.placement) == layout.placement
      && (start.rect != end.rect || shifting)
    let stage = moving && !viewport.isEmpty ? viewport.union(end.rect) : end.rect
    pose = next
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    // A smart takeover usually changes agents without changing the outline.
    // Crossfade only the text and icons, never the sampling surface.
    foreground.layer?.removeAnimation(forKey: "slots")
    if animate, !moving, let previous, let next, previous.phase == next.phase,
      next.phase != .expanded, previous.active != next.active
    {
      let dissolve = CATransition()
      dissolve.type = .fade
      dissolve.duration = 0.24
      dissolve.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
      foreground.layer?.add(dissolve, forKey: "slots")
    }
    leaving?.removeFromSuperview()
    leaving = face
    face = next.map { IslandFace($0, data: data, model: model) }
    if let face { foreground.addSubview(face) }
    position(stage, in: panel)
    draw(moving ? start : end, placement: layout.placement)
    face?.layoutSubtreeIfNeeded()
    if moving {
      let expand = next?.phase == .expanded
      let duration = expand ? 0.46 : (next?.phase == .preview ? 0.34 : 0.36)
      let spring = Spring(duration: duration, bounce: expand ? 0.03 : 0)
      let began = CACurrentMediaTime() + (shifting ? 0.12 : 0)
      let finish = began + spring.settlingDuration
      step = { [weak self, weak panel] time in
        guard let self, let panel else {
          self?.stopSpring()
          return
        }
        let done = time >= finish
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        if done {
          self.stopSpring()
          self.leaving?.removeFromSuperview()
          self.leaving = nil
          if let next { self.position(next.frame, in: panel) }
          self.draw(end, placement: layout.placement)
        } else {
          let t = spring.value(target: 1.0, time: max(0, time - began))
          self.draw(start.toward(end, at: min(1, max(0, t))), placement: layout.placement)
        }
        CATransaction.commit()
        if done { completion() }
      }
      let clock =
        panel.screen?.displayLink(target: self, selector: #selector(tick(_:)))
        ?? panel.displayLink(target: self, selector: #selector(tick(_:)))
      link = clock
      clock.add(to: .main, forMode: .common)
      // Occluded or sleeping displays may suspend display callbacks.
      let deadline = DispatchWorkItem { [weak self] in self?.step?(finish) }
      fallback = deadline
      DispatchQueue.main.asyncAfter(
        deadline: .now() + max(0, finish - CACurrentMediaTime()) + 0.04, execute: deadline)
      leaving?.leave(shifting: shifting)
      face?.enter(from: previous?.phase, shifting: shifting)
    } else {
      leaving?.removeFromSuperview()
      leaving = nil
    }
    CATransaction.commit()
    if !moving { completion() }
  }
  #if ISLAND_TESTS
    var exitFade: CAAnimation? { leaving?.layer?.animation(forKey: "content") }
    var entryFade: CAAnimation? { face?.layer?.animation(forKey: "content") }
    var visibleOutline: CGRect? { textClip.path?.boundingBoxOfPath }
    var contentCount: Int { foreground.subviews.filter { $0 is IslandFace }.count }
  #endif
}

struct IslandStillGlass: NSViewRepresentable {
  let pose: IslandPose
  func makeNSView(context: Context) -> IslandGlass { IslandGlass(frame: .zero) }
  func updateNSView(_ view: IslandGlass, context: Context) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    view.frame.size = pose.frame.size
    view.fit(pose.outline(), in: pose.frame, placement: pose.placement)
    CATransaction.commit()
  }
}
