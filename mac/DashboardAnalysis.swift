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
          controls
          if live { watchStatus }
          if let insights = model.insights, !insights.isEmpty { observations(insights) }
          summary(wide: wide)
          if let points = model.points, !points.isEmpty { history(points) }
          if let parts = model.parts, !model.entries.isEmpty, !parts.isEmpty {
            composition(parts, wide: wide)
          }
          if model.page == 3 { budgetCard(model.budgets ?? []) }
          breakdown(wide: wide, narrow: size.size.width < 620)
          if model.page == 1 {
            HStack {
              Button(tr("管理数据源")) { action("pane", "sources") }
              Button(tr("手动记账")) { action("page", "4") }
              Button(tr("导入与备份")) { action("pane", "backup") }
            }
          }
        }.padding(.horizontal, 22).padding(.vertical, 18).frame(maxWidth: 1450).frame(
          maxWidth: .infinity)
      }.id(model.page)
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

  private var watchStatus: some View {
    HStack {
      Circle().fill(model.watching == true ? Color.green : Color.secondary).frame(
        width: 9, height: 9)
      Text(tr(model.watching == true ? "监听已授权的日志目录" : "当前没有启用的数据来源"))
      Spacer()
      Button(tr("管理数据源")) { action("pane", "sources") }.buttonStyle(.link)
    }
  }

  private func observations(_ insights: [String]) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      Label(tr("本地分析"), systemImage: "lightbulb").font(.dashboardSection)
      ForEach(insights, id: \.self) { insight in
        Text(insight).font(.system(size: 14)).fixedSize(horizontal: false, vertical: true)
      }
    }.dashboardCard()
  }

  private func summary(wide: Bool) -> some View {
    LazyVGrid(
      columns: Array(repeating: GridItem(.flexible(), spacing: 16), count: wide ? 4 : 2),
      spacing: 18
    ) {
      ForEach(model.metrics.indices, id: \.self) { index in
        let metric = model.metrics[index]
        VStack(alignment: .leading, spacing: 8) {
          HStack(spacing: 6) {
            Text(metric.title).font(.dashboardTitle).lineLimit(2).minimumScaleFactor(0.85)
            if index == (live ? 1 : 2) { DashboardBadge(tr("估算")).fixedSize() }
          }.frame(minHeight: 21)
          Text(metric.value).font(.dashboardKPI)
            .lineLimit(1).minimumScaleFactor(0.66).help(metric.value)
        }.frame(maxWidth: .infinity, alignment: .leading)
          .padding(.leading, index % (wide ? 4 : 2) == 0 ? 0 : 12)
          .overlay(alignment: .leading) {
            if index % (wide ? 4 : 2) != 0 { Rectangle().fill(.quaternary).frame(width: 1) }
          }
      }
    }.dashboardCard()
  }

  private func history(_ points: [Model.Point]) -> some View {
    let idle = live && points.allSatisfy { $0.value == 0 }
    return VStack(alignment: .leading, spacing: 12) {
      HStack {
        heading(tr(live ? "最近 60 秒" : "用量趋势"))
        Spacer()
        if !idle { Text("Token").foregroundStyle(.secondary) }
      }
      if idle {
        HStack(spacing: 14) {
          DashboardDivider()
          Text(tr("最近 60 秒未记录到 Token")).foregroundStyle(.secondary)
            .multilineTextAlignment(.center).layoutPriority(1)
          DashboardDivider()
        }.padding(.vertical, 10)
      } else {
        historyChart(points)
      }
      if live {
        Text(tr("按记录时间排序 · 日志无法确认 Agent 是否持续运行")).font(.callout).foregroundStyle(.secondary)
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
          .foregroundStyle(live ? Color.teal : Color.blue)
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
    let colors: [Color] = [.blue, .teal, .indigo, .orange]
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
              Text(parts[i].name).foregroundStyle(.secondary)
              Text(parts[i].label).font(.system(size: 16, weight: .medium, design: .rounded))
            }
            Spacer(minLength: 0)
          }
        }
      }
    }.dashboardCard()
  }

  private func budgetCard(_ budgets: [Model.Budget]) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack {
        heading(tr("项目月预算"))
        Spacer()
        Button(tr(budgets.isEmpty ? "设置预算" : "编辑预算")) { action("advanced", "") }.buttonStyle(.link)
      }
      Text(tr("按本机项目标识计算当月 API 等效费用，达到 ") + model.budgetThreshold + tr("% 时在右上角提醒。未计价记录和订阅费不计入。"))
        .foregroundStyle(.secondary)
      ForEach(budgets.indices, id: \.self) { i in
        let budget = budgets[i]
        HStack {
          Text(budget.name).fontWeight(.medium)
          Spacer()
          Text(budget.value)
          Text(budget.label).foregroundStyle(budget.warning ? Color.orange : Color.secondary)
        }
        DashboardMeterBar(
          value: min(1, max(0, budget.fraction)), tint: budget.warning ? .orange : .blue)
        if !budget.missing.isEmpty { Text(budget.missing).foregroundStyle(.secondary) }
      }
    }.dashboardCard()
  }

  private func breakdown(wide: Bool, narrow: Bool) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        heading(model.title)
        Spacer()
        DashboardBadge("\(model.entries.count) / \(model.total)")
      }.padding(.horizontal, 18).padding(.vertical, 15)
      if model.entries.isEmpty {
        Text(tr("所选时段暂无记录")).foregroundStyle(.secondary)
          .frame(maxWidth: .infinity, minHeight: 105)
      } else {
        if narrow {
          ScrollView(.horizontal) { usageTable(wide: false).frame(width: 576) }
        } else {
          usageTable(wide: wide)
        }
        if model.total > model.entries.count {
          DashboardDivider()
          Button(tr("查看全部")) { action("advanced", "") }.buttonStyle(.link)
            .padding(.horizontal, 18).padding(.vertical, 12)
        }
      }
    }.dashboardCard(padding: 0)
  }

  private func usageTable(wide: Bool) -> some View {
    VStack(spacing: 0) {
      HStack(spacing: 12) {
        Text(model.column).frame(maxWidth: .infinity, alignment: .leading)
        Text("Token").frame(width: 106, alignment: .trailing)
        if wide && !live {
          Text(tr(report ? "请求次数" : "计价覆盖率")).frame(width: 112, alignment: .trailing)
        }
        Text(tr("API 等效")).frame(width: 112, alignment: .trailing)
        Text(tr(live ? "时间" : report ? "实际支出" : "请求次数")).frame(
          width: live ? 126 : 96, alignment: .trailing)
        Color.clear.frame(width: 9, height: 1)
      }
      .font(.callout.weight(.semibold)).foregroundStyle(.secondary)
      .padding(.horizontal, 18).padding(.vertical, 9).dashboardTableHeader()
      ForEach(model.entries) { row in
        if row.id != model.entries.first?.id { DashboardDivider().padding(.horizontal, 18) }
        DashboardHoverRow { entry(row, wide: wide) }
      }
    }
  }

  private func entry(_ row: Model.Entry, wide: Bool) -> some View {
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
          Image(systemName: "folder").font(.title3).foregroundStyle(.secondary)
        } else if !report {
          DashboardBrand(name: row.name, size: 23)
        }
        VStack(alignment: .leading, spacing: 4) {
          Text(row.name).font(.dashboardTitle).lineLimit(2).fixedSize(
            horizontal: false, vertical: true)
          if !row.subtitle.isEmpty {
            Text(row.subtitle).foregroundStyle(.secondary).font(.callout).lineLimit(2)
          }
        }.frame(maxWidth: .infinity, alignment: .leading).help(row.name + " " + row.subtitle)
        VStack(alignment: .trailing, spacing: 6) {
          Text(row.tokens).fontWeight(.semibold).frame(maxWidth: .infinity, alignment: .trailing)
          if !live && !report {
            DashboardMeterBar(
              value: row.fraction, tint: row.name == "Claude Code" ? .orange : .blue)
          }
        }.frame(width: 106)
        if wide && !live {
          Text(row.detail).frame(width: 112, alignment: .trailing).foregroundStyle(.secondary)
        }
        Text(row.amount).frame(width: 112, alignment: .trailing)
        Text(row.extra).frame(width: live ? 126 : 96, alignment: .trailing)
        Image(systemName: "chevron.right").foregroundStyle(.tertiary).frame(width: 9)
      }.padding(.horizontal, 18).padding(.vertical, 12).contentShape(Rectangle())
    }.buttonStyle(.plain)
  }
}
