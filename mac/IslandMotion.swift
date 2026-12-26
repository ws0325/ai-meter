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
  // The activity glint has no effect on layout. Animate its own composited
  // layer once rather than invalidating both observable view trees twice.
  private var glint: CAGradientLayer?
  private var flashEnd: CFTimeInterval = 0
  var flashing: Bool { CACurrentMediaTime() < flashEnd }
  var glintOpacity: Float { glint?.presentation()?.opacity ?? 0 }
  func showActivity() {
    guard pose.phase == .idle, let layer, !flashing else { return }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    let line = glint ?? CAGradientLayer()
    if glint == nil {
      line.frame = CGRect(x: floor(bounds.midX) - 34, y: 1, width: 68, height: 2)
      line.cornerRadius = 1
      line.colors = [IslandProvider.claude, .codex].map { NSColor($0.color).cgColor }
      line.startPoint = CGPoint(x: 0, y: 0.5)
      line.endPoint = CGPoint(x: 1, y: 0.5)
      line.opacity = 0
      line.zPosition = 1
      layer.addSublayer(line)
      glint = line
    }
    let pulse = CAKeyframeAnimation(keyPath: "opacity")
    pulse.values = [0, 1, 1, 0]
    pulse.keyTimes = [0, 0.23, 0.77, 1]
    pulse.duration = 1.42
    pulse.timingFunctions = Array(repeating: CAMediaTimingFunction(name: .easeInEaseOut), count: 3)
    let now = CACurrentMediaTime()
    pulse.beginTime = line.convertTime(now, from: nil)
    flashEnd = now + pulse.duration
    line.add(pulse, forKey: "activity")
    CATransaction.commit()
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

/// Only the clipping path and composited content layers animate. The window
/// changes bounds at the endpoints, never on every display refresh.
@MainActor final class IslandCanvas: NSView {
  private let maskShape = CAShapeLayer()
  private var face: IslandFace?
  private var leaving: IslandFace?
  private var generation = 0
  private(set) var isAnimating = false
  private(set) var pose: IslandPose?
  private(set) var viewport: CGRect = .zero
  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    // The camera housing and every animation frame share an unoutlined black edge.
    layer?.backgroundColor = NSColor.black.cgColor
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
  func showActivity() { face?.showActivity() }
  func cancel() {
    generation += 1
    isAnimating = false
    maskShape.removeAllAnimations()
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
          }
          CATransaction.commit()
          completion()
        }
      }
      maskShape.add(spring, forKey: "surface")
      leaving?.leave()
      face?.enter(from: previous?.phase)
    } else {
      maskShape.removeAllAnimations()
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
    var contentCount: Int { subviews.count }
    var flashing: Bool { face?.flashing == true }
    var glintOpacity: Float { face?.glintOpacity ?? 0 }
  #endif
}
