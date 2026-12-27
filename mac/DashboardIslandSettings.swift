import SwiftUI

private typealias IslandSettingsState<Value> = SwiftUI.State<Value>

struct DashboardIslandPage: View {
  @Binding var enabled: Bool
  @Binding var preferences: IslandPreferences
  let locate: () -> Void
  @AppStorage("islandChart") private var chart = IslandChart.steps.rawValue
  @AppStorage("barMode") private var barMode = 0

  var body: some View {
    DashboardPreferencePage {
      VStack(alignment: .leading, spacing: 14) {
        HStack {
          Label(tr("灵动岛"), systemImage: "menubar.rectangle").font(.dashboardSection)
          Spacer()
          Toggle(tr("启用灵动岛"), isOn: $enabled).labelsHidden().toggleStyle(.switch)
        }
        if enabled {
          DashboardIslandSettings(preferences: $preferences)
          DashboardDivider()
          HStack {
            Label(tr("默认图表样式"), systemImage: "chart.bar").font(.dashboardTitle)
            Spacer()
            Picker(tr("默认图表样式"), selection: $chart) {
              ForEach(IslandChart.allCases, id: \.self) { item in
                Label(item.title, systemImage: item.symbol).tag(item.rawValue)
              }
            }.pickerStyle(.menu).labelsHidden().fixedSize()
          }
        } else {
          DashboardPreferenceNote(tr("悬停预览，点按展开。所有 Mac 都能从菜单栏打开。"))
        }
      }.dashboardCard()
      DashboardPreferenceGroup(title: tr("菜单栏"), symbol: "menubar.rectangle") {
        LabeledContent {
          let titles = MeterBar.modeTitles
          Picker(tr("显示内容"), selection: $barMode) {
            ForEach(titles.indices, id: \.self) { index in Text(titles[index]).tag(index) }
          }.labelsHidden().pickerStyle(.menu).fixedSize()
        } label: {
          Label(tr("显示内容"), systemImage: "text.alignleft").font(.dashboardTitle)
        }
        DashboardDivider()
        DashboardPreferenceLink(
          title: tr("定位菜单栏图标"), symbol: "scope", detail: "⇧⌘M", perform: locate)
      }
    }
  }
}

extension IslandMode {
  fileprivate var label: String {
    switch self {
    case .smart: tr("智能混合")
    case .live: tr("仅实时浮现")
    case .pinned: tr("纯固定锁定")
    }
  }
  fileprivate var note: String {
    switch self {
    case .smart: tr("空闲时显示常驻工具，运行时自动切换到活跃工具。")
    case .live: tr("只在有任务时显示，结束后自动收起。")
    case .pinned: tr("始终显示选定的工具，不被其他任务替换。")
    }
  }
  fileprivate var symbol: String {
    switch self {
    case .smart: "sparkles"
    case .live: "bolt.fill"
    case .pinned: "pin.fill"
    }
  }
  fileprivate var color: Color {
    switch self {
    case .smart: DashboardTheme.accent
    case .live: DashboardTheme.token
    case .pinned: DashboardTheme.estimate
    }
  }
}

// The sheet and the preferences page edit one binding. Only the demo tasks
// are simulated, using the very same slot selection as the live island.
struct DashboardIslandSettings: View {
  @Binding var preferences: IslandPreferences
  var compact = false
  @IslandSettingsState private var demo: Int?
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.pixelLength) private var pixel
  private var current: IslandPreferences { preferences.normalized() }
  private var example: Int { demo ?? (current.mode == .live ? current.slotCount : 0) }
  private var guests: [IslandProvider] {
    let favorites = current.pinned
    let tools = [IslandProvider.gemini, .codex, .claude, .qwen, .opencode]
    let order =
      current.mode == .smart ? tools.filter { !favorites.contains($0) } : [.codex, .claude]
    return Array(order.prefix(min(example, current.slotCount)))
  }

  var body: some View {
    VStack(alignment: .leading, spacing: compact ? 9 : 16) {
      preview
      VStack(spacing: compact ? 6 : 8) {
        ForEach(IslandMode.allCases, id: \.self) { mode in modeButton(mode) }
      }.accessibilityElement(children: .contain).accessibilityLabel(tr("显示模式"))
      HStack(spacing: 12) {
        Text(tr("槽位数量")).font(.dashboardTitle)
        Spacer(minLength: 4)
        Picker(
          tr("槽位数量"),
          selection: Binding(
            get: { current.slotCount },
            set: { count in
              var next = current
              next.slotCount = count
              demo = nil
              preferences = next.normalized()
            })
        ) {
          Text(tr("一个槽位")).tag(1)
          Text(tr("两个槽位")).tag(2)
        }.pickerStyle(.segmented).labelsHidden().fixedSize()
      }
      if current.mode != .live {
        pinControls
      }
    }
  }

  private func modeButton(_ mode: IslandMode) -> some View {
    let selected = current.mode == mode
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
    return Button {
      var next = current
      next.mode = mode
      demo = nil
      preferences = next
    } label: {
      HStack(spacing: 12) {
        Image(systemName: mode.symbol)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(.white)
          .frame(width: 34, height: 34)
          .background(mode.color, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
        VStack(alignment: .leading, spacing: 3) {
          Text(mode.label).font(.dashboardTitle).foregroundStyle(.white)
          Text(mode.note).font(.system(size: compact ? 12 : 13)).foregroundStyle(
            DashboardTheme.secondary
          )
          .fixedSize(horizontal: false, vertical: true)
        }.multilineTextAlignment(.leading)
        Spacer(minLength: 4)
        Image(systemName: selected ? "checkmark.circle.fill" : "circle")
          .font(.system(size: 18, weight: .medium))
          .foregroundStyle(selected ? DashboardTheme.accent : Color.white.opacity(0.28))
      }
      .padding(.horizontal, 12).padding(.vertical, compact ? 7 : 11)
      .background(compact ? DashboardTheme.card : DashboardTheme.well, in: shape)
      .overlay {
        shape.fill(DashboardTheme.accent.opacity(selected ? 0.06 : 0))
          .strokeBorder(
            selected ? DashboardTheme.accent : .white.opacity(0.08), lineWidth: selected ? 1 : pixel
          )
          .allowsHitTesting(false)
      }.contentShape(shape)
    }.buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
  }

  @ViewBuilder private var pinControls: some View {
    if current.slotCount == 1 {
      providerPicker(0)
    } else {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 10) {
          providerPicker(0)
          swapButton
          providerPicker(1)
        }
        VStack(alignment: .leading, spacing: 8) {
          HStack {
            providerPicker(0)
            swapButton
          }
          providerPicker(1)
        }
      }
    }
  }

  private var swapButton: some View {
    Button {
      var updated = current
      guard updated.pinned.count == 2 else { return }
      updated.pinned.swapAt(0, 1)
      preferences = updated
    } label: {
      Image(systemName: "arrow.left.arrow.right").frame(width: 26, height: 26)
    }.buttonStyle(.plain).accessibilityLabel(tr("交换左右位置")).help(tr("交换左右位置"))
  }

  private func providerPicker(_ index: Int) -> some View {
    let title = tr("槽位 {0}", index + 1)
    let selected = current.pinned[index]
    return HStack(spacing: 8) {
      Text(title).font(.callout.weight(.medium)).foregroundStyle(DashboardTheme.secondary)
        .fixedSize()
      Spacer(minLength: 0)
      DashboardBrand(name: selected.displayName, size: 18)
      Picker(
        title,
        selection: Binding(
          get: { selected },
          set: { next in
            var updated = current
            guard updated.pinned.indices.contains(index), !updated.pinned.contains(next) else {
              return
            }
            updated.pinned[index] = next
            demo = nil
            preferences = updated
          })
      ) {
        ForEach(IslandProvider.allCases, id: \.self) { item in
          Text(item.displayName).tag(item).disabled(
            selected != item && current.pinned.contains(item))
        }
      }.pickerStyle(.menu).labelsHidden().fixedSize()
    }.dashboardWell(padding: 9)
  }

  private var preview: some View {
    let active = guests
    let shown = current.slots(for: active)
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
    return ZStack(alignment: .top) {
      Color(.sRGB, red: 17 / 255, green: 18 / 255, blue: 21 / 255)
      HStack(spacing: 0) {
        if let first = shown.first { wing(first, left: true, active: active.contains(first)) }
        Capsule().fill(.white.opacity(0.04)).frame(width: 8, height: 8).frame(width: 84)
        if shown.count > 1 { wing(shown[1], left: false, active: active.contains(shown[1])) }
      }
      .padding(.horizontal, 16).frame(height: 36)
      .background(Color.black)
      .clipShape(IslandSurface(attached: true, expanded: false))
      .offset(x: shown.count == 1 ? -46 : 0)
      .animation(reduceMotion ? nil : .smooth(duration: 0.36), value: shown)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(tr("示例"))
      .accessibilityValue(
        shown.isEmpty ? tr("空闲") : shown.map(\.displayName).joined(separator: ", "))
    }
    .frame(height: compact ? 77 : 98)
    .clipShape(shape)
    .overlay(shape.strokeBorder(.white.opacity(0.08), lineWidth: pixel))
    .overlay(alignment: .bottom) {
      Group {
        if current.mode == .pinned {
          Label(tr("纯固定锁定"), systemImage: "pin.fill").font(.callout).foregroundStyle(.secondary)
            .frame(height: 24)
        } else {
          Picker(tr("示例"), selection: Binding(get: { example }, set: { demo = $0 })) {
            Text(tr("空闲")).tag(0)
            Text(tr("一个工具")).tag(1)
            if current.slotCount == 2 { Text(tr("两个工具")).tag(2) }
          }.pickerStyle(.segmented).labelsHidden().fixedSize().controlSize(.small)
        }
      }.padding(.bottom, compact ? 9 : 15)
    }
  }

  private func wing(_ provider: IslandProvider, left: Bool, active: Bool) -> some View {
    let isLive = current.mode != .pinned && active
    let used: Double? = provider.supportsQuota ? (left ? 26 : 46) : nil
    let example =
      isLive
      ? (left ? "48 tok/s" : "32 tok/s")
      : used.map { String(format: "%g%%", $0) } ?? MeterSummary.compact(18000) + " tok"
    let label = Text(verbatim: example).font(.islandLabel)
      .foregroundStyle(isLive ? Color.white : DashboardTheme.healthy)
    // Draw the real mark and light, so this sample cannot drift from the island.
    return HStack(spacing: 4) {
      if left { label }
      if left && isLive { SessionDot(state: .streaming) }
      IslandMark(provider: provider, value: used, color: DashboardTheme.healthy)
      if !left && isLive { SessionDot(state: .streaming) }
      if !left { label }
    }.frame(width: 92, alignment: left ? .trailing : .leading).id(provider)
      .lineLimit(1).minimumScaleFactor(0.82)
      .transition(.scale(scale: 0.8).combined(with: .opacity))
  }
}
