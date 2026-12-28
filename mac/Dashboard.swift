import AppKit
import SwiftUI
import WebKit

private typealias Local<Value> = SwiftUI.State<Value>

// The columns share the window's clear surface. A system split view would
// install a second sampling surface behind the sidebar.
struct DashboardView: View {
  @ObservedObject var model: DashboardModel
  let web: WKWebView?
  @Local private var sidebarWidth: CGFloat = 220
  @Local private var dragStart: CGFloat?
  @Local private var search = ""
  @FocusState private var searching: Bool
  @Environment(\.accessibilityReduceMotion) private var still

  init(model: DashboardModel, web: WKWebView?) {
    self.model = model
    self.web = web
  }

  var body: some View {
    GeometryReader { geometry in
      let limit = max(208, min(264, geometry.size.width - 540))
      let width = min(sidebarWidth, limit)
      HStack(spacing: 0) {
        if model.sidebarVisible {
          DashboardSidebar(model: model, search: $search, searching: $searching) { result in
            search = ""
            searching = false
            model.openSearchResult(result)
          }
          .padding(.top, 64)
          .frame(width: width).frame(maxHeight: .infinity)
          .background(LinearGradient(colors: [0.12, 0.28, 0.52].map { Color.black.opacity($0) },
            startPoint: .top, endPoint: .bottom))
          .overlay(alignment: .trailing) { resizeHandle(width: width, limit: limit) }
        }
        ZStack {
          if let web {
            DashboardPane(web: web).opacity(model.connected ? 1 : 0)
          }
          if !model.connected { waiting }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
      .navigationTitle(model.page.title)
      .toolbar {
        // Only a 20 pt margin remains above the tour in a 560 pt window.
        // Native toolbar items sit above the WebKit dialog and would cover the demo.
        if !model.shared.tour || geometry.size.height >= 632 {
          toolbar(width: width, available: geometry.size.width - (model.sidebarVisible ? width : 110))
        }
      }
    }
    .ignoresSafeArea(.container, edges: .vertical)
    .onChange(of: model.searching) { _, _ in
      // The field can be mounted in this same update when the sidebar was hidden.
      DispatchQueue.main.async { searching = true }
    }
    .environment(\.dashboardAccent, model.shared.accent)
    .tint(model.shared.accent.primary)
    .preferredColorScheme(.dark)
    .overlay(alignment: .bottom) { toast }
    .overlay(alignment: .bottomTrailing) {
      if let offer = model.visibleOffer {
        VStack(alignment: .leading, spacing: 12) {
          HStack(spacing: 8) {
            Label(tr("发现新版本 {0}", offer.version), systemImage: "arrow.down.circle")
              .font(.system(size: 15, weight: .semibold))
              .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button { model.chooseUpdate(offer, install: false) } label: {
              Image(systemName: "xmark").font(.system(size: 12, weight: .semibold))
                .foregroundStyle(DashboardTheme.soft).frame(width: 26, height: 26)
                .contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityLabel(tr("关闭更新提醒")).help(tr("关闭更新提醒"))
          }
          HStack(spacing: 8) {
            Spacer(minLength: 0)
            Button { model.chooseUpdate(offer, install: false) } label: {
              Text(tr("稍后")).padding(.horizontal, 14).frame(height: 32)
                .contentShape(Capsule())
            }
            Button { model.chooseUpdate(offer, install: true) } label: {
              Text(tr("立即更新")).foregroundStyle(.black)
                .padding(.horizontal, 16).frame(height: 32)
                .background(model.shared.accent.primary, in: Capsule())
            }
          }.font(.system(size: 13, weight: .semibold)).buttonStyle(.plain)
        }
        .frame(width: 272, alignment: .leading).padding(16)
        .dashboardGlass(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(tr("软件更新"))
        .padding(20)
      }
    }
  }

  @ViewBuilder private var waiting: some View {
    if model.shared.error.isEmpty {
      ProgressView().controlSize(.small).accessibilityLabel(tr("读取中"))
    } else {
      VStack(spacing: 10) {
        Image(systemName: "exclamationmark.triangle").font(.system(size: 26, weight: .light))
          .foregroundStyle(DashboardTheme.secondary)
        Text(tr("暂时读不到数据")).font(.system(size: 15, weight: .semibold))
        Text(model.shared.error).font(.system(size: 13)).foregroundStyle(DashboardTheme.secondary)
          .multilineTextAlignment(.center).frame(maxWidth: 380)
        Button(tr("重试")) { model.retry() }.dashboardButton(prominent: true).controlSize(.large)
      }.padding(24)
    }
  }

  private func resizeHandle(width: CGFloat, limit: CGFloat) -> some View {
    func resize(_ value: CGFloat) { sidebarWidth = min(limit, max(208, value)) }
    return Color.white.opacity(0.10).frame(width: 0.5)
      .frame(width: 8, alignment: .trailing).contentShape(Rectangle())
      .onHover { inside in
        if inside { NSCursor.resizeLeftRight.push() } else { NSCursor.pop() }
      }
      .gesture(DragGesture(minimumDistance: 0, coordinateSpace: .global)
        .onChanged { value in
          if dragStart == nil { dragStart = width }
          resize((dragStart ?? width) + value.translation.width)
        }
        .onEnded { _ in dragStart = nil })
      .focusable()
      .onMoveCommand { direction in
        if direction == .left { resize(width - 8) }
        if direction == .right { resize(width + 8) }
      }
      .accessibilityElement()
      .accessibilityLabel(tr("调整侧边栏宽度"))
      .accessibilityValue(String(Int(width)))
      .accessibilityAdjustableAction { action in resize(width + (action == .increment ? 8 : -8)) }
  }

  // MARK: Toolbar

  private var tabs: some View {
    Picker(model.page.title, selection: Binding(
      get: { model.place.toolbarTab }, set: { model.open(model.page, tab: $0) })
    ) {
      ForEach(model.page.tabs) { Text($0.label).tag($0.id) }
    }
  }

  // Native segmented controls give every segment the width of the longest
  // label. Reserve room for history, dates, sync and notifications as well.
  private func fitsTabs(_ width: CGFloat) -> Bool {
    let font = NSFont.systemFont(ofSize: NSFont.systemFontSize)
    let labels = model.page.tabs.map { ($0.label as NSString).size(withAttributes: [.font: font]).width }
    let controls: CGFloat = model.place.dated ? 390 : 260
    return width >= ceil((labels.max() ?? 0) + 32) * CGFloat(labels.count) + controls
  }

  @ToolbarContentBuilder private func toolbar(width: CGFloat, available: CGFloat) -> some ToolbarContent {
    if #available(macOS 26.0, *), model.sidebarVisible {
      ToolbarItem(placement: .navigation) {
        Color.clear.frame(width: width - 144, height: 1).accessibilityHidden(true)
      }.sharedBackgroundVisibility(.hidden)
    }
    ToolbarItem(placement: .navigation) {
      Button { model.sidebarVisible.toggle() } label: {
        Label(tr("切换侧边栏"), systemImage: "sidebar.left")
      }.disabled(model.shared.modal).help(tr("切换侧边栏"))
    }
    if #available(macOS 26.0, *) {
      ToolbarItem(placement: .navigation) {
        Color.clear.frame(width: 8, height: 1).accessibilityHidden(true)
      }.sharedBackgroundVisibility(.hidden)
    }
    ToolbarItemGroup(placement: .navigation) {
      Button {
        model.back()
      } label: {
        Label(tr("返回"), systemImage: "chevron.left")
      }.disabled(!model.shared.back || model.shared.modal).help(tr("返回"))
      Button {
        model.forward()
      } label: {
        Label(tr("前进"), systemImage: "chevron.right")
      }.disabled(!model.shared.forward || model.shared.modal).help(tr("前进"))
    }
    if !model.page.tabs.isEmpty {
      ToolbarItem(placement: .principal) {
        // Keep the date, sync and alerts visible even with longer translated tabs.
        Group {
          if fitsTabs(available) { tabs.pickerStyle(.segmented) } else { tabs.pickerStyle(.menu) }
        }.labelsHidden().fixedSize().disabled(model.shared.modal)
      }
    }
    if #available(macOS 26.0, *) {
      ToolbarSpacer(.flexible, placement: .primaryAction)
    } else {
      ToolbarItem(placement: .primaryAction) { Spacer() }
    }
    if model.place.dated, let period = model.shared.period {
      ToolbarItem(placement: .primaryAction) {
        DashboardPeriodMenu(model: model, period: period).disabled(model.shared.modal)
      }
    }
    ToolbarItemGroup(placement: .primaryAction) {
      Button {
        model.act("sync")
      } label: {
        Label(tr("立即同步"), systemImage: "arrow.clockwise")
          .modifier(DashboardSpin(active: model.shared.busy && !still))
      }.disabled(model.shared.busy || model.shared.modal).help(tr("立即同步"))
      DashboardAlertsButton(model: model).disabled(model.shared.modal)
    }
  }

  // MARK: Toast

  private var toast: some View {
    ZStack {
      if let item = model.toast {
        Button {
          model.dismissToast()
        } label: {
          Text(item.text).font(.system(size: 13, weight: .medium))
            .lineLimit(3).multilineTextAlignment(.center)
            .padding(.horizontal, 18).padding(.vertical, 11).frame(maxWidth: 480)
            .fixedSize(horizontal: true, vertical: true)
            .dashboardGlass(Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain).padding(.bottom, 24)
        .transition(still ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        .id(item.stamp)
      }
    }.animation(still ? nil : .snappy(duration: 0.32, extraBounce: 0.08), value: model.toast)
  }
}

private struct DashboardSpin: ViewModifier {
  let active: Bool
  func body(content: Content) -> some View {
    if #available(macOS 15.0, *) {
      content.symbolEffect(.rotate, isActive: active)
    } else {
      content.symbolEffect(.pulse, isActive: active)
    }
  }
}

/// Keeps one web view across updates of the SwiftUI tree.
struct DashboardPane: NSViewRepresentable {
  let web: WKWebView
  func makeNSView(context: Context) -> WKWebView { web }
  func updateNSView(_ view: WKWebView, context: Context) {}
}

// MARK: - Sidebar

private struct DashboardSidebar: View {
  @ObservedObject var model: DashboardModel
  @Binding var search: String
  @FocusState.Binding var searching: Bool
  let choose: (DashboardSearch.Result) -> Void
  @Namespace private var space
  @Environment(\.accessibilityReduceMotion) private var still

  private var results: [DashboardSearch.Result] {
    DashboardSearch.find(search, terms: model.shared.terms)
  }
  var body: some View {
    // All seven entries fit at the minimum height. Only search results scroll.
    VStack(spacing: 0) {
      HStack(spacing: 6) {
        Image(systemName: "magnifyingglass").accessibilityHidden(true)
        TextField(tr("搜索功能"), text: $search,
          prompt: Text(tr("搜索功能")).foregroundColor(DashboardTheme.secondary))
          .textFieldStyle(.plain).focused($searching).foregroundStyle(.white)
          .onSubmit { if let first = results.first { choose(first) } }
          .onExitCommand {
            if search.isEmpty { searching = false } else { search = "" }
          }
        if !search.isEmpty {
          Button { search = ""; searching = true } label: {
            Image(systemName: "xmark.circle.fill")
          }.buttonStyle(.plain).accessibilityLabel(tr("清除搜索"))
        }
      }
      .font(.system(size: 13)).foregroundStyle(DashboardTheme.secondary)
      .padding(.horizontal, 10).frame(height: 30)
      .background(.white.opacity(0.10), in: Capsule())
      .overlay { Capsule().strokeBorder(searching ? model.shared.accent.rim : .white.opacity(0.10),
        lineWidth: searching ? 1 : 0.5) }
      .padding(.horizontal, 10).padding(.bottom, 8)
      if DashboardSearch.fold(search).isEmpty {
        VStack(spacing: 2) {
          ForEach(DashboardPage.shortcuts) { page in
            row(page).padding(.top, page == .accounts ? 12 : 0)
          }
          Spacer(minLength: 0)
          row(.general)
        }
        .padding(.horizontal, 10)
        .animation(still ? nil : .snappy(duration: 0.3, extraBounce: 0.05), value: model.page)
      } else {
        ScrollView {
          VStack(alignment: .leading, spacing: 2) {
            heading(tr("搜索结果"))
            ForEach(results) { item in
              Button {
                choose(item)
              } label: {
                DashboardRow(symbol: item.place.page.symbol, title: item.title, detail: item.detail)
              }.buttonStyle(DashboardRowStyle())
            }
            if results.isEmpty {
              Text(tr("没有找到相关功能")).font(.system(size: 12))
                .foregroundStyle(DashboardTheme.secondary).padding(.horizontal, 10)
            }
          }
          .padding(.horizontal, 10).padding(.bottom, 12)
        }
        .scrollIndicators(.never)
        .clipped()
      }
      status.fixedSize(horizontal: false, vertical: true)
    }
    .opacity(model.shared.modal ? 0.4 : 1).disabled(model.shared.modal)
    .animation(.easeOut(duration: 0.18), value: model.shared.modal)
  }

  private func heading(_ text: String) -> some View {
    Text(text).font(.system(size: 11, weight: .semibold)).foregroundStyle(DashboardTheme.faint)
      .padding(.horizontal, 10).padding(.top, 14).padding(.bottom, 3)
      .accessibilityAddTraits(.isHeader)
  }

  private func row(_ page: DashboardPage) -> some View {
    let selected = page == model.page
    return Button {
      model.open(page)
    } label: {
      DashboardRow(symbol: page.symbol, title: page.title, selected: selected, atBottom: page == .general) {
        switch page {
        case .reset:
          if model.shared.unread {
            Circle().fill(DashboardTheme.notice).frame(width: 6, height: 6)
              .accessibilityLabel(tr("未读"))
          }
          Text(model.shared.nextReset)
        case .live:
          if model.shared.awaiting > 0 {
            Circle().fill(DashboardTheme.warning).frame(width: 6, height: 6).accessibilityHidden(true)
            Text(String(model.shared.awaiting)).accessibilityLabel(
              tr("{0} 运行中 · {1} 待确认", model.shared.running, model.shared.awaiting))
              .help(tr("{0} 运行中 · {1} 待确认", model.shared.running, model.shared.awaiting))
          } else if model.shared.running > 0 {
            Circle().fill(DashboardTheme.healthy).frame(width: 6, height: 6)
              .phaseAnimator(still ? [1] : [1, 0.35]) { dot, level in
                dot.opacity(level)
              } animation: { _ in
                .easeInOut(duration: 0.9)
              }
              .accessibilityHidden(true)
            Text(String(model.shared.running)).accessibilityLabel(
              tr("{0} 个正在工作", model.shared.running))
          }
        default: EmptyView()
        }
      }
    }
    .buttonStyle(DashboardRowStyle(selected: selected))
    .background {
      if selected {
        DashboardHighlight(atBottom: page == .general).matchedGeometryEffect(id: "selection", in: space)
      }
    }
    .accessibilityAddTraits(selected ? .isSelected : [])
  }

  /// Tells whether the figures are fresh. It leads to the cause when they are not.
  private var status: some View {
    let trouble = !model.shared.issue.isEmpty
    return Button {
      if trouble, let place = DashboardPage.resolve(model.shared.issueRoute) {
        model.open(place)
      } else {
        model.act("sync")
      }
    } label: {
      HStack(spacing: 7) {
        Image(systemName: trouble ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
          .foregroundStyle(trouble ? DashboardTheme.warning : DashboardTheme.healthy)
          .contentTransition(.symbolEffect(.replace))
          .opacity(model.shared.busy ? 0 : 1)
          .overlay { if model.shared.busy { ProgressView().controlSize(.mini) } }
        Text(model.shared.sync.isEmpty ? tr("读取中") : model.shared.sync)
          .lineLimit(1).minimumScaleFactor(0.85)
        Spacer(minLength: 0)
      }
      .font(.system(size: 11, weight: .medium)).monospacedDigit()
      .foregroundStyle(DashboardTheme.secondary).padding(.horizontal, 10).frame(height: 30)
    }
    .buttonStyle(DashboardRowStyle())
    .disabled(model.shared.busy || !model.connected)
    .help(trouble ? model.shared.issue : tr("立即同步"))
    .padding(10)
  }
}

private struct DashboardRow<Badge: View>: View {
  @Environment(\.dashboardAccent) private var accent
  let symbol, title: String
  var detail = ""
  var selected = false
  var atBottom = false
  @ViewBuilder var badge: () -> Badge
  var body: some View {
    HStack(spacing: 9) {
      Image(systemName: symbol).font(.system(size: 14, weight: .regular))
        .foregroundStyle(selected ? accent.primary : DashboardTheme.soft)
        // At the clear end of the glass the darker accents also need a lift.
        .brightness(selected && atBottom ? 0.10 : 0)
        .frame(width: 20)
      Text(title).font(.system(size: 13, weight: selected ? .semibold : .medium))
        .foregroundStyle(.white.opacity(selected ? 1 : 0.88))
        .minimumScaleFactor(0.84)
        .lineLimit(detail.isEmpty ? 1 : nil)
        .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: 4)
      if detail.isEmpty {
        HStack(spacing: 5) { badge() }
          .font(.system(size: 11, weight: .medium)).monospacedDigit()
          .foregroundStyle(DashboardTheme.secondary).fixedSize()
      } else {
        Text(detail).font(.system(size: 11)).foregroundStyle(DashboardTheme.secondary).fixedSize()
      }
    }
    .padding(.horizontal, 10).frame(minHeight: detail.isEmpty ? 32 : 42)
  }
}
extension DashboardRow where Badge == EmptyView {
  init(symbol: String, title: String, detail: String) {
    self.init(symbol: symbol, title: title, detail: detail) { EmptyView() }
  }
}

private struct DashboardRowStyle: ButtonStyle {
  var selected = false
  @Local private var hovering = false
  @Environment(\.isEnabled) private var enabled
  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: 11, style: .continuous)
    let light = selected || !enabled ? 0 : configuration.isPressed ? 0.13 : hovering ? 0.07 : 0
    configuration.label
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(.white.opacity(light), in: shape)
      .contentShape(shape)
      .animation(.easeOut(duration: 0.12), value: hovering)
      .onHover { hovering = $0 }
  }
}

private struct DashboardHighlight: View {
  let atBottom: Bool
  @Environment(\.dashboardAccent) private var accent
  @Environment(\.pixelLength) private var pixel
  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 11, style: .continuous)
    shape.fill(accent.fill).background(.black.opacity(atBottom ? 0.45 : 0), in: shape).overlay {
      shape.strokeBorder(accent.rim, lineWidth: pixel)
    }
  }
}

// MARK: - Toolbar menus

private struct DashboardPeriodMenu: View {
  @ObservedObject var model: DashboardModel
  let period: DashboardSnapshot.Period
  @Local private var custom = false
  var body: some View {
    Menu {
      ForEach(period.options.filter { $0.id != "自定义" }) { option in
        Toggle(
          isOn: Binding(get: { option.id == period.id }, set: { _ in model.choose(period: option.id) })
        ) {
          Text(option.label)
          if let note = option.note, !note.isEmpty { Text(note + " Token") }
        }
      }
      Divider()
      Toggle(isOn: Binding(get: { period.id == "自定义" }, set: { _ in custom = true })) {
        Text(tr("自定义…"))
      }
    } label: {
      Label(period.label, systemImage: "calendar").labelStyle(.titleAndIcon)
    }
    .help(
      period.from.replacingOccurrences(of: "-", with: "/") + " – "
        + period.to.replacingOccurrences(of: "-", with: "/")
    )
    .accessibilityLabel(tr("统计时段")).accessibilityValue(period.label)
    .popover(isPresented: $custom, arrowEdge: .bottom) {
      DashboardRange(period: period) { from, to, calendar in
        custom = false
        model.choose(from: from, to: to, calendar: calendar)
      }
    }
  }
}

private struct DashboardRange: View {
  @Environment(\.dashboardAccent) private var accent
  let apply: (Date, Date, Calendar) -> Void
  @Local private var from: Date
  @Local private var to: Date
  // Plain calendar days. The pages place them in the chosen time zone.
  private let calendar = Calendar(identifier: .gregorian)
  init(
    period: DashboardSnapshot.Period, apply: @escaping (Date, Date, Calendar) -> Void
  ) {
    self.apply = apply
    let calendar = Calendar(identifier: .gregorian)
    let day = { (text: String) -> Date in
      let parts = text.split(separator: "-").compactMap { Int($0) }
      guard parts.count == 3 else { return Date() }
      return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
        ?? Date()
    }
    _from = Local(initialValue: day(period.from))
    _to = Local(initialValue: day(period.to))
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text(tr("自定义日期")).font(.system(size: 15, weight: .semibold))
      Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 10) {
        GridRow {
          Text(tr("开始日期")).foregroundStyle(DashboardTheme.secondary)
          DatePicker(tr("开始日期"), selection: $from, displayedComponents: .date).labelsHidden()
        }
        GridRow {
          Text(tr("结束日期")).foregroundStyle(DashboardTheme.secondary)
          DatePicker(tr("结束日期"), selection: $to, in: from..., displayedComponents: .date)
            .labelsHidden()
        }
      }
      .environment(\.calendar, calendar)
      Button {
        apply(from, to, calendar)
      } label: {
        Text(tr("应用日期")).frame(maxWidth: .infinity)
      }.dashboardButton(prominent: true).controlSize(.large).keyboardShortcut(.defaultAction)
    }
    .font(.system(size: 13)).padding(18).frame(width: 268)
    .tint(accent.primary).preferredColorScheme(.dark)
  }
}

/// Everything that asks for attention. Each line leads to its page.
private struct DashboardAlertsButton: View {
  @ObservedObject var model: DashboardModel
  @Local private var shown = false
  var body: some View {
    Button {
      shown.toggle()
    } label: {
      Label(tr("提醒"), systemImage: model.shared.alerts.isEmpty ? "bell" : "bell.badge")
        .contentTransition(.symbolEffect(.replace))
    }
    .help(tr("提醒")).accessibilityValue(String(model.shared.alerts.count))
    .popover(isPresented: $shown, arrowEdge: .bottom) { list }
  }
  private var list: some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack {
        Text(tr("提醒")).font(.system(size: 15, weight: .semibold))
        Spacer()
        Button(tr("提醒设置")) {
          shown = false
          model.open(.reset)
        }.buttonStyle(.link).font(.system(size: 12))
      }.padding(.horizontal, 10).padding(.bottom, 6)
      if model.shared.alerts.isEmpty {
        Label(tr("没有需要处理的提醒"), systemImage: "checkmark.circle")
          .font(.system(size: 13)).foregroundStyle(DashboardTheme.secondary)
          .frame(maxWidth: .infinity).frame(height: 64)
      }
      ForEach(model.shared.alerts) { alert in
        Button {
          shown = false
          switch alert.kind {
          case "quota": model.open(.reset)
          case "budget": model.open(.billing, tab: "budgets")
          default: model.open(.billing, tab: "bills")
          }
        } label: {
          HStack(spacing: 10) {
            Image(
              systemName: alert.kind == "quota"
                ? "gauge.with.dots.needle.67percent"
                : alert.kind == "budget" ? "chart.pie" : "creditcard"
            )
            .foregroundStyle(alert.kind == "renew" ? DashboardTheme.soft : DashboardTheme.warning)
            .frame(width: 20)
            VStack(alignment: .leading, spacing: 2) {
              Text(alert.title).font(.system(size: 13, weight: .medium)).foregroundStyle(.white)
              Text(alert.detail).font(.system(size: 11)).monospacedDigit()
                .foregroundStyle(DashboardTheme.secondary)
            }.lineLimit(1)
          }.padding(.horizontal, 10).frame(height: 44)
        }.buttonStyle(DashboardRowStyle())
      }
    }.padding(10).padding(.top, 4).frame(width: 330).preferredColorScheme(.dark)
  }
}
