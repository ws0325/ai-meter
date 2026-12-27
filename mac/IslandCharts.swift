import SwiftUI

// Values are expressed in the selected used/remaining convention before drawing.
struct IslandGauge: View, Animatable {
  let style: IslandChart
  var value: Double
  let color: Color
  let points: [IslandHistory.Point]
  let display: QuotaDisplay
  var line: CGFloat = 4
  @Environment(\.colorSchemeContrast) private var contrast
  var animatableData: Double {
    get { value }
    set { value = newValue }
  }
  var body: some View {
    Canvas { context, size in
      let ratio = min(1, max(0, value / 100))
      let track = Color.white.opacity(contrast == .increased ? 0.32 : 0.16)
      let width = size.width
      let height = size.height
      switch style {
      case .rail:
        let bounds = CGRect(x: 0, y: height / 2 - 4, width: width, height: 8)
        let path = Path(roundedRect: bounds, cornerRadius: 4)
        context.fill(path, with: .color(track))
        context.clip(to: Path(CGRect(x: 0, y: 0, width: width * ratio, height: height)))
        context.fill(path, with: .color(color))
      case .ring:
        let center = CGPoint(x: width / 2, y: height / 2)
        let stroke = StrokeStyle(lineWidth: line, lineCap: .round)
        let radius = (min(width, height) - line) / 2
        guard radius > 0 else { return }
        var background = Path()
        background.addArc(
          center: center, radius: radius, startAngle: .degrees(-90), endAngle: .degrees(270),
          clockwise: false)
        context.stroke(background, with: .color(track), style: stroke)
        if ratio > 0 {
          var progress = Path()
          progress.addArc(
            center: center, radius: radius, startAngle: .degrees(-90),
            endAngle: .degrees(360 * ratio - 90), clockwise: false)
          context.stroke(progress, with: .color(color), style: stroke)
        }
      case .grid, .steps:
        let grid = style == .grid
        // A usual gauge has a hundred cells, so each one is a single percent.
        // A wider one gets more of the same cells, never bigger ones.
        let rows = grid ? 4 : 1
        let cols = max(25, Int(width / 4))
        let dx = width / CGFloat(cols)
        let dy = grid ? min(dx, height / CGFloat(rows)) : height
        let offset = (height - CGFloat(rows) * dy) / 2
        for i in 0..<(cols * rows) {
          let x = CGFloat(i / rows) * dx
          let y = offset + CGFloat(rows - 1 - i % rows) * dy
          let rect = CGRect(x: x + 0.75, y: y + 0.75, width: dx - 1.5, height: dy - 1.5)
          let cell = Path(roundedRect: rect, cornerRadius: grid ? 1.1 : 1.8)
          context.fill(cell, with: .color(track))
          let fraction = min(1, max(0, ratio * Double(rows * cols) - Double(i)))
          if fraction > 0 { context.fill(cell, with: .color(color.opacity(fraction))) }
        }
      case .history:
        guard let first = points.first, let last = points.last else { return }
        if points.count == 1 {
          let label = Text(tr("已核实 1 次")).font(.islandMeta).foregroundColor(color)
          context.draw(label, at: CGPoint(x: width / 2, y: height / 2))
          return
        }
        let span = max(1, last.at - first.at)
        let samples = points.map { sample in
          CGPoint(
            x: 4 + (width - 8) * (sample.at - first.at) / span,
            y: 4 + (height - 8) * (1 - display.amount(sample.used) / 100))
        }
        guard let start = samples.first, let end = samples.last else { return }
        var line = Path()
        line.move(to: start)
        for point in samples.dropFirst() { line.addLine(to: point) }
        var fill = line
        fill.addLine(to: CGPoint(x: end.x, y: height))
        fill.addLine(to: CGPoint(x: start.x, y: height))
        fill.closeSubpath()
        let gradient = Gradient(colors: [color.opacity(0.38), color.opacity(0.03)])
        context.fill(
          fill,
          with: .linearGradient(gradient, startPoint: .zero, endPoint: CGPoint(x: 0, y: height)))
        context.stroke(
          line, with: .color(color),
          style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
        context.fill(
          Path(ellipseIn: CGRect(x: end.x - 3, y: end.y - 3, width: 6, height: 6)),
          with: .color(color))
      }
    }.accessibilityHidden(true)
  }
}
