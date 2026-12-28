import AppKit
import SwiftUI

private enum Ink {
  static let estimate = DashboardTheme.notice
  static let soft = Color.white.opacity(0.76)
  static let meta = Color.white.opacity(0.58)
  static let line = Color.white.opacity(0.16)
  static let mint = Color(red: 0.40, green: 0.90, blue: 0.71)
  static let warning = Color(red: 1, green: 0.79, blue: 0.35)
}

// Four sizes of plain SF Pro are enough for a panel this small. Weight and
// color carry the rest of the hierarchy, and digits never change width.
extension Font {
  static let islandNumber = Font.system(size: 15, weight: .semibold).monospacedDigit()
  static let islandTitle = Font.system(size: 13, weight: .semibold).monospacedDigit()
  static let islandLabel = Font.system(size: 12, weight: .medium).monospacedDigit()
  static let islandMeta = Font.system(size: 11, weight: .medium).monospacedDigit()
}

struct IslandSurface: Shape {
  let attached: Bool
  let expansion: CGFloat
  init(attached: Bool, expanded: Bool) {
    self.init(attached: attached, expansion: expanded ? 1 : 0)
  }
  init(attached: Bool, expansion: CGFloat) {
    self.attached = attached
    self.expansion = expansion
  }
  var shoulder: CGFloat { attached ? 6 + 6 * expansion : 0 }
  func radius(in r: CGRect) -> CGFloat { min(attached ? 12 + 12 * expansion : 24, r.height / 2) }
  func path(in r: CGRect) -> Path {
    guard attached else {
      return Path(roundedRect: r, cornerRadius: radius(in: r), style: .continuous)
    }
    // The upper lip meets the edge of the display; the lower curve softens on expansion.
    let radius = radius(in: r)
    var p = Path()
    p.move(to: CGPoint(x: r.minX, y: r.minY))
    p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
    p.addQuadCurve(
      to: CGPoint(x: r.maxX - shoulder, y: r.minY + shoulder),
      control: CGPoint(x: r.maxX - shoulder, y: r.minY))
    p.addLine(to: CGPoint(x: r.maxX - shoulder, y: r.maxY - radius))
    p.addQuadCurve(
      to: CGPoint(x: r.maxX - shoulder - radius, y: r.maxY),
      control: CGPoint(x: r.maxX - shoulder, y: r.maxY))
    p.addLine(to: CGPoint(x: r.minX + shoulder + radius, y: r.maxY))
    p.addQuadCurve(
      to: CGPoint(x: r.minX + shoulder, y: r.maxY - radius),
      control: CGPoint(x: r.minX + shoulder, y: r.maxY))
    p.addLine(to: CGPoint(x: r.minX + shoulder, y: r.minY + shoulder))
    p.addQuadCurve(
      to: CGPoint(x: r.minX, y: r.minY), control: CGPoint(x: r.minX + shoulder, y: r.minY))
    p.closeSubpath()
    return p
  }
}

extension IslandProvider {
  // Marks fill their artboards differently. A full tile looks larger than an
  // open shape, so each one is drawn at its own share of the same container.
  var keyline: CGFloat {
    switch self {
    case .kimi, .opencode: return 0.82
    case .codex: return 0.95
    case .claude, .qwen: return 0.92
    case .gemini, .zcode: return 0.98
    }
  }
}

/// The size is that of the container. It never depends on the session state.
struct IslandIcon: View {
  let provider: IslandProvider
  let size: CGFloat
  private static let blossom: NSImage? = {
    #if ISLAND_TESTS
      return NSImage(contentsOfFile: "src/assets/openai-blossom.svg")
    #else
      return Bundle.main.url(forResource: "openai-blossom", withExtension: "svg")
        .flatMap { NSImage(contentsOf: $0) }
    #endif
  }()
  var body: some View {
    let side = size * provider.keyline
    let tile = RoundedRectangle(cornerRadius: side * 0.24, style: .continuous)
    Group {
      if let image = provider == .codex ? Self.blossom : NSImage(named: provider.icon) {
        let mark = Image(nsImage: image).resizable().interpolation(.high)
        switch provider {
        case .codex:
          // The knot occupies half the official SVG artboard on each axis.
          mark.renderingMode(.original).frame(width: side * 2, height: side * 2)
        case .kimi, .opencode:
          // These marks are black. Draw them white on a dark glass tile.
          mark.renderingMode(.template).foregroundStyle(.white)
            .padding(side * 0.16).background(.white.opacity(0.14), in: tile)
        default: mark
        }
      } else {
        Text(String(provider.name.prefix(1))).font(.system(size: size * 0.7, weight: .bold))
          .foregroundStyle(provider.color)
      }
    }.frame(width: side, height: side).frame(width: size, height: size).accessibilityHidden(true)
  }
}

/// A tool inside its quota ring. Neither changes size when work starts, stops
/// or cools down, so a wing never jumps.
struct IslandMark: View {
  let provider: IslandProvider
  var value: Double?
  var color = Color.white
  var body: some View {
    ZStack {
      IslandGauge(
        style: .ring, value: value ?? 0, color: color, points: [], display: .used,
        line: IslandMetrics.ringLine)
      IslandIcon(provider: provider, size: IslandMetrics.mark)
    }.frame(width: IslandMetrics.ring, height: IslandMetrics.ring)
  }
}

extension MeterSummary.SessionState {
  var tint: Color {
    switch self {
    case .thinking: return Color(red: 0.80, green: 0.77, blue: 1)
    case .planning: return Color(red: 0.56, green: 0.86, blue: 0.96)
    case .executing: return Color(red: 0.52, green: 0.76, blue: 1)
    case .compacting: return Color(red: 0.74, green: 0.68, blue: 0.98)
    case .awaiting: return Ink.warning
    case .streaming: return Color(red: 0.69, green: 0.84, blue: 1)
    case .completed: return Ink.mint
    case .waiting, .stopped: return Ink.meta
    }
  }
}

extension MeterSummary.LiveSession {
  // A speed belongs to the text being written right now. One that is left over
  // from the last answer must never hide that the model is thinking again.
  var headline: String { state == .streaming ? rateText ?? statusText : statusText }
  var statusText: String {
    switch state {
    case .thinking: return tr("思考中")
    case .planning: return tr("规划中")
    case .executing: return tr("执行中")
    case .compacting: return tr("压缩中")
    case .awaiting: return tr("待确认")
    case .streaming: return tr("生成中")
    case .completed: return tr("已完成")
    case .waiting: return tr("待命中")
    case .stopped: return tr("已暂停")
    }
  }
  var rateText: String? {
    guard let rate = tokensPerSecond, rate.isFinite, rate > 0 else { return nil }
    let value = rate < 0.1 ? "<0.1" : String(format: rate < 10 ? "%.1f" : "%.0f", rate)
    return value + " tok/s"
  }
  var totalText: String {
    guard sessionTokens.isFinite, sessionTokens > 0 else { return "—" }
    return MeterSummary.compact(sessionTokens) + " tok"
  }
  func duration(_ now: Date) -> String {
    let seconds = elapsed(at: now)
    guard seconds.isFinite && seconds >= 0 && seconds < Double(Int.max) else { return "—" }
    let t = Int(seconds)
    return t >= 3600
      ? String(format: "%02d:%02d:%02d", t / 3600, t / 60 % 60, t % 60)
      : String(format: "%02d:%02d", t / 60, t % 60)
  }
}

/// Animate only the light on the compositor. No per-frame updates to the
/// SwiftUI session list, and no animation on reduced-motion displays.
private struct SessionCore: NSViewRepresentable {
  let state: MeterSummary.SessionState
  var dot = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  func makeNSView(context: Context) -> NSView {
    let view = NSView(frame: CGRect(x: 0, y: 0, width: 16, height: 16))
    if dot {
      // A path stays round in previews too, unlike a layer's corner radius.
      let circle = CAShapeLayer()
      circle.path = CGPath(ellipseIn: CGRect(x: 0, y: 0, width: 6, height: 6), transform: nil)
      circle.contentsScale = 2
      view.layer = circle
    } else {
      let light = CAGradientLayer()
      light.type = .radial
      light.startPoint = CGPoint(x: 0.5, y: 0.5)
      light.endPoint = CGPoint(x: 1, y: 1)
      view.layer = light
    }
    view.wantsLayer = true
    return view
  }
  func updateNSView(_ view: NSView, context: Context) {
    guard let core = view.layer else { return }
    (core as? CAShapeLayer)?.fillColor = NSColor(state.tint).cgColor
    if let light = core as? CAGradientLayer {
      let tint = NSColor(state.tint)
      light.colors = [
        NSColor.white.cgColor, tint.withAlphaComponent(0.84).cgColor,
        tint.withAlphaComponent(0).cgColor,
      ]
    }
    guard !reduceMotion, let duration = state.breath else {
      core.removeAnimation(forKey: "breath")
      return
    }
    guard core.animation(forKey: "breath")?.duration != duration else { return }
    let breath = CABasicAnimation(keyPath: "opacity")
    breath.fromValue = 0.46
    breath.toValue = 1
    breath.autoreverses = true
    breath.duration = duration
    breath.repeatCount = .infinity
    breath.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    core.add(breath, forKey: "breath")
  }
  static func dismantleNSView(_ view: NSView, coordinator: ()) {
    view.layer?.removeAnimation(forKey: "breath")
  }
}

/// The small light beside a status. Only working states breathe.
struct SessionDot: View {
  let state: MeterSummary.SessionState
  var body: some View {
    Group {
      switch state {
      case .awaiting: Circle().fill(Ink.warning).frame(width: 6, height: 6)
      case .thinking, .planning, .executing, .streaming, .compacting:
        SessionCore(state: state, dot: true).frame(width: 6, height: 6)
      case .completed: Image(systemName: "checkmark").fontWeight(.bold)
      case .waiting: Circle().fill(state.tint).frame(width: 4, height: 4)
      case .stopped: Image(systemName: "pause.fill").imageScale(.small)
      }
    }.font(.islandMeta).foregroundStyle(state.tint)
      .allowsHitTesting(false).accessibilityHidden(true)
  }
}

struct SessionLight: View {
  let state: MeterSummary.SessionState
  @Environment(\.pixelLength) private var pixel
  var body: some View {
    // Keep the same optical center and layout slot throughout a turn. Only
    // working states ever mount an animated SessionCore.
    Group {
      if state == .awaiting {
        Circle().fill(Ink.warning).frame(width: 8, height: 8)
      } else if state == .waiting {
        Circle().fill(.white.opacity(0.44)).frame(width: 8, height: 8)
      } else {
        orb
      }
    }
    .frame(width: 24, height: 24).allowsHitTesting(false).accessibilityHidden(true)
  }
  private var orb: some View {
    ZStack {
      switch state {
      case .thinking, .planning, .executing, .streaming, .compacting:
        Circle().fill(
          RadialGradient(
            colors: [
              Color(red: 0.32, green: 0.40, blue: 0.88),
              Color(red: 0.17, green: 0.15, blue: 0.45),
              Color(red: 0.06, green: 0.07, blue: 0.22),
            ],
            center: UnitPoint(x: 0.5, y: 0.58), startRadius: 1, endRadius: 14))
        SessionCore(state: state).frame(width: 16, height: 16)
      case .completed:
        Circle().fill(Color(red: 15 / 255, green: 61 / 255, blue: 46 / 255).opacity(0.88))
        Image(systemName: "checkmark").foregroundStyle(Ink.mint)
      case .stopped:
        Circle().fill(Color(white: 0.17).opacity(0.92))
        Image(systemName: "pause.fill").imageScale(.small).foregroundStyle(Ink.soft)
      case .waiting, .awaiting:
        EmptyView()
      }
      Circle().fill(
        LinearGradient(
          colors: [.white.opacity(0.19), .clear, .white.opacity(0.04)],
          startPoint: .topLeading, endPoint: .bottomTrailing))
      Circle().strokeBorder(
        LinearGradient(
          colors: [.white.opacity(0.36), .white.opacity(0.08)],
          startPoint: .top, endPoint: .bottom), lineWidth: pixel)
    }.font(.islandLabel.weight(.bold))
  }
}

private struct IslandWing: View {
  let provider: IslandProvider
  let session: MeterSummary.LiveSession?
  let data: MeterSummary?
  let now: Date
  let peek: Bool
  let isLeft: Bool
  let solo: Bool
  let relative: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    let limit = provider.limits(data, at: now).first
    let display = data?.quotaDisplay ?? .used
    let tint = limit.map { DashboardTheme.health(usedPercent: $0.percent) } ?? provider.color
    let quiet = session?.state == .waiting || session?.state == .stopped
    HStack(spacing: peek ? 8 : 4) {
      if isLeft { info(limit, display, tint) }
      IslandMark(
        provider: provider, value: limit.map { display.amount($0.percent) },
        color: quiet ? Ink.meta : tint)
      if !isLeft { info(limit, display, tint) }
    }.lineLimit(1)
  }
  private func info(_ row: MeterSummary.Limit?, _ display: QuotaDisplay, _ tint: Color) -> some View
  {
    let group = provider.group(data?.periods.first)
    let today = group.map { MeterSummary.compact($0.tokens) + " tok" } ?? "—"
    let percent = row.map { String(format: "%g%%", display.amount($0.percent)) }
    return VStack(alignment: isLeft ? .trailing : .leading, spacing: 0) {
      if let session {
        let light = SessionDot(state: session.state).frame(width: 12, height: 12)
        HStack(spacing: 4) {
          if !isLeft { light }
          Text(session.headline)
            .foregroundStyle(session.state.running ? Color.white : session.state.tint)
          if isLeft { light }
        }
        .contentTransition(.opacity)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: session.state)
      } else {
        Text(peek ? row.map { display.label($0.percent) } ?? provider.name : percent ?? today)
          .foregroundStyle(tint)
      }
      if peek {
        Group {
          if let row, let data {
            let time = relative ? row.shortReset(now) : data.clock(row.reset, date: true)
            let reset = relative ? tr("{0}后重置", time) : tr("{0} 重置", time)
            let prefix = session != nil ? (percent ?? "") : row.islandTitle
            ViewThatFits(in: .horizontal) {
              Text(verbatim: prefix + " · " + reset).fixedSize()
              HStack(spacing: 4) {
                Text(verbatim: prefix)
                Image(systemName: "arrow.clockwise")
                Text(verbatim: time)
              }.fixedSize()
              Label(time, systemImage: "arrow.clockwise")
            }.accessibilityLabel(prefix + " · " + reset)
          } else if solo {
            Text(session?.model.isEmpty == false ? session?.model ?? "" : provider.displayName)
              .truncationMode(.middle)
          } else {
            Text(tr("今日") + " " + today)
          }
        }.font(.islandMeta).foregroundStyle(Ink.meta)
      }
    }.font(peek ? .islandTitle : .islandLabel).minimumScaleFactor(0.75)
  }
}

private struct IslandChipStyle: ButtonStyle {
  var selected = false
  var iconOnly = false
  @Environment(\.dashboardAccent) private var accent
  @Environment(\.pixelLength) private var pixel
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.islandLabel)
      .lineLimit(1)
      .foregroundStyle(selected ? Color.white : Ink.soft)
      .padding(.horizontal, iconOnly ? 0 : 10)
      .frame(minWidth: 28).frame(height: IslandMetrics.chip)
      .background(selected ? accent.fill : Color.clear, in: Capsule())
      .background(.white.opacity(configuration.isPressed ? 0.18 : 0), in: Capsule())
      .overlay {
        if selected { Capsule().strokeBorder(accent.rim, lineWidth: pixel) }
      }.contentShape(Rectangle())
      .scaleEffect(configuration.isPressed && !reduceMotion ? 0.955 : 1)
      .animation(reduceMotion ? nil : .smooth(duration: 0.16), value: configuration.isPressed)
  }
}

/// The smoked well shared by cards and capsule bars: darker than the glass
/// around it, with an edge that catches a little light at the top.
private struct IslandWell<S: InsettableShape>: ViewModifier {
  let shape: S
  var focused = false
  @Environment(\.pixelLength) private var pixel
  func body(content: Content) -> some View {
    content.background(.black.opacity(0.52), in: shape).overlay {
      if focused {
        shape.strokeBorder(
          Color(red: 0.68, green: 0.78, blue: 1).opacity(0.55), lineWidth: pixel
        )
        .shadow(color: Color(red: 0.48, green: 0.62, blue: 1).opacity(0.28), radius: 8)
      } else {
        shape.strokeBorder(
          LinearGradient(
            colors: [.white.opacity(0.14), .white.opacity(0.04)],
            startPoint: .top, endPoint: .bottom), lineWidth: pixel)
      }
    }
  }
}

extension View {
  fileprivate func islandCard(focused: Bool = false) -> some View {
    modifier(
      IslandWell(shape: RoundedRectangle(cornerRadius: 12, style: .continuous), focused: focused))
  }
  // A capsule of 24 pt buttons. Text at either end gets the same 10 pt inset.
  fileprivate func islandBar(leading: CGFloat = 2, trailing: CGFloat = 2) -> some View {
    padding(.leading, leading).padding(.trailing, trailing).frame(height: IslandMetrics.bar)
      .modifier(IslandWell(shape: Capsule()))
  }
}

/// A quiet link from the gauges to the session that is running right now.
private struct LiveChip: View {
  let session: MeterSummary.LiveSession
  let open: () -> Void
  var body: some View {
    Button(action: open) {
      HStack(spacing: 4) {
        SessionDot(state: session.state)
        Text(session.headline)
      }.font(.islandMeta).foregroundStyle(session.state.tint).fixedSize()
        .padding(.horizontal, 8).frame(height: 20)
        .background(.white.opacity(0.10), in: Capsule()).contentShape(Capsule())
    }.buttonStyle(.plain).help(tr("实时会话"))
      .accessibilityLabel(session.provider + " " + session.headline)
  }
}

private struct QuotaCell: View {
  let summary: MeterSummary
  let row: MeterSummary.Limit
  let model: IslandModel
  let now: Date
  /// Two lines beside the tool's name, instead of three lines below it.
  var inline = false
  @Environment(\.accessibilityReduceMotion) var reduceMotion

  private var display: QuotaDisplay { summary.quotaDisplay }
  private var color: Color { DashboardTheme.health(usedPercent: row.percent) }
  private var time: String {
    model.relative
      ? tr("{0}后重置", row.shortReset(now)) : tr("{0} 重置", summary.clock(row.reset, date: true))
  }
  private var title: some View {
    HStack(spacing: 4) {
      Text(row.islandTitle).foregroundStyle(Ink.soft)
      if row.percent >= 85 {
        Image(systemName: "exclamationmark.triangle.fill").font(.islandMeta).foregroundStyle(color)
      }
    }.font(.islandLabel).lineLimit(1).minimumScaleFactor(0.82)
  }
  private var number: some View {
    Text(String(format: "%g%%", display.amount(row.percent))).font(.islandNumber)
      .foregroundStyle(color).contentTransition(.numericText())
      .lineLimit(1).minimumScaleFactor(0.75)
  }
  private var reset: some View {
    Text(verbatim: time).font(.islandMeta).foregroundStyle(Ink.meta)
      .lineLimit(1).minimumScaleFactor(0.82)
  }
  private var gauge: some View {
    let sample = display.amount(row.percent)
    return IslandGauge(
      style: model.chart, value: sample, color: color, points: model.history.points(for: row),
      display: display
    )
    .id(model.chart)
    .transition(reduceMotion ? .identity : .opacity.combined(with: .scale(scale: 0.965)))
    .animation(reduceMotion ? nil : .smooth(duration: 0.36), value: sample)
  }

  var body: some View {
    Group {
      if !inline {
        VStack(alignment: .leading, spacing: 4) {
          HStack(alignment: .firstTextBaseline, spacing: 4) {
            title
            Spacer(minLength: 0)
            number
          }
          gauge.frame(height: IslandMetrics.gauge)
          reset
        }
      } else if model.chart == .ring {
        // A ring needs height rather than width, so it spans both lines.
        HStack(spacing: 12) {
          gauge.frame(width: 36, height: 36)
          VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
              title
              Spacer(minLength: 0)
              number
            }.frame(height: 20)
            reset.frame(height: 16)
          }
        }
      } else {
        // The figure lines up with the tool's name, the small print below it.
        VStack(spacing: 4) {
          HStack(spacing: 8) {
            gauge
            number.frame(width: 60, alignment: .trailing)
          }.frame(height: 20)
          HStack(spacing: 4) {
            title.layoutPriority(1)
            Spacer(minLength: 0)
            reset
          }.frame(height: 16)
        }
      }
    }
    .contentShape(Rectangle())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      row.platform + " " + row.islandTitle + " " + display.label(row.percent) + "，" + time
    )
    .help(
      row.label + " · " + display.label(row.percent) + " · " + summary.clock(row.reset, date: true)
        + tr(" 重置"))
  }
}

// Keep a stable two-line baseline even when the list scrolls.
private struct UsageGrid: View {
  let summary: MeterSummary
  let ranking: IslandUsageRanking
  @Binding var showOlder: Bool
  let reveal: (IslandProvider) -> Void
  private let nameWidth: CGFloat = 156
  @Environment(\.pixelLength) private var pixel
  private typealias Local<Value> = SwiftUI.State<Value>
  @Local private var hovered: IslandProvider?
  private var periods: [MeterSummary.Period] { Array(summary.periods.prefix(3)) }

  @ViewBuilder private func cell(_ provider: IslandProvider, _ period: MeterSummary.Period)
    -> some View
  {
    if let entry = provider.group(period), entry.rows > 0 {
      let tokens = MeterSummary.compact(entry.tokens)
      let missing = entry.rows - entry.priced
      let price = missing > 0 && entry.amount == nil ? tr("未计价") : summary.compactMoney(entry.amount)
      VStack(alignment: .trailing, spacing: 1) {
        Text(verbatim: tokens).font(.islandNumber).foregroundStyle(.white)
        Text(verbatim: price).font(.islandMeta).foregroundStyle(Ink.meta)
      }.accessibilityElement(children: .ignore)
        .accessibilityLabel(tr(period.name) + " " + tokens + " Token · " + tr("API 等效") + " " + price)
        .help(missing > 0 ? tr("{0} 条缺价", missing) : tr("{0} 条记录", entry.rows))
    } else {
      Text("—").font(.islandMeta).foregroundStyle(Ink.meta)
    }
  }

  private var header: some View {
    HStack(spacing: 8) {
      Text("Token · " + tr("API 等效")).frame(width: nameWidth, alignment: .leading)
      ForEach(periods, id: \.name) { period in
        Text(tr(period.name)).frame(maxWidth: .infinity, alignment: .trailing)
          .islandColumnProbe(period.name, header: true)
      }
    }.font(.islandMeta).foregroundStyle(Ink.meta).frame(height: 24)
  }

  private func row(_ provider: IslandProvider) -> some View {
    Button {
      reveal(provider)
    } label: {
      HStack(spacing: 8) {
        HStack(spacing: 8) {
          IslandIcon(provider: provider, size: IslandMetrics.icon)
            .background(.white.opacity(provider == .qwen ? 0.18 : 0),
              in: RoundedRectangle(cornerRadius: 5, style: .continuous))
          VStack(alignment: .leading, spacing: 1) {
            Text(verbatim: provider.rawValue).font(.islandTitle).tracking(-0.15)
            if let model = provider.usageModel(summary) {
              Text(tr("主要用 {0}", model)).font(.islandMeta).foregroundStyle(Ink.meta)
            }
          }
        }.frame(width: nameWidth, alignment: .leading)
        ForEach(periods, id: \.name) { period in
          cell(provider, period).frame(maxWidth: .infinity, alignment: .trailing)
            .islandColumnProbe(period.name, header: false)
        }
      }.frame(height: 42).contentShape(Rectangle())
        .background(.white.opacity(hovered == provider ? 0.06 : 0))
        .overlay(alignment: .top) { Rectangle().fill(Ink.line).frame(height: pixel) }
    }.buttonStyle(.plain).onHover { inside in
      if inside { hovered = provider } else if hovered == provider { hovered = nil }
    }
  }

  private var rows: some View {
    VStack(spacing: 0) {
      ForEach(ranking.recent, id: \.self, content: row)
      if let caption = ranking.olderCaption {
        Button { showOlder.toggle() } label: {
          HStack(spacing: 8) {
            Text(verbatim: caption)
            Image(systemName: showOlder ? "chevron.up" : "chevron.down")
              .imageScale(.small).accessibilityHidden(true)
          }.font(.islandLabel).foregroundStyle(Ink.soft)
            .frame(maxWidth: .infinity).frame(height: 42).contentShape(Rectangle())
            .overlay(alignment: .top) { Rectangle().fill(Ink.line).frame(height: pixel) }
        }.buttonStyle(.plain).accessibilityHint(tr(showOlder ? "收起" : "展开"))
          .id("older-tools")
        if showOlder { ForEach(ranking.older, id: \.self, content: row) }
      }
    }
  }

  var body: some View {
    if ranking.recent.isEmpty && ranking.older.isEmpty {
      Text(tr("这段时间没有用量记录")).foregroundStyle(Ink.meta)
        .frame(maxWidth: .infinity)
    } else {
      VStack(spacing: 0) {
        header
        ViewThatFits(in: .vertical) {
          rows.fixedSize(horizontal: false, vertical: true)
          ScrollViewReader { proxy in
            IslandScroll(.usage) { rows.padding(.bottom, 12) }
              // The first expansion can create this scroll view after the
              // binding changed. Reveal the disclosure on that first mount too.
              .onChange(of: showOlder, initial: true) { _, expanded in
                if expanded { proxy.scrollTo("older-tools", anchor: .top) }
              }
          }
        }
      }.lineLimit(1).minimumScaleFactor(0.82)
        .frame(maxHeight: .infinity, alignment: .top)
    }
  }
}

private struct IslandChevron: View {
  var body: some View {
    Image(systemName: "chevron.right").font(.islandMeta).imageScale(.small)
      .foregroundStyle(Ink.meta).accessibilityHidden(true)
  }
}

/// What to do when there is no verified reading to draw.
private struct QuotaNotice: View {
  let provider: IslandProvider
  let linked: Bool
  @ObservedObject var model: IslandModel
  var inline = false
  let reveal: () -> Void
  var body: some View {
    let stack =
      inline
      ? AnyLayout(HStackLayout(spacing: 12))
      : AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
    stack {
      let message =
        !provider.supportsQuota
        ? tr("未提供账号额度") : linked ? tr("额度待核实") : tr("尚未连接账号")
      Text(message).font(.islandLabel).foregroundStyle(Ink.soft)
      if inline { Spacer(minLength: 0) }
      if provider.supportsQuota {
        Button(action: reveal) {
          Label(
            linked ? tr("检查连接") : tr("连接 ") + provider.name, systemImage: "arrow.up.right"
          )
          .font(.islandLabel).foregroundStyle(provider.color)
          .padding(.horizontal, 10).frame(height: IslandMetrics.chip)
          .background(provider.color.opacity(0.14), in: Capsule())
        }.buttonStyle(.plain)
      } else {
        Button(tr("用量与费用")) { model.page = .usage }
          .buttonStyle(IslandChipStyle(selected: true))
      }
    }.lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// The plan beside a tool's name. It is smaller and quieter than the name, so
/// that the percentages stay the first thing to read.
private struct PlanLabel: View {
  let plan: String?
  var body: some View {
    if let plan {
      Text(verbatim: plan).font(.islandMeta).foregroundStyle(Ink.meta).lineLimit(1).fixedSize()
        .accessibilityLabel(tr("{0} 套餐", plan))
    }
  }
}

/// One account per row, for two or more. A window keeps its column, so limits
/// compare straight down the list.
private struct QuotaRow: View {
  let provider: IslandProvider
  let summary: MeterSummary
  @ObservedObject var model: IslandModel
  let now: Date
  let reveal: () -> Void

  private func name(_ plan: String?) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      Text(provider.name).font(.islandTitle).tracking(-0.15).lineLimit(1).fixedSize()
      PlanLabel(plan: plan)
    }
  }
  private var action: String {
    provider.supportsQuota ? tr("管理 {0} 账号", provider.name) : tr("打开 Argus AI Usage 主窗口")
  }

  var body: some View {
    let limits = provider.limits(summary, at: now)
    let account = provider.account(summary)
    let live = model.session(for: provider).flatMap { $0.state.priority == 2 ? $0 : nil }
    // A long plan name makes room for the chip while the tool is working.
    let plan = provider.plan(summary, at: now).flatMap { live != nil && $0.count > 8 ? nil : $0 }
    HStack(spacing: 16) {
      // The live chip opens another tab. Keep it beside the row's own button.
      ZStack(alignment: .topLeading) {
        Button(action: reveal) {
          HStack(spacing: 8) {
            IslandIcon(provider: provider, size: IslandMetrics.icon)
            VStack(alignment: .leading, spacing: 4) {
              name(plan).frame(height: 20)
              if let checked = account?.checked, !limits.isEmpty {
                Text(tr("{0} 核实", String(summary.clock(checked).prefix(5))))
                  .font(.islandMeta).foregroundStyle(Ink.meta).lineLimit(1).frame(height: 16)
              }
            }
          }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }.buttonStyle(.plain).help(action)
        if let live {
          HStack(spacing: 8) {
            name(plan).hidden()
            LiveChip(session: live) { model.page = .live }
          }.frame(height: limits.isEmpty ? 40 : 20).padding(.leading, IslandMetrics.icon + 8)
        }
      }.frame(width: 176, height: 40, alignment: .leading)
      if limits.isEmpty {
        QuotaNotice(
          provider: provider, linked: account?.linked == true, model: model, inline: true,
          reveal: reveal)
      } else {
        ForEach(limits, id: \.islandKey) { row in
          QuotaCell(summary: summary, row: row, model: model, now: now, inline: true)
            .frame(maxWidth: .infinity)
        }
      }
      Button(action: reveal) {
        IslandChevron().frame(width: 8, height: 40).contentShape(Rectangle().inset(by: -8))
      }.buttonStyle(.plain).help(action).accessibilityHidden(true)
    }.padding(.horizontal, 12).frame(height: IslandMetrics.card).islandCard()
  }
}

/// A single account has the whole panel to itself.
private struct IslandColumn: View {
  let provider: IslandProvider
  let summary: MeterSummary
  @ObservedObject var model: IslandModel
  let now: Date
  let reveal: () -> Void
  var body: some View {
    let limits = provider.limits(summary, at: now)
    let account = provider.account(summary)
    let live = model.session(for: provider).flatMap { $0.state.priority == 2 ? $0 : nil }
    let action =
      provider.supportsQuota ? tr("管理 {0} 账号", provider.name) : tr("打开 Argus AI Usage 主窗口")
    VStack(alignment: .leading, spacing: 12) {
      // The live chip opens another tab, so it splits the row's own button in
      // two instead of sitting inside it.
      HStack(spacing: 8) {
        Button(action: reveal) {
          HStack(spacing: 8) {
            IslandIcon(provider: provider, size: IslandMetrics.icon)
            HStack(alignment: .firstTextBaseline, spacing: 6) {
              ViewThatFits(in: .horizontal) {
                Text(provider.displayName).fixedSize()
                Text(provider.name)
              }.font(.islandTitle).tracking(-0.15)
              PlanLabel(plan: provider.plan(summary, at: now))
            }
          }.contentShape(Rectangle())
        }.help(action).layoutPriority(1)
        if let live { LiveChip(session: live) { model.page = .live } }
        Button(action: reveal) {
          HStack(spacing: 4) {
            Spacer(minLength: 0)
            if let checked = account?.checked, !limits.isEmpty {
              Text(verbatim: String(summary.clock(checked).prefix(5))).fixedSize()
                .font(.islandMeta).foregroundStyle(Ink.meta)
                .help(tr("{0} 核实", summary.clock(checked, date: true)))
            }
            IslandChevron()
          }.frame(height: 20).contentShape(Rectangle())
        }.help(action).accessibilityHidden(true)
      }.buttonStyle(.plain).lineLimit(1).frame(height: 20)
      Group {
        if limits.isEmpty {
          QuotaNotice(
            provider: provider, linked: account?.linked == true, model: model, reveal: reveal)
        } else {
          HStack(spacing: 16) {
            ForEach(limits, id: \.islandKey) { row in
              QuotaCell(summary: summary, row: row, model: model, now: now)
                .frame(maxWidth: .infinity)
            }
          }
        }
      }.frame(height: 64)
    }
    .frame(maxWidth: .infinity)
  }
}

private struct SessionCard: View {
  let session: MeterSummary.LiveSession
  let summary: MeterSummary
  let now: Date
  let focused: Bool
  let fixedTime: Bool
  @Environment(\.pixelLength) private var pixel
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private var platform: String { session.tool?.name ?? session.provider }
  private var quiet: Bool { session.state == .waiting || session.state == .stopped }
  private var separator: some View {
    Rectangle().fill(Color.white.opacity(0.24)).frame(width: pixel, height: 12)
      .accessibilityHidden(true)
  }
  private var quota: some View {
    let used = session.tool?.limits(summary, at: now).first?.percent
    let value = used.map { summary.quotaDisplay.amount($0) }
    let tint = used.map { DashboardTheme.health(usedPercent: $0) } ?? Ink.soft
    return HStack(spacing: 4) {
      IslandGauge(
        style: .ring, value: value ?? 0, color: tint, points: [], display: .used, line: 2
      ).frame(width: 12, height: 12)
      Text(verbatim: value.map { String(format: "%g%%", $0) } ?? "—").foregroundStyle(tint)
    }.accessibilityElement(children: .combine)
      .accessibilityLabel(
        summary.quotaDisplay.title + " " + (value.map { String(format: "%g%%", $0) } ?? "—"))
  }
  private var elapsed: some View {
    Group {
      if session.state.running && !fixedTime {
        TimelineView(.periodic(from: .now, by: 1)) { context in
          Text(verbatim: session.duration(context.date))
        }
      } else {
        Text(verbatim: session.duration(now))
      }
    }.fixedSize()
  }
  var body: some View {
    let model = session.model.trimmingCharacters(in: .whitespacesAndNewlines)
    let title = model.isEmpty ? (session.tool?.displayName ?? platform) : model
    HStack(spacing: 12) {
      SessionLight(state: session.state)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: session.state)
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 8) {
          Text(verbatim: title).font(.islandTitle).tracking(-0.15)
            .foregroundStyle(quiet ? Ink.soft : .white)
            .minimumScaleFactor(0.86).truncationMode(.middle).help(title)
          Spacer(minLength: 4)
          Group {
            if title != platform {
              Text(verbatim: platform).fixedSize()
              separator
            }
            elapsed
          }.font(.islandMeta).foregroundStyle(Ink.meta)
          if let tool = session.tool {
            IslandIcon(provider: tool, size: IslandMetrics.icon)
          } else {
            Image(systemName: "terminal").frame(width: IslandMetrics.icon)
          }
        }.frame(height: 20)
        HStack(spacing: 8) {
          Text(session.statusText).foregroundStyle(session.state.tint)
            .contentTransition(.opacity)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: session.state)
          if session.state.showsRate {
            Text("·").accessibilityHidden(true)
            HStack(spacing: 4) {
              Image(systemName: "speedometer").accessibilityHidden(true)
              Text(verbatim: session.rateText ?? "—")
            }
          }
          Spacer(minLength: 4)
          quota
          separator
          Text(verbatim: session.totalText).foregroundStyle(quiet ? Ink.soft : .white)
        }.minimumScaleFactor(0.82).frame(height: 16)
      }
      // The dismiss button takes the place of this chevron, so the timer,
      // icon and token count do not slide sideways when a session cools down.
      IslandChevron().frame(width: 16).opacity(session.state == .waiting ? 0 : 1)
    }.lineLimit(1).font(.islandLabel).foregroundStyle(quiet ? Ink.meta : Ink.soft)
      .padding(.horizontal, 12).padding(.vertical, 8).frame(height: IslandMetrics.card)
      .islandCard(focused: focused).accessibilityElement(children: .combine)
  }
}

private struct SessionList: View {
  let sessions: [MeterSummary.LiveSession]
  /// How many cards the panel has room for.
  let visible: Int
  let summary: MeterSummary
  let now: Date
  let fixedTime: Bool
  let open: (IslandProvider) -> Void
  let dismiss: (MeterSummary.LiveSession) -> Void

  private struct Row: Identifiable {
    let index: Int
    let session: MeterSummary.LiveSession
    var id: String { session.sessionKey ?? "legacy-\(index)" }
  }
  private var rows: [Row] {
    sessions.enumerated().map { Row(index: $0.offset, session: $0.element) }
  }

  private var cards: some View {
    LazyVStack(spacing: IslandMetrics.group) {
      ForEach(rows) { row in
        let item = row.session
        ZStack(alignment: .trailing) {
          Button {
            if let tool = item.tool { open(tool) }
          } label: {
            SessionCard(
              session: item, summary: summary, now: now,
              focused: row.index == 0 && item.state.running, fixedTime: fixedTime
            )
            .contentShape(RoundedRectangle(cornerRadius: 12))
          }.buttonStyle(.plain)
            .help(tr("查看额度详情")).accessibilityHint(tr("查看额度详情"))
          if item.state == .waiting {
            // A sibling button avoids invoking the card's quota navigation.
            Button {
              dismiss(item)
            } label: {
              Image(systemName: "xmark").font(.islandMeta).foregroundStyle(Ink.meta)
                .frame(width: 40, height: IslandMetrics.card).contentShape(Rectangle())
            }.buttonStyle(.plain)
              .accessibilityLabel(
                tr("从灵动岛移除 {0} 会话", item.model.isEmpty ? item.provider : item.model)
              )
              .help(tr("从灵动岛移除会话"))
          }
        }
      }
    }
  }
  var body: some View {
    if sessions.isEmpty {
      Text(tr("当前没有活跃会话")).font(.islandLabel).foregroundStyle(Ink.meta)
        .frame(maxWidth: .infinity, maxHeight: .infinity).islandCard()
    } else if sessions.count <= visible {
      // Start at the top. A second session must not move the first one.
      cards.frame(maxHeight: .infinity, alignment: .top)
    } else {
      // Fade inside the gaps around the list, never across a resting card.
      IslandScroll(.live) {
        cards.padding(.vertical, IslandMetrics.group)
      }.padding(.vertical, -IslandMetrics.group)
    }
  }
}

// Keep formatting out of the nested ForEach / Button builders. Xcode 26
// otherwise exhausts its type-checking budget on the live page.
struct IslandQuotaChip: Identifiable {
  let id: IslandProvider
  let usedPercent: Double
  let label: String
  let compactLabel: String
  let help: String
  var accessibilityLabel: String { "\(id.displayName) \(label)" }

  init?(_ provider: IslandProvider, summary: MeterSummary, at now: Date) {
    guard let limit = provider.limits(summary, at: now).first else { return nil }
    id = provider
    usedPercent = limit.percent
    label = summary.quotaDisplay.label(limit.percent)
    compactLabel = String(format: "%g%%", summary.quotaDisplay.amount(limit.percent))
    let reset = tr("{0} 重置", summary.clock(limit.reset, date: true))
    help = "\(provider.displayName) · \(limit.islandTitle) · \(reset)"
  }
}

private struct IslandControls: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  let summary: MeterSummary
  let now: Date
  var body: some View {
    HStack(spacing: 4) {
      HStack(spacing: 4) {
        ForEach(model.pages, id: \.self) { page in
          Button {
            model.page = page
          } label: {
            HStack(spacing: 6) {
              Text(tr(page.rawValue))
              if page == .live { activity }
            }
          }
          .buttonStyle(IslandChipStyle(selected: model.page == page))
          .accessibilityLabel(tr(page.rawValue))
          .accessibilityValue(page == .live ? model.sessionSummary ?? "" : "")
          .accessibilityAddTraits(model.page == page ? .isSelected : [])
        }
      }.islandBar()
      Spacer(minLength: 8)
      switch model.page {
      case .quota: quotaControls
      case .usage: today
      case .live: quotaChips
      }
    }.frame(height: IslandMetrics.bar)
  }
  // Work in progress breathes. Sessions on standby are only counted.
  @ViewBuilder private var activity: some View {
    if model.sessions.contains(where: { $0.state == .awaiting }) {
      SessionDot(state: .awaiting)
    } else if let running = model.running {
      SessionDot(state: running.state)
    } else if !model.sessions.isEmpty {
      Text(verbatim: String(model.sessions.count)).font(.islandMeta).foregroundStyle(Ink.meta)
    }
  }
  private var quotaControls: some View {
    HStack(spacing: 4) {
      ForEach(QuotaDisplay.allCases, id: \.self) { display in
        Button(display.title) { data.setQuotaDisplay(display) }
          .buttonStyle(IslandChipStyle(selected: summary.quotaDisplay == display))
          .disabled(data.savingDisplay)
          .accessibilityAddTraits(summary.quotaDisplay == display ? .isSelected : [])
      }
      Button {
        model.relative.toggle()
      } label: {
        Image(systemName: model.relative ? "timer" : "clock")
      }.buttonStyle(IslandChipStyle(iconOnly: true))
        .accessibilityLabel(model.relative ? tr("显示重置时刻") : tr("显示重置倒计时"))
        .help(model.relative ? tr("显示重置时刻") : tr("显示重置倒计时"))
    }.islandBar()
  }
  @ViewBuilder private var today: some View {
    if let day = summary.periods.first {
      HStack(spacing: 4) {
        Text(tr("今日全部平台  ") + MeterSummary.compact(day.tokens) + " Token")
        Text("·").accessibilityHidden(true)
        Text(verbatim: summary.money(day.amount)).foregroundStyle(Ink.estimate)
      }.font(.islandLabel).foregroundStyle(Ink.soft).lineLimit(1).minimumScaleFactor(0.74)
    }
  }
  @ViewBuilder private var quotaChips: some View {
    let rows = model.quotaProviders.compactMap {
      IslandQuotaChip($0, summary: summary, at: now)
    }
    if !rows.isEmpty {
      ViewThatFits(in: .horizontal) {
        quotaChips(rows, compact: false)
        quotaChips(rows, compact: true)
      }
    }
  }
  private func quotaChips(_ rows: [IslandQuotaChip], compact: Bool) -> some View {
    HStack(spacing: 4) {
      ForEach(rows) { chip in
        quotaButton(chip, compact: compact)
      }
    }.islandBar()
  }
  private func quotaButton(_ chip: IslandQuotaChip, compact: Bool) -> some View {
    Button {
      model.page = .quota
    } label: {
      HStack(spacing: 4) {
        IslandIcon(provider: chip.id, size: IslandMetrics.smallIcon)
        Text(compact ? chip.compactLabel : chip.label).fixedSize()
          .foregroundStyle(DashboardTheme.health(usedPercent: chip.usedPercent))
      }
    }
    .buttonStyle(IslandChipStyle())
    .accessibilityLabel(chip.accessibilityLabel)
    .help(chip.help)
  }
}

extension IslandModel {
  var sessionSummary: String? {
    guard !sessions.isEmpty else { return nil }
    let inactive = sessions.filter { !$0.state.running }
    let running = sessions.count - inactive.count
    let awaiting = inactive.filter { $0.state == .awaiting }.count
    if awaiting > 0 { return tr("{0} 运行中 · {1} 待确认", running, awaiting) }
    let first = inactive.first?.state
    if inactive.contains(where: { $0.state != first }) {
      return tr("{0} 运行中 · 共 {1} 个会话", running, sessions.count)
    }
    switch first {
    case .waiting: return tr("{0} 运行中 · {1} 待命", running, inactive.count)
    case .stopped: return tr("{0} 运行中 · {1} 已暂停", running, inactive.count)
    default: return tr("{0} 运行中 · {1} 已完成", running, inactive.count)
    }
  }
}

private struct IslandBottom: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  let summary: MeterSummary
  var body: some View {
    HStack(spacing: 8) {
      switch model.page {
      case .quota:
        HStack(spacing: 4) {
          ForEach(IslandChart.allCases, id: \.self) { chart in
            Button {
              model.chart = chart
            } label: {
              Image(systemName: chart.symbol)
            }.buttonStyle(IslandChipStyle(selected: model.chart == chart, iconOnly: true))
              .help(chart.title + tr(" · ⌘ 点按图表循环切换"))
              .accessibilityLabel(chart.title)
              .accessibilityAddTraits(model.chart == chart ? .isSelected : [])
          }
          Text(model.chart == .history ? tr("本次运行 · 实测") : model.chart.title)
            .foregroundStyle(Ink.meta)
        }.islandBar(trailing: 10)
      case .usage:
        Text(summary.planCaption ?? tr("按 API 单价折算 · 仅计已定价用量")).minimumScaleFactor(0.78)
          .foregroundStyle(Ink.meta).islandBar(leading: 10, trailing: 10)
      case .live:
        if let text = model.sessionSummary {
          Text(text).foregroundStyle(Ink.meta).islandBar(leading: 10, trailing: 10)
        }
      }
      Spacer(minLength: 0)
      HStack(spacing: 4) {
        Group {
          if data.failed {
            Label(tr("同步异常"), systemImage: "exclamationmark.triangle.fill").foregroundStyle(
              Ink.warning)
          } else if data.refreshing || summary.checking || summary.busy {
            Text(tr("正在同步…")).foregroundStyle(Ink.meta)
          } else {
            let label =
              summary.at > 0
              ? tr("{0} 扫描", String(summary.clock(summary.at).prefix(5))) : tr("尚未扫描")
            HStack(spacing: 6) {
              Circle().fill(summary.at > 0 ? Ink.mint : Ink.meta).frame(width: 6, height: 6)
              Text(label).foregroundStyle(Ink.meta)
            }
          }
        }.padding(.trailing, 4)
        Button {
          data.openWindow()
        } label: {
          HStack(spacing: 4) {
            Text(tr("主窗口"))
            Image(systemName: "arrow.up.right").imageScale(.small)
          }
        }.buttonStyle(IslandChipStyle(selected: true))
          .accessibilityLabel(tr("打开 Argus AI Usage 主窗口"))
        Button {
          data.openIslandSettings()
        } label: {
          Image(systemName: "gearshape")
        }.buttonStyle(IslandChipStyle(iconOnly: true))
          .accessibilityLabel(tr("灵动岛设置")).help(tr("灵动岛设置"))
      }.islandBar(leading: 10)
    }.font(.islandMeta).lineLimit(1).frame(height: IslandMetrics.bar)
  }
}

private struct IslandDetails: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  let summary: MeterSummary
  let now: Date
  let rows: Int
  let fixedTime: Bool
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  @ViewBuilder private var quota: some View {
    let tools = model.quotaProviders
    if tools.count == 1, let tool = tools.first {
      IslandColumn(provider: tool, summary: summary, model: model, now: now) {
        data.openWindow(tool.target)
      }.padding(12).islandCard()
    } else {
      VStack(spacing: IslandMetrics.group) {
        ForEach(tools, id: \.self) { tool in
          QuotaRow(provider: tool, summary: summary, model: model, now: now) {
            data.openWindow(tool.target)
          }
        }
      }.frame(maxHeight: .infinity, alignment: .top)
    }
  }
  var body: some View {
    VStack(spacing: IslandMetrics.group) {
      IslandControls(data: data, model: model, summary: summary, now: now)
      Group {
        switch model.page {
        case .quota: quota
        case .usage:
          UsageGrid(summary: summary, ranking: model.usageRanking(summary),
            showOlder: $model.showOlderUsage) { _ in
            data.openWindow("models")
          }.padding(.horizontal, 12).frame(maxHeight: .infinity).islandCard()
        case .live:
          SessionList(
            sessions: model.sessions, visible: rows, summary: summary, now: now,
            fixedTime: fixedTime,
            open: { tool in
              if model.quotaProviders.contains(tool) {
                model.page = .quota
              } else {
                data.openWindow(tool.target)
              }
            }, dismiss: { model.dismiss($0) })
        }
      }.frame(height: IslandMetrics.content(rows: rows))
        .animation(reduceMotion ? nil : .smooth(duration: 0.35), value: model.page)
        .animation(reduceMotion ? nil : .smooth(duration: 0.32), value: model.chart)
        .simultaneousGesture(
          DragGesture(minimumDistance: 16).onEnded { value in
            let distance = value.translation
            guard abs(distance.width) > 40, abs(distance.width) > 1.5 * abs(distance.height) else {
              return
            }
            model.movePage(distance.width > 0 ? -1 : 1)
          })
      IslandBottom(data: data, model: model, summary: summary)
    }.padding(.horizontal, model.placement.inset)
      .padding(.top, IslandMetrics.gap).padding(.bottom, 12)
  }
}

struct IslandView: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  // Fixed time is used only by the isolated native rendering tests.
  var testTime: Date? = nil
  var fixedPose: IslandPose? = nil
  private var pose: IslandPose { fixedPose ?? IslandPose(model) }
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var body: some View {
    Group {
      if let testTime {
        surface(now: testTime)
      } else if pose.phase == .idle {
        surface(now: Date())
      } else {
        TimelineView(.periodic(from: .now, by: 15)) { context in
          surface(now: context.date)
        }
      }
    }
    .preferredColorScheme(.dark).environment(\.colorScheme, .dark)
    .environment(\.dashboardAccent, data.accent)
  }
  @ViewBuilder private func surface(now: Date) -> some View {
    let layout = pose.placement
    let expanded = pose.phase == .expanded
    let shape = IslandSurface(attached: layout.hasNotch, expanded: expanded)
    let bounds = pose.frame
    let content = VStack(spacing: 0) {
      if expanded {
        header
        if let summary = data.summary {
          IslandDetails(
            data: data, model: model, summary: summary, now: now, rows: pose.rows,
            fixedTime: testTime != nil)
        } else {
          VStack(spacing: 12) {
            Text(data.failed ? tr("无法读取用量") : tr("正在读取用量…"))
              .font(.islandLabel).foregroundStyle(Ink.soft)
            Button(tr("打开主窗口")) { data.openWindow() }.buttonStyle(IslandChipStyle(selected: true))
          }.frame(maxWidth: .infinity, maxHeight: .infinity)
        }
      } else {
        Button {
          data.island?.expand()
        } label: {
          wings(now: now, layout: layout)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(tr("展开 Argus AI Usage 灵动岛"))
          .accessibilityValue(spokenSummary(now))
      }
    }
    .frame(width: bounds.width, height: bounds.height, alignment: .top)
    .foregroundStyle(Color.white)
    if fixedPose != nil {
      content
    } else {
      content.clipShape(shape).background { IslandStillGlass(pose: pose).allowsHitTesting(false) }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
  }
  @ViewBuilder private func wings(now: Date, layout: IslandPlacement) -> some View {
    let peek = pose.phase == .preview
    // Keep 8 pt clear beside the camera and at the outer edges.
    let gap = layout.hasNotch ? layout.cutout : 8
    let slot = max(0, (pose.frame.width - gap) / 2 - 16)
    if let first = pose.active.first {
      let solo = pose.active.count == 1
      let left = IslandWing(
        provider: first, session: model.session(for: first), data: data.summary,
        now: now,
        peek: peek, isLeft: true, solo: solo, relative: model.relative)
      if !peek && solo {
        if layout.hasNotch {
          left.frame(width: slot + IslandMetrics.lean, alignment: .trailing)
            .padding(.leading, 8).frame(maxWidth: .infinity, alignment: .leading)
        } else {
          left
        }
      } else {
        HStack(spacing: 0) {
          left.frame(width: slot, alignment: .trailing)
          Color.clear.frame(width: gap + 16, height: 1)
          if let second = pose.active.dropFirst().first {
            IslandWing(
              provider: second, session: model.session(for: second),
              data: data.summary, now: now,
              peek: peek, isLeft: false, solo: false, relative: model.relative
            )
            .frame(width: slot, alignment: .leading)
          } else {
            let entry = first.group(data.summary?.periods.first)
            VStack(alignment: .leading, spacing: 0) {
              let total = entry.map { MeterSummary.compact($0.tokens) + " Token" } ?? tr("等待用量")
              Text(total).font(.islandTitle).foregroundStyle(first.color)
              Text(first.name + tr(" · 今日")).font(.islandMeta).foregroundStyle(Ink.meta)
            }.lineLimit(1).minimumScaleFactor(0.78).frame(width: slot, alignment: .leading)
          }
        }
      }
    }
  }
  private var header: some View {
    HStack(spacing: 4) {
      Button {
        data.island?.collapse()
      } label: {
        HStack(spacing: 8) {
          Image(nsImage: NSImage(named: "AppIcon") ?? NSApp.applicationIconImage)
            .renderingMode(.original).resizable().interpolation(.high)
            .frame(width: 16, height: 16).accessibilityHidden(true)
          Text("Argus AI Usage").tracking(-0.15)
        }.font(.islandTitle).frame(height: IslandMetrics.chip).contentShape(Rectangle())
      }.buttonStyle(.plain).help(tr("收起灵动岛"))
      Spacer(minLength: 0)
      let pinned = model.panelPinned
      let pinLabel = pinned ? tr("取消钉住") : tr("钉住，点别处也不收起")
      Button {
        data.island?.togglePin()
      } label: {
        Image(systemName: pinned ? "pin.fill" : "pin")
      }.buttonStyle(IslandChipStyle(selected: pinned, iconOnly: true))
        .help(pinLabel).accessibilityLabel(pinLabel)
      Button {
        data.sync()
      } label: {
        Image(systemName: "arrow.clockwise")
      }
      .buttonStyle(IslandChipStyle(iconOnly: true)).disabled(
        data.refreshing || data.summary?.checking == true
      )
      .help(tr("立即同步用量和账号")).accessibilityLabel(tr("立即同步用量和账号"))
      Button {
        data.island?.collapse()
      } label: {
        Image(systemName: "chevron.up")
      }
      .buttonStyle(IslandChipStyle(iconOnly: true)).accessibilityLabel(tr("收起灵动岛")).help(
        tr("收起 · Esc"))
    }.padding(.horizontal, pose.placement.inset)
      .frame(height: pose.placement.topBand)
  }
  private func spokenSummary(_ now: Date) -> String {
    pose.active.map { provider in
      if let session = model.session(for: provider) {
        // Say the same thing the wing shows. A speed is never read out for
        // a model that is thinking, nor for a session that is on standby.
        let fresh = session.state == .streaming
        let speed = fresh ? session.rateText ?? "" : ""
        return provider.displayName + " " + session.statusText + " " + speed
      }
      guard let s = data.summary, let row = provider.limits(s, at: now).first else {
        return provider.name + " "
          + MeterSummary.compact(provider.group(data.summary?.periods.first)?.tokens ?? 0)
          + " Token"
      }
      return provider.name + " " + s.quotaDisplay.label(row.percent) + "，"
        + tr("{0}后重置", row.shortReset(now))
    }.joined(separator: "。")
  }
}
