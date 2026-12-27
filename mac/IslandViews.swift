import AppKit
import SwiftUI

private enum Ink {
  static let soft = Color.white.opacity(0.76)
  static let line = Color.white.opacity(0.16)
  static let mint = Color(red: 0.40, green: 0.90, blue: 0.71)
  static let warning = Color(red: 1, green: 0.79, blue: 0.35)
}

struct IslandSurface: Shape {
  let attached: Bool
  let expanded: Bool
  func path(in r: CGRect) -> Path {
    guard attached else {
      return Path(roundedRect: r, cornerRadius: expanded ? 25 : r.height / 2, style: .continuous)
    }
    // The upper lip meets the edge of the display; the lower curve softens on expansion.
    let shoulder: CGFloat = expanded ? 12 : 6
    let radius: CGFloat = min(expanded ? 27 : 12, r.height / 2)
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
    case .stopped: return tr("已停止")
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

private struct SessionLight: View {
  let state: MeterSummary.SessionState
  var body: some View {
    Group {
      switch state {
      case .thinking, .streaming:
        IslandAura(style: state == .thinking ? .thinking : .streaming)
      case .completed:
        Image(systemName: "checkmark.circle.fill").foregroundStyle(Ink.mint)
      case .stopped:
        Image(systemName: "stop.circle.fill").symbolRenderingMode(.palette)
          .foregroundStyle(Ink.warning, Ink.soft.opacity(0.4))
      }
    }.frame(width: 14, height: 14).font(.system(size: 13))
      .allowsHitTesting(false).accessibilityHidden(true)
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

  var body: some View {
    let limit = provider.limits(data, at: now).first
    let display = data?.quotaDisplay ?? .used
    let tint = (limit?.percent ?? 0) >= (data?.threshold ?? 100) ? Ink.warning : provider.color
    HStack(spacing: peek ? 7 : 4) {
      if isLeft { info(limit, display, tint) }
      ZStack {
        if session?.state.running != true, let limit {
          IslandGauge(
            style: .ring, value: display.amount(limit.percent), color: tint,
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
      if let session, session.state.running {
        HStack(spacing: 2) {
          if !isLeft { SessionLight(state: session.state) }
          Text(session.rateText ?? session.statusText)
          if isLeft { SessionLight(state: session.state) }
        }
      } else {
        Text(peek ? row.map { display.label($0.percent) } ?? provider.name : percent ?? today)
          .foregroundStyle(tint)
      }
      if peek {
        Group {
          if let row, let data {
            let time = relative ? row.shortReset(now) : data.clock(row.reset, date: true)
            let reset = relative ? tr("{0}后重置", time) : tr("{0} 重置", time)
            Text(
              (session?.state.running == true ? (percent ?? "") : row.islandTitle) + " · " + reset)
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
        Capsule().fill(Color.white.opacity(configuration.isPressed ? 0.29 : (selected ? 0.17 : 0)))
      ).contentShape(Rectangle())
      .scaleEffect(configuration.isPressed && !reduceMotion ? 0.955 : 1)
      .animation(reduceMotion ? nil : .smooth(duration: 0.16), value: configuration.isPressed)
  }
}

private struct QuotaCell: View {
  let summary: MeterSummary
  let row: MeterSummary.Limit
  let color: Color
  let model: IslandModel
  let now: Date
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var body: some View {
    let display = summary.quotaDisplay
    let sample = display.amount(row.percent)
    let high = row.percent >= summary.threshold
    let color = high ? Ink.warning : self.color
    let time =
      model.relative
      ? tr("{0}后重置", row.shortReset(now)) : tr("{0} 重置", summary.clock(row.reset, date: true))
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 3) {
        Text(row.islandTitle).font(.system(size: 12, weight: .medium)).foregroundStyle(Ink.soft)
        Spacer(minLength: 0)
        if high {
          Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 10))
            .foregroundStyle(Ink.warning)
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

private struct ValueCell: View {
  let summary: MeterSummary
  let period: MeterSummary.Period
  let provider: IslandProvider
  let cost: Bool
  var body: some View {
    let entry = provider.group(period)
    let tokens = entry.map { MeterSummary.compact($0.tokens) } ?? "—"
    let value = cost ? summary.money(entry?.amount) : tokens
    let count = entry?.rows ?? 0
    let missing = count - (entry?.priced ?? 0)
    VStack(alignment: .leading, spacing: 7) {
      Text(tr(period.name) + (cost ? "" : " · Token")).font(.system(size: 12, weight: .medium))
        .foregroundStyle(Ink.soft)
      Text(verbatim: value).font(.system(size: 23, weight: .semibold, design: .rounded))
        .foregroundStyle(provider.color).monospacedDigit()
        .lineLimit(1).minimumScaleFactor(0.54).contentTransition(.numericText())
      if count == 0 {
        Text(tr("暂无记录")).font(.system(size: 12)).foregroundStyle(Ink.soft)
      } else if cost && missing > 0 {
        Text(tr("{0} 条缺价", missing)).font(.system(size: 12)).foregroundStyle(Ink.warning)
      } else {
        Text(tr("{0} 条记录", count)).font(.system(size: 12)).foregroundStyle(Ink.soft)
      }
    }.lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)
  }
}

private struct IslandColumn: View {
  let provider: IslandProvider
  let summary: MeterSummary
  @ObservedObject var model: IslandModel
  let now: Date
  let reveal: () -> Void
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    let limits = provider.limits(summary, at: now)
    let account = provider.account(summary)
    VStack(alignment: .leading, spacing: 12) {
      Button(action: reveal) {
        HStack(spacing: 7) {
          IslandIcon(provider: provider, size: 19)
          Text(provider.displayName).font(.system(size: 14, weight: .semibold)).layoutPriority(1)
          if let plan = limits.first?.plan, plan.count <= 8, model.page == .quota {
            Text(plan.uppercased()).font(.system(size: 10, weight: .bold))
              .padding(.horizontal, 5).padding(.vertical, 2).foregroundStyle(provider.color)
              .background(provider.color.opacity(0.16), in: RoundedRectangle(cornerRadius: 4))
          }
          Spacer(minLength: 2)
          if model.page == .quota, let checked = account?.checked, !limits.isEmpty {
            Text(verbatim: String(summary.clock(checked).prefix(5)))
              .font(.system(size: 11, weight: .medium)).foregroundStyle(Ink.soft)
              .help(tr("{0} 核实", summary.clock(checked, date: true)))
          }
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
            .foregroundStyle(Ink.soft)
        }.lineLimit(1).contentShape(Rectangle())
      }.buttonStyle(.plain).help(
        provider.supportsQuota ? tr("管理 {0} 账号", provider.name) : tr("打开 Argus AI Usage 主窗口"))
      Group {
        if model.page != .quota || !provider.supportsQuota {
          HStack(spacing: 14) {
            ForEach(model.providers.count == 1 ? [0, 1, 2] : [0, 2], id: \.self) { i in
              if summary.periods.indices.contains(i) {
                ValueCell(
                  summary: summary, period: summary.periods[i], provider: provider,
                  cost: model.page == .cost)
              }
            }
          }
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
              QuotaCell(summary: summary, row: row, color: provider.color, model: model, now: now)
                .frame(maxWidth: .infinity)
            }
          }
        }
      }.frame(height: 88)
        .id(model.page)
        .transition(
          reduceMotion
            ? .identity
            : .asymmetric(
              insertion: .opacity.combined(with: .offset(x: model.pageDirection * 12)),
              removal: .opacity.combined(with: .offset(x: -model.pageDirection * 8)))
        )
        .clipped()
    }
    .frame(maxWidth: .infinity)
  }
}

private struct SessionCard: View {
  let session: MeterSummary.LiveSession
  let summary: MeterSummary
  let now: Date
  let prominent: Bool
  let fixedTime: Bool
  private var platform: String { session.tool?.displayName ?? session.provider }
  private var quota: String {
    guard let limit = session.tool?.limits(summary, at: now).first else { return "—" }
    return summary.quotaDisplay.label(limit.percent)
  }
  private var statusColor: Color {
    switch session.state {
    case .thinking: return Color(red: 0.78, green: 0.69, blue: 1)
    case .streaming: return Color(red: 0.49, green: 0.90, blue: 1)
    case .completed: return Ink.mint
    case .stopped: return Ink.soft
    }
  }
  var body: some View {
    let model = session.model.trimmingCharacters(in: .whitespacesAndNewlines)
    let title = model.isEmpty ? platform : model
    HStack(spacing: 13) {
      HStack(spacing: 8) {
        SessionLight(state: session.state)
        if let tool = session.tool {
          IslandIcon(provider: tool, size: prominent ? 36 : 28)
        } else {
          Image(systemName: "terminal").frame(width: 28)
        }
      }
      VStack(alignment: .leading, spacing: prominent ? 16 : 7) {
        HStack(spacing: 8) {
          Text(verbatim: title).font(.system(size: prominent ? 17 : 14, weight: .semibold))
            .lineLimit(2).minimumScaleFactor(0.86).truncationMode(.middle)
            .layoutPriority(1).help(title)
          if title != platform {
            Text(verbatim: platform).foregroundStyle(Ink.soft).fixedSize()
          }
          Spacer(minLength: 3)
          Group {
            if session.state.running && !fixedTime {
              // Only the elapsed label ticks. Leave the rest of the panel alone.
              TimelineView(.periodic(from: .now, by: 1)) { context in
                Text(verbatim: session.duration(context.date))
              }
            } else {
              Text(verbatim: session.duration(now))
            }
          }.foregroundStyle(Ink.soft).fixedSize()
        }
        HStack(spacing: 15) {
          Text(session.statusText).foregroundStyle(statusColor)
          Label(session.rateText ?? "—", systemImage: "speedometer")
          Spacer(minLength: 0)
          Label(quota, systemImage: "chart.pie")
          Text(verbatim: session.totalText).foregroundStyle(.white).fontWeight(.semibold)
        }.foregroundStyle(Ink.soft).minimumScaleFactor(0.78)
      }
    }.lineLimit(1).font(.system(size: prominent ? 14 : 12, weight: .medium)).monospacedDigit()
      .padding(.horizontal, prominent ? 22 : 15).frame(height: prominent ? 136 : 76)
      .background(
        .white.opacity(session.state.running ? 0.085 : 0.055),
        in: RoundedRectangle(cornerRadius: 13)
      )
      .overlay {
        if session.state.running {
          IslandAura(style: .card).allowsHitTesting(false).accessibilityHidden(true)
        }
      }.accessibilityElement(children: .combine)
  }
}

private struct SessionList: View {
  let sessions: [MeterSummary.LiveSession]
  let summary: MeterSummary
  let now: Date
  let fixedTime: Bool
  var body: some View {
    if sessions.isEmpty {
      Label(tr("暂无会话"), systemImage: "rectangle.stack").foregroundStyle(Ink.soft)
        .frame(maxWidth: .infinity)
    } else if sessions.count == 1, let first = sessions.first {
      SessionCard(session: first, summary: summary, now: now, prominent: true, fixedTime: fixedTime)
    } else {
      ScrollView {
        LazyVStack(spacing: 8) {
          ForEach(sessions.indices, id: \.self) { index in
            SessionCard(
              session: sessions[index], summary: summary, now: now,
              prominent: false, fixedTime: fixedTime)
          }
        }.padding(.vertical, 8)
      }.scrollBounceBehavior(.basedOnSize)
        .mask(
          LinearGradient(
            stops: [
              .init(color: .clear, location: 0), .init(color: .white, location: 0.04),
              .init(color: .white, location: 0.91), .init(color: .clear, location: 1),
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
      if model.page == .quota {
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
      } else if model.page == .live {
        ForEach(model.providers, id: \.self) { provider in
          if let row = provider.limits(summary, at: now).first {
            Button {
              model.page = .quota
            } label: {
              HStack(spacing: 5) {
                IslandIcon(provider: provider, size: 14)
                Text(summary.quotaDisplay.label(row.percent)).monospacedDigit()
              }
            }
            .buttonStyle(IslandChipStyle(selected: true))
            .accessibilityLabel(
              provider.displayName + " " + summary.quotaDisplay.label(row.percent)
            )
            .help(
              provider.displayName + " · " + row.islandTitle + " · "
                + tr("{0} 重置", summary.clock(row.reset, date: true)))
          }
        }
      } else if let day = summary.periods.first {
        let total =
          model.page == .tokens
          ? MeterSummary.compact(day.tokens) + " Token" : summary.money(day.amount)
        Text(tr("今日全部平台  ") + total).foregroundStyle(Ink.soft)
          .font(.system(size: 12, weight: .medium)).monospacedDigit().lineLimit(1)
      }
    }.frame(height: 29)
  }
}

private struct IslandBottom: View {
  @ObservedObject var data: MeterBar
  @ObservedObject var model: IslandModel
  let summary: MeterSummary
  var body: some View {
    HStack(spacing: 3) {
      if model.page == .quota {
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
      } else if model.page == .live {
        let running = model.sessions.filter { $0.state.running }.count
        let done = model.sessions.filter { $0.state == .completed }.count
        Text(tr("{0} 运行中 · {1} 已完成", running, done))
          .font(.system(size: 12, weight: .medium)).monospacedDigit().foregroundStyle(Ink.soft)
      } else {
        Text(model.page == .cost ? tr("按 API 单价折算 · 仅计已定价用量") : tr("按请求去重 · 含缓存 Token"))
          .font(.system(size: 11.5, weight: .medium)).foregroundStyle(Ink.soft)
      }
      Spacer(minLength: 3)
      if data.failed {
        Label(tr("同步异常"), systemImage: "exclamationmark.triangle.fill").foregroundStyle(Ink.warning)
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
        if model.page == .live {
          SessionList(sessions: model.sessions, summary: summary, now: now, fixedTime: fixedTime)
        } else {
          HStack(spacing: 19) {
            ForEach(model.providers, id: \.self) { tool in
              if tool != model.providers.first {
                Rectangle().fill(Ink.line).frame(width: 1, height: 112)
              }
              IslandColumn(provider: tool, summary: summary, model: model, now: now) {
                data.openWindow(tool.target)
              }
            }
          }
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
      } else if pose.phase == .idle || (pose.phase == .expanded && model.page != .quota) {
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
    .overlay(alignment: .bottom) {
      if !expanded && pose.active.contains(where: { model.session(for: $0)?.state.running == true })
      {
        IslandAura(style: .lip)
          .frame(height: layout.hasNotch ? min(6, bounds.height - layout.topBand) : 6)
          .opacity(model.pulse ? 1 : 0.83).allowsHitTesting(false).accessibilityHidden(true)
      }
    }
    .animation(reduceMotion ? nil : .smooth(duration: 0.32), value: model.pulse)
    if fixedPose != nil {
      content
    } else {
      content.background { IslandStillGlass(pose: pose).allowsHitTesting(false) }.clipShape(shape)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
  }
  @ViewBuilder private func wings(now: Date, layout: IslandPlacement) -> some View {
    let peek = pose.phase == .preview
    if let first = pose.active.first {
      let solo = pose.active.count == 1
      let left = IslandWing(
        provider: first, session: model.session(for: first), data: data.summary, now: now,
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
              provider: second, session: model.session(for: second), data: data.summary, now: now,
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
            .foregroundStyle(IslandProvider.codex.color)
          Text("Argus AI Usage").font(.system(size: 14, weight: .semibold)).tracking(-0.25)
        }.frame(minHeight: 27)
      }.buttonStyle(.plain).help(tr("收起灵动岛"))
      Spacer(minLength: 0)
      let pinned = model.preferencesConfig.mode == .pinned
      let pinLabel = tr(pinned ? "切换到实时模式" : "切换到固定模式")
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
      if let session = model.session(for: provider), session.state.running {
        return provider.displayName + " " + session.statusText + " " + (session.rateText ?? "")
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
