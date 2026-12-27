import SwiftUI

struct DashboardAccountsData: Decodable {
  struct Account: Decodable, Identifiable {
    struct Limit: Decodable {
      let label, text, alternate, reset: String
      let value: Double
      let usedPercent: Double?
      let warning: Bool
    }
    let id, name, plan, status, checked, message, local: String
    let linked, checking, signed, missing: Bool
    let limits: [Limit]
  }
  struct Billing: Decodable {
    struct Plan: Decodable {
      let name, plan, period, paid, estimate, coverage: String
    }
    struct Entry: Decodable {
      let name, day, kind, original, paid: String
      let included: Bool
    }
    let period, range, currency, total, subscriptions, topups, estimate, hint, coverage: String
    let periods: [String]
    let missing: Bool
    let plans: [Plan]
    let rows: [Entry]
    let planCount, rowCount: String
  }
  let providers: [Account]?
  let quota, interval, zone: String?
  let billing: Billing?
}

struct DashboardAccounts: View {
  typealias Model = DashboardAccountsData
  let model: Model
  let action: (String, String) -> Void
  var openReset: () -> Void = {}

  var body: some View {
    GeometryReader { geometry in
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          if let billing = model.billing {
            ledger(billing, wide: geometry.size.width >= 740)
          } else if let accounts = model.providers {
            accountList(accounts, wide: geometry.size.width >= 760)
          }
        }.padding(.horizontal, 22).padding(.vertical, 18)
          .frame(maxWidth: 1260).frame(maxWidth: .infinity)
      }
    }.monospacedDigit().dashboardCanvas()
  }

  private func selection(_ key: String, _ current: String) -> Binding<String> {
    Binding(get: { current }, set: { action(key, $0) })
  }

  private func columns(_ wide: Bool) -> AnyLayout {
    wide
      ? AnyLayout(HStackLayout(alignment: .top, spacing: 16)) : AnyLayout(VStackLayout(spacing: 14))
  }

  private var quotaPicker: some View {
    Picker(tr("额度显示"), selection: selection("quota", model.quota ?? "used")) {
      Text(tr("已用")).tag("used")
      Text(tr("剩余")).tag("remaining")
    }.labelsHidden().pickerStyle(.segmented).fixedSize()
  }

  private var refreshPicker: some View {
    Picker(tr("后台刷新"), selection: selection("quota-interval", model.interval ?? "5")) {
      ForEach([5, 15, 30, 0], id: \.self) { minutes in
        Text(minutes == 0 ? tr("仅手动") : tr("每 ") + String(minutes) + tr(" 分钟"))
          .tag(String(minutes))
      }
    }.fixedSize()
  }

  @ViewBuilder private func accountList(_ accounts: [Model.Account], wide: Bool) -> some View {
    Button(action: openReset) {
      DashboardHoverRow {
        HStack(spacing: 14) {
          Image(systemName: "arrow.clockwise")
            .font(.system(size: 22, weight: .medium)).foregroundStyle(DashboardTheme.accent)
            .frame(width: 42, height: 42)
            .background(DashboardTheme.well, in: RoundedRectangle(cornerRadius: 10))
            .accessibilityHidden(true)
          VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 10) {
              Text("One Reset").font(.dashboardSection)
              Text(tr("公开重置公告")).font(.dashboardTitle).foregroundStyle(DashboardTheme.accent)
            }
            Text(tr("公开公告不代表个人额度已重置。"))
              .font(.callout).foregroundStyle(DashboardTheme.secondary)
              .fixedSize(horizontal: false, vertical: true)
          }
          Spacer(minLength: 0)
          Image(systemName: "chevron.right").foregroundStyle(DashboardTheme.secondary)
        }.padding(.horizontal, 16).padding(.vertical, 14)
      }
    }.buttonStyle(.plain).dashboardCard(padding: 0)
    ViewThatFits(in: .horizontal) {
      HStack {
        Text(tr("官方额度")).font(.dashboardSection)
        quotaPicker
        Spacer(minLength: 16)
        refreshPicker
      }
      VStack(alignment: .leading, spacing: 10) {
        HStack {
          Text(tr("官方额度")).font(.dashboardSection)
          Spacer()
          quotaPicker
        }
        refreshPicker
      }
    }
    let layout = columns(wide)
    layout {
      ForEach(accounts.prefix(2)) { provider in account(provider) }
    }
    ForEach(accounts.dropFirst(2)) { provider in account(provider) }
    VStack(alignment: .leading, spacing: 12) {
      Button {
        action("advanced", "")
      } label: {
        HStack(spacing: 10) {
          Image(systemName: "clock.arrow.circlepath").foregroundStyle(DashboardTheme.secondary)
          Text(tr("历史会话与额度快照")).font(.dashboardTitle)
          Spacer()
          Image(systemName: "chevron.right").foregroundStyle(.tertiary)
        }.contentShape(Rectangle())
      }.buttonStyle(.plain)
      Text(
        tr("时间按") + " " + (model.zone ?? "") + " "
          + tr("显示。Claude 额度包含同一订阅下的 Cloud 用量。API 等效费用只按已记录的 Token 计算。断开仅停止查询。")
      )
      .font(.callout).foregroundStyle(DashboardTheme.secondary).fixedSize(
        horizontal: false, vertical: true)
    }.dashboardCard()
  }

  private func account(_ a: Model.Account) -> some View {
    let gemini = a.id == "gemini"
    return VStack(alignment: .leading, spacing: 15) {
      HStack(spacing: 9) {
        DashboardBrand(name: a.name, size: 27)
        Text(a.name).font(.dashboardTitle).fixedSize(horizontal: false, vertical: true)
        if !a.plan.isEmpty { DashboardBadge(a.plan) }
        Spacer(minLength: 2)
        if a.linked && !gemini {
          Menu {
            Button(tr("断开")) { action("disconnect", a.id) }
          } label: {
            Image(systemName: "ellipsis.circle")
          }.menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            .disabled(a.checking).help(tr("停止刷新，保留官方客户端登录"))
            .accessibilityLabel(tr("管理账号"))
        }
      }
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Image(
          systemName: a.checking
            ? "arrow.triangle.2.circlepath"
            : (a.limits.isEmpty ? "person.crop.circle" : "checkmark.circle.fill")
        )
        .foregroundStyle(
          a.checking || a.limits.isEmpty ? DashboardTheme.secondary : DashboardTheme.healthy
        )
        .accessibilityHidden(true)
        Text(a.status).font(.body.weight(.medium))
        Spacer(minLength: 2)
        if !a.checked.isEmpty {
          Text(a.checked).font(.callout).multilineTextAlignment(.trailing)
            .foregroundStyle(DashboardTheme.secondary).fixedSize(horizontal: false, vertical: true)
        }
      }
      if !a.message.isEmpty {
        Text(a.message).foregroundStyle(DashboardTheme.secondary).fixedSize(
          horizontal: false, vertical: true
        )
        .dashboardWell()
      }
      if !a.limits.isEmpty {
        let columns = [
          gemini ? GridItem(.adaptive(minimum: 330), spacing: 12) : GridItem(.flexible())
        ]
        LazyVGrid(columns: columns, spacing: 10) {
          ForEach(a.limits.indices, id: \.self) { index in
            let item = a.limits[index]
            DashboardQuotaWindow(
              label: item.label, reset: item.reset, text: item.text,
              alternate: item.alternate, value: item.value, usedPercent: item.usedPercent,
              remaining: model.quota == "remaining",
              showAlternate: true)
          }
        }
      }
      HStack {
        if a.missing {
          Button(tr("管理账号")) { action("advanced", "") }
        } else {
          if gemini {
            if a.linked {
              Button(tr("断开")) { action("disconnect", a.id) }
                .help(tr("停止刷新，保留官方客户端登录"))
            }
          } else {
            Button(a.signed ? tr("重新登录") : tr("登录 ") + a.name) { action("login", a.id) }
          }
          Spacer(minLength: 4)
          Button(a.linked ? tr("刷新额度") : tr("连接并核实")) { action("account", a.id) }
            .buttonStyle(.borderedProminent)
        }
      }.disabled(a.checking)
      DashboardDivider()
      if gemini {
        HStack {
          Label("Antigravity CLI (agy)", systemImage: "terminal").foregroundStyle(
            DashboardTheme.secondary)
          Spacer(minLength: 4)
          if let help = URL(string: "https://antigravity.google/docs/cli/commands/usage/") {
            Link(destination: help) {
              Label(tr("官方说明"), systemImage: "arrow.up.right.square")
            }
          }
        }.font(.callout)
      } else {
        Button {
          action("pane", "sources")
        } label: {
          HStack(spacing: 8) {
            Label(tr("本机用量"), systemImage: "internaldrive")
            Spacer(minLength: 4)
            Text(a.local).multilineTextAlignment(.trailing).foregroundStyle(
              DashboardTheme.secondary)
            Image(systemName: "chevron.right").foregroundStyle(.tertiary)
          }.font(.callout).contentShape(Rectangle())
        }.buttonStyle(.plain).help(tr("管理数据源"))
      }
    }.dashboardCard()
  }

  private func billingTools(_ b: Model.Billing) -> some View {
    HStack {
      Menu {
        ForEach(b.periods, id: \.self) { period in
          Button {
            action("period", period)
          } label: {
            if period == b.period {
              Label(tr(period), systemImage: "checkmark")
            } else {
              Text(tr(period))
            }
          }
        }
      } label: {
        Label(tr(b.period), systemImage: "calendar")
      }.fixedSize()
      Picker(tr("显示币种"), selection: selection("currency", b.currency)) {
        ForEach(["USD", "CNY", "MYR"], id: \.self) { Text($0).tag($0) }
      }.labelsHidden().fixedSize()
      Spacer(minLength: 2)
      Button {
        action("advanced", "")
      } label: {
        Label(tr("管理账单"), systemImage: "list.bullet.rectangle")
      }
    }
  }

  private func amount(_ title: String, _ value: String) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 6) {
        Text(tr(title)).foregroundStyle(DashboardTheme.secondary).font(.callout)
        if title == "本期 API 等效" { DashboardBadge(tr("估算")) }
      }.frame(minHeight: 20)
      Text(value).font(.system(size: 17, weight: .semibold, design: .rounded))
        .lineLimit(1).minimumScaleFactor(0.68).help(value)
    }.frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder private func ledger(_ b: Model.Billing, wide: Bool) -> some View {
    billingTools(b)
    VStack(alignment: .leading, spacing: 14) {
      HStack {
        Label(tr("实际总支出"), systemImage: "wallet.pass").font(.dashboardTitle)
        Spacer()
        Text(b.range).foregroundStyle(DashboardTheme.secondary)
      }
      Text(b.total).font(.dashboardKPI)
        .lineLimit(1).minimumScaleFactor(0.7)
      DashboardDivider()
      HStack {
        amount("订阅实付", b.subscriptions)
        amount("充值金额", b.topups)
        Text(tr("不计入消费")).font(.callout).foregroundStyle(DashboardTheme.secondary)
      }
      if b.missing {
        Label(tr("部分金额缺少汇率，未计入合计。"), systemImage: "exclamationmark.triangle")
          .font(.callout).foregroundStyle(DashboardTheme.secondary)
      }
    }.dashboardCard()
    HStack(spacing: 12) {
      Image(systemName: "function").font(.title3)
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 8) {
          Text(tr("API 等效费用")).font(.dashboardTitle)
          DashboardBadge(tr("估算"))
        }
        Text(b.hint).font(.callout).foregroundStyle(DashboardTheme.secondary)
          .fixedSize(horizontal: false, vertical: true)
        if !b.coverage.isEmpty {
          Text(b.coverage).font(.callout).foregroundStyle(DashboardTheme.secondary)
        }
      }
      Spacer()
      Text(b.estimate).font(.system(size: 18, weight: .semibold, design: .rounded))
        .fixedSize().foregroundStyle(.primary)
    }.dashboardWell()
    HStack {
      Text(tr("订阅价值")).font(.dashboardSection)
      if !b.plans.isEmpty { Text(b.planCount).foregroundStyle(DashboardTheme.secondary) }
    }
    if b.plans.isEmpty {
      VStack(alignment: .leading, spacing: 12) {
        Text(tr("暂无订阅记录。在「添加账单」中选择「订阅」，就能对比实付金额和 API 等效费用。"))
          .foregroundStyle(DashboardTheme.secondary)
        Button(tr("管理账单")) { action("advanced", "") }.buttonStyle(.plain).foregroundStyle(
          DashboardTheme.accent)
      }.dashboardCard()
    } else {
      LazyVGrid(
        columns: Array(repeating: GridItem(.flexible(), spacing: 14), count: wide ? 2 : 1),
        spacing: 14
      ) {
        ForEach(b.plans.indices, id: \.self) { i in plan(b.plans[i]) }
      }
    }
    LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
      Section {
        if b.rows.isEmpty {
          Text(tr("当前时段暂无收支记录")).foregroundStyle(DashboardTheme.secondary).padding(18)
        }
        ForEach(b.rows.indices, id: \.self) { index in
          if index > 0 { DashboardDivider().padding(.horizontal, 18) }
          DashboardHoverRow {
            entry(b.rows[index]).padding(.horizontal, 18).padding(.vertical, 12)
          }
        }
      } header: {
        HStack {
          Text(tr("收支明细")).font(.dashboardTitle)
          DashboardBadge(b.rowCount)
          Spacer()
          Button(tr("账单明细")) { action("advanced", "") }.buttonStyle(.plain).foregroundStyle(
            DashboardTheme.accent)
        }.padding(.horizontal, 18).padding(.vertical, 11).dashboardTableHeader()
      }
    }.dashboardCard(padding: 0)
  }

  private func plan(_ plan: Model.Billing.Plan) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack {
        DashboardBrand(name: plan.name, size: 21)
        Text(plan.name).font(.dashboardTitle)
        Spacer()
        Text(plan.plan).foregroundStyle(DashboardTheme.secondary)
      }
      HStack {
        amount("本期实付", plan.paid)
        amount("本期 API 等效", plan.estimate)
      }
      Text(plan.period + " · " + plan.coverage).font(.callout).foregroundStyle(
        DashboardTheme.secondary)
    }.dashboardCard()
  }

  private func entry(_ entry: Model.Billing.Entry) -> some View {
    HStack(spacing: 10) {
      DashboardBrand(name: entry.name, size: 21)
      VStack(alignment: .leading, spacing: 2) {
        Text(entry.name).font(.body.weight(.medium))
        Text(entry.day + " · " + entry.kind).font(.callout).foregroundStyle(
          DashboardTheme.secondary)
      }
      Spacer(minLength: 4)
      if !entry.included {
        Text(tr("不计入消费")).font(.callout).foregroundStyle(DashboardTheme.secondary)
      }
      VStack(alignment: .trailing, spacing: 2) {
        Text(entry.paid).fontWeight(.medium)
        if !entry.original.isEmpty {
          Text(entry.original).font(.callout).foregroundStyle(DashboardTheme.secondary)
        }
      }
    }
  }
}
