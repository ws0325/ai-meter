import SwiftUI
import WebKit

// AppKit owns window lifetime. The same native navigation model is used for
// the SwiftUI pages and for the shared editors, including their draft guards.
private typealias Local<Value> = SwiftUI.State<Value>
struct DashboardSnapshot: Decodable {
  struct Destination: Decodable, Identifiable {
    let id, label, short: String
    let compact: String?
    let terms: [String]
  }
  struct Section: Decodable, Identifiable {
    let id, label: String
    let items: [Destination]
  }
  let route, group, selected, title, theme, language, sync, issue, toast, firstScan: String
  let sections: [Section]
  let gateway: Destination?
  let alerts, searchFocus: Int
  let busy, back, forward, modal, advanced, expandable: Bool
  var overview: DashboardOverviewData?
  var analysis: DashboardAnalysisData?
  var settings: DashboardSettingsData?
  var accounts: DashboardAccountsData?
  var data: DashboardDataState?
  var catalog: DashboardCatalogData?
  var liveSessions: [MeterSummary.LiveSession]?
  static let routesBySection = [
    ["0"], ["5"], ["accounts"], ["1", "2", "3", "6"],
    ["4", "budgets", "api", "prices", "rates"], ["island"],
    ["sources", "sync", "backup", "general", "privacy"],
  ]
  static let shortcuts = routesBySection.compactMap(\.first) + ["general"]
  static let expectedRoutes = Set(routesBySection.joined())
  var native: Bool {
    !modal && !advanced
      && (overview != nil || analysis != nil || settings != nil || accounts != nil || data != nil
        || catalog != nil || route == "island")
  }
}

@MainActor final class DashboardModel: ObservableObject {
  // The first-run sheet has its own short-lived channel. Opening the tour
  // preserves the current page, including unsaved edits in the shared editor.
  struct Guide {
    let language: String
    let busy: Bool
    let message: String
  }
  @Published private(set) var guide: Guide?
  func updateGuide(_ state: [String: Any]) {
    guard state["open"] as? Bool == true else {
      guide = nil
      return
    }
    guard let language = state["language"] as? String else { return }
    guide = Guide(
      language: language, busy: state["busy"] as? Bool ?? false,
      message: state["message"] as? String ?? "")
  }

  func guideAction(_ key: String, _ value: String) {
    guard let guide, !guide.busy else { return }
    web.callAsyncJavaScript(
      "window.dispatchEvent(new CustomEvent('argus-guide',{detail:{key,value}}))",
      arguments: ["key": key, "value": value], in: nil, in: .page, completionHandler: nil)
  }

  @Published var islandEnabled = true
  var changeIslandEnabled: ((Bool) -> Void)?
  var islandEnabledBinding: Binding<Bool> {
    Binding(
      get: { self.islandEnabled },
      set: { enabled in
        self.islandEnabled = enabled
        self.changeIslandEnabled?(enabled)
      })
  }
  @Published var islandPreferences = IslandPreferences()
  weak var liveActivity: LiveSessionFeed?
  var changeIslandPreferences: ((IslandPreferences) -> Void)?
  var islandBinding: Binding<IslandPreferences> {
    Binding(
      get: { self.islandPreferences },
      set: { value in
        self.islandPreferences = value.normalized()
        self.changeIslandPreferences?(self.islandPreferences)
      })
  }
  @Published var snapshot: DashboardSnapshot?
  @Published var zoom: CGFloat = 1
  @Published var dirty = false
  let web: WKWebView
  private var decoder = JSONDecoder()
  private(set) var nativePages = Set<String>()
  private(set) var nativeMetrics = 0
  init(web: WKWebView, zoom: CGFloat) {
    self.web = web
    self.zoom = zoom
  }
  func update(_ text: String) {
    guard var next = try? decoder.decode(DashboardSnapshot.self, from: Data(text.utf8)) else {
      // A malformed snapshot must leave the existing web editor accessible.
      snapshot = nil
      web.evaluateJavaScript(
        "document.documentElement.dataset.platform='shared';window.dispatchEvent(new CustomEvent('argus-native',{detail:{key:'advanced',value:''}}))"
      )
      return
    }
    if snapshot?.route != next.route {
      dirty = false
    }
    if next.modal && next.route == snapshot?.route {
      next.settings = snapshot?.settings
      next.overview = snapshot?.overview
      next.analysis = snapshot?.analysis
      next.accounts = snapshot?.accounts
      next.data = snapshot?.data
      next.catalog = snapshot?.catalog
    }
    if next.native { nativePages.insert(next.route) }
    if let overview = next.overview { nativeMetrics = overview.metrics.count }
    snapshot = next
  }
  func send(_ key: String, _ value: String = "") {
    if key == "dirty" { dirty = value == "on" }
    if dirty && (key == "advanced" || key == "summary") {
      guard let window = web.window else { return }
      let alert = NSAlert()
      alert.messageText = tr("要放弃未保存的更改吗？")
      alert.addButton(withTitle: tr("继续编辑"))
      alert.addButton(withTitle: tr("放弃更改并离开"))
      alert.beginSheetModal(for: window) { [weak self] result in
        guard result == .alertSecondButtonReturn else { return }
        self?.send("dirty", "off")
        self?.send(key, value)
      }
      return
    }
    web.callAsyncJavaScript(
      "window.dispatchEvent(new CustomEvent('argus-native',{detail:{key,value}}))",
      arguments: ["key": key, "value": value], in: nil, in: .page, completionHandler: nil)
  }
}

private struct SharedEditor: NSViewRepresentable {
  let web: WKWebView
  func makeNSView(context: Context) -> WKWebView { web }
  func updateNSView(_ nsView: WKWebView, context: Context) {}
}

private func dashboardSymbol(_ key: String) -> String {
  switch key {
  case "overview", "0": return "square.grid.2x2"
  case "platforms", "1": return "chart.bar"
  case "2": return "cube"
  case "3": return "folder"
  case "billing", "4": return "creditcard"
  case "live", "5": return "waveform.path.ecg"
  case "6": return "doc.text"
  case "accounts": return "gauge.with.dots.needle.67percent"
  case "island": return "menubar.rectangle"
  case "budgets": return "chart.pie"
  case "sources": return "gearshape"
  case "sync": return "arrow.triangle.2.circlepath.icloud"
  case "backup": return "clock.arrow.circlepath"
  case "monitoring": return "bell"
  case "api": return "key"
  case "prices": return "tag"
  case "rates": return "arrow.left.arrow.right"
  case "privacy": return "hand.raised"
  default: return "gearshape"
  }
}

struct NativeDashboard: View {
  @ObservedObject var model: DashboardModel
  let openOneReset: () -> Void
  @Local private var search = ""
  @Local private var resultIndex = 0
  @Local private var sidebarVisible = true
  @Environment(\.pixelLength) private var pixel
  @FocusState private var focused: Bool
  private var current: DashboardSnapshot? { model.snapshot }

  var body: some View {
    GeometryReader { bounds in
      let narrow = bounds.size.width < 960
      HStack(spacing: 0) {
        if sidebarVisible {
          navigation(short: bounds.size.height < 655)
            .frame(width: narrow ? 210 : 222)
            .frame(maxHeight: .infinity)
            .background(DashboardTheme.sidebar)
            .overlay(alignment: .trailing) {
              Rectangle().fill(.white.opacity(0.07)).frame(width: pixel)
            }
            .disabled(current?.modal == true)
        }
        VStack(spacing: 0) {
          if let view = current {
            header(view, compact: narrow).disabled(view.modal)
            if let section = view.sections.first(where: { $0.id == view.group }),
              section.items.count > 1
            {
              DashboardPills(section: section, selected: view.selected) {
                model.send("goto", $0)
              }.disabled(view.modal)
            }
          }
          content
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .ignoresSafeArea(.container, edges: .top)
    .dashboardCanvas()
    .preferredColorScheme(.dark)
    .sheet(isPresented: Binding(get: { model.guide != nil }, set: { _ in })) {
      if let guide = model.guide {
        DashboardWelcome(
          language: guide.language, busy: guide.busy, message: guide.message,
          changeLanguage: { model.guideAction("language", $0) },
          finish: { model.guideAction("finish", $0) }, islandEnabled: model.islandEnabledBinding,
          islandPreferences: model.islandBinding
        ).preferredColorScheme(.dark)
      }
    }
    .onChange(of: current?.searchFocus) { _, value in
      if (value ?? 0) > 0 { showSearch() }
    }
    .onChange(of: current?.route) { _, _ in
      search = ""
      focused = false
    }
    .background { shortcuts }
  }

  // Keep a single WebKit tree alive so switching to a detailed tool preserves filters and drafts.
  private var content: some View {
    ZStack {
      SharedEditor(web: model.web)
        .opacity(current?.native == true ? 0 : 1)
        .allowsHitTesting(current?.native != true)
        .accessibilityHidden(current?.native == true)
      if let view = current, !view.advanced {
        GeometryReader { bounds in
          nativeBody(view)
            .frame(width: bounds.size.width / model.zoom, height: bounds.size.height / model.zoom)
            .scaleEffect(model.zoom, anchor: .topLeading)
        }.clipped()
          .opacity(view.native ? 1 : 0)
          .allowsHitTesting(view.native)
          .accessibilityHidden(!view.native)
      }
    }.frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private var shortcuts: some View {
    Group {
      Button(tr("搜索功能")) { showSearch() }.keyboardShortcut("f", modifiers: .command)
      Button(tr("搜索功能")) { showSearch() }.keyboardShortcut("k", modifiers: .command)
      Button(tr("返回")) { model.send("back") }.keyboardShortcut("[", modifiers: .command)
        .disabled(current?.back != true)
      Button(tr("前进")) { model.send("forward") }.keyboardShortcut("]", modifiers: .command)
        .disabled(current?.forward != true)
      ForEach(DashboardSnapshot.shortcuts.indices, id: \.self) { index in
        Button("⌘" + String(index + 1)) {
          model.send("goto", DashboardSnapshot.shortcuts[index])
        }.keyboardShortcut(KeyEquivalent(Character(String(index + 1))), modifiers: .command)
      }
    }
    .frame(width: 0, height: 0).opacity(0).accessibilityHidden(true).disabled(
      current?.modal == true)
  }

  private func showSearch() {
    sidebarVisible = true
    DispatchQueue.main.async { focused = true }
  }

  private func header(_ view: DashboardSnapshot, compact: Bool) -> some View {
    let title = view.sections.first { $0.id == view.group }?.label ?? view.title
    return HStack(spacing: compact ? 6 : 10) {
      if !sidebarVisible { sidebarButton }
      Text(title)
        .font(.system(size: compact ? 21 : 24, weight: .bold)).tracking(-0.45)
        .lineLimit(2).minimumScaleFactor(0.78).fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
      Spacer(minLength: 4)
      Button(action: openOneReset) {
        HStack(spacing: 6) {
          Image(systemName: "calendar.badge.clock").foregroundStyle(DashboardTheme.accent)
          Text(verbatim: "One Reset").font(.system(size: 13, weight: .semibold))
        }
        .fixedSize().padding(.horizontal, 13).frame(height: 32)
        .background(DashboardTheme.card, in: Capsule())
        .overlay(Capsule().strokeBorder(.white.opacity(0.12), lineWidth: pixel))
        .contentShape(Capsule())
      }.buttonStyle(.plain).fixedSize().help(tr("公开重置公告")).accessibilityLabel("One Reset")
      headerAction("arrow.clockwise", tr("立即同步")) { model.send("sync") }
        .disabled(view.busy).keyboardShortcut("r", modifiers: .command)
      headerAction(view.alerts > 0 ? "bell.badge" : "bell", tr("提醒")) { model.send("alerts") }
        .accessibilityValue(String(view.alerts))
      if view.expandable {
        let name = view.advanced ? tr("返回概览") : tr("详细工具")
        Button {
          model.send(view.advanced ? "summary" : "advanced")
        } label: {
          HStack(spacing: 6) {
            Image(systemName: view.advanced ? "rectangle.grid.2x2" : "wrench.and.screwdriver")
            if !compact { Text(name).font(.system(size: 13, weight: .medium)) }
          }.fixedSize().padding(.horizontal, compact ? 8 : 12).frame(height: 32)
            .background(DashboardTheme.card, in: Capsule())
            .overlay(Capsule().strokeBorder(.white.opacity(0.09), lineWidth: pixel))
        }.buttonStyle(.plain).accessibilityLabel(name)
          .help(view.advanced ? name : tr("在详细工具中打开完整表格、编辑和导出功能"))
      }
    }
    .padding(.leading, sidebarVisible ? 24 : 92).padding(.trailing, compact ? 16 : 24)
    .frame(minHeight: 64)
    .padding(.top, 4)
  }

  private func headerAction(_ icon: String, _ label: String, action: @escaping () -> Void)
    -> some View
  {
    Button(action: action) {
      Image(systemName: icon).font(.system(size: 15, weight: .medium))
        .frame(width: 32, height: 32).contentShape(Circle())
    }.buttonStyle(.plain).help(label).accessibilityLabel(label)
  }

  private var sidebarButton: some View {
    headerAction("sidebar.left", tr("切换侧边栏")) {
      sidebarVisible.toggle()
      search = ""
    }.keyboardShortcut("s", modifiers: [.control, .command])
  }

  private func matches(_ view: DashboardSnapshot) -> [DashboardSnapshot.Destination] {
    let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !query.isEmpty else { return [] }
    var direct: [DashboardSnapshot.Destination] = []
    var aliases: [DashboardSnapshot.Destination] = []
    var related: [DashboardSnapshot.Destination] = []
    func add(_ item: DashboardSnapshot.Destination, heading: String) {
      if item.label.localizedCaseInsensitiveContains(query)
        || item.short.localizedCaseInsensitiveContains(query)
      {
        direct.append(item)
      } else if item.terms.contains(where: { $0.localizedCaseInsensitiveContains(query) }) {
        aliases.append(item)
      } else if heading.localizedCaseInsensitiveContains(query) {
        related.append(item)
      }
    }
    for section in view.sections {
      for item in section.items { add(item, heading: section.label) }
    }
    if let gateway = view.gateway { add(gateway, heading: "") }
    return direct + aliases + related
  }
  private func moveSelection(_ change: Int) -> KeyPress.Result {
    guard let view = current else { return .ignored }
    let count = matches(view).count
    if count == 0 { return .ignored }
    resultIndex = (resultIndex + count + change) % count
    return .handled
  }
  private func sidebarSection(
    _ title: String, _ items: ArraySlice<DashboardSnapshot.Section>,
    view: DashboardSnapshot, short: Bool
  ) -> some View {
    VStack(alignment: .leading, spacing: short ? 2 : 4) {
      Text(tr(title)).font(.system(size: 11.5, weight: .semibold))
        .foregroundStyle(.white.opacity(0.56)).padding(.leading, 13).padding(.bottom, 4)
        .accessibilityAddTraits(.isHeader)
      ForEach(items) { section in
        let active = view.group == section.id
        Button {
          if !active { model.send("section", section.id) }
        } label: {
          HStack(spacing: 10) {
            Image(systemName: dashboardSymbol(section.id))
              .symbolRenderingMode(.monochrome)
              .font(.system(size: 15, weight: active ? .semibold : .regular)).frame(width: 19)
            Text(section.label).font(
              .system(size: short ? 13 : 14, weight: active ? .semibold : .medium)
            )
            .lineLimit(1).minimumScaleFactor(0.84).allowsTightening(true).multilineTextAlignment(
              .leading
            )
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
          }
          .foregroundStyle(active ? Color.white : .white.opacity(0.81))
          .padding(.horizontal, 11).frame(minHeight: short ? 32 : 40)
          .background(active ? DashboardTheme.accent : Color.clear, in: Capsule())
          .contentShape(Capsule())
        }
        .buttonStyle(DashboardSidebarStyle(active: active))
        .accessibilityAddTraits(active ? .isSelected : [])
        .help(
          section.label + "   ⌘"
            + String((view.sections.firstIndex { $0.id == section.id } ?? 0) + 1))
      }
    }
  }

  private func destinations(_ view: DashboardSnapshot, short: Bool) -> some View {
    ScrollView {
      VStack(alignment: .leading, spacing: short ? 13 : 23) {
        sidebarSection("监控与账本", view.sections.prefix(5), view: view, short: short)
        sidebarSection("灵动岛与系统", view.sections.dropFirst(5), view: view, short: short)
      }.padding(.horizontal, 12).padding(.vertical, short ? 4 : 8)
    }.scrollBounceBehavior(.basedOnSize).scrollIndicators(.hidden)
  }

  @ViewBuilder private func searchResults(_ view: DashboardSnapshot) -> some View {
    let results = matches(view)
    if results.isEmpty {
      ContentUnavailableView.search(text: search)
    } else {
      ScrollViewReader { proxy in
        ScrollView {
          VStack(spacing: 4) {
            ForEach(results) { item in
              Button {
                search = ""
                model.send("goto", item.id)
              } label: {
                Label(item.label, systemImage: dashboardSymbol(item.id))
                  .multilineTextAlignment(.leading)
                  .frame(maxWidth: .infinity, alignment: .leading).padding(10)
                  .background(
                    item.id == results[min(resultIndex, results.count - 1)].id
                      ? DashboardTheme.accent.opacity(0.20) : .clear,
                    in: RoundedRectangle(cornerRadius: 10)
                  )
                  .contentShape(Rectangle())
              }.buttonStyle(.plain).id(item.id)
            }
          }.padding(.horizontal, 12)
        }.onChange(of: resultIndex) { _, index in
          if results.indices.contains(index) { proxy.scrollTo(results[index].id) }
        }
      }
    }
  }

  @ViewBuilder private func navigation(short: Bool) -> some View {
    VStack(spacing: 5) {
      HStack {
        Spacer()
        sidebarButton
      }.padding(.horizontal, 12).padding(.top, 3)
      HStack(spacing: 8) {
        Image(nsImage: NSApplication.shared.applicationIconImage)
          .resizable().interpolation(.high).frame(width: 27, height: 27)
        Text("Argus AI Usage").font(.headline).lineLimit(1).minimumScaleFactor(0.82)
        Spacer()
      }.padding(.horizontal, 18).padding(.vertical, short ? 1 : 6)
      HStack(spacing: 7) {
        Image(systemName: "magnifyingglass")
          .font(.system(size: 13, weight: .medium)).foregroundStyle(.secondary)
          .accessibilityHidden(true)
        TextField(tr("搜索功能"), text: $search)
          .textFieldStyle(.plain)
          .focused($focused)
          .onChange(of: search) { _, _ in resultIndex = 0 }
          .onKeyPress(.downArrow) { moveSelection(1) }
          .onKeyPress(.upArrow) { moveSelection(-1) }
          .onSubmit {
            guard let view = current else { return }
            let items = matches(view)
            guard items.indices.contains(resultIndex) else { return }
            let target = items[resultIndex]
            search = ""
            focused = false
            model.send("goto", target.id)
          }
          .onExitCommand {
            search = ""
            focused = false
          }
          .accessibilityLabel(tr("搜索页面和设置"))
        if !search.isEmpty {
          Button {
            search = ""
            focused = true
          } label: {
            Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
          }
          .buttonStyle(.plain).help(tr("清除搜索")).accessibilityLabel(tr("清除搜索"))
        }
      }
      .padding(.horizontal, 10).frame(height: 32)
      .background(DashboardTheme.card, in: RoundedRectangle(cornerRadius: 9))
      .overlay {
        RoundedRectangle(cornerRadius: 9).strokeBorder(
          focused ? DashboardTheme.accent : .primary.opacity(0.085), lineWidth: focused ? 2 : 0.5)
      }
      .padding(.horizontal, 13).padding(.vertical, short ? 4 : 8)
      if let view = current {
        if search.isEmpty { destinations(view, short: short) } else { searchResults(view) }
        Spacer(minLength: 0)
        if !view.sync.isEmpty {
          Button {
            model.send(view.issue.isEmpty ? "sync" : "issue")
          } label: {
            HStack(spacing: 9) {
              Circle().fill(statusColor(view)).frame(width: 8, height: 8)
                .accessibilityHidden(true)
              Text(view.sync).lineLimit(2).minimumScaleFactor(0.88).multilineTextAlignment(.leading)
                .font(.system(size: 12, weight: .medium)).monospacedDigit()
              Spacer(minLength: 0)
              Image(
                systemName: view.issue.isEmpty
                  ? "arrow.triangle.2.circlepath" : "exclamationmark.triangle"
              )
              .foregroundStyle(.secondary)
            }
            .padding(12)
            .background(
              Color(.sRGB, red: 24 / 255, green: 26 / 255, blue: 30 / 255),
              in: RoundedRectangle(cornerRadius: 12)
            )
            .overlay(
              RoundedRectangle(cornerRadius: 12).strokeBorder(
                .white.opacity(0.09), lineWidth: pixel)
            )
            .contentShape(Rectangle())
          }.buttonStyle(.plain).help(view.issue.isEmpty ? tr("立即同步") : view.issue)
            .padding(.horizontal, 12).padding(.bottom, 14)
        }
      } else {
        Spacer()
      }
    }
  }

  private func statusColor(_ snapshot: DashboardSnapshot) -> Color {
    if !snapshot.issue.isEmpty { return DashboardTheme.warning }
    if snapshot.busy { return .blue }
    if snapshot.sync == tr("手动模式") || snapshot.sync.hasSuffix("—") { return .secondary }
    return DashboardTheme.healthy
  }

  @ViewBuilder private func nativeBody(_ v: DashboardSnapshot) -> some View {
    VStack(spacing: 0) {
      if !v.firstScan.isEmpty {
        HStack {
          Label(v.firstScan, systemImage: "externaldrive")
          Spacer()
          Button(tr("管理数据源")) { model.send("goto", "sources") }
          Button(tr("知道了")) { model.send("dismiss") }
        }.padding(.horizontal, 20).padding(.vertical, 8)
      }
      if !v.issue.isEmpty {
        Button {
          model.send("issue")
        } label: {
          Label(v.issue, systemImage: "exclamationmark.triangle")
            .multilineTextAlignment(.leading).lineLimit(3)
        }.buttonStyle(.link).padding(.horizontal, 20).padding(.vertical, 6)
      }
      Group {
        if let overview = v.overview {
          DashboardOverview(model: overview, action: model.send)
        } else if let analysis = v.analysis {
          if analysis.page == 5, let activity = model.liveActivity {
            DashboardLive(
              activity: activity, enabled: model.islandEnabled, analysis: analysis,
              action: model.send)
          } else {
            DashboardAnalysis(
              model: analysis, action: model.send, pageID: v.route, sessions: v.liveSessions ?? [])
          }
        } else if v.route == "island" {
          DashboardIslandPage(enabled: model.islandEnabledBinding, preferences: model.islandBinding)
          {
            model.send("locate")
          }
        } else if let settings = v.settings {
          DashboardSettings(model: settings, action: model.send)
        } else if let accounts = v.accounts {
          DashboardAccounts(model: accounts, action: model.send, openReset: openOneReset)
        } else if let catalog = v.catalog {
          DashboardCatalog(model: catalog, action: model.send)
        } else if let data = v.data {
          DashboardData(model: data, action: model.send)
        }
      }.id(v.route)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .dashboardCanvas()
    .overlay(alignment: .bottom) {
      if !v.toast.isEmpty {
        Text(v.toast).lineLimit(4).padding(.horizontal, 16).padding(.vertical, 10)
          .dashboardToast()
          .padding(18).allowsHitTesting(false)
      }
    }
  }
}

private struct DashboardSidebarStyle: ButtonStyle {
  let active: Bool
  @Local private var hovering = false
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .background(
        Color.white.opacity(configuration.isPressed ? 0.12 : hovering && !active ? 0.06 : 0),
        in: Capsule()
      )
      .onHover { hovering = $0 }
  }
}

// Use the longest labels that fit. At minimum width secondary dictionaries
// wrap as one unit so neither a translated label nor a price tool disappears.
private struct DashboardPills: View {
  let section: DashboardSnapshot.Section
  let selected: String
  let choose: (String) -> Void
  @Environment(\.pixelLength) private var pixel
  private var main: [DashboardSnapshot.Destination] {
    section.items.filter { !["prices", "rates"].contains($0.id) }
  }
  private var secondary: [DashboardSnapshot.Destination] {
    section.items.filter { ["prices", "rates"].contains($0.id) }
  }
  var body: some View {
    ViewThatFits(in: .horizontal) {
      single(compact: false)
      single(compact: true)
      VStack(alignment: .leading, spacing: 8) {
        if secondary.isEmpty {
          row(Array(main.prefix(3)), compact: true)
          row(Array(main.dropFirst(3)), compact: true)
        } else {
          row(main, compact: true)
          row(secondary, compact: true, minor: true)
        }
      }.frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.horizontal, 24).padding(.top, 3).padding(.bottom, 2)
  }
  private func single(compact: Bool) -> some View {
    HStack(spacing: 10) {
      row(main, compact: compact)
      Spacer(minLength: 0)
      if !secondary.isEmpty { row(secondary, compact: compact, minor: true) }
    }
  }
  private func row(_ items: [DashboardSnapshot.Destination], compact: Bool, minor: Bool = false)
    -> some View
  {
    HStack(spacing: compact ? 5 : 8) {
      ForEach(items) { item in
        let active = selected == item.id
        let label =
          compact
          ? (item.compact ?? item.short) : section.id == "platforms" ? item.short : item.label
        Button {
          choose(item.id)
        } label: {
          HStack(spacing: 5) {
            if minor && !compact { Image(systemName: dashboardSymbol(item.id)) }
            Text(label)
          }
          .font(.system(size: compact || minor ? 12 : 13, weight: active ? .semibold : .medium))
          .foregroundStyle(active ? .white : Color.white.opacity(minor ? 0.69 : 0.8))
          .padding(.horizontal, compact ? 10 : 14).frame(height: minor ? 30 : 33)
          .background(
            active ? DashboardTheme.accent.opacity(0.14) : DashboardTheme.card, in: Capsule()
          )
          .overlay(
            Capsule().strokeBorder(
              active ? DashboardTheme.accent : .white.opacity(0.08), lineWidth: pixel)
          )
          .contentShape(Capsule())
        }.buttonStyle(.plain).help(item.label).accessibilityLabel(item.label)
          .accessibilityAddTraits(active ? .isSelected : [])
      }
    }.fixedSize()
  }
}

// Subscribe only while this page is mounted. In particular, no React rebuild
// or dashboard-wide one-second timer is needed to show an expiring session.
private struct DashboardLive: View {
  @ObservedObject var activity: LiveSessionFeed
  let enabled: Bool
  let analysis: DashboardAnalysisData
  let action: (String, String) -> Void
  var body: some View {
    DashboardAnalysis(
      model: analysis, action: action, pageID: "5", sessions: enabled ? activity.sessions : [],
      activityEnabled: enabled)
  }
}
