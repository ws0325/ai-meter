import AppKit
import SwiftUI

/// The thin ring of light around a tool's icon. Its color and rhythm say what the
/// tool is doing. The ring never turns and the icon itself never changes: only the
/// strength of the light does. Both pictures are painted once and Core Animation
/// fades them, so nothing here asks SwiftUI to redraw. A tool at rest has no layers.
struct IslandHalo: NSViewRepresentable {
  let state: MeterSummary.SessionState?
  /// The icon's container. The glow may reach 4 pt past it, or 2 pt in a pill.
  var size: CGFloat = IslandMetrics.lit
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  func makeNSView(context: Context) -> IslandHaloView { IslandHaloView() }
  func updateNSView(_ view: IslandHaloView, context: Context) {
    view.show(state, size: size, still: reduceMotion)
  }
  static func dismantleNSView(_ view: IslandHaloView, coordinator: ()) { view.clear() }
}

extension MeterSummary.SessionState {
  /// The color of the light in linear Display P3. No channel is near zero, so the
  /// middle of the line turns almost white by itself, as a lit filament does.
  fileprivate var lamp: SIMD3<Float>? {
    switch self {
    case .thinking: return [0.38, 0.29, 1.00]
    case .planning: return [0.13, 0.56, 0.80]
    case .executing: return [0.13, 0.37, 1.00]
    case .streaming: return [0.36, 0.60, 1.00]
    case .compacting: return [0.52, 0.22, 1.00]
    case .awaiting: return [1.00, 0.48, 0.09]
    case .completed: return [0.10, 0.72, 0.38]
    case .stopped: return [0.55, 0.56, 0.60]
    case .waiting: return nil
    }
  }
}

@MainActor private enum Lamp {
  struct Key: Hashable {
    let state: MeterSummary.SessionState
    let size, density: CGFloat
  }
  /// `line` is the filament, 1.1 pt wide. `air` is the light it sends out.
  struct Light {
    let line, air: CGImage
  }
  private static var lights: [Key: Light] = [:]
  nonisolated static func margin(_ size: CGFloat) -> CGFloat { size < 22 ? 2 : 4 }

  // All tools use the same pair of images for a given size and state. Paint
  // each size once on a worker; only the main actor ever touches the cache.
  private static var preparing = Set<Key>()
  static func prepare(size: CGFloat, density: CGFloat) {
    let states: [MeterSummary.SessionState] = [
      .thinking, .executing, .streaming, .planning, .compacting, .awaiting, .completed, .stopped,
    ]
    let keys = states.map { Key(state: $0, size: size, density: density) }
      .filter { lights[$0] == nil && preparing.insert($0).inserted }
    guard !keys.isEmpty else { return }
    Task.detached(priority: .utility) {
      for key in keys {
        guard let color = key.state.lamp else { continue }
        let image = paint(key, color)
        await MainActor.run {
          if lights[key] == nil { lights[key] = image }
          preparing.remove(key)
        }
      }
    }
  }

  static func light(_ key: Key) -> Light? {
    if let ready = lights[key] { return ready }
    guard let color = key.state.lamp, let light = paint(key, color) else { return nil }
    lights[key] = light
    return light
  }

  nonisolated private static func paint(_ key: Key, _ color: SIMD3<Float>) -> Light? {
    let scale = Float(key.density)
    let edge = Float(key.size / 2 + margin(key.size))
    let side = Int((edge * 2 * scale).rounded())
    let radius = Float(key.size / 2) - 1.25
    let paused = key.state == .stopped
    func smooth(_ a: Float, _ b: Float, _ x: Float) -> Float {
      let t = min(1, max(0, (x - a) / (b - a)))
      return t * t * (3 - 2 * t)
    }
    let soft = 0.55 / scale
    var line = [Float](repeating: 0, count: side * side)
    var air = line
    for row in 0..<side {
      for column in 0..<side {
        let x = (Float(column) + 0.5) / scale - edge, y = edge - (Float(row) + 0.5) / scale
        let far = (x * x + y * y).squareRoot()
        let off = abs(far - radius)
        // Two arcs, the shape of a pause sign, have soft ends.
        let part = paused ? smooth(0.62, 0.76, abs(x) / max(far, 0.01)) : 1
        line[row * side + column] =
          (1 - smooth(0.55 - soft, 0.55 + soft, off)) * (0.3 + 0.7 * exp(-off * off / 0.08)) * part
        // Light from a thin line gets weaker with the distance: fast at first,
        // then slowly. It is gone before the picture ends, so no edge can show.
        let room = 1 - smooth(edge * 0.8, edge, far)
        air[row * side + column] = paused ? 0 : (0.62 / (1 + off * off / 0.55) + 0.2 * exp(-off / 1.5)) * room
      }
    }
    guard let space = CGColorSpace(name: CGColorSpace.displayP3),
      let filament = picture(side, space, { color * (line[$0] * (paused ? 0.7 : 4.2)) }),
      let glow = picture(side, space, { color * (air[$0] * 0.42) })
    else { return nil }
    return Light(line: filament, air: glow)
  }

  nonisolated private static func picture(_ side: Int, _ space: CGColorSpace, _ light: (Int) -> SIMD3<Float>) -> CGImage? {
    func encode(_ x: Float) -> Float { x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1 / 2.4) - 0.055 }
    var bytes = [UInt8](repeating: 0, count: side * side * 4)
    var seed: UInt32 = 0x9E37_79B9
    func noise() -> Float {
      seed ^= seed << 13
      seed ^= seed >> 17
      seed ^= seed << 5
      return Float(seed & 0xFFFF) / 65535
    }
    for i in 0..<side * side {
      let value = light(i)
      guard value.max() > 0.0002 else { continue }
      // Half a step of noise hides the bands of a dark, slow gradient.
      let grain = (noise() + noise() - 1) * 0.6
      var top: UInt8 = 0
      for c in 0..<3 {
        bytes[i * 4 + c] = UInt8(min(255, max(0, encode(1 - exp(-value[c])) * 255 + grain + 0.5)))
        top = max(top, bytes[i * 4 + c])
      }
      bytes[i * 4 + 3] = top
    }
    guard let data = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
    return CGImage(
      width: side, height: side, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: side * 4, space: space,
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: data,
      decode: nil, shouldInterpolate: true, intent: .defaultIntent)
  }
}

@MainActor final class IslandHaloView: NSView {
  private struct Look: Equatable {
    let state: MeterSummary.SessionState?
    let size: CGFloat
    let still: Bool
  }
  /// Twice the pixels of a Retina screen. The line stays sharp on every display.
  static var density: CGFloat = 4
  static func prepare(size: CGFloat) {
    Lamp.prepare(size: size, density: density)
  }
  private var look: Look?
  private var lamp: CALayer?
  /// For the idle test: the number of animations that would never end by themselves.
  var endlessAnimations: Int {
    (lamp?.sublayers ?? []).flatMap { layer in
      (layer.animationKeys() ?? []).compactMap { layer.animation(forKey: $0) }
    }.filter { $0.repeatCount == .infinity }.count
  }

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    layer?.masksToBounds = false
    setAccessibilityElement(false)
  }
  @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
  override func hitTest(_ point: NSPoint) -> NSView? { nil }
  override func layout() {
    super.layout()
    lamp?.position = CGPoint(x: bounds.midX, y: bounds.midY)
  }

  func clear() {
    // A second state change can arrive before the previous fade has ended.
    for old in layer?.sublayers ?? [] {
      old.sublayers?.forEach { $0.removeAllAnimations() }
      old.removeAllAnimations()
      old.removeFromSuperlayer()
    }
    lamp = nil
    look = nil
  }

  func show(_ state: MeterSummary.SessionState?, size: CGFloat, still: Bool) {
    let next = Look(state: state, size: size, still: still)
    guard next != look else { return }
    if still || state == nil || state == .waiting { clear() }
    let first = look == nil
    look = next
    let old = lamp
    lamp = Self.build(next)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    func fade(_ layer: CALayer, _ from: Float, _ to: Float, _ seconds: CFTimeInterval) {
      let change = CABasicAnimation(keyPath: "opacity")
      change.fromValue = from
      change.toValue = to
      change.duration = seconds
      change.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
      layer.add(change, forKey: "fade")
    }
    if let old {
      // Freeze the outgoing light before fading it, even when writes arrive
      // in quick succession. Only the present state can keep breathing.
      for picture in old.sublayers ?? [] {
        picture.opacity = picture.presentation()?.opacity ?? picture.opacity
        picture.removeAllAnimations()
      }
      let value = old.presentation()?.opacity ?? 1
      old.opacity = 0
      CATransaction.setCompletionBlock { MainActor.assumeIsolated { old.removeFromSuperlayer() } }
      fade(old, value, 0, 0.45)
    }
    if let lamp {
      lamp.position = CGPoint(x: bounds.midX, y: bounds.midY)
      layer?.addSublayer(lamp)
      if !still && !first { fade(lamp, 0, 1, 0.35) }
    }
    CATransaction.commit()
  }

  private static func build(_ look: Look) -> CALayer? {
    guard let state = look.state,
      let light = Lamp.light(.init(state: state, size: look.size, density: density))
    else { return nil }
    let root = CALayer()
    let side = look.size + Lamp.margin(look.size) * 2
    root.bounds = CGRect(x: 0, y: 0, width: side, height: side)
    let layers = [light.air, light.line].map { picture in
      let layer = CALayer()
      layer.frame = root.bounds
      layer.contents = picture
      layer.contentsScale = density
      layer.minificationFilter = .trilinear
      root.addSublayer(layer)
      return layer
    }

    /// The strength over one cycle, 0 to 1. The line answers first and never goes
    /// dark. The air around it follows a moment later and fades completely.
    func play(_ curve: [Double], _ seconds: CFTimeInterval, once: Bool = false) {
      for (layer, floor, late) in [(layers[0], 0.0, 0.06), (layers[1], 0.34, 0.0)] {
        layer.opacity = Float(floor + (1 - floor) * (look.still && !once ? 0.8 : curve.last ?? 1))
        guard !look.still else { continue }
        let glow = CAKeyframeAnimation(keyPath: "opacity")
        let n = curve.count - 1
        glow.values = (0...48).map { i -> Double in
          var at = Double(i) / 48 - late
          if at < 0 { at = once ? 0 : at + 1 }
          let x = at * Double(n), k = min(n - 1, Int(x)), t = x - Double(k)
          return floor + (1 - floor) * (curve[k] + (curve[k + 1] - curve[k]) * t * t * (3 - 2 * t))
        }
        glow.duration = seconds
        glow.repeatCount = once ? 1 : .infinity
        glow.preferredFrameRateRange = CAFrameRateRange(minimum: 24, maximum: 60, preferred: 30)
        layer.add(glow, forKey: "glow")
      }
    }
    switch state {
    // A long, calm breath.
    case .thinking: play([0.45, 1, 0.80, 0.22, 0.12, 0.45], 3.4)
    // Slower and never dark.
    case .planning: play([0.55, 1, 0.80, 0.35, 0.55], 5)
    // Strokes: up at once, then an afterglow.
    case .executing: play([0.12, 1, 0.66, 0.42, 0.24, 0.12], 1.5)
    // Bright throughout, with small uneven changes, as writing has.
    case .streaming: play([0.80, 1, 0.70, 0.92, 0.62, 0.98, 0.76, 1, 0.66, 0.80], 3.6)
    // Fills slowly and lets go fast.
    case .compacting: play([0.10, 0.32, 0.62, 0.90, 1, 0.10], 2.6)
    // Two clear swells, then it stays lit until it is answered.
    case .awaiting: play([0.1, 1, 0.3, 1, 0.3, 1], 2.8, once: true)
    // One bright moment that settles into a low light.
    case .completed: play([0, 1, 0.9, 0.6, 0.45, 0.4], 1.6, once: true)
    // Grey and still.
    case .stopped: layers[0].removeFromSuperlayer()
    case .waiting: return nil
    }
    return root
  }
}
