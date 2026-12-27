import Charts
import SwiftUI

struct DashboardAnalysisData: Decodable {
  struct Metric: Decodable { let title, value: String }
  struct Entry: Decodable, Identifiable {
    let id, name, subtitle, tokens, amount, extra, detail: String
    let fraction: Double
  }
  struct Point: Decodable {
    let label: String
    let value: Double
  }
  struct Part: Decodable {
    let name, label: String
    let value: Double
  }
  struct Budget: Decodable {
    let name, value, label, missing: String
    let warning: Bool
    let fraction: Double
  }
  let page, total: Int
  let title, column, advanced, currency, preset, range: String
  let filtered: Bool
  let budgetThreshold: String
  let metrics: [Metric]
  let entries: [Entry]
  let budgets: [Budget]?
  let insights: [String]?
  let watching: Bool?
  let points: [Point]?
  let parts: [Part]?
}

struct DashboardAnalysis: View {
  typealias Model = DashboardAnalysisData
  let model: Model
  let action: (String, String) -> Void
  var pageID: String = ""
  var sessions: [MeterSummary.LiveSession] = []
  var activityEnabled = true
  private var budgetPage: Bool { pageID == "budgets" }
  private var live: Bool { model.page == 5 }
  private var report: Bool { model.page == 6 }
  private var periods: [String] {
    ["今天", "昨天", "本周", "最近 7 天", "最近 14 天", "最近 30 天", "本月", "全部历史", "自定义"]
  }
  private var advancedIcon: String {
    switch model.page {
    case 3: "folder.badge.gearshape"
    case 6: "square.and.arrow.up"
    default: "slider.horizontal.3"
    }
  }
  var body: some View {
    GeometryReader { size in
      let wide = size.size.width >= 814
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          if budgetPage {
            budgetCard(model.budgets ?? [])
          } else {
            controls
            if live { liveCard(compact: size.size.width < 680) }
            if let insights = model.insights, !insights.isEmpty { observations(insights) }
            summary(wide: size.size.width >= 732, compact: size.size.width < 900)
            if let points = model.points, !points.isEmpty { history(points) }
            if let parts = model.parts, !model.entries.isEmpty, !parts.isEmpty {
              composition(parts, wide: wide)
            }
            breakdown(wide: wide, narrow: size.size.width < 620)
            if model.page == 1 {
              HStack {
                Button(tr("管理数据源")) { action("pane", "sources") }
                Button(tr("手动记账")) { action("page", "4") }
                Button(tr("导入与备份")) { action("pane", "backup") }
              }
            }
          }
        }.padding(.horizontal, 22).padding(.vertical, 18).frame(maxWidth: 1450).frame(
          maxWidth: .infinity)
      }.id(pageID.isEmpty ? String(model.page) : pageID)
    }.monospacedDigit().dashboardCanvas()
  }

  private func heading(_ text: String) -> some View {
    Text(text).font(.dashboardSection)
  }

  private var controls: some View {
    HStack {
      if !live {
        Menu {
          ForEach(periods, id: \.self) { item in
            Button {
              action("period", item)
            } label: {
              if item == model.preset {
                Label(tr(item), systemImage: "checkmark")
              } else {
                Text(tr(item))
              }
            }
          }
        } label: {
          Label(model.preset == "自定义" ? model.range : tr(model.preset), systemImage: "calendar")
        }.fixedSize().help(model.range)
      }
      Menu {
        ForEach(["USD", "CNY", "MYR"], id: \.self) { currency in
          Button {
            action("currency", currency)
          } label: {
            if currency == model.currency {
              Label(currency, systemImage: "checkmark")
            } else {
              Text(currency)
            }
          }
        }
      } label: {
        Label(model.currency, systemImage: "banknote")
      }.fixedSize()
      Spacer()
      if model.filtered {
        Image(systemName: "line.3.horizontal.decrease.circle.fill").help(tr("筛选条件"))
      }
      Button {
        action("advanced", "")
      } label: {
        Label(model.advanced, systemImage: advancedIcon)
      }
    }
  }

  private func liveCard(compact: Bool) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 9) {
        Text(tr("运行中")).font(.dashboardSection)
        DashboardBadge(
          String(sessions.filter { $0.state.running }.count),
          tint: sessions.contains { $0.state.running }
            ? DashboardTheme.healthy : DashboardTheme.secondary)
        Spacer()
        Button(tr("管理数据源")) { action("pane", "sources") }.buttonStyle(.plain).foregroundStyle(
          DashboardTheme.accent)
      }
      if !activityEnabled {
        HStack {
          Text(tr("灵动岛已关闭，实时会话监看已暂停。")).foregroundStyle(DashboardTheme.secondary)
          Spacer()
          Button(tr("灵动岛与顶栏")) { action("goto", "island") }.buttonStyle(.link)
        }.dashboardWell()
      } else if sessions.isEmpty {
        HStack(spacing: 8) {
          Image(systemName: "waveform.path.ecg")
          Text(tr("暂无会话"))
        }.foregroundStyle(DashboardTheme.secondary).dashboardWell()
      } else {
        ForEach(sessions.indices, id: \.self) { i in
          if i > 0 { DashboardDivider() }
          DashboardSessionRow(session: sessions[i], compact: compact)
        }
      }
      HStack(spacing: 7) {
        Circle().fill(model.watching == true ? DashboardTheme.healthy : DashboardTheme.secondary)
          .frame(width: 7, height: 7).accessibilityHidden(true)
        Text(tr(model.watching == true ? "监听已授权的日志目录" : "当前没有启用的数据来源"))
          .font(.callout).foregroundStyle(DashboardTheme.secondary)
      }
    }.dashboardCard()
  }

  private func observations(_ insights: [String]) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      Label(tr("本地分析"), systemImage: "lightbulb").font(.dashboardSection)
      ForEach(insights, id: \.self) { insight in
        Text(insight).font(.system(size: 14)).fixedSize(horizontal: false, vertical: true)
      }
    }.dashboardCard()
  }

  private func summary(wide: Bool, compact: Bool) -> some View {
    let icons =
      live
      ? ["waveform.path.ecg", "function", "person.2", "network"]
      : [
        "square.stack.3d.up", "waveform.path.ecg", "function",
        report ? "wallet.bifold" : model.page == 3 ? "person.2" : "checkmark.circle",
      ]
    let colors =
      live
      ? [
        DashboardTheme.token, DashboardTheme.estimate, DashboardTheme.healthy,
        DashboardTheme.warning,
      ]
      : [
        DashboardTheme.token, DashboardTheme.healthy, DashboardTheme.estimate,
        DashboardTheme.warning,
      ]
    return DashboardMetricGrid(count: model.metrics.count, wide: wide) { i in
      let metric = model.metrics[i]
      // Live cards count running agents; this KPI counts distinct sessions
      // with recorded usage in the trailing minute, including finished ones.
      let title = live && i == 2 ? tr("会话数") + " / " + tr("分钟") : metric.title
      DashboardMetricCard(
        title: title, value: metric.value,
        icon: icons.indices.contains(i) ? icons[i] : "chart.bar",
        tint: colors[i % colors.count], estimateLabel: i == (live ? 1 : 2) ? tr("估算") : nil,
        compact: compact
      ) {
        EmptyView()
      }
    }
  }

  private func history(_ points: [Model.Point]) -> some View {
    let idle = live && points.allSatisfy { $0.value == 0 }
    return VStack(alignment: .leading, spacing: 12) {
      HStack {
        heading(tr(live ? "最近 60 秒" : "用量趋势"))
        Spacer()
        if !idle { Text("Token").foregroundStyle(DashboardTheme.secondary) }
      }
      if idle {
        HStack(spacing: 14) {
          DashboardDivider()
          Text(tr("最近 60 秒未记录到 Token")).foregroundStyle(DashboardTheme.secondary)
            .multilineTextAlignment(.center).layoutPriority(1)
          DashboardDivider()
        }.padding(.vertical, 10)
      } else {
        historyChart(points)
      }
    }.dashboardCard()
  }

  private func historyChart(_ points: [Model.Point]) -> some View {
    let step = max(1, Int(ceil(Double(points.count) / 6)))
    return Chart {
      ForEach(points.indices, id: \.self) { index in
        let item = points[index]
        BarMark(x: .value("x", item.label), y: .value("Token", item.value), width: .ratio(0.68))
          .cornerRadius(4)
          .foregroundStyle(live ? DashboardTheme.healthy : DashboardTheme.token)
          .accessibilityLabel(item.label)
      }
    }
    .chartXAxis {
      AxisMarks { mark in
        if mark.index % step == 0, let label = mark.as(String.self) {
          AxisValueLabel { Text(label) }
        }
      }
    }
    .chartYAxis {
      AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { mark in
        AxisGridLine(stroke: StrokeStyle(dash: [3, 4]))
        if let value = mark.as(Double.self) {
          AxisValueLabel { Text(MeterSummary.compact(value)) }
        }
      }
    }
    .frame(height: live ? 105 : 148)
  }

  private func composition(_ parts: [Model.Part], wide: Bool) -> some View {
    let colors = [
      DashboardTheme.token, DashboardTheme.healthy, DashboardTheme.estimate, DashboardTheme.warning,
    ]
    let total = parts.reduce(0) { $0 + $1.value }
    return VStack(alignment: .leading, spacing: 16) {
      heading(tr("Token 总量"))
      if total > 0 {
        GeometryReader { geo in
          HStack(spacing: 0) {
            ForEach(parts.indices, id: \.self) { i in
              Rectangle().fill(colors[i % 4].gradient).frame(
                width: geo.size.width * parts[i].value / total)
            }
          }.clipShape(Capsule())
        }.frame(height: 14)
      }
      LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: wide ? 4 : 2), spacing: 10)
      {
        ForEach(parts.indices, id: \.self) { i in
          HStack(alignment: .firstTextBaseline) {
            Circle().fill(colors[i % 4]).frame(width: 8, height: 8)
            VStack(alignment: .leading, spacing: 4) {
              Text(parts[i].name).foregroundStyle(DashboardTheme.secondary)
              Text(parts[i].label).font(.system(size: 16, weight: .medium, design: .rounded))
            }
            Spacer(minLength: 0)
          }
        }
      }
    }.dashboardCard()
  }

  private func budgetCard(_ budgets: [Model.Budget]) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack {
        heading(tr("项目月预算"))
        DashboardBadge(String(budgets.count))
        Spacer(minLength: 4)
        Button(tr(budgets.isEmpty ? "设置预算" : "编辑预算")) { action("advanced", "") }
          .buttonStyle(.borderedProminent)
      }
      Text(tr("按本机项目标识计算当月 API 等效费用，达到 ") + model.budgetThreshold + tr("% 时在右上角提醒。未计价记录和订阅费不计入。"))
        .foregroundStyle(DashboardTheme.secondary).fixedSize(horizontal: false, vertical: true)
      if budgets.isEmpty {
        VStack(alignment: .leading, spacing: 9) {
          Label(tr("设置项目月预算"), systemImage: "gauge.with.dots.needle.50percent").font(
            .dashboardTitle)
          Text(tr("有本机项目标识的记录后即可设置月预算。")).foregroundStyle(DashboardTheme.secondary)
        }.dashboardCard()
      } else {
        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
          Section {
            ForEach(budgets.indices, id: \.self) { i in
              if i > 0 { DashboardDivider().padding(.horizontal, 18) }
              let budget = budgets[i]
              let tint = DashboardTheme.health(usedPercent: 100 * budget.fraction)
              DashboardHoverRow {
                VStack(alignment: .leading, spacing: 10) {
                  HStack(alignment: .firstTextBaseline) {
                    if budget.warning {
                      Image(systemName: "bell.badge.fill").foregroundStyle(DashboardTheme.warning)
                        .accessibilityLabel(tr("额度提醒阈值（%）") + " " + model.budgetThreshold)
                    }
                    Text(budget.name).font(.dashboardTitle).fixedSize(
                      horizontal: false, vertical: true)
                    Spacer(minLength: 6)
                    Text(budget.value).fontWeight(.medium)
                    Text(budget.label).fontWeight(.semibold).foregroundStyle(tint)
                      .frame(width: 72, alignment: .trailing)
                  }
                  DashboardMeterBar(value: budget.fraction, tint: tint)
                  if !budget.missing.isEmpty {
                    Text(budget.missing).foregroundStyle(DashboardTheme.secondary)
                  }
                }.padding(.horizontal, 18).padding(.vertical, 14)
              }
            }
          } header: {
            HStack {
              Text(tr("项目"))
              Spacer()
              Text(tr("API 等效费用") + " / " + tr("月预算"))
              Text(tr("已用")).frame(width: 72, alignment: .trailing)
            }.font(.callout.weight(.semibold)).foregroundStyle(DashboardTheme.secondary)
              .padding(.horizontal, 18).padding(.vertical, 11).dashboardTableHeader()
          }
        }.dashboardCard(padding: 0)
      }
      Text(tr("预算每个自然月重新统计，按设置中的时区计算。仅用于提醒，不会限制调用。"))
        .font(.callout).foregroundStyle(DashboardTheme.secondary)
    }
  }

  private func breakdown(wide: Bool, narrow: Bool) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        heading(model.title)
        Spacer()
        DashboardBadge("\(model.entries.count) / \(model.total)")
      }.padding(.horizontal, 18).padding(.vertical, 15)
      if model.entries.isEmpty {
        Text(tr("所选时段暂无记录")).foregroundStyle(DashboardTheme.secondary)
          .frame(maxWidth: .infinity, minHeight: 105)
      } else {
        LazyVStack(spacing: 0, pinnedViews: [.sectionHeaders]) {
          Section {
            ForEach(model.entries) { row in
              if row.id != model.entries.first?.id { DashboardDivider().padding(.horizontal, 18) }
              DashboardHoverRow { entry(row, wide: wide, narrow: narrow) }
            }
          } header: {
            tableHeader(wide: wide, narrow: narrow)
          }
        }
        if model.total > model.entries.count {
          DashboardDivider()
          Button(tr("查看全部")) { action("advanced", "") }.buttonStyle(.plain).foregroundStyle(
            DashboardTheme.accent
          )
          .padding(.horizontal, 18).padding(.vertical, 12)
        }
      }
    }.dashboardCard(padding: 0)
  }

  private var detailLabel: String { tr(live ? "时间" : report ? "实际支出" : "请求次数") }

  private func tableHeader(wide: Bool, narrow: Bool) -> some View {
    HStack(spacing: 12) {
      Text(model.column).frame(maxWidth: .infinity, alignment: .leading)
      Text("Token").frame(width: narrow ? 76 : 106, alignment: .trailing)
      if wide && !live {
        Text(tr(report ? "请求次数" : "计价覆盖率")).frame(width: 112, alignment: .trailing)
      }
      Text(tr("API 等效")).frame(width: narrow ? 85 : 112, alignment: .trailing)
      if !narrow { Text(detailLabel).frame(width: live ? 126 : 96, alignment: .trailing) }
      Color.clear.frame(width: 9, height: 1)
    }
    .font(.callout.weight(.semibold)).foregroundStyle(DashboardTheme.secondary)
    .padding(.horizontal, 18).padding(.vertical, 10).dashboardTableHeader()
  }

  private func entry(_ row: Model.Entry, wide: Bool, narrow: Bool) -> some View {
    Button {
      if live {
        action("detail", row.id)
      } else if model.page == 1 {
        action("showPlatform", row.name)
      } else {
        action("advanced", "")
      }
    } label: {
      HStack(spacing: 12) {
        if model.page == 3 {
          Image(systemName: "folder").font(.title3).foregroundStyle(DashboardTheme.secondary)
        } else if !report {
          DashboardBrand(name: row.name, size: 23)
        }
        VStack(alignment: .leading, spacing: 4) {
          Text(row.name).font(.dashboardTitle).fixedSize(
            horizontal: false, vertical: true)
          if !row.subtitle.isEmpty {
            Text(row.subtitle).foregroundStyle(DashboardTheme.secondary).font(.callout)
              .fixedSize(horizontal: false, vertical: true)
          }
          if narrow {
            Text(detailLabel + " · " + row.extra).font(.callout).foregroundStyle(
              DashboardTheme.secondary
            )
            .fixedSize(horizontal: false, vertical: true)
          }
        }.frame(maxWidth: .infinity, alignment: .leading).help(row.name + " " + row.subtitle)
        VStack(alignment: .trailing, spacing: 6) {
          Text(row.tokens).fontWeight(.semibold).frame(maxWidth: .infinity, alignment: .trailing)
          if !live && !report {
            DashboardMeterBar(
              value: row.fraction, tint: dashboardProviderColor(row.name), height: 4)
          }
        }.frame(width: narrow ? 76 : 106)
        if wide && !live {
          Text(row.detail).frame(width: 112, alignment: .trailing).foregroundStyle(
            DashboardTheme.secondary)
        }
        Text(row.amount).fontWeight(.medium).lineLimit(1).minimumScaleFactor(0.74)
          .frame(width: narrow ? 85 : 112, alignment: .trailing)
        if !narrow { Text(row.extra).frame(width: live ? 126 : 96, alignment: .trailing) }
        Image(systemName: "chevron.right").foregroundStyle(.tertiary).frame(width: 9)
      }.padding(.horizontal, 18).padding(.vertical, 12).contentShape(Rectangle())
    }.buttonStyle(.plain)
  }
}

// Sessions come directly from IslandModel. Let the system update only the
// clock label while the session is running. No new poller or independent TTL.
private struct DashboardSessionRow: View {
  let session: MeterSummary.LiveSession
  let compact: Bool

  private var status: (label: String, symbol: String, color: Color) {
    switch session.state {
    case .thinking: return (tr("思考中"), "ellipsis.circle", DashboardTheme.token)
    case .streaming: return (tr("生成中"), "waveform", DashboardTheme.healthy)
    case .completed: return (tr("已完成"), "checkmark.circle", DashboardTheme.healthy)
    case .waiting: return (tr("待命中"), "circle.fill", DashboardTheme.secondary)
    case .stopped: return (tr("已暂停"), "pause.circle", DashboardTheme.secondary)
    }
  }

  var body: some View {
    let layout =
      compact
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
      : AnyLayout(HStackLayout(spacing: 18))
    layout {
      HStack(spacing: 10) {
        DashboardBrand(name: session.provider, size: 24)
        VStack(alignment: .leading, spacing: 3) {
          Text(session.model.isEmpty ? session.provider : session.model)
            .font(.dashboardTitle).fixedSize(horizontal: false, vertical: true)
          if !session.model.isEmpty {
            Text(session.provider).font(.callout).foregroundStyle(DashboardTheme.secondary)
          }
        }
        Spacer(minLength: 0)
        Label(status.label, systemImage: status.symbol)
          .font(.callout.weight(.medium)).foregroundStyle(status.color).fixedSize()
      }
      HStack(spacing: 12) {
        HStack(spacing: 5) {
          Image(systemName: "speedometer").foregroundStyle(DashboardTheme.secondary)
          Text(rate)
        }.frame(width: compact ? nil : 112, alignment: .trailing)
        if compact { Spacer(minLength: 4) }
        Text(MeterSummary.compact(session.sessionTokens) + " tok")
          .fontWeight(.medium).frame(width: compact ? nil : 105, alignment: .trailing)
        duration.frame(width: 68, alignment: .trailing).foregroundStyle(DashboardTheme.secondary)
      }.font(.callout.monospacedDigit())
    }.padding(.vertical, 4).accessibilityElement(children: .combine)
  }

  private var rate: String {
    guard let rate = session.tokensPerSecond, rate.isFinite, rate > 0 else { return "— tok/s" }
    let value = rate < 0.1 ? "<0.1" : String(format: rate < 10 ? "%.1f" : "%.0f", rate)
    return value + " tok/s"
  }

  @ViewBuilder private var duration: some View {
    let elapsed = max(0, session.elapsedSeconds)
    let start = session.updatedAt / 1000 - elapsed
    let end = session.workEnd / 1000
    if session.state.running && start <= end {
      Text(
        timerInterval: Date(timeIntervalSince1970: start)...Date(timeIntervalSince1970: end),
        countsDown: false
      )
      .multilineTextAlignment(.trailing)
    } else {
      let seconds = Int(min(elapsed, 31_536_000))
      Text(
        seconds >= 3600
          ? String(format: "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
          : String(format: "%02d:%02d", seconds / 60, seconds % 60))
    }
  }
}
