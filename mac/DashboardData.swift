import SwiftUI

struct DashboardDataState: Decodable {
  struct Source: Decodable, Identifiable {
    let id, brand, title, detail, dates, status, checked: String
    let enabled, warning: Bool
  }
  struct Sources: Decodable {
    let rows: [Source]
    let busy, failed, gateway: Bool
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
    Form {
      if let sources = model.sources { sourceSections(sources) }
      if let sync = model.sync { syncSections(sync) }
      if let backup = model.backup { backupSections(backup) }
    }.formStyle(.grouped).scrollContentBackground(.hidden)
      .background(.regularMaterial).symbolRenderingMode(.monochrome).tint(.secondary)
      .monospacedDigit().id(model.pane)
  }

  private var chevron: some View {
    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
  }

  private func link(
    _ title: String, _ symbol: String, _ command: String = "advanced", _ value: String = "",
    detail: String = ""
  ) -> some View {
    Button {
      action(command, value)
    } label: {
      HStack {
        Label(tr(title), systemImage: symbol)
        Spacer()
        if !detail.isEmpty { Text(detail).foregroundStyle(.secondary) }
        chevron
      }.contentShape(Rectangle())
    }.buttonStyle(.plain)
  }

  @ViewBuilder
  private func sourceSections(_ data: Model.Sources) -> some View {
    Section {
      HStack {
        Label(tr("本地日志"), systemImage: "doc.text.magnifyingglass")
        Spacer()
        if data.busy {
          ProgressView().controlSize(.small)
          Text(tr("检查中"))
        } else if !data.checked.isEmpty {
          Text(tr("上次检查") + "  " + data.checked).foregroundStyle(.secondary)
        }
        Button(tr("立即同步")) { action("sync", "") }.disabled(data.busy)
      }
      if data.failed { Label(tr("检查未完成，请重试"), systemImage: "exclamationmark.triangle") }
    } footer: {
      Text(tr("仅检查你授权的目录。"))
    }
    ForEach([true, false], id: \.self) { enabled in
      let items = data.rows.filter { $0.enabled == enabled }
      if !items.isEmpty {
        Section {
          ForEach(items) { source in sourceRow(source) }
        } header: {
          Text(enabled ? tr("已启用 {0} 个来源", items.count) : tr("未启用"))
        }
      }
    }
    Section {
      link(
        "API 网关", "point.3.connected.trianglepath.dotted", "pane", "gateway",
        detail: tr(data.gateway ? "已启用" : "已关闭"))
      link("导入与备份", "square.and.arrow.down", "pane", "backup")
    } header: {
      Text(tr("高级"))
    }
  }

  private func sourceRow(_ item: Model.Source) -> some View {
    Button {
      action("source", item.id)
    } label: {
      HStack(spacing: 12) {
        DashboardBrand(name: item.brand, size: 24)
        VStack(alignment: .leading, spacing: 3) {
          Text(item.title).fontWeight(.medium)
          Text(item.detail).font(.callout).foregroundStyle(.secondary)
          if !item.dates.isEmpty { Text(item.dates).font(.callout).foregroundStyle(.secondary) }
        }
        Spacer(minLength: 12)
        VStack(alignment: .trailing, spacing: 3) {
          HStack(spacing: 5) {
            if item.warning {
              Image(systemName: "exclamationmark.triangle")
            } else if item.enabled && item.status == tr("已检查") {
              Image(systemName: "checkmark.circle")
            }
            Text(item.status).multilineTextAlignment(.trailing)
          }.foregroundStyle(item.warning ? Color.primary : Color.secondary)
          if !item.checked.isEmpty { Text(item.checked).font(.callout).foregroundStyle(.secondary) }
        }
        chevron
      }.padding(.vertical, 3).contentShape(Rectangle())
    }.buttonStyle(.plain)
  }

  @ViewBuilder
  private func syncSections(_ data: Model.Sync) -> some View {
    Section {
      HStack {
        Label(data.service.isEmpty ? tr("跨设备同步") : data.service, systemImage: "icloud")
          .fontWeight(.medium)
        Spacer()
        Text(tr(data.enabled ? "已启用" : "已关闭")).foregroundStyle(.secondary)
        if data.enabled {
          Button(tr("立即同步设备")) { action("device-refresh", "") }.disabled(data.busy)
        }
      }
      if data.enabled && !data.location.isEmpty {
        LabeledContent(tr("同步位置")) {
          Text(data.location).foregroundStyle(.secondary).textSelection(.enabled)
            .multilineTextAlignment(.trailing).lineLimit(3).truncationMode(.middle).help(
              data.location)
        }
      }
      if !data.error.isEmpty {
        Label(data.error, systemImage: "exclamationmark.triangle").fontWeight(.medium)
          .textSelection(.enabled)
      }
      // Selection, consent, configuration and disconnect are deliberately left to the full form.
      link(data.enabled ? "管理同步" : "配置设备同步", "slider.horizontal.3")
    } footer: {
      Text(tr("只交换时间、平台、模型、Token 分项和匿名标识。文件经过压缩，未另外加密。对话、代码、登录凭证、账单和账号额度都留在本机。"))
    }
    if data.enabled {
      Section {
        if !data.github { LabeledContent(tr("本机写入"), value: data.local) }
        LabeledContent(tr("其他设备"), value: data.peers)
      } header: {
        Text(tr("设备同步"))
      } footer: {
        VStack(alignment: .leading, spacing: 4) {
          if !data.check.isEmpty { Text(data.check) }
          if !data.github { Text(tr("本机写入成功后，仍需等待网盘上传和其他设备接收。")) }
        }
      }
    }
    Section {
      HStack {
        VStack(alignment: .leading, spacing: 5) {
          Text(data.total + " Token").font(.system(size: 23, weight: .semibold, design: .rounded))
          Text(data.counts).foregroundStyle(.secondary)
        }
        Spacer()
        Text(tr("全部历史 · 去重后")).foregroundStyle(.secondary)
      }.padding(.vertical, 4)
      ForEach(data.devices.indices, id: \.self) { i in
        let device = data.devices[i]
        HStack(spacing: 12) {
          Image(systemName: device.here ? "laptopcomputer" : "desktopcomputer").font(.title3)
            .foregroundStyle(.secondary)
          VStack(alignment: .leading, spacing: 4) {
            Text(device.name).fontWeight(.medium)
            Text(device.status).font(.callout).foregroundStyle(.secondary)
            if device.stale {
              Label(tr("已超过 24 小时无新记录"), systemImage: "clock.badge.exclamationmark").font(.callout)
            }
          }
          Spacer()
          VStack(alignment: .trailing, spacing: 4) {
            Text(device.tokens + " Token").fontWeight(.medium)
            Text(device.detail).font(.callout).foregroundStyle(.secondary)
          }
        }.padding(.vertical, 3)
      }
      if data.more { link("查看全部", "desktopcomputer") }
    } header: {
      Text(tr("同步对账"))
    } footer: {
      Text(data.info)
    }
  }

  @ViewBuilder
  private func backupSections(_ data: Model.Backup) -> some View {
    Section {
      link("导入文件", "square.and.arrow.down")
    } header: {
      Text(tr("导入用量与账单"))
    } footer: {
      Text(tr("从 CSV 或 JSON 文件导入用量和账单。确认前可以预览记录。"))
    }
    Section {
      Label(tr("备份文件未加密，请保存在安全的位置。"), systemImage: "exclamationmark.triangle").fontWeight(.semibold)
      LabeledContent(tr("账单明细"), value: data.bills)
      LabeledContent(tr("模型价格"), value: data.prices)
      LabeledContent(tr("项目月预算"), value: data.budgets)
      link("备份与恢复", "externaldrive")
    } header: {
      Text(tr("本机备份"))
    } footer: {
      Text(
        tr(
          "JSON 备份包含本机用量、账单、额度、对账结果、价格、汇率、项目别名、月预算和偏好。其他设备缓存和同步路径不导出。不含 API Key、原始日志、扫描路径或目录授权。文件未加密，请妥善保管。"
        ))
    }
  }
}
