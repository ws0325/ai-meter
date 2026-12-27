import SwiftUI

struct DashboardDataState: Decodable {
  struct Source: Decodable, Identifiable {
    let id, brand, title, detail, dates, status, checked: String
    let enabled, warning: Bool
  }
  struct Sources: Decodable {
    let rows: [Source]
    let busy, failed, gateway: Bool
    let gatewayTarget: String?
    let gatewayActive: Int?
    let checked: String
  }
  struct Device: Decodable {
    let name, tokens, detail, status: String
    let here, stale: Bool
  }
  struct Sync: Decodable {
    let enabled, busy, github, more: Bool
    let service, location, error, local, peers, check, info, total, counts: String
    let devices: [Device]
  }
  struct Backup: Decodable { let bills, prices, budgets: String }
  let pane: String
  let sources: Sources?
  let sync: Sync?
  let backup: Backup?
}

struct DashboardData: View {
  typealias Model = DashboardDataState
  let model: Model
  let action: (String, String) -> Void

  var body: some View {
    DashboardPreferencePage {
      if let sources = model.sources { sourceSections(sources) }
      if let sync = model.sync { syncSections(sync) }
      if let backup = model.backup { backupSections(backup) }
    }.monospacedDigit().id(model.pane)
  }

  private func link(
    _ title: String, _ symbol: String, _ command: String = "advanced", _ value: String = "",
    detail: String = ""
  ) -> some View {
    DashboardPreferenceLink(title: tr(title), symbol: symbol, detail: detail) {
      action(command, value)
    }
  }

  @ViewBuilder
  private func sourceSections(_ data: Model.Sources) -> some View {
    DashboardPreferenceGroup(title: tr("本地日志"), symbol: "doc.text.magnifyingglass") {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 5) {
          if data.busy {
            HStack {
              ProgressView().controlSize(.small)
              Text(tr("检查中")).font(.dashboardTitle)
            }
          } else if !data.checked.isEmpty {
            Text(tr("上次检查") + "  " + data.checked).font(.dashboardTitle)
          }
          DashboardPreferenceNote(tr("仅检查你授权的目录。"))
        }
        Spacer(minLength: 0)
        Button(tr("立即同步")) { action("sync", "") }.disabled(data.busy)
      }
      if data.failed {
        Label(tr("检查未完成，请重试"), systemImage: "exclamationmark.triangle")
          .foregroundStyle(.red)
      }
    }
    DashboardPreferenceGroup(
      title: tr("本地 API 网关"), symbol: "point.3.connected.trianglepath.dotted"
    ) {
      HStack(spacing: 10) {
        DashboardBadge(
          tr(data.gateway ? "运行中" : "已关闭"),
          tint: data.gateway ? DashboardTheme.healthy : DashboardTheme.secondary)
        if data.gateway, let target = data.gatewayTarget {
          Text(target).font(.dashboardTitle)
          if let count = data.gatewayActive {
            Text(tr("进行中") + "  " + String(count)).foregroundStyle(.secondary)
          }
        }
        Spacer(minLength: 4)
        Button(tr(data.gateway ? "管理网关" : "配置网关")) { action("advanced", "gateway") }
      }
      DashboardPreferenceNote(tr("只有主动指向网关的客户端会通过本机转发请求。仅在上游返回用量时记账，不保存对话正文或密钥。"))
    }
    ForEach([true, false], id: \.self) { enabled in
      let items = data.rows.filter { $0.enabled == enabled }
      if let first = items.first {
        DashboardPreferenceGroup(
          title: enabled ? tr("已启用 {0} 个来源", items.count) : tr("未启用"),
          symbol: enabled ? "checkmark.circle" : "minus.circle"
        ) {
          ForEach(items) { source in
            if source.id != first.id { DashboardDivider() }
            sourceRow(source)
          }
        }
      }
    }
  }

  private func sourceRow(_ item: Model.Source) -> some View {
    DashboardHoverRow {
      Button {
        action("source", item.id)
      } label: {
        HStack(spacing: 12) {
          DashboardBrand(name: item.brand, size: 26)
          VStack(alignment: .leading, spacing: 4) {
            Text(item.title).font(.dashboardTitle)
            Text(item.detail).foregroundStyle(.secondary)
            if !item.dates.isEmpty { Text(item.dates).foregroundStyle(.secondary) }
          }
          Spacer(minLength: 0)
          VStack(alignment: .trailing, spacing: 4) {
            HStack(spacing: 5) {
              if item.warning {
                Image(systemName: "exclamationmark.triangle").foregroundStyle(.orange)
              } else if item.enabled && item.status == tr("已检查") {
                Image(systemName: "checkmark.circle").foregroundStyle(.green)
              }
              Text(item.status).multilineTextAlignment(.trailing)
            }.foregroundStyle(item.warning ? Color.primary : Color.secondary)
            if !item.checked.isEmpty { Text(item.checked).foregroundStyle(.secondary) }
          }
          Image(systemName: "chevron.right").font(.caption.weight(.semibold))
            .foregroundStyle(.secondary)
        }.padding(.vertical, 3).contentShape(Rectangle())
      }.buttonStyle(.plain)
    }
  }

  @ViewBuilder
  private func syncSections(_ data: Model.Sync) -> some View {
    DashboardPreferenceGroup(title: tr("跨设备同步"), symbol: "arrow.triangle.2.circlepath") {
      HStack(spacing: 10) {
        if !data.service.isEmpty {
          Text(data.service).font(.dashboardTitle)
        }
        DashboardBadge(tr(data.enabled ? "已启用" : "已关闭"), tint: data.enabled ? .green : .secondary)
        Spacer(minLength: 0)
        if data.enabled {
          if data.busy { ProgressView().controlSize(.small) }
          Button(tr("立即同步设备")) { action("device-refresh", "") }.disabled(data.busy)
        }
      }
      if data.enabled && !data.location.isEmpty {
        LabeledContent {
          Text(data.location).foregroundStyle(.secondary).textSelection(.enabled)
            .multilineTextAlignment(.trailing).fixedSize(horizontal: false, vertical: true)
            .help(data.location)
        } label: {
          Text(tr("同步位置")).font(.dashboardTitle).fixedSize()
        }
      }
      if !data.error.isEmpty {
        Label(data.error, systemImage: "exclamationmark.triangle").fontWeight(.medium)
          .foregroundStyle(.red).textSelection(.enabled)
          .fixedSize(horizontal: false, vertical: true)
      }
      DashboardPreferenceNote(tr("只交换时间、平台、模型、Token 分项和匿名标识。文件经过压缩，未另外加密。对话、代码、登录凭证、账单和账号额度都留在本机。"))
      DashboardDivider()
      // Selection, consent, configuration and disconnect are deliberately left to the full form.
      link(data.enabled ? "管理同步" : "配置设备同步", "slider.horizontal.3")
    }
    if data.enabled {
      DashboardPreferenceGroup(title: tr("设备同步"), symbol: "desktopcomputer") {
        if !data.github {
          detail("本机写入", data.local)
          DashboardDivider()
        }
        detail("其他设备", data.peers)
        VStack(alignment: .leading, spacing: 5) {
          if !data.check.isEmpty { DashboardPreferenceNote(data.check) }
          if !data.github {
            DashboardPreferenceNote(tr("本机写入成功后，仍需等待网盘上传和其他设备接收。"))
          }
        }
      }
    }
    DashboardPreferenceGroup(title: tr("同步对账"), symbol: "list.bullet.clipboard") {
      VStack(alignment: .leading, spacing: 6) {
        Text(tr("全部历史 · 去重后")).font(.dashboardTitle)
        Text(data.total + " Token").font(.dashboardKPI)
        DashboardPreferenceNote(data.counts)
      }
      ForEach(data.devices.indices, id: \.self) { i in
        DashboardDivider()
        deviceRow(data.devices[i])
      }
      if data.more {
        DashboardDivider()
        link("查看全部", "desktopcomputer")
      }
      DashboardPreferenceNote(data.info)
    }
  }

  private func deviceRow(_ device: Model.Device) -> some View {
    HStack(spacing: 12) {
      Image(systemName: device.here ? "laptopcomputer" : "desktopcomputer").font(.title3)
        .foregroundStyle(.secondary)
      VStack(alignment: .leading, spacing: 4) {
        Text(device.name).font(.dashboardTitle)
        Text(device.status).foregroundStyle(.secondary)
        if device.stale {
          Label(tr("已超过 24 小时无新记录"), systemImage: "clock.badge.exclamationmark")
        }
      }
      Spacer(minLength: 0)
      VStack(alignment: .trailing, spacing: 4) {
        Text(device.tokens + " Token").font(.dashboardTitle)
        Text(device.detail).foregroundStyle(.secondary)
      }.multilineTextAlignment(.trailing)
    }
  }

  private func detail(_ title: String, _ value: String) -> some View {
    LabeledContent {
      Text(value).multilineTextAlignment(.trailing)
    } label: {
      Text(tr(title)).font(.dashboardTitle)
    }
  }

  @ViewBuilder
  private func backupSections(_ data: Model.Backup) -> some View {
    DashboardPreferenceGroup(title: tr("导入用量与账单"), symbol: "doc.badge.plus") {
      link("导入文件", "square.and.arrow.down")
      DashboardPreferenceNote(tr("从 CSV 或 JSON 文件导入用量和账单。确认前可以预览记录。"))
    }
    DashboardPreferenceGroup(title: tr("本机备份"), symbol: "externaldrive") {
      Label(tr("备份文件未加密，请保存在安全的位置。"), systemImage: "exclamationmark.triangle")
        .font(.dashboardTitle).fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading).dashboardWell()
      detail("账单明细", data.bills)
      DashboardDivider()
      detail("模型价格", data.prices)
      DashboardDivider()
      detail("项目月预算", data.budgets)
      DashboardDivider()
      link("备份与恢复", "externaldrive")
      DashboardPreferenceNote(
        tr(
          "JSON 备份包含本机用量、账单、额度、对账结果、价格、汇率、项目别名、月预算和偏好。其他设备缓存和同步路径不导出。不含 API Key、原始日志、扫描路径或目录授权。文件未加密，请妥善保管。"
        )
      )
    }
  }
}
