import AppKit
import SwiftUI

private enum Ink {
  static let accent = DashboardTheme.accent
  static let soft = Color.white.opacity(0.76)
  static let quiet = Color.white.opacity(0.60)
  static let line = Color.white.opacity(0.16)
  static let mint = Color(red: 0.40, green: 0.90, blue: 0.71)
  static let warning = Color(red: 1, green: 0.79, blue: 0.35)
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
  func radius(in r: CGRect) -> CGFloat { min(attached ? 12 + 15 * expansion : 25, r.height / 2) }
  func path(in r: CGRect) -> Path {
    guard attached else {
      return Path(roundedRect: r, cornerRadius: min(25, r.height / 2), style: .continuous)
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

private struct IslandIcon: View {
  let provider: IslandProvider
  let size: CGFloat
  var body: some View {
    Group {
      if let image = NSImage(named: provider.icon) {
        let backed = provider == .kimi || provider == .opencode
        Image(nsImage: image).renderingMode(.original)
          .resizable().interpolation(.high).foregroundStyle(.white)
          .padding(backed ? 2 : 0)
          .background(
            backed ? Color.white : .clear, in: RoundedRectangle(cornerRadius: 4))
      } else {
        Text(String(provider.name.prefix(1))).font(.system(size: size * 0.7, weight: .bold))
          .foregroundStyle(provider.color)
      }
    }.frame(width: size, height: size).accessibilityHidden(true)
  }
}

extension MeterSummary.LiveSession {
  fileprivate var statusText: String {
    switch state {
    case .thinking: return tr("思考中")
    case .streaming: return tr("生成中")
    case .completed: return tr("已完成")
    case .waiting: return tr("待命中")
    case .stopped: return tr("已暂停")
    }
  }
  fileprivate var rateText: String? {
    guard let rate = tokensPerSecond, rate.isFinite, rate > 0 else { return nil }
    let value = rate < 0.1 ? "<0.1" : String(format: rate < 10 ? "%.1f" : "%.0f", rate)
    return value + " tok/s"
  }
  fileprivate var totalText: String {
    guard sessionTokens.isFinite, sessionTokens > 0 else { return "—" }
    return MeterSummary.compact(sessionTokens) + " tok"
  }
  fileprivate func duration(_ now: Date) -> String {
    let seconds = elapsed(at: now)
    guard seconds.isFinite && seconds >= 0 && seconds < Double(Int.max) else { return "—" }
    let t = Int(seconds)
    return t >= 3600
      ? String(format: "%02d:%02d:%02d", t / 3600, t / 60 % 60, t % 60)
      : String(format: "%02d:%02d", t / 60, t % 60)
  }
}

/// Animate only the inner highlight on the compositor. No per-frame updates
/// to the SwiftUI session list, and no animation on reduced-motion displays.
private struct SessionCore: NSViewRepresentable {
  let streaming: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  func makeNSView(context: Context) -> NSView {
    let view = NSView(frame: CGRect(x: 0, y: 0, width: 18, height: 18))
    let light = CAGradientLayer()
    light.type = .radial
    light.startPoint = CGPoint(x: 0.5, y: 0.5)
    light.endPoint = CGPoint(x: 1, y: 1)
    light.colors = [
      NSColor.white.cgColor,
      NSColor(srgbRed: 0.62, green: 0.78, blue: 1, alpha: 0.84).cgColor,
      NSColor(srgbRed: 0.62, green: 0.78, blue: 1, alpha: 0).cgColor,
    ]
    view.layer = light
    view.wantsLayer = true
    return view
  }
  func updateNSView(_ view: NSView, context: Context) {
    guard let core = view.layer else { return }
    if reduceMotion {
      core.removeAnimation(forKey: "breath")
      return
    }
    let duration = streaming ? 0.92 : 1.65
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

private struct SessionLight: View {
  let state: MeterSummary.SessionState
  var compact = false
  @Environment(\.displayScale) private var scale
  var body: some View {
    // Keep the same optical center and layout slot throughout a turn. Only
    // the two working states ever mount an animated SessionCore.
    Group {
      if state == .waiting {
        Circle().fill(.white.opacity(0.44)).frame(width: compact ? 4 : 8, height: compact ? 4 : 8)
      } else if compact && state == .completed {
        Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(
          Ink.mint)
      } else if compact && state == .stopped {
        Image(systemName: "pause.fill").font(.system(size: 8, weight: .semibold)).foregroundStyle(
          Ink.soft)
      } else {
        orb.scaleEffect(compact ? 0.42 : 1)
      }
    }
    .frame(width: compact ? 13 : 26, height: compact ? 13 : 26)
    .allowsHitTesting(false).accessibilityHidden(true)
  }
  private var orb: some View {
    ZStack {
      switch state {
      case .thinking, .streaming:
        Circle().fill(
          RadialGradient(
            colors: [
              Color(red: 0.32, green: 0.40, blue: 0.88),
              Color(red: 0.17, green: 0.15, blue: 0.45),
              Color(red: 0.06, green: 0.07, blue: 0.22),
            ],
            center: UnitPoint(x: 0.5, y: 0.58), startRadius: 1, endRadius: 15))
        SessionCore(streaming: state == .streaming).frame(width: 18, height: 18)
      case .completed:
        Circle().fill(Color(red: 15 / 255, green: 61 / 255, blue: 46 / 255).opacity(0.88))
        Image(systemName: "checkmark").foregroundStyle(Ink.mint)
      case .stopped:
        Circle().fill(Color(white: 0.17).opacity(0.92))
        Image(systemName: "pause.fill").font(.system(size: 10)).foregroundStyle(Ink.soft)
      case .waiting:
        EmptyView()
      }
      Circle().fill(
        LinearGradient(
          colors: [.white.opacity(0.19), .clear, .white.opacity(0.04)],
          startPoint: .topLeading, endPoint: .bottomTrailing))
      Circle().strokeBorder(
        LinearGradient(
          colors: [.white.opacity(0.36), .white.opacity(0.08)],
          startPoint: .top, endPoint: .bottom), lineWidth: 1 / scale)
    }.frame(width: 26, height: 26).font(.system(size: 12, weight: .bold))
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
    HStack(spacing: peek ? 7 : 4) {
      if isLeft { info(limit, display, tint) }
      ZStack {
        if session?.state.running != true, let limit {
          IslandGauge(
            style: .ring, value: display.amount(limit.percent), color: quiet ? Ink.quiet : tint,
            points: [], display: display
          )
          .frame(width: 36, height: 36).scaleEffect(0.8)
          IslandIcon(provider: provider, size: 15)
        } else {
          IslandIcon(provider: provider, size: peek ? 20 : 17)
        }
      }.frame(width: 26, height: 27)
      if !isLeft { info(limit, display, tint) }
    }.lineLimit(1).monospacedDigit()
  }
  private func info(_ row: MeterSummary.Limit?, _ display: QuotaDisplay, _ tint: Color) -> some View
  {
    let group = provider.group(data?.periods.first)
    let today = group.map { MeterSummary.compact($0.tokens) + " tok" } ?? "—"
    let percent = row.map { String(format: "%g%%", display.amount($0.percent)) }
    return VStack(alignment: isLeft ? .trailing : .leading, spacing: 1) {
      if let session {
        HStack(spacing: 2) {
          if !isLeft { SessionLight(state: session.state, compact: true) }
          if session.state.running {
            Text(session.rateText ?? session.statusText)
          } else if session.state == .completed {
            ViewThatFits(in: .horizontal) {
              if peek, let rate = session.rateText {
                Text(verbatim: session.statusText + " · " + rate).fixedSize()
                Text(verbatim: tr("完成") + " · " + rate).fixedSize()
              }
              Text(session.statusText).fixedSize()
              Text(tr("完成"))
            }.foregroundStyle(Ink.mint)
          } else {
            Text(session.statusText).foregroundStyle(Ink.quiet)
          }
          if isLeft { SessionLight(state: session.state, compact: true) }
        }.padding(isLeft ? .leading : .trailing, peek ? 0 : 6)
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
        }.font(.system(size: 11, weight: .medium)).foregroundStyle(Ink.soft)
      }
    }.font(.system(size: peek ? 13 : 12, weight: .semibold, design: .rounded))
      .minimumScaleFactor(0.75)
  }
}

private struct IslandChipStyle: ButtonStyle {
  var selected = false
  var iconOnly = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 12, weight: .semibold))
      .lineLimit(1)
      .foregroundStyle(selected ? Color.white : Ink.soft)
      .padding(.horizontal, iconOnly ? 0 : 10)
      .frame(minWidth: 28, minHeight: 27)
      .background(
        Capsule().fill(
          selected
            ? Ink.accent.opacity(configuration.isPressed ? 0.52 : 0.33)
            : Color.white.opacity(configuration.isPressed ? 0.18 : 0))
      ).contentShape(Rectangle())
      .scaleEffect(configuration.isPressed && !reduceMotion ? 0.955 : 1)
      .animation(reduceMotion ? nil : .smooth(duration: 0.16), value: configuration.isPressed)
  }
}

private struct QuotaCell: View {
  let summary: MeterSummary
  let row: MeterSummary.Limit
  let model: IslandModel
  let now: Date
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var body: some View {
    let display = summary.quotaDisplay
    let sample = display.amount(row.percent)
    let high = row.percent >= 85
    let color = DashboardTheme.health(usedPercent: row.percent)
    let time =
      model.relative
      ? tr("{0}后重置", row.shortReset(now)) : tr("{0} 重置", summary.clock(row.reset, date: true))
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 3) {
        Text(row.islandTitle).font(.system(size: 12, weight: .medium)).foregroundStyle(Ink.soft)
        Spacer(minLength: 0)
        if high {
          Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 10))
            .foregroundStyle(color)
        }
        Text(String(format: "%g%%", sample)).font(
          .system(size: 17, weight: .semibold, design: .rounded)
        )
        .foregroundStyle(color).contentTransition(.numericText())
      }.lineLimit(1).minimumScaleFactor(0.75)
      IslandGauge(
        style: model.chart, value: sample, color: color, points: model.history.points(for: row),
        display: display
      )
      .frame(height: 42)
      .id(model.chart)
      .transition(reduceMotion ? .identity : .opacity.combined(with: .scale(scale: 0.965)))
      .animation(reduceMotion ? nil : .smooth(duration: 0.36), value: sample)
      Text(verbatim: time).font(.system(size: 11.5, weight: .medium))
        .lineLimit(1).minimumScaleFactor(0.82).foregroundStyle(Ink.soft)
    }
    .monospacedDigit().contentShape(Rectangle())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      row.platform + " " + row.islandTitle + " " + display.label(row.percent) + "，" + time
    )
    .help(
      row.label + " · " + display.label(row.percent) + " · " + summary.clock(row.reset, date: true)
        + tr(" 重置"))
  }
}

// One column per period. Keep the token count and its API equivalent together
// so a price can never be mistaken for another agent or another day.
private struct UsageGrid: View {
  let summary: MeterSummary
  let providers: [IslandProvider]
  let reveal: (IslandProvider) -> Void

  private var periods: [MeterSummary.Period] { Array(summary.periods.prefix(3)) }

  private func cell(_ provider: IslandProvider, _ period: MeterSummary.Period) -> some View {
    let entry = provider.group(period)
    let tokens = entry.map { MeterSummary.compact($0.tokens) } ?? "—"
    let missing = (entry?.rows ?? 0) - (entry?.priced ?? 0)
    let price = missing > 0 && entry?.amount == nil ? tr("缺少价格") : summary.money(entry?.amount)
    return VStack(alignment: .trailing, spacing: 3) {
      Text(verbatim: tokens).font(.system(size: 20, weight: .bold, design: .rounded))
      HStack(spacing: 4) {
        if missing > 0 {
          Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 10))
        }
        Text(verbatim: price)
      }.font(.system(size: 12, weight: .semibold))
        .foregroundStyle(missing > 0 ? Ink.warning : entry == nil ? Ink.soft : Ink.accent)
    }.lineLimit(1).minimumScaleFactor(0.72).monospacedDigit()
      .frame(maxWidth: .infinity, alignment: .trailing)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(tr(period.name) + " " + tokens + " Token · " + tr("API 等效") + " " + price)
      .help(missing > 0 ? tr("{0} 条缺价", missing) : tr("{0} 条记录", entry?.rows ?? 0))
  }

  var body: some View {
    VStack(spacing: 8) {
      HStack(spacing: 8) {
        Text("Token · " + tr("API 等效")).frame(width: 122, alignment: .leading)
        ForEach(periods, id: \.name) { period in
          Text(tr(period.name)).frame(maxWidth: .infinity, alignment: .trailing)
        }
      }.font(.system(size: 12, weight: .medium)).foregroundStyle(Ink.soft)
      ForEach(providers, id: \.self) { provider in
        Rectangle().fill(Ink.line).frame(height: 0.5)
        HStack(spacing: 8) {
          Button {
            reveal(provider)
          } label: {
            HStack(spacing: 7) {
              IslandIcon(provider: provider, size: 20)
              Text(verbatim: provider.name).font(.system(size: 14, weight: .semibold))
              Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold))
                .foregroundStyle(Ink.soft)
            }.contentShape(Rectangle())
          }.buttonStyle(.plain).help(tr("打开 Argus AI Usage 主窗口"))
            .frame(width: 122, alignment: .leading)
          ForEach(periods, id: \.name) { period in cell(provider, period) }
        }
      }
    }.lineLimit(1).minimumScaleFactor(0.82)
  }
}

private struct IslandColumn: View {
  let provider: IslandProvider
  let summary: MeterSummary
  @ObservedObject var model: IslandModel
  let now: Date
  let reveal: () -> Void
  var body: some View {
    let limits = provider.limits(summary, at: now)
    let account = provider.account(summary)
    VStack(alignment: .leading, spacing: 12) {
      Button(action: reveal) {
        HStack(spacing: 7) {
          IslandIcon(provider: provider, size: 19)
          ViewThatFits(in: .horizontal) {
            Text(provider.displayName).fixedSize()
            Text(provider.name)
          }.font(.system(size: 14, weight: .semibold))
          if let plan = limits.first?.plan, plan.count <= 8, model.quotaProviders.count == 1 {
            Text(plan.uppercased()).font(.system(size: 10, weight: .bold)).fixedSize()
              .padding(.horizontal, 5).padding(.vertical, 2).foregroundStyle(provider.color)
              .background(provider.color.opacity(0.16), in: RoundedRectangle(cornerRadius: 4))
          }
          Spacer(minLength: 2)
          if let checked = account?.checked, !limits.isEmpty {
            Text(verbatim: String(summary.clock(checked).prefix(5))).fixedSize()
              .font(.system(size: 11, weight: .medium)).foregroundStyle(Ink.soft)
              .help(tr("{0} 核实", summary.clock(checked, date: true)))
          }
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
            .foregroundStyle(Ink.soft)
        }.lineLimit(1).contentShape(Rectangle())
      }.buttonStyle(.plain).help(
        provider.supportsQuota ? tr("管理 {0} 账号", provider.name) : tr("打开 Argus AI Usage 主窗口"))
      Group {
        if !provider.supportsQuota {
          VStack(alignment: .leading, spacing: 8) {
            Text(tr("未提供账号额度")).font(.system(size: 13, weight: .medium)).foregroundStyle(Ink.soft)
            Button(tr("用量与费用")) { model.page = .usage }
              .buttonStyle(IslandChipStyle(selected: true))
          }.frame(maxWidth: .infinity, alignment: .leading)
        } else if limits.isEmpty {
          VStack(alignment: .leading, spacing: 8) {
            Text(account?.linked == true ? tr("额度待核实") : tr("尚未连接账号"))
              .font(.system(size: 14, weight: .medium)).foregroundStyle(Ink.soft)
            Button(action: reveal) {
              Label(
                account?.linked == true ? tr("检查连接") : tr("连接 ") + provider.name,
                systemImage: "arrow.up.right"
              )
              .font(.system(size: 13, weight: .semibold)).foregroundStyle(provider.color)
              .padding(.horizontal, 12).frame(height: 30)
              .background(provider.color.opacity(0.14), in: Capsule())
            }.buttonStyle(.plain)
          }.frame(maxWidth: .infinity, alignment: .leading)
        } else {
          HStack(spacing: 15) {
            ForEach(limits, id: \.islandKey) { row in
              QuotaCell(summary: summary, row: row, model: model, now: now)
                .frame(maxWidth: .infinity)
            }
          }
        }
      }.frame(height: 88)
        .clipped()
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
  @Environment(\.displayScale) private var scale
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  private let shell = RoundedRectangle(cornerRadius: 14, style: .continuous)
  private var platform: String { session.tool?.name ?? session.provider }
  private var quiet: Bool { session.state == .waiting || session.state == .stopped }
  private var statusColor: Color {
    switch session.state {
    case .thinking: return Color(red: 0.80, green: 0.77, blue: 1)
    case .streaming: return Color(red: 0.69, green: 0.84, blue: 1)
    case .completed: return Ink.mint
    case .waiting, .stopped: return Ink.quiet
    }
  }
  private var separator: some View {
    Rectangle().fill(Color.white.opacity(0.24)).frame(width: 1 / scale, height: 11)
      .accessibilityHidden(true)
  }
  private var quota: some View {
    let used = session.tool?.limits(summary, at: now).first?.percent
    let value = used.map { summary.quotaDisplay.amount($0) }
    let tint = used.map { DashboardTheme.health(usedPercent: $0) } ?? Ink.soft
    return HStack(spacing: 5) {
      ZStack {
        Circle().stroke(.white.opacity(0.24), lineWidth: 1.5)
        if let value {
          Circle().trim(from: 0, to: value / 100).stroke(
            tint,
            style: StrokeStyle(lineWidth: 1.5, lineCap: .round)
          ).rotationEffect(.degrees(-90))
        }
      }.frame(width: 10, height: 10)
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
    }.font(.system(size: 12, design: .monospaced)).fixedSize()
  }
  var body: some View {
    let model = session.model.trimmingCharacters(in: .whitespacesAndNewlines)
    let title = model.isEmpty ? (session.tool?.displayName ?? platform) : model
    HStack(spacing: 12) {
      SessionLight(state: session.state)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: session.state)
      VStack(alignment: .leading, spacing: 5) {
        HStack(spacing: 9) {
          Text(verbatim: title).font(.system(size: 14, weight: .semibold))
            .foregroundStyle(quiet ? Ink.soft : .white)
            .minimumScaleFactor(0.86).truncationMode(.middle).help(title)
          Spacer(minLength: 3)
          if title != platform {
            Text(verbatim: platform).fixedSize()
            separator
          }
          elapsed
          if let tool = session.tool {
            IslandIcon(provider: tool, size: 18).clipShape(RoundedRectangle(cornerRadius: 4))
          } else {
            Image(systemName: "terminal").frame(width: 18, height: 18)
          }
        }
        HStack(spacing: 9) {
          Text(session.statusText).foregroundStyle(statusColor).fontWeight(.medium)
            .contentTransition(.opacity)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: session.state)
          Text("·").accessibilityHidden(true)
          HStack(spacing: 5) {
            Image(systemName: "speedometer").accessibilityHidden(true)
            Text(verbatim: session.rateText ?? "—")
          }
          Spacer(minLength: 2)
          quota
          separator
          Text(verbatim: session.totalText).foregroundStyle(quiet ? Ink.soft : .white).fontWeight(
            .medium)
        }.minimumScaleFactor(0.82)
      }
    }.lineLimit(1).font(.system(size: 12)).foregroundStyle(quiet ? Ink.quiet : Ink.soft)
      .monospacedDigit()
      // Reserve the dismiss target from the start so the timer, icon and
      // session total do not slide sideways when the completion cue fades.
      .padding(.leading, 15).padding(.trailing, 38).frame(height: 66)
      .background(.black.opacity(0.42), in: shell)
      .overlay {
        if focused {
          shell.strokeBorder(
            Color(red: 0.68, green: 0.78, blue: 1).opacity(0.55), lineWidth: 1 / scale
          )
          .shadow(color: Color(red: 0.48, green: 0.62, blue: 1).opacity(0.28), radius: 10)
        } else {
          shell.strokeBorder(
            LinearGradient(
              colors: [.white.opacity(0.14), .white.opacity(0.04)],
              startPoint: .top, endPoint: .bottom), lineWidth: 1 / scale)
        }
      }.accessibilityElement(children: .combine)
  }
}

private struct SessionList: View {
  let sessions: [MeterSummary.LiveSession]
  let summary: MeterSummary
  let now: Date
  let fixedTime: Bool
  let showQuota: (IslandProvider) -> Void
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
    LazyVStack(spacing: 9) {
      ForEach(rows) { row in
        let item = row.session
        ZStack(alignment: .trailing) {
          Button {
            if let tool = item.tool { showQuota(tool) }
          } label: {
            SessionCard(
              session: item, summary: summary, now: now,
              focused: row.index == 0 && item.state.running, fixedTime: fixedTime
            )
            .contentShape(RoundedRectangle(cornerRadius: 14))
          }.buttonStyle(.plain)
            .help(tr("查看额度详情")).accessibilityHint(tr("查看额度详情"))
          if item.state == .waiting {
            // A sibling button avoids invoking the card's quota navigation.
            Button {
              dismiss(item)
            } label: {
              Image(systemName: "xmark").font(.system(size: 11, weight: .semibold))
                .foregroundStyle(Ink.quiet).frame(width: 28, height: 30).contentShape(Rectangle())
            }.buttonStyle(.plain).padding(.trailing, 5)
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
    if sessions.count <= 2 {
      cards
    } else {
      ScrollView {
        cards.padding(.vertical, 9)
      }.scrollBounceBehavior(.basedOnSize)
        .frame(height: 159)
        .mask(
          LinearGradient(
            stops: [
              .init(color: .clear, location: 0), .init(color: .white, location: 0.05),
              .init(color: .white, location: 0.95), .init(color: .clear, location: 1),
            ], startPoint: .top, endPoint: .bottom))
    }
  }
}

private struct IslandControls: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  let summary: MeterSummary
  let now: Date
  var body: some View {
    HStack(spacing: 3) {
      ForEach(model.pages, id: \.self) { page in
        Button(tr(page.rawValue)) { model.page = page }
          .buttonStyle(IslandChipStyle(selected: model.page == page))
          .accessibilityAddTraits(model.page == page ? .isSelected : [])
      }
      Spacer()
      if model.showingQuota {
        if !model.sessions.isEmpty {
          Button {
            model.showSessions()
          } label: {
            Image(systemName: "arrow.uturn.backward")
          }.buttonStyle(IslandChipStyle(iconOnly: true))
            .help(tr("返回会话")).accessibilityLabel(tr("返回会话"))
        }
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
      } else if model.showingSessions {
        ForEach(model.providers, id: \.self) { provider in
          if let row = provider.limits(summary, at: now).first {
            Button {
              model.showQuota(for: provider)
            } label: {
              HStack(spacing: 5) {
                IslandIcon(provider: provider, size: 14)
                Text(summary.quotaDisplay.label(row.percent)).monospacedDigit()
                  .foregroundStyle(DashboardTheme.health(usedPercent: row.percent))
              }
            }
            .buttonStyle(IslandChipStyle())
            .accessibilityLabel(
              provider.displayName + " " + summary.quotaDisplay.label(row.percent)
            )
            .help(
              provider.displayName + " · " + row.islandTitle + " · "
                + tr("{0} 重置", summary.clock(row.reset, date: true)))
          }
        }
      } else if let day = summary.periods.first {
        HStack(spacing: 5) {
          Text(tr("今日全部平台  ") + MeterSummary.compact(day.tokens) + " Token")
          Text("·").accessibilityHidden(true)
          Text(verbatim: summary.money(day.amount)).foregroundStyle(Ink.accent)
        }.font(.system(size: 12, weight: .medium)).foregroundStyle(Ink.soft)
          .monospacedDigit().lineLimit(1).minimumScaleFactor(0.74)
      }
    }.frame(height: 29)
  }
}

private struct IslandBottom: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  let summary: MeterSummary
  private var sessionSummary: String {
    let inactive = model.sessions.filter { !$0.state.running }
    let running = model.sessions.count - inactive.count
    let first = inactive.first?.state
    if inactive.contains(where: { $0.state != first }) {
      return tr("{0} 运行中 · 共 {1} 个会话", running, model.sessions.count)
    }
    switch first {
    case .waiting: return tr("{0} 运行中 · {1} 待命", running, inactive.count)
    case .stopped: return tr("{0} 运行中 · {1} 已暂停", running, inactive.count)
    default: return tr("{0} 运行中 · {1} 已完成", running, inactive.count)
    }
  }
  var body: some View {
    HStack(spacing: 3) {
      HStack(spacing: 3) {
        if model.showingQuota {
          ForEach(IslandChart.allCases, id: \.self) { chart in
            Button {
              model.chart = chart
            } label: {
              Image(systemName: chart.symbol).font(.system(size: 14, weight: .medium))
            }.buttonStyle(IslandChipStyle(selected: model.chart == chart, iconOnly: true))
              .help(chart.title + tr(" · ⌘ 点按图表循环切换"))
              .accessibilityLabel(chart.title)
              .accessibilityAddTraits(model.chart == chart ? .isSelected : [])
          }
          Text(model.chart == .history ? tr("本次运行 · 实测") : model.chart.title)
            .font(.system(size: 11, weight: .medium)).foregroundStyle(Ink.soft).padding(.leading, 4)
        } else if model.showingSessions {
          Text(sessionSummary)
            .font(.system(size: 12, weight: .medium)).monospacedDigit().foregroundStyle(Ink.soft)
        } else {
          Text(tr("按 API 单价折算 · 仅计已定价用量")).minimumScaleFactor(0.78)
            .font(.system(size: 11.5, weight: .medium)).foregroundStyle(Ink.soft)
        }
      }.padding(.horizontal, model.showingQuota ? 5 : 11)
        .frame(height: 31).background(.black.opacity(0.47), in: Capsule())
      Spacer(minLength: 3)
      HStack(spacing: 3) {
        if data.failed {
          Label(tr("同步异常"), systemImage: "exclamationmark.triangle.fill").foregroundStyle(
            Ink.warning)
        } else if data.refreshing || summary.checking || summary.busy {
          Text(tr("正在同步…")).foregroundStyle(Ink.soft)
        } else {
          let label =
            summary.at > 0 ? tr("{0} 扫描", String(summary.clock(summary.at).prefix(5))) : tr("尚未扫描")
          HStack(spacing: 5) {
            Circle().fill(summary.at > 0 ? Ink.mint : Ink.soft).frame(width: 6, height: 6)
            Text(label).foregroundStyle(Ink.soft).monospacedDigit()
          }
        }
        Button {
          data.openWindow()
        } label: {
          HStack(spacing: 5) {
            Text(tr("主窗口"))
            Image(systemName: "arrow.up.right").font(.system(size: 10, weight: .bold))
          }
        }.buttonStyle(IslandChipStyle(selected: true)).padding(.leading, 9)
          .accessibilityLabel(tr("打开 Argus AI Usage 主窗口"))
        Button {
          data.openIslandSettings()
        } label: {
          Image(systemName: "gearshape")
        }.buttonStyle(IslandChipStyle(iconOnly: true))
          .accessibilityLabel(tr("灵动岛设置")).help(tr("灵动岛设置"))
      }.padding(.leading, 11).padding(.trailing, 4)
        .frame(height: 31).background(.black.opacity(0.47), in: Capsule())
    }.font(.system(size: 12, weight: .medium)).lineLimit(1).frame(height: 29)
  }
}

private struct IslandDetails: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  let summary: MeterSummary
  let now: Date
  let fixedTime: Bool
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var body: some View {
    VStack(spacing: 0) {
      IslandControls(data: data, model: model, summary: summary, now: now)
      Group {
        if model.showingSessions {
          SessionList(
            sessions: model.sessions, summary: summary, now: now, fixedTime: fixedTime,
            showQuota: { model.showQuota(for: $0) }, dismiss: { model.dismiss($0) })
        } else if model.page == .usage {
          UsageGrid(summary: summary, providers: model.providers) { _ in
            data.openWindow("models")
          }.padding(.horizontal, 16).padding(.vertical, 13)
            .background(
              .black.opacity(0.55), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        } else {
          HStack(spacing: 14) {
            ForEach(model.quotaProviders, id: \.self) { tool in
              if tool != model.quotaProviders.first {
                Rectangle().fill(Ink.line).frame(width: 1, height: 112)
              }
              IslandColumn(provider: tool, summary: summary, model: model, now: now) {
                data.openWindow(tool.target)
              }
            }
          }.padding(13)
            .background(
              .black.opacity(0.42), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
      }.frame(height: 186)
        .animation(reduceMotion ? nil : .smooth(duration: 0.35), value: model.page)
        .animation(reduceMotion ? nil : .smooth(duration: 0.32), value: model.chart)
        .simultaneousGesture(
          DragGesture(minimumDistance: 18).onEnded { value in
            let distance = value.translation
            guard abs(distance.width) > 38, abs(distance.width) > 1.5 * abs(distance.height) else {
              return
            }
            model.movePage(distance.width > 0 ? -1 : 1)
          })
      Rectangle().fill(Ink.line).frame(height: 1)
      IslandBottom(data: data, model: model, summary: summary).padding(.top, 6)
    }.padding(.horizontal, model.placement.hasNotch ? 34 : 22)
      .padding(.top, 3).padding(.bottom, 11)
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
            data: data, model: model, summary: summary, now: now, fixedTime: testTime != nil)
        } else {
          VStack(spacing: 12) {
            Text(data.failed ? tr("无法读取用量") : tr("正在读取用量…")).foregroundStyle(Ink.soft)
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
    if let first = pose.active.first {
      let solo = pose.active.count == 1
      let left = IslandWing(
        provider: first, session: model.session(for: first), data: data.summary,
        now: now,
        peek: peek, isLeft: true, solo: solo, relative: model.relative)
      if !peek && solo {
        if layout.hasNotch {
          left.frame(width: max(0, pose.frame.width - layout.cutout - 27), alignment: .trailing)
            .padding(.leading, 12).frame(maxWidth: .infinity, alignment: .leading)
        } else {
          left
        }
      } else {
        let gap = layout.hasNotch ? layout.cutout : 12
        let slot = max(0, (pose.frame.width - gap) / 2 - 14)
        HStack(spacing: 0) {
          left.frame(width: slot, alignment: .trailing)
          Color.clear.frame(width: gap + 12, height: 1)
          if let second = pose.active.dropFirst().first {
            IslandWing(
              provider: second, session: model.session(for: second),
              data: data.summary, now: now,
              peek: peek, isLeft: false, solo: false, relative: model.relative
            )
            .frame(width: slot, alignment: .leading)
          } else {
            let entry = first.group(data.summary?.periods.first)
            VStack(alignment: .leading, spacing: 1) {
              Text(first.name + tr(" · 今日")).font(.system(size: 11, weight: .medium))
                .foregroundStyle(
                  Ink.soft)
              let total = entry.map { MeterSummary.compact($0.tokens) + " Token" } ?? tr("等待用量")
              Text(total).font(.system(size: 13, weight: .semibold)).foregroundStyle(first.color)
            }.lineLimit(1).minimumScaleFactor(0.78).frame(width: slot, alignment: .leading)
          }
        }
      }
    }
  }
  private var header: some View {
    HStack(spacing: 7) {
      Button {
        data.island?.collapse()
      } label: {
        HStack(spacing: 7) {
          Image(systemName: "chart.bar.fill").font(.system(size: 12, weight: .bold))
            .foregroundStyle(Ink.accent)
          Text("Argus AI Usage").font(.system(size: 14, weight: .semibold)).tracking(-0.25)
        }.frame(minHeight: 27)
      }.buttonStyle(.plain).help(tr("收起灵动岛"))
      Spacer(minLength: 0)
      let pinned = model.preferencesConfig.mode == .pinned
      let resume = data.unpinnedMode == .smart ? tr("切换到智能混合") : tr("切换到实时模式")
      let pinLabel = pinned ? resume : tr("切换到固定模式")
      Button {
        data.toggleIslandPin()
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
    }.padding(.horizontal, pose.placement.hasNotch ? 34 : 22)
      .frame(height: pose.placement.topBand)
  }
  private func spokenSummary(_ now: Date) -> String {
    pose.active.map { provider in
      if let session = model.session(for: provider) {
        let speed =
          session.state.running || session.state == .completed ? (session.rateText ?? "") : ""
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
