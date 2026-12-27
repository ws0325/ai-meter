import SwiftUI

struct DashboardSettingsData: Decodable {
  struct Choice: Decodable, Identifiable { let id, label: String }
  struct General: Decodable {
    let theme, language, currency, zone: String
    let languages: [Choice]
    let currencies, zones: [String]
    let locate: Bool
  }
  struct Monitoring: Decodable, Equatable {
    let interval: Int
    let threshold: Double
    let enabled, failed: Bool
    let lastCheck: String
    let waiting: Bool
    var status: String {
      if failed { return tr("公告暂时不可用，将自动重试。") }
      if !lastCheck.isEmpty { return tr("上次检查") + " · " + lastCheck }
      return waiting ? tr("等待首次检查") : tr("正在检查公告…")
    }
  }
  struct Privacy: Decodable {
    let device, path, count: String
    let sync, gateway: Bool
  }
  let pane: String
  let general: General?
  let monitoring: Monitoring?
  let privacy: Privacy?
}

// SwiftUI.State must remain available with the standalone command-line SDK.
private typealias LocalState<Value> = SwiftUI.State<Value>

struct DashboardSettings: View {
  let model: DashboardSettingsData
  let action: (String, String) -> Void

  var body: some View {
    Form {
      if let general = model.general {
        generalSection(general)
      } else if let monitoring = model.monitoring {
        MonitoringSettings(model: monitoring, action: action)
      } else if let privacy = model.privacy {
        privacySection(privacy)
      }
    }
    .formStyle(.grouped)
    .scrollContentBackground(.hidden)
    .background(.regularMaterial)
    .symbolRenderingMode(.monochrome)
    .tint(.secondary)
    .id(model.pane)
  }

  private func choice(_ key: String, _ current: String) -> Binding<String> {
    Binding(get: { current }, set: { if $0 != current { action(key, $0) } })
  }

  @ViewBuilder
  private func generalSection(_ value: DashboardSettingsData.General) -> some View {
    Section {
      Picker(selection: choice("theme", value.theme)) {
        Text(tr("跟随系统")).tag("auto")
        Text(tr("浅色")).tag("light")
        Text(tr("深色")).tag("dark")
      } label: {
        Label(tr("外观"), systemImage: "circle.lefthalf.filled")
      }.pickerStyle(.segmented)
    }
    Section {
      Picker(selection: choice("language", value.language)) {
        ForEach(value.languages) { option in
          Text(option.id == "auto" ? tr("跟随系统") : option.label).tag(option.id)
        }
      } label: {
        Label(tr("界面语言"), systemImage: "globe")
      }
      Picker(selection: choice("currency", value.currency)) {
        ForEach(value.currencies, id: \.self) { Text($0).tag($0) }
      } label: {
        Label(tr("显示币种"), systemImage: "banknote")
      }
      LabeledContent {
        ZonePicker(zone: choice("zone", value.zone), options: value.zones)
      } label: {
        Label(tr("统计时区"), systemImage: "clock")
      }
    } header: {
      Text(tr("语言与地区"))
    } footer: {
      Text(tr("决定每日、每周和每月的起止时间。"))
    }
    Section {
      if value.locate {
        navigation("定位菜单栏图标", icon: "menubar.rectangle", command: "locate", shortcut: "⇧⌘M")
      }
      navigation("使用引导", icon: "questionmark.circle", command: "guide")
    } header: {
      Text(tr("更多设置"))
    }
  }

  private func navigation(_ title: String, icon: String, command: String, shortcut: String? = nil)
    -> some View
  {
    Button {
      action(command, "")
    } label: {
      HStack {
        Label(tr(title), systemImage: icon)
        Spacer()
        if let shortcut { Text(shortcut).foregroundStyle(.secondary) }
        Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(
          .secondary)
      }.contentShape(Rectangle())
    }.buttonStyle(.plain)
  }

  @ViewBuilder
  private func privacySection(_ value: DashboardSettingsData.Privacy) -> some View {
    Section {
      detail("设备标识", value.device)
      detail("存储位置", value.path)
      detail("元数据记录", value.count)
    } header: {
      Label(tr("本地存储"), systemImage: "internaldrive")
    }
    Section {
      status("设备同步", value.sync)
      status("本地网关", value.gateway)
      status("远程遥测", false)
    } header: {
      Label(tr("网络与同步"), systemImage: "network")
    } footer: {
      Text(
        tr("用量和匿名标识保存在本机。桌面版默认从 GitHub 检查和下载更新，可在菜单栏或托盘关闭。账号核实、设备同步、价格汇率更新和网关按需联网。手动输入的 API 密钥不保存。")
      )
      .fixedSize(horizontal: false, vertical: true)
    }
  }

  private func detail(_ name: String, _ value: String) -> some View {
    LabeledContent {
      Text(value).textSelection(.enabled).multilineTextAlignment(.trailing)
        .fixedSize(horizontal: false, vertical: true)
    } label: {
      Text(tr(name)).fixedSize()
    }
  }
  private func status(_ name: String, _ enabled: Bool) -> some View {
    LabeledContent(tr(name)) {
      Label(tr(enabled ? "已启用" : "已关闭"), systemImage: enabled ? "checkmark.circle" : "minus.circle")
    }
  }
}

private struct ZonePicker: View {
  @Binding var zone: String
  let options: [String]
  @LocalState private var open = false
  @LocalState private var query = ""
  private var matches: [String] {
    let key = query.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(
      of: " ", with: "_")
    if key.isEmpty { return [zone] + options.filter { $0 != zone } }
    return options.filter { $0.localizedCaseInsensitiveContains(key) }
  }
  var body: some View {
    Button {
      query = ""
      open = true
    } label: {
      HStack(spacing: 6) {
        Text(zone).lineLimit(1).truncationMode(.middle)
        Image(systemName: "chevron.up.chevron.down").font(.caption2)
      }
    }
    .help(zone)
    .popover(isPresented: $open) {
      VStack(spacing: 10) {
        TextField(tr("搜索时区"), text: $query).textFieldStyle(.roundedBorder)
          .onSubmit {
            if let next = matches.first {
              zone = next
              open = false
            }
          }
        let rows = matches
        if rows.isEmpty {
          ContentUnavailableView.search(text: query)
        } else {
          ScrollView {
            LazyVStack(spacing: 0) {
              ForEach(rows, id: \.self) { name in
                Button {
                  zone = name
                  open = false
                } label: {
                  HStack {
                    Image(systemName: "checkmark").opacity(name == zone ? 1 : 0)
                    Text(name)
                    Spacer()
                  }.padding(.vertical, 5).contentShape(Rectangle())
                }.buttonStyle(.plain)
              }
            }
          }.id(query)
        }
      }.padding(12).frame(width: 320, height: 330)
    }
  }
}

private struct MonitoringSettings: View {
  let model: DashboardSettingsData.Monitoring
  let action: (String, String) -> Void
  struct Draft: Equatable {
    var interval, threshold: String
    init(_ model: DashboardSettingsData.Monitoring) {
      interval = String(model.interval)
      threshold = Self.percent(model.threshold)
    }
    static func percent(_ number: Double) -> String {
      if let whole = Int(exactly: number) { return String(whole) }
      return String(number)
    }
    var valid: Bool {
      guard let seconds = Int(interval), let percent = Double(threshold) else { return false }
      return (5...3600).contains(seconds) && (1...100).contains(percent)
    }
  }
  @LocalState private var draft: Draft?
  private var current: Draft { draft ?? Draft(model) }
  private var dirty: Bool { current != Draft(model) }

  private func update(_ value: Draft) {
    let changed = value != Draft(model)
    if changed != dirty { action("dirty", changed ? "on" : "off") }
    draft = changed ? value : nil
  }

  private func save() {
    let value = current
    guard dirty, value.valid, let seconds = Int(value.interval),
      let percent = Double(value.threshold)
    else { return }
    // Normalize equivalent inputs such as 015 before awaiting the saving
    // snapshot. A failed save keeps the draft and its navigation guard.
    var normalized = value
    normalized.interval = String(seconds)
    normalized.threshold = Draft.percent(percent)
    update(normalized)
    guard normalized != Draft(model) else { return }
    action("monitoring", "{\"interval\":\(seconds),\"threshold\":\(percent)}")
  }

  private func field(
    _ title: String, _ path: WritableKeyPath<Draft, String>, bounds: ClosedRange<Int>
  ) -> some View {
    let text = Binding<String>(
      get: { current[keyPath: path] },
      set: { next in
        var value = current
        value[keyPath: path] = next
        update(value)
      })
    let step = Binding<Int>(
      get: {
        guard let number = Double(text.wrappedValue), number.isFinite else {
          return bounds.lowerBound
        }
        return Int(min(Double(bounds.upperBound), max(Double(bounds.lowerBound), number)))
      }, set: { text.wrappedValue = String($0) })
    return LabeledContent(tr(title)) {
      HStack(spacing: 6) {
        TextField(tr(title), text: text).labelsHidden().frame(width: 74)
          .multilineTextAlignment(.trailing).monospacedDigit()
          .onSubmit { save() }
        Stepper(tr(title), value: step, in: bounds).labelsHidden().fixedSize()
      }
    }
  }

  var body: some View {
    Section {
      field("扫描间隔（秒）", \.interval, bounds: 5...3600)
    } header: {
      Label(tr("本地日志"), systemImage: "doc.text.magnifyingglass")
    } footer: {
      Text(tr("有新活动时，刘海会响应文件变化。受系统监听的目录静置 5 分钟后，备用检查间隔至少为 45 秒。"))
    }
    Section {
      field("额度提醒阈值（%）", \.threshold, bounds: 1...100)
      if !current.valid {
        Label(
          tr("扫描间隔需为 5 至 3600 的整数秒，提醒阈值需为 1% 至 100%。"), systemImage: "exclamationmark.triangle"
        )
        .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      }
      HStack {
        Spacer()
        Button(tr("还原")) { update(Draft(model)) }.disabled(!dirty)
        Button(tr("保存偏好")) { save() }.buttonStyle(.borderedProminent).disabled(
          !dirty || !current.valid)
      }
    } header: {
      Label(tr("提醒"), systemImage: "bell")
    } footer: {
      Text(tr("达到阈值后，可在窗口右上角的铃铛中查看提醒。"))
    }
    .onChange(of: Draft(model)) { _, saved in
      if draft == saved {
        draft = nil
        action("dirty", "off")
      }
    }
    Section {
      Toggle(isOn: Binding(get: { model.enabled }, set: { action("feed", $0 ? "on" : "off") })) {
        VStack(alignment: .leading, spacing: 4) {
          Text(tr("Codex 临时重置提醒"))
          Text(tr("关注 Tibo 的公开消息，仅提醒开启后新发布的重置消息。")).font(.callout).foregroundStyle(.secondary)
        }
      }.toggleStyle(.switch).foregroundStyle(.primary).tint(.primary)
      HStack {
        Link("Data: codex-reset.com", destination: URL(string: "https://codex-reset.com/")!)
        Spacer()
        if model.enabled {
          Text(model.status).foregroundStyle(.secondary).multilineTextAlignment(.trailing)
          if model.failed {
            Image(systemName: "exclamationmark.triangle").foregroundStyle(.secondary)
          }
        }
      }.font(.callout)
    } footer: {
      Text(tr("仅在本机生效。开启后每 15 分钟最多查询一次第三方公告，不发送账号或用量。"))
    }
  }
}
