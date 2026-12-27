import SwiftUI

private typealias IslandSettingsState<Value> = SwiftUI.State<Value>

// Both the tour and Settings edit the same preferences. Only the simulated
// number of active tools is local, so the example never changes live activity.
struct DashboardIslandSettings: View {
  @Binding var preferences: IslandPreferences
  var compact = false
  @IslandSettingsState private var tools = 2
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorScheme) private var scheme

  private var current: IslandPreferences { preferences.normalized() }
  private var visible: [IslandProvider] {
    if current.mode == .pinned { return current.pinned }
    return Array([IslandProvider.codex, .claude].prefix(min(tools, current.slotCount)))
  }

  private func selection<Value>(_ path: WritableKeyPath<IslandPreferences, Value>) -> Binding<Value>
  {
    Binding(
      get: { current[keyPath: path] },
      set: { next in
        var updated = current
        updated[keyPath: path] = next
        preferences = updated.normalized()
      })
  }

  var body: some View {
    VStack(alignment: .leading, spacing: compact ? 9 : 14) {
      preview
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 18) { displayControls }
        VStack(alignment: .leading, spacing: 10) { displayControls }
      }
      if current.mode == .pinned {
        pinControls
      }
      DashboardPreferenceNote(
        current.mode == .pinned
          ? tr("始终显示选定的工具，空闲时也会保留。")
          : tr("按今天累计 Token 排列活跃工具，空闲时自动隐藏。"))
    }
  }

  @ViewBuilder private var displayControls: some View {
    VStack(alignment: .leading, spacing: 5) {
      Text(tr("槽位数量")).font(.dashboardTitle)
      Picker(tr("槽位数量"), selection: selection(\.slotCount)) {
        Text(tr("一个槽位")).tag(1)
        Text(tr("两个槽位")).tag(2)
      }.pickerStyle(.segmented).labelsHidden()
    }.frame(maxWidth: .infinity, alignment: .leading)
    VStack(alignment: .leading, spacing: 5) {
      Text(tr("显示模式")).font(.dashboardTitle)
      Picker(tr("显示模式"), selection: selection(\.mode)) {
        Text(tr("实时活跃")).tag(IslandMode.live)
        Text(tr("固定常驻")).tag(IslandMode.pinned)
      }.pickerStyle(.segmented).labelsHidden()
    }.frame(maxWidth: .infinity, alignment: .leading)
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
      Image(systemName: "arrow.left.arrow.right")
    }.accessibilityLabel(tr("交换左右位置")).help(tr("交换左右位置"))
  }

  private func providerPicker(_ index: Int) -> some View {
    let title = index == 0 ? tr("左侧") : tr("右侧")
    let selected = current.pinned[index]
    let items = IslandProvider.allCases.filter { $0 == selected || !current.pinned.contains($0) }
    return HStack(spacing: 7) {
      Text(title).foregroundStyle(.secondary)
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
            preferences = updated
          })
      ) {
        ForEach(items, id: \.self) { item in
          Text(item.displayName).tag(item)
        }
      }.pickerStyle(.menu).labelsHidden().frame(minWidth: 168)
    }
  }

  private var preview: some View {
    let shown = visible
    return ZStack(alignment: .top) {
      LinearGradient(
        colors: [
          Color(red: 0.16, green: 0.26, blue: 0.52),
          Color(red: 0.30, green: 0.54, blue: 0.84),
          Color(red: 0.78, green: 0.75, blue: 0.91),
        ], startPoint: .topLeading, endPoint: .bottomTrailing
      ).brightness(scheme == .dark ? -0.14 : 0)
      HStack {
        ViewThatFits(in: .horizontal) {
          Text("Argus AI Usage").fixedSize()
          Image(systemName: "chart.bar.fill")
        }.frame(maxWidth: .infinity, alignment: .leading)
        Color.clear.frame(width: 302)
        Text(tr("示例")).frame(maxWidth: .infinity, alignment: .trailing)
      }
      .font(.system(size: 12, weight: .semibold)).foregroundStyle(.white)
      .padding(.horizontal, 14).frame(height: 34)
      .background(Color.black.opacity(0.25))
      // The cutout stays centered while the first tool expands to the left.
      HStack(spacing: 0) {
        if let left = shown.first { wing(left, left: true) }
        Color.clear.frame(width: 88)
        if shown.count > 1 { wing(shown[1], left: false) }
      }
      .padding(.horizontal, 14).frame(height: 34)
      .background(Color.black)
      .overlay(alignment: .bottom) {
        if current.mode == .live && !shown.isEmpty {
          IslandAura(style: .lip).frame(height: 4)
        }
      }
      .clipShape(IslandSurface(attached: true, expanded: false))
      .offset(x: shown.count == 1 ? -45 : 0)
      .animation(reduceMotion ? nil : .smooth(duration: 0.36), value: shown)
    }
    .frame(height: compact ? 64 : 88)
    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(tr("示例"))
    .accessibilityValue(shown.isEmpty ? tr("空闲") : shown.map(\.displayName).joined(separator: ", "))
    .overlay(alignment: .bottom) {
      if current.mode == .live {
        Picker(tr("示例"), selection: $tools) {
          Text(tr("空闲")).tag(0)
          Text(tr("一个工具")).tag(1)
          Text(tr("两个工具")).tag(2)
        }.pickerStyle(.segmented).labelsHidden().colorScheme(.dark)
          .padding(.bottom, compact ? 5 : 13)
      }
    }
  }

  private func wing(_ provider: IslandProvider, left: Bool) -> some View {
    let isLive = current.mode == .live
    let example =
      isLive
      ? (left ? "48 tok/s" : "32 tok/s")
      : (provider.supportsQuota ? (left ? "26%" : "46%") : MeterSummary.compact(18000) + " tok")
    let label = Text(verbatim: example)
      .font(.system(size: 11, weight: .semibold, design: .rounded))
      .foregroundStyle(isLive ? Color.white : provider.color)
    return HStack(spacing: 5) {
      if left { label }
      if left && isLive { Circle().fill(.cyan).frame(width: 5, height: 5) }
      DashboardBrand(name: provider.displayName, size: 19).environment(\.colorScheme, .dark)
      if !left && isLive { Circle().fill(.cyan).frame(width: 5, height: 5) }
      if !left { label }
    }.frame(width: 90, alignment: left ? .trailing : .leading).id(provider)
      .lineLimit(1).minimumScaleFactor(0.82)
      .transition(.scale(scale: 0.8).combined(with: .opacity))
  }
}
