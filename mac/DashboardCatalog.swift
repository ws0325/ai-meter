import SwiftUI

struct DashboardCatalogData: Decodable {
  struct API: Decodable {
    struct Provider: Decodable { let name, hint: String }
    struct Snapshot: Identifiable, Decodable {
      let id, name, alias, checked, range: String
      let values: [String]
    }
    let providers: [Provider]
    let snapshots: [Snapshot]
  }
  struct Prices: Decodable {
    struct Price: Decodable, Identifiable {
      let id, name, date, currency, input, output, read, write, source, rule: String
      let reference: Bool
    }
    let items: [Price]
    let missing: [String]
    let issues: String
    let missingRate: Bool
  }
  struct Rates: Decodable {
    struct Rate: Decodable, Identifiable { let id, date, cny, myr, source: String }
    let today, applies: String
    let items: [Rate]
  }
  struct Gateway: Decodable {
    let active: Int
    let target: String
    let running: Bool
  }
  let pane: String
  let api: API?
  let prices: Prices?
  let rates: Rates?
  let gateway: Gateway?
}

private typealias CatalogState<Value> = SwiftUI.State<Value>

struct DashboardCatalog: View {
  typealias Model = DashboardCatalogData
  let model: Model
  let action: (String, String) -> Void
  @CatalogState private var search = ""

  var body: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 14) {
        if let api = model.api { reconciliation(api) }
        if let prices = model.prices { priceBook(prices) }
        if let rates = model.rates { rateBook(rates) }
        if let gateway = model.gateway { gatewayFlow(gateway) }
      }.padding(.horizontal, 22).padding(.vertical, 18)
        .frame(maxWidth: 1160).frame(maxWidth: .infinity)
    }.monospacedDigit().dashboardCanvas()
  }

  private func heading(_ label: String, _ icon: String, _ manage: String) -> some View {
    HStack {
      Label(tr(label), systemImage: icon).font(.dashboardSection)
      Spacer(minLength: 4)
      Button(tr(manage)) { action("advanced", "") }
    }
  }

  private func searchField(_ placeholder: String, count: Int) -> some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass").foregroundStyle(DashboardTheme.secondary)
      TextField(tr(placeholder), text: $search).textFieldStyle(.plain)
      if !search.isEmpty {
        Button {
          search = ""
        } label: {
          Image(systemName: "xmark.circle.fill")
        }
        .buttonStyle(.plain).foregroundStyle(DashboardTheme.secondary).accessibilityLabel(
          tr("清除搜索"))
      }
      DashboardBadge(String(count))
    }.dashboardCard(padding: 10)
  }

  private func matches(_ fields: String...) -> Bool {
    let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
    return query.isEmpty || fields.contains { $0.localizedCaseInsensitiveContains(query) }
  }

  private func note(_ key: String) -> some View {
    Text(tr(key)).font(.callout).foregroundStyle(DashboardTheme.secondary).fixedSize(
      horizontal: false, vertical: true)
  }

  @ViewBuilder private func reconciliation(_ api: Model.API) -> some View {
    heading("服务商", "network", "查询官方 API")
    VStack(alignment: .leading, spacing: 12) {
      ForEach(api.providers, id: \.name) { provider in
        HStack(spacing: 10) {
          DashboardBrand(name: provider.name, size: 24)
          Text(provider.name).font(.dashboardTitle)
          Spacer(minLength: 8)
          Text(provider.hint).multilineTextAlignment(.trailing).foregroundStyle(
            DashboardTheme.secondary)
        }
      }
      DashboardDivider()
      note("查询只使用本次输入的密钥。快照单独用于核对，不会叠加到本地用量。")
    }.dashboardCard()

    let rows = api.snapshots.filter { matches($0.name, $0.alias, $0.checked) }
    if !api.snapshots.isEmpty { searchField("搜索服务商或账户", count: rows.count) }
    LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
      Section {
        if rows.isEmpty { note(api.snapshots.isEmpty ? "暂无对账快照" : "没有匹配的记录").padding(18) }
        ForEach(rows) { row in
          if row.id != rows.first?.id { DashboardDivider().padding(.horizontal, 18) }
          DashboardHoverRow {
            HStack(alignment: .top, spacing: 10) {
              DashboardBrand(name: row.name, size: 23)
              VStack(alignment: .leading, spacing: 4) {
                Text(row.name + " · " + row.alias).font(.dashboardTitle)
                Text(tr("查询于") + " " + row.checked).foregroundStyle(DashboardTheme.secondary).font(
                  .callout)
                Text(row.range).font(.callout).foregroundStyle(DashboardTheme.secondary)
              }
              Spacer(minLength: 8)
              Text(row.values.isEmpty ? "—" : row.values.joined(separator: "\n"))
                .fontWeight(.medium).multilineTextAlignment(.trailing)
            }.padding(.horizontal, 18).padding(.vertical, 12)
          }
        }
      } header: {
        Text(tr("对账快照")).font(.dashboardTitle).padding(.horizontal, 18).padding(.vertical, 10)
          .dashboardTableHeader()
      }
    }.dashboardCard(padding: 0)
  }

  @ViewBuilder private func priceBook(_ book: Model.Prices) -> some View {
    heading("模型价格 · 每百万 Token", "tag", "管理价格")
    if !book.missing.isEmpty || !book.issues.isEmpty {
      VStack(alignment: .leading, spacing: 9) {
        if !book.missing.isEmpty {
          Label(tr("有 {0} 个模型缺少价格", book.missing.count), systemImage: "exclamationmark.triangle")
            .font(.dashboardTitle).foregroundStyle(DashboardTheme.warning)
          Text(book.missing.joined(separator: " · ")).textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
        }
        if !book.issues.isEmpty {
          HStack {
            Text(book.issues).foregroundStyle(DashboardTheme.secondary)
            if book.missingRate {
              Spacer()
              Button(tr("汇率")) { action("pane", "rates") }.buttonStyle(.plain).foregroundStyle(
                DashboardTheme.accent)
            }
          }
        }
      }.dashboardCard()
    }
    note("内置价取自官方标准文本 API。早于首份报价的用量按内置参考价回算。获取更新时只访问 OpenAI、Anthropic、Z.AI 公开文档，不发送本机用量，保留历史版本。")
    let rows = book.items.filter { matches($0.name, $0.source, $0.date, $0.currency) }
    searchField("搜索价格表", count: rows.count)
    LazyVStack(spacing: 0, pinnedViews: [.sectionHeaders]) {
      Section {
        if rows.isEmpty { note("没有匹配的记录").padding(.vertical, 28) }
        ForEach(rows) { item in
          if item.id != rows.first?.id { DashboardDivider().padding(.horizontal, 18) }
          DashboardHoverRow {
            price(item).padding(.horizontal, 18).padding(.vertical, 11)
          }
        }
      } header: {
        HStack(spacing: 10) {
          Text(tr("模型")).frame(maxWidth: .infinity, alignment: .leading)
          priceColumn(tr("输入"))
          priceColumn(tr("输出"))
        }.font(.callout.weight(.semibold)).foregroundStyle(DashboardTheme.secondary)
          .padding(.horizontal, 18).padding(.vertical, 11).dashboardTableHeader()
      }
    }.dashboardCard(padding: 0)
  }

  private func priceColumn(_ text: String) -> some View {
    Text(text).lineLimit(1).minimumScaleFactor(0.8)
      .frame(width: 90, alignment: .trailing).help(text)
  }

  private func price(_ item: Model.Prices.Price) -> some View {
    DisclosureGroup {
      VStack(alignment: .leading, spacing: 8) {
        LabeledContent(tr("缓存读"), value: item.read)
        LabeledContent(tr("短写 / 长写"), value: item.write)
        if !item.rule.isEmpty { Text(item.rule) }
        LabeledContent(tr("来源")) {
          Text(item.source).textSelection(.enabled).multilineTextAlignment(.trailing)
        }
      }.dashboardWell().padding(.top, 6)
    } label: {
      HStack(spacing: 10) {
        DashboardBrand(name: item.name, size: 22)
        VStack(alignment: .leading, spacing: 3) {
          Text(item.name).font(.dashboardTitle).fixedSize(horizontal: false, vertical: true)
          Text(item.date + " · " + item.currency + (item.reference ? " " + tr("· 参考") : ""))
            .font(.callout).foregroundStyle(DashboardTheme.secondary)
        }.frame(maxWidth: .infinity, alignment: .leading)
        priceColumn(item.input).accessibilityLabel(tr("输入") + " " + item.input)
        priceColumn(item.output).accessibilityLabel(tr("输出") + " " + item.output)
      }
    }.tint(.secondary)
  }

  @ViewBuilder private func rateBook(_ book: Model.Rates) -> some View {
    heading("历史汇率", "arrow.left.arrow.right", "管理汇率")
    VStack(alignment: .leading, spacing: 10) {
      if let active = book.items.first(where: { $0.date == book.applies }) {
        HStack {
          Text(book.today).font(.dashboardTitle)
          Spacer()
          Text(tr("汇率日期") + " · " + active.date).foregroundStyle(DashboardTheme.secondary)
        }
        ratePair(active).font(.system(size: 17, weight: .semibold, design: .rounded))
      } else {
        Label(tr("缺少汇率"), systemImage: "exclamationmark.triangle").foregroundStyle(
          DashboardTheme.warning)
      }
      note("按原币和日期换算，1 USD 对应以下金额。缺少当天报价时沿用最近此前报价，首份报价前不换算。最新汇率取自 Frankfurter。手动修改会重新折算对应时段。")
    }.dashboardCard()
    let rows = book.items.filter { matches($0.date, $0.source) }
    searchField("搜索日期或来源", count: rows.count)
    if rows.isEmpty {
      note("没有匹配的记录")
    } else {
      LazyVStack(spacing: 0, pinnedViews: [.sectionHeaders]) {
        Section {
          ForEach(rows) { row in
            if row.id != rows.first?.id { DashboardDivider().padding(.horizontal, 18) }
            DashboardHoverRow {
              HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                  Text(row.date).font(.dashboardTitle)
                  Text(row.source).foregroundStyle(DashboardTheme.secondary).font(.callout)
                    .fixedSize(horizontal: false, vertical: true)
                }.frame(maxWidth: .infinity, alignment: .leading)
                priceColumn(row.cny)
                priceColumn(row.myr)
              }.padding(.horizontal, 18).padding(.vertical, 12)
            }
          }
        } header: {
          HStack(spacing: 10) {
            Text(tr("汇率日期")).frame(maxWidth: .infinity, alignment: .leading)
            priceColumn("1 USD → CNY")
            priceColumn("1 USD → MYR")
          }.font(.callout.weight(.semibold)).foregroundStyle(DashboardTheme.secondary)
            .padding(.horizontal, 18).padding(.vertical, 11).dashboardTableHeader()
        }
      }.dashboardCard(padding: 0)
    }
  }

  private func ratePair(_ row: Model.Rates.Rate) -> some View {
    let cny = "1 USD → " + row.cny + " CNY"
    let myr = "1 USD → " + row.myr + " MYR"
    return ViewThatFits(in: .horizontal) {
      HStack {
        Text(cny)
        Spacer(minLength: 18)
        Text(myr)
      }
      VStack(alignment: .leading) {
        Text(cny)
        Text(myr)
      }
    }
  }

  @ViewBuilder private func gatewayFlow(_ gateway: Model.Gateway) -> some View {
    heading("可选本地 API 网关", "network", "管理网关")
    VStack(alignment: .leading, spacing: 16) {
      HStack {
        Label(
          tr(gateway.running ? "运行中" : "已关闭"),
          systemImage: gateway.running ? "play.circle" : "stop.circle"
        )
        .font(.dashboardTitle)
        .foregroundStyle(gateway.running ? DashboardTheme.healthy : DashboardTheme.secondary)
        Spacer()
        if gateway.running { Text(tr("进行中") + " · " + String(gateway.active)) }
      }
      DashboardDivider()
      HStack(spacing: 8) {
        Label(tr("客户端"), systemImage: "desktopcomputer")
        Image(systemName: "arrow.right").foregroundStyle(DashboardTheme.secondary)
        Text(tr("本地网关")).fontWeight(.medium)
        Image(systemName: "arrow.right").foregroundStyle(DashboardTheme.secondary)
        if gateway.running {
          DashboardBrand(name: gateway.target, size: 21)
          Text(gateway.target)
        } else {
          Text(tr("目标服务")).foregroundStyle(DashboardTheme.secondary)
        }
      }
      Label(tr("开启后，请求正文和 Bearer 密钥将转发至所选服务。本机仅保存用量元数据，退出时停止。"), systemImage: "lock.shield")
        .fixedSize(horizontal: false, vertical: true)
    }.dashboardCard()
    note(
      "仅统计主动指向网关且返回 usage 的请求。支持 /chat/completions 和 /responses。流式请求请启用 include_usage。"
    )
    HStack {
      note("请避免让同一个客户端同时通过本地日志和网关计量。不同来源缺少共同请求编号时无法自动核销。")
      Spacer()
      Button(tr("管理数据源")) { action("pane", "sources") }
    }
  }
}
