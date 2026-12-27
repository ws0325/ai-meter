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

// Settings and data management share one column, including the explanatory
// text below a group. Keep fields alive when scrolling away from a draft.
struct DashboardPreferencePage<Content: View>: View {
  @ViewBuilder let content: () -> Content

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) { content() }
        .frame(maxWidth: 780, alignment: .leading)
        .padding(24)
        .frame(maxWidth: .infinity)
    }
    .dashboardCanvas()
    .symbolRenderingMode(.monochrome)
  }
}

private struct DashboardPreferenceRowStyle: LabeledContentStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 0) {
      configuration.label.layoutPriority(1)
      Spacer(minLength: 16)
      configuration.content
    }
  }
}

struct DashboardPreferenceGroup<Content: View>: View {
  let title: String
  let symbol: String
  @ViewBuilder let content: () -> Content

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Label(title, systemImage: symbol).font(.dashboardSection)
      VStack(alignment: .leading, spacing: 13) { content() }
        .labeledContentStyle(DashboardPreferenceRowStyle())
        .frame(maxWidth: .infinity, alignment: .leading)
        .dashboardCard()
    }
  }
}

struct DashboardPreferenceNote: View {
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text).font(.body).foregroundStyle(.secondary).lineSpacing(3)
      .fixedSize(horizontal: false, vertical: true)
  }
}

struct DashboardPreferenceLink: View {
  let title: String
  let symbol: String
  var detail: String = ""
  let perform: () -> Void

  var body: some View {
    DashboardHoverRow {
      Button(action: perform) {
        HStack(spacing: 10) {
          Label(title, systemImage: symbol).font(.dashboardTitle)
          Spacer(minLength: 8)
          if !detail.isEmpty { Text(detail).foregroundStyle(.secondary) }
          Image(systemName: "chevron.right").font(.caption.weight(.semibold))
            .foregroundStyle(.secondary)
        }.padding(.vertical, 4).contentShape(Rectangle())
      }.buttonStyle(.plain)
    }
  }
}

struct DashboardSettings: View {
  let model: DashboardSettingsData
  let action: (String, String) -> Void
  @Binding var islandEnabled: Bool
  @Binding var islandPreferences: IslandPreferences
  var focusIsland: Int = 0

  var body: some View {
    ScrollViewReader { proxy in
      DashboardPreferencePage {
        if let general = model.general {
          generalSection(general)
        } else if let monitoring = model.monitoring {
          MonitoringSettings(model: monitoring, action: action)
        } else if let privacy = model.privacy {
          privacySection(privacy)
        }
      }
      .task(id: focusIsland) {
        guard focusIsland > 0, model.general != nil else { return }
        // Allow the freshly opened page to register the section with the scroll view.
        await Task.yield()
        guard !Task.isCancelled else { return }
        proxy.scrollTo("island-settings", anchor: .top)
      }
    }.id(model.pane)
  }

  private func choice(_ key: String, _ current: String) -> Binding<String> {
    Binding(get: { current }, set: { if $0 != current { action(key, $0) } })
  }

  @ViewBuilder
  private func generalSection(_ value: DashboardSettingsData.General) -> some View {
    DashboardPreferenceGroup(title: tr("外观"), symbol: "circle.lefthalf.filled") {
      Picker(tr("外观"), selection: choice("theme", value.theme)) {
        Text(tr("跟随系统")).tag("auto")
        Text(tr("浅色")).tag("light")
        Text(tr("深色")).tag("dark")
      }.pickerStyle(.segmented).labelsHidden().controlSize(.large)
    }
    DashboardPreferenceGroup(title: tr("灵动岛"), symbol: "menubar.rectangle") {
      Toggle(tr("启用灵动岛"), isOn: $islandEnabled).toggleStyle(.switch)
      if islandEnabled { DashboardIslandSettings(preferences: $islandPreferences) }
    }.id("island-settings")
    DashboardPreferenceGroup(title: tr("语言与地区"), symbol: "globe") {
      LabeledContent {
        Picker(tr("界面语言"), selection: choice("language", value.language)) {
          ForEach(value.languages) { option in
            Text(option.id == "auto" ? tr("跟随系统") : option.label).tag(option.id)
          }
        }.pickerStyle(.menu).labelsHidden().fixedSize()
      } label: {
        Label(tr("界面语言"), systemImage: "character.bubble").font(.dashboardTitle)
      }
      DashboardDivider()
      LabeledContent {
        Picker(tr("显示币种"), selection: choice("currency", value.currency)) {
          ForEach(value.currencies, id: \.self) { Text($0).tag($0) }
        }.pickerStyle(.menu).labelsHidden().fixedSize()
      } label: {
        Label(tr("显示币种"), systemImage: "banknote").font(.dashboardTitle)
      }
      DashboardDivider()
      LabeledContent {
        ZonePicker(zone: choice("zone", value.zone), options: value.zones)
      } label: {
        Label(tr("统计时区"), systemImage: "clock").font(.dashboardTitle)
      }
      DashboardPreferenceNote(tr("决定每日、每周和每月的起止时间。"))
    }
    DashboardPreferenceGroup(title: tr("更多设置"), symbol: "slider.horizontal.3") {
      if value.locate {
        DashboardPreferenceLink(title: tr("定位菜单栏图标"), symbol: "menubar.rectangle", detail: "⇧⌘M") {
          action("locate", "")
        }
        DashboardDivider()
      }
      DashboardPreferenceLink(title: tr("使用引导"), symbol: "questionmark.circle") {
        action("guide", "")
      }
    }
  }

  @ViewBuilder
  private func privacySection(_ value: DashboardSettingsData.Privacy) -> some View {
    DashboardPreferenceGroup(title: tr("本地存储"), symbol: "internaldrive") {
      LabeledContent {
        Text(value.count).font(.dashboardKPI).textSelection(.enabled)
      } label: {
        Text(tr("元数据记录")).font(.dashboardTitle)
      }
      DashboardDivider()
      detail("设备标识", value.device)
      DashboardDivider()
      detail("存储位置", value.path)
    }
    DashboardPreferenceGroup(title: tr("网络与同步"), symbol: "network") {
      status("设备同步", value.sync)
      DashboardDivider()
      status("本地网关", value.gateway)
      DashboardDivider()
      status("远程遥测", false)
      DashboardPreferenceNote(
        tr("用量和匿名标识保存在本机。桌面版默认从 GitHub 检查和下载更新，可在菜单栏或托盘关闭。账号核实、设备同步、价格汇率更新和网关按需联网。手动输入的 API 密钥不保存。")
      )
    }
  }

  private func detail(_ name: String, _ value: String) -> some View {
    LabeledContent {
      Text(value).textSelection(.enabled).multilineTextAlignment(.trailing)
        .fixedSize(horizontal: false, vertical: true)
    } label: {
      Text(tr(name)).font(.dashboardTitle).fixedSize()
    }
  }
  private func status(_ name: String, _ enabled: Bool) -> some View {
    LabeledContent {
      DashboardBadge(tr(enabled ? "已启用" : "已关闭"), tint: enabled ? .green : .secondary)
    } label: {
      Text(tr(name)).font(.dashboardTitle)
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
    return LabeledContent {
      HStack(spacing: 6) {
        TextField(tr(title), text: text).labelsHidden().textFieldStyle(.roundedBorder).frame(
          width: 74
        )
        .multilineTextAlignment(.trailing).monospacedDigit()
        .onSubmit { save() }
        Stepper(tr(title), value: step, in: bounds).labelsHidden().fixedSize()
      }
    } label: {
      Text(tr(title)).font(.dashboardTitle)
    }
  }

  var body: some View {
    DashboardPreferenceGroup(title: tr("本地日志"), symbol: "doc.text.magnifyingglass") {
      field("扫描间隔（秒）", \.interval, bounds: 5...3600)
      DashboardPreferenceNote(tr("有新活动时，刘海会响应文件变化。受系统监听的目录静置 5 分钟后，备用检查间隔至少为 45 秒。"))
    }
    DashboardPreferenceGroup(title: tr("提醒"), symbol: "bell") {
      field("额度提醒阈值（%）", \.threshold, bounds: 1...100)
      DashboardPreferenceNote(tr("达到阈值后，可在窗口右上角的铃铛中查看提醒。"))
    }
    VStack(alignment: .leading, spacing: 12) {
      if !current.valid {
        Label(
          tr("扫描间隔需为 5 至 3600 的整数秒，提醒阈值需为 1% 至 100%。"), systemImage: "exclamationmark.triangle"
        ).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
      }
      HStack {
        Spacer()
        Button(tr("还原")) { update(Draft(model)) }.disabled(!dirty)
        Button(tr("保存偏好")) { save() }.buttonStyle(.borderedProminent).disabled(
          !dirty || !current.valid)
      }
    }
    .onChange(of: Draft(model)) { _, saved in
      if draft == saved {
        draft = nil
        action("dirty", "off")
      }
    }
  }
}
