import Charts
import SwiftUI

// The dashboard bridge supplies only the current view's aggregates, the account
// windows verified by the official tools and six recent events.
struct DashboardOverviewData: Decodable {
  struct Choice: Decodable, Identifiable { let id, label: String }
  struct Account: Decodable {
    struct Limit: Decodable {
      let label, text, alternate, reset: String
      let value: Double
      let warning: Bool
    }
    let name, plan, status, message, today: String
    let hasUsage: Bool
    let limits: [Limit]
  }
  struct Metric: Decodable { let title, value, caption, hint: String }
  struct Series: Decodable {
    let name: String
    struct Values: Decodable {
      let total, requests, cost: Double
      init(from decoder: Decoder) throws {
        var values = try decoder.unkeyedContainer()
        total = try values.decode(Double.self)
        requests = try values.decode(Double.self)
        cost = try values.decode(Double.self)
      }
      subscript(metric: Int) -> Double { metric == 2 ? cost : metric == 1 ? requests : total }
    }
    let points: [Values]
  }
  struct Slice: Decodable {
    let name, share, label: String
    let value: Double
  }
  struct Activity: Decodable, Identifiable { let id, time, name, model, tokens, equiv: String }
  struct Gap: Decodable { let name, total, rows, reason: String }
  let accounts: [Account]
  let quota, currency, platform, device, syncNote, period, range, notice: String
  let platforms, devices, periods, ticks: [Choice]
  let metrics: [Metric]
  let series: [Series]
  let models: Bool
  let distribution: [Slice]
  let recent: [Activity]
  let coverage: Double
  let coverageLabel, gaps: String
  let missing: [Gap]
}

// Keep the property wrapper available when building with standalone Command Line Tools.
private typealias OverviewState<Value> = SwiftUI.State<Value>
struct DashboardBrand: View {
  let name: String
  let size: CGFloat
  @Environment(\.colorScheme) private var scheme
  private var key: String? {
    let lower = name.lowercased()
    if lower.contains("claude") || lower.contains("anthropic") { return "claude" }
    if lower.contains("codex") { return "codex" }
    if lower.contains("gpt-") || lower.contains("openai") { return "openai" }
    if lower.contains("zcode") || lower.contains("glm") || lower.contains("智谱") { return "zhipu" }
    if lower.contains("silicon") { return "siliconcloud" }
    if lower.contains("豆包") || lower.contains("火山") { return "doubao" }
    if lower.contains("月之暗面") { return "kimi" }
    if lower.contains("百炼") || lower.contains("阿里") { return "qwen" }
    return [
      "gemini", "deepseek", "qwen", "kimi", "opencode", "zhipu", "openrouter", "minimax", "doubao",
      "grok", "cursor", "mistral",
    ].first(where: lower.contains)
  }
  var body: some View {
    Group {
      if let key, let image = NSImage(named: key) {
        let backed =
          scheme == .dark && ["kimi", "opencode", "openai", "grok", "cursor"].contains(key)
        Image(nsImage: image).renderingMode(.original).resizable().interpolation(.high)
          .scaledToFit()
          .padding(backed ? 2 : 0)
          .background(backed ? Color.white : .clear, in: RoundedRectangle(cornerRadius: 4))
      } else {
        Image(systemName: "cube").foregroundStyle(.secondary)
      }
    }.frame(width: size, height: size).accessibilityHidden(true)
  }
}

private let tangerine = Color(red: 0.89, green: 0.40, blue: 0.22)
private let ocean = Color(red: 0.18, green: 0.48, blue: 0.94)
func dashboardProviderColor(_ name: String, _ index: Int = 0) -> Color {
  if name == "Claude Code" { return tangerine }
  if name == "Codex" { return ocean }
  if name == "Gemini · Antigravity" { return .indigo }
  let palette: [Color] = [.teal, .purple, .pink, .indigo, .mint, .cyan, .yellow]
  return palette[index % palette.count]
}

struct DashboardOverview: View {
  typealias Model = DashboardOverviewData
  let model: Model
  let action: (String, String) -> Void
  @OverviewState private var metric = 0
  @OverviewState private var selected: Int?
  @OverviewState private var showGaps = false

  var body: some View {
    GeometryReader { geo in
      let width = min(1450, geo.size.width)
      let wide = width >= 760
      let compact = width < 900
      let aside = min(342, max(286, width * 0.32))
      let listWidth = width - 44 - (wide ? aside + 16 : 0)
      let cards =
        wide
        ? AnyLayout(HStackLayout(alignment: .top, spacing: 16))
        : AnyLayout(VStackLayout(spacing: 14))
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          HStack {
            Text(tr("账号额度")).font(.dashboardSection)
            Spacer()
            Picker(
              tr("额度显示"), selection: Binding(get: { model.quota }, set: { action("quota", $0) })
            ) {
              Text(tr("已用")).tag("used")
              Text(tr("剩余")).tag("remaining")
            }.labelsHidden().pickerStyle(.segmented).fixedSize()
          }
          cards {
            ForEach(model.accounts.prefix(2), id: \.name) { account in
              accountCard(account, compact: compact)
            }
          }
          ForEach(model.accounts.dropFirst(2), id: \.name) { account in
            accountCard(account, compact: compact)
          }
          filters.padding(.top, 5)
          if !model.notice.isEmpty {
            HStack {
              Text(model.notice)
              Spacer()
              Button(tr("管理数据源")) { action("pane", "sources") }
            }
          }
          totals(wide: wide, compact: compact)
          cards {
            trend(compact: compact)
            share(compact: compact).frame(width: wide ? aside : nil)
          }
          cards {
            activity(compact: listWidth < 620)
            coverage.frame(width: wide ? aside : nil)
          }
        }.padding(.horizontal, 22).padding(.vertical, 18).frame(maxWidth: 1450).frame(
          maxWidth: .infinity)
      }
    }
    .monospacedDigit().dashboardCanvas()
  }

  private func heading(_ title: String) -> some View {
    Text(tr(title)).font(.dashboardTitle)
  }

  private func accountCard(_ account: Model.Account, compact: Bool) -> some View {
    let tint = dashboardProviderColor(account.name, 0)
    let verified = !account.limits.isEmpty
    return VStack(alignment: .leading, spacing: compact ? 12 : 15) {
      Button {
        action("pane", "accounts")
      } label: {
        HStack(spacing: 8) {
          DashboardBrand(name: account.name, size: 22)
          Text(account.name).font(.dashboardTitle).lineLimit(1).layoutPriority(1)
          if !account.plan.isEmpty {
            DashboardBadge(account.plan)
          }
          Spacer(minLength: 4)
          Image(systemName: verified ? "checkmark.circle.fill" : "person.crop.circle")
            .foregroundStyle(verified ? Color.green : Color.secondary)
          Text(account.status).font(.callout).foregroundStyle(.secondary).lineLimit(1)
            .minimumScaleFactor(0.88)
          Image(systemName: "chevron.right").foregroundStyle(.tertiary)
        }.contentShape(Rectangle())
      }.buttonStyle(.plain).help(tr("账号与额度"))
      if verified {
        let columns = Array(
          repeating: GridItem(.flexible(), spacing: 10), count: min(account.limits.count, 2))
        LazyVGrid(columns: columns, spacing: 10) {
          ForEach(account.limits.indices, id: \.self) { index in
            quotaWindow(account.limits[index], tint: tint)
          }
        }
      } else {
        VStack(alignment: .leading, spacing: 8) {
          Text(account.message).foregroundStyle(.secondary).lineLimit(2).help(account.message)
          Button(tr("连接并核实")) { action("pane", "accounts") }.buttonStyle(.link)
        }.frame(minHeight: 74, alignment: .leading).dashboardWell()
      }
      if !account.today.isEmpty {
        DashboardDivider()
        HStack {
          Button {
            action("today", account.name)
          } label: {
            HStack {
              Text(account.today)
              if account.hasUsage { Image(systemName: "chevron.right").font(.caption) }
            }
          }.buttonStyle(.plain).disabled(!account.hasUsage).lineLimit(1).minimumScaleFactor(0.86)
          Spacer(minLength: 0)
        }.foregroundStyle(.secondary).font(.callout)
      }
    }.dashboardCard(padding: compact ? 15 : 18)
  }

  private func quotaWindow(_ limit: Model.Account.Limit, tint: Color) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Text(limit.label).font(.body.weight(.medium)).lineLimit(2).help(limit.label)
        Spacer(minLength: 0)
        Text(limit.text).font(.system(size: 18, weight: .semibold, design: .rounded))
          .fixedSize()
      }
      DashboardMeterBar(value: limit.value / 100, tint: limit.warning ? .orange : tint)
        .accessibilityHidden(true)
      Text(limit.reset).font(.callout).foregroundStyle(.secondary)
        .lineLimit(1).minimumScaleFactor(0.86).help(limit.reset)
    }.dashboardWell().help(limit.alternate).accessibilityElement(children: .combine)
  }

  private func filter(
    _ items: [Model.Choice], _ key: String, _ id: String, _ symbol: String, _ title: String
  ) -> some View {
    Menu {
      ForEach(items) { item in
        Button {
          action(key, item.id)
        } label: {
          if item.id == id { Label(item.label, systemImage: "checkmark") } else { Text(item.label) }
        }
      }
    } label: {
      Label(title, systemImage: symbol)
    }.fixedSize()
  }

  private var filters: some View {
    VStack(alignment: .leading, spacing: 8) {
      ViewThatFits(in: .horizontal) {
        HStack {
          Text(tr("用量明细")).font(.dashboardSection)
          Spacer()
          scopeFilters
          timeFilters
        }
        VStack {
          HStack {
            Text(tr("用量明细")).font(.dashboardSection)
            Spacer()
            timeFilters
          }
          HStack {
            Spacer()
            scopeFilters
          }
        }
      }
      if !model.syncNote.isEmpty { Text(model.syncNote).foregroundStyle(.secondary) }
    }
  }
  private var scopeFilters: some View {
    HStack {
      if !model.devices.isEmpty {
        filter(
          model.devices, "device", model.device, "desktopcomputer",
          model.devices.first(where: { $0.id == model.device })?.label ?? tr("全部设备"))
      }
      filter(model.platforms, "platform", model.platform, "square.stack", tr(model.platform))
    }
  }
  private var timeFilters: some View {
    HStack {
      filter(
        ["USD", "CNY", "MYR"].map { Model.Choice(id: $0, label: $0) }, "currency", model.currency,
        "banknote", model.currency)
      filter(
        model.periods, "period", model.period, "calendar",
        model.period == "自定义" ? model.range : tr(model.period)
      ).help(model.range)
    }
  }

  private func totals(wide: Bool, compact: Bool) -> some View {
    let icons = ["square.stack.3d.up", "waveform.path.ecg", "function", "wallet.bifold"]
    let count = wide ? 4 : 2
    return LazyVGrid(
      columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: count),
      spacing: 18
    ) {
      ForEach(model.metrics.indices, id: \.self) { i in
        let m = model.metrics[i]
        VStack(alignment: .leading, spacing: 8) {
          HStack(spacing: 6) {
            if i != 2 {
              Image(systemName: icons.indices.contains(i) ? icons[i] : "chart.bar")
                .foregroundStyle(.secondary).accessibilityHidden(true)
            }
            Text(m.title).font(.body.weight(.medium)).lineLimit(1).minimumScaleFactor(0.84)
            if i == 2 { DashboardBadge(tr("估算")).fixedSize() }
          }.frame(minHeight: 21)
          Text(m.value).font(.dashboardKPI).foregroundStyle(.primary)
            .lineLimit(1).minimumScaleFactor(0.7)
          Group {
            if i == 3 {
              Button(m.caption) { action("page", "4") }.buttonStyle(.link)
            } else {
              Text(m.caption).foregroundStyle(.secondary)
            }
          }.lineLimit(1).allowsTightening(true).minimumScaleFactor(0.87)
            .frame(height: 16, alignment: .leading).help(m.caption)
        }.font(.callout).frame(maxWidth: .infinity, alignment: .leading)
          .padding(.leading, i % count == 0 ? 0 : 12)
          .overlay(alignment: .leading) {
            if i % count != 0 { Rectangle().fill(.quaternary).frame(width: 1) }
          }
          .help(m.hint)
      }
    }.dashboardCard(padding: compact ? 14 : 18)
  }

  private func chartValue(_ value: Double) -> String {
    if metric == 2 {
      return value.formatted(
        .currency(code: model.currency).locale(Locale(identifier: AppLanguage.language)).precision(
          .fractionLength(2...4)))
    }
    return MeterSummary.compact(value)
  }

  private var metricPicker: some View {
    Picker(tr("用量趋势"), selection: $metric) {
      Text("Token").tag(0)
      Text(tr("请求")).tag(1)
      Text(tr("等效费用")).tag(2)
    }.labelsHidden()
  }

  private func trend(compact: Bool) -> some View {
    VStack(alignment: .leading, spacing: compact ? 10 : 12) {
      HStack(spacing: 6) {
        heading("用量趋势").fixedSize()
        Spacer(minLength: 0)
        ViewThatFits(in: .horizontal) {
          metricPicker.pickerStyle(.segmented).fixedSize()
          metricPicker.pickerStyle(.segmented).controlSize(.small).fixedSize()
          metricPicker.pickerStyle(.menu).fixedSize()
        }
      }
      if model.series.isEmpty {
        empty
      } else {
        plot
        HStack(spacing: 14) {
          if let selected, model.ticks.indices.contains(selected) {
            Text(model.ticks[selected].label).foregroundStyle(.secondary)
          }
          ForEach(model.series.indices, id: \.self) { i in
            let series = model.series[i]
            HStack(spacing: 4) {
              Circle().fill(dashboardProviderColor(series.name, i)).frame(width: 8, height: 8)
              Text(series.name)
              if let selected, series.points.indices.contains(selected) {
                Text(chartValue(series.points[selected][metric])).bold()
              }
            }
          }
        }.font(.callout).lineLimit(1).minimumScaleFactor(0.8)
      }
    }.frame(height: compact ? 214 : 232).dashboardCard(padding: compact ? 14 : 18)
  }

  private var plot: some View {
    let step = max(1, Int(ceil(Double(model.ticks.count) / 5)))
    return Chart {
      ForEach(model.series.indices, id: \.self) { i in
        let series = model.series[i]
        let color = dashboardProviderColor(series.name, i)
        ForEach(series.points.indices, id: \.self) { index in
          let value = series.points[index][metric]
          // Keep every fill on the same baseline as its line, even with multiple tools.
          AreaMark(
            x: .value("x", index), y: .value("y", value),
            series: .value("s", i), stacking: .unstacked
          )
          .interpolationMethod(.monotone)
          .foregroundStyle(
            LinearGradient(
              colors: [color.opacity(0.16), color.opacity(0.015)],
              startPoint: .top, endPoint: .bottom)
          )
          .accessibilityHidden(true)
          LineMark(x: .value("x", index), y: .value("y", value), series: .value("s", i))
            .foregroundStyle(color).interpolationMethod(.monotone).lineStyle(
              StrokeStyle(lineWidth: 2.5))
          if selected == index, model.ticks.indices.contains(index) {
            PointMark(x: .value("x", index), y: .value("y", value)).foregroundStyle(color)
              .accessibilityLabel(series.name + " " + model.ticks[index].label)
          }
        }
      }
      if let selected, model.ticks.indices.contains(selected) {
        RuleMark(x: .value("x", selected)).foregroundStyle(Color.secondary.opacity(0.45))
      }
    }
    .chartXAxis {
      AxisMarks(values: Array(stride(from: 0, to: model.ticks.count, by: step))) { mark in
        if let i = mark.as(Int.self), model.ticks.indices.contains(i) {
          AxisValueLabel { Text(model.ticks[i].id) }
        }
      }
    }
    .chartYAxis {
      AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { mark in
        AxisGridLine(stroke: StrokeStyle(dash: [3, 4]))
        if let n = mark.as(Double.self) { AxisValueLabel { Text(chartValue(n)) } }
      }
    }
    .chartXSelection(value: $selected)
    .chartOverlay { proxy in
      GeometryReader { geo in
        Color.clear.contentShape(Rectangle()).onContinuousHover { phase in
          if case .active(let point) = phase, let frame = proxy.plotFrame,
            geo[frame].contains(point)
          {
            selected = proxy.value(atX: point.x - geo[frame].minX, as: Int.self)
          } else {
            selected = nil
          }
        }
      }
    }
  }

  private func share(compact: Bool) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      heading(model.models ? "模型用量占比" : "平台用量占比")
      if model.distribution.isEmpty {
        empty
      } else {
        Chart {
          ForEach(model.distribution.indices, id: \.self) { i in
            let part = model.distribution[i]
            SectorMark(
              angle: .value("Token", part.value), innerRadius: .ratio(0.76), angularInset: 1.1
            )
            .cornerRadius(4).foregroundStyle(dashboardProviderColor(part.name, i))
            .accessibilityLabel(part.name).accessibilityValue(part.share)
          }
        }.overlay {
          GeometryReader { bounds in
            VStack(spacing: 1) {
              Text(model.metrics.first?.value ?? "—")
                .font(.system(size: 18, weight: .semibold, design: .rounded))
                .lineLimit(1).minimumScaleFactor(0.65).allowsTightening(true)
              Text("Token").font(.callout).foregroundStyle(.secondary)
            }
            .frame(width: min(bounds.size.width, bounds.size.height) * 0.66)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
          }
        }.frame(maxWidth: .infinity)
        ScrollView {
          VStack(spacing: 4) {
            ForEach(model.distribution.indices, id: \.self) { i in
              let part = model.distribution[i]
              Button {
                if model.models { action("page", "2") } else { action("platform", part.name) }
              } label: {
                DashboardHoverRow {
                  HStack(spacing: 6) {
                    Circle().fill(dashboardProviderColor(part.name, i)).frame(width: 7, height: 7)
                    DashboardBrand(name: part.name, size: 15)
                    Text(part.name).lineLimit(1).truncationMode(.tail)
                      .minimumScaleFactor(0.9).layoutPriority(1)
                    Spacer(minLength: 0)
                    Text(part.label).font(.callout).foregroundStyle(.secondary)
                      .lineLimit(1).minimumScaleFactor(0.82)
                    Text(part.share).font(.callout.weight(.semibold)).fixedSize()
                  }.frame(minHeight: 20).contentShape(Rectangle())
                }
              }.buttonStyle(.plain).help(part.name)
            }
          }
        }.frame(height: CGFloat(min(3, model.distribution.count)) * 24)
      }
    }.frame(height: compact ? 214 : 232).dashboardCard(padding: compact ? 14 : 18)
  }

  private var empty: some View {
    Text(tr("所选时段暂无记录")).foregroundStyle(.secondary).frame(
      maxWidth: .infinity, maxHeight: .infinity)
  }

  private func activity(compact: Bool) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        heading("最新活动")
        Spacer()
        Button(tr("明细")) { action("page", "5") }.buttonStyle(.link)
      }.padding(.bottom, 8)
      if model.recent.isEmpty { empty }
      ForEach(model.recent) { row in
        if row.id != model.recent.first?.id { DashboardDivider() }
        Button {
          action("detail", row.id)
        } label: {
          DashboardHoverRow {
            activityRow(row, compact: compact)
              .padding(.vertical, 9).padding(.horizontal, 4)
              .contentShape(Rectangle())
          }
        }.buttonStyle(.plain).help(row.model)
      }
    }.frame(minHeight: 184, alignment: .top).dashboardCard()
  }

  private func activityRow(_ row: Model.Activity, compact: Bool) -> some View {
    let time = Text(row.time).font(.caption).foregroundStyle(.secondary).fixedSize()
    let name = Text(row.name).font(.body.weight(.medium)).lineLimit(1)
    let chip = Text(row.model)
      .font(.system(size: 11, weight: .medium, design: .monospaced))
      .lineLimit(1).truncationMode(.middle)
      .padding(.horizontal, 8).padding(.vertical, 3)
      .background(Color.secondary.opacity(0.10), in: Capsule())
    let values =
      compact
      ? AnyLayout(VStackLayout(alignment: .trailing, spacing: 3))
      : AnyLayout(HStackLayout(spacing: 12))
    return HStack(spacing: 9) {
      if !compact { time.frame(width: 81, alignment: .leading) }
      DashboardBrand(name: row.name, size: 18)
      if compact {
        VStack(alignment: .leading, spacing: 4) {
          HStack(spacing: 7) {
            name
            time
          }
          chip
        }
      } else {
        name.frame(width: 95, alignment: .leading)
        chip
      }
      Spacer(minLength: 0)
      values {
        Text(row.tokens + " Token").frame(width: compact ? nil : 100, alignment: .trailing)
        Text(row.equiv).frame(width: compact ? nil : 86, alignment: .trailing)
      }
      .font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.82)
      .layoutPriority(1)
      Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
    }.accessibilityElement(children: .combine)
  }

  private var coverage: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        heading("计价覆盖率")
        Spacer()
        Button(tr("模型价格")) { action("pane", "prices") }.buttonStyle(.link)
      }
      Text(model.coverageLabel).font(.dashboardKPI)
      DashboardMeterBar(value: model.coverage, tint: model.gaps.isEmpty ? .teal : .orange)
      if !model.gaps.isEmpty {
        Text(model.gaps)
        Button(tr("查看未计价模型")) { showGaps = true }.buttonStyle(.link).popover(isPresented: $showGaps)
        {
          ScrollView {
            VStack(alignment: .leading, spacing: 12) {
              heading("未计入 API 等效费用")
              ForEach(model.missing, id: \.name) { gap in
                VStack(alignment: .leading) {
                  Text(gap.name).bold()
                  Text(gap.total + " Token · " + tr("记录数") + " " + gap.rows + " · " + gap.reason)
                }
              }
              Text(tr("缺少型号或 Token 分项时，请导入更完整的日志。"))
              Button(tr("汇率")) {
                showGaps = false
                action("pane", "rates")
              }
            }.padding()
          }.frame(width: 420, height: 280)
        }
      }
      if model.metrics.indices.contains(2) {
        Text(model.metrics[2].hint).font(.callout).foregroundStyle(.secondary).lineSpacing(2)
          .fixedSize(
            horizontal: false, vertical: true)
      }
    }.frame(minHeight: 184, alignment: .top).dashboardCard()
  }
}
