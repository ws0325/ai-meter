import SwiftUI
import WebKit

// AppKit owns window lifetime. The same native navigation model is used for
// the SwiftUI pages and for the shared editors, including their draft guards.
private typealias Local<Value> = SwiftUI.State<Value>
struct DashboardSnapshot: Decodable {
  struct Destination: Decodable, Identifiable {
    let id, label, short: String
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
  var native: Bool {
    !modal && !advanced
      && (overview != nil || analysis != nil || settings != nil || accounts != nil || data != nil
        || catalog != nil)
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
  @Published var focusIsland = 0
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
      if snapshot?.route == "general" { focusIsland = 0 }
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
  case "5": return "waveform.path.ecg"
  case "6": return "doc.text"
  case "accounts": return "person.crop.circle"
  case "sources": return "externaldrive"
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
  @Local private var visibility = NavigationSplitViewVisibility.all
  private enum ToolbarSize { case narrow, compact, full }
  @Local private var toolbarSize = ToolbarSize.full
  @FocusState private var focused: Bool
  private var current: DashboardSnapshot? { model.snapshot }

  var body: some View {
    NavigationSplitView(columnVisibility: $visibility) {
      navigation
        .navigationSplitViewColumnWidth(min: 190, ideal: 225, max: 320)
        .disabled(current?.modal == true)
    } detail: {
      ZStack {
        SharedEditor(web: model.web)
          .opacity(current?.native == true ? 0 : 1)
          .allowsHitTesting(current?.native != true)
          .accessibilityHidden(current?.native == true)
        if let view = current {
          if !view.advanced {
            GeometryReader { bounds in
              nativeBody(view)
                .frame(
                  width: bounds.size.width / model.zoom, height: bounds.size.height / model.zoom
                )
                .scaleEffect(model.zoom, anchor: .topLeading)
            }.clipped()
              .opacity(view.native ? 1 : 0)
              .allowsHitTesting(view.native)
              .accessibilityHidden(!view.native)
          }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .onGeometryChange(for: ToolbarSize.self) {
        $0.size.width < 680 ? .narrow : $0.size.width < 940 ? .compact : .full
      } action: {
        toolbarSize = $0
      }
      .navigationTitle(current?.title ?? "Argus AI Usage")
      .toolbar { if let view = current { controls(view) } }
    }
    .navigationSplitViewStyle(.balanced)
    .sheet(isPresented: Binding(get: { model.guide != nil }, set: { _ in })) {
      if let guide = model.guide {
        DashboardWelcome(
          language: guide.language, busy: guide.busy, message: guide.message,
          changeLanguage: { model.guideAction("language", $0) },
          finish: { model.guideAction("finish", $0) }, islandEnabled: model.islandEnabledBinding,
          islandPreferences: model.islandBinding
        )
      }
    }
    .onChange(of: current?.searchFocus) { _, newValue in
      if (newValue ?? 0) > 0 { showSearch() }
    }
    .onChange(of: current?.route) { _, _ in
      search = ""
      focused = false
    }
    .background {
      Group {
        Button(tr("搜索功能")) { showSearch() }.keyboardShortcut("f", modifiers: .command)
        Button(tr("搜索功能")) { showSearch() }.keyboardShortcut("k", modifiers: .command)
        ForEach(0..<8, id: \.self) { page in
          Button("⌘" + String(page + 1)) {
            model.send("goto", page == 7 ? "general" : String(page))
          }
          .keyboardShortcut(KeyEquivalent(Character(String(page + 1))), modifiers: .command)
        }
      }.frame(width: 0, height: 0).opacity(0).accessibilityHidden(true).disabled(
        current?.modal == true)
    }
  }

  private func showSearch() {
    visibility = .all
    DispatchQueue.main.async { focused = true }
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
  @ViewBuilder private var navigation: some View {
    VStack(spacing: 5) {
      HStack(spacing: 8) {
        Image(nsImage: NSApplication.shared.applicationIconImage)
          .resizable().interpolation(.high).frame(width: 27, height: 27)
        Text("Argus AI Usage").font(.headline).lineLimit(1).minimumScaleFactor(0.82)
        Spacer()
      }.padding(.horizontal, 16).padding(.top, 6)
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
      .background(.primary.opacity(0.055), in: RoundedRectangle(cornerRadius: 9))
      .overlay {
        RoundedRectangle(cornerRadius: 9).strokeBorder(
          focused ? Color.accentColor : .primary.opacity(0.085), lineWidth: focused ? 2 : 0.5)
      }
      .padding(.horizontal, 13).padding(.vertical, 8)
      if let view = current {
        if search.isEmpty {
          List(
            selection: Binding<String?>(
              get: { view.group },
              set: { if let id = $0, id != view.group { model.send("section", id) } })
          ) {
            ForEach(view.sections) { section in
              let active = view.group == section.id
              Label {
                Text(section.label).font(.system(size: 14, weight: active ? .bold : .regular))
                  .foregroundStyle(.primary)
              } icon: {
                Image(systemName: dashboardSymbol(section.id))
                  .symbolRenderingMode(.monochrome)
                  .symbolVariant(active ? .fill : .none)
                  .font(.system(size: 16, weight: active ? .semibold : .regular))
                  .foregroundStyle(active ? Color.accentColor : .primary.opacity(0.73))
              }
              .padding(.vertical, 7)
              .tag(section.id)
            }
          }.listStyle(.sidebar)
        } else {
          let results = matches(view)
          if results.isEmpty {
            ContentUnavailableView.search(text: search)
          } else {
            ScrollViewReader { proxy in
              List(results) { item in
                Button {
                  search = ""
                  model.send("goto", item.id)
                } label: {
                  Label(item.label, systemImage: dashboardSymbol(item.id))
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }.buttonStyle(.plain).padding(.vertical, 5)
                  .id(item.id).listRowBackground(
                    RoundedRectangle(cornerRadius: 7).fill(
                      item.id == results[min(resultIndex, results.count - 1)].id
                        ? Color.primary.opacity(0.1) : Color.clear))
              }.listStyle(.sidebar).onChange(of: resultIndex) { _, index in
                if results.indices.contains(index) { proxy.scrollTo(results[index].id) }
              }
            }
          }
        }
        Spacer(minLength: 0)
        if !view.sync.isEmpty {
          DashboardDivider().padding(.horizontal, 14)
          Button {
            model.send(view.issue.isEmpty ? "sync" : "issue")
          } label: {
            HStack(spacing: 9) {
              Circle().fill(statusColor(view)).frame(width: 8, height: 8)
                .accessibilityHidden(true)
              Text(view.sync).lineLimit(2).multilineTextAlignment(.leading)
                .font(.system(size: 12, weight: .medium)).monospacedDigit()
              Spacer(minLength: 0)
              Image(
                systemName: view.issue.isEmpty
                  ? "arrow.triangle.2.circlepath" : "exclamationmark.triangle"
              )
              .foregroundStyle(.secondary)
            }.contentShape(Rectangle())
          }.buttonStyle(.plain).help(view.issue.isEmpty ? tr("立即同步") : view.issue)
            .padding(.horizontal, 18).padding(.top, 10).padding(.bottom, 16)
        }
      } else {
        Spacer()
      }
    }
  }

  private func statusColor(_ snapshot: DashboardSnapshot) -> Color {
    if !snapshot.issue.isEmpty { return .orange }
    if snapshot.busy { return .blue }
    if snapshot.sync == tr("手动模式") || snapshot.sync.hasSuffix("—") { return .secondary }
    return .green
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
          DashboardAnalysis(model: analysis, action: model.send)
        } else if let settings = v.settings {
          DashboardSettings(
            model: settings, action: model.send, islandEnabled: model.islandEnabledBinding,
            islandPreferences: model.islandBinding,
            focusIsland: model.focusIsland)
        } else if let accounts = v.accounts {
          DashboardAccounts(model: accounts, action: model.send)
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
  @ToolbarContentBuilder private func controls(_ v: DashboardSnapshot) -> some ToolbarContent {
    ToolbarItemGroup(placement: .navigation) {
      Button {
        model.send("back")
      } label: {
        Label(tr("返回"), systemImage: "chevron.backward")
      }
      .disabled(!v.back || v.modal).help(tr("返回")).keyboardShortcut("[", modifiers: .command)
      Button {
        model.send("forward")
      } label: {
        Label(tr("前进"), systemImage: "chevron.forward")
      }
      .disabled(!v.forward || v.modal).help(tr("前进")).keyboardShortcut("]", modifiers: .command)
    }
    ToolbarItem(placement: .principal) {
      if let section = v.sections.first(where: { $0.id == v.group }), section.items.count > 1 {
        let pages = Picker(
          section.label, selection: Binding(get: { v.selected }, set: { model.send("goto", $0) })
        ) {
          ForEach(section.items) { item in Text(item.short).tag(item.id) }
        }.labelsHidden().disabled(v.modal)
        if toolbarSize == .narrow {
          pages.pickerStyle(.menu).controlSize(.small).frame(maxWidth: 100)
        } else if toolbarSize == .compact && section.items.count > 2 {
          pages.pickerStyle(.menu).frame(maxWidth: 180)
        } else {
          pages.pickerStyle(.segmented).fixedSize()
        }
      } else {
        Text(v.title).font(.dashboardTitle).lineLimit(1).minimumScaleFactor(0.8)
          .frame(maxWidth: toolbarSize == .narrow ? 112 : nil)
      }
    }
    ToolbarItem(placement: .primaryAction) {
      Button(action: openOneReset) {
        HStack(spacing: 5) {
          if toolbarSize != .narrow { Image(systemName: "calendar.badge.clock") }
          Text("One Reset").font(.system(size: 13, weight: .semibold))
        }.fixedSize()
      }
      .buttonStyle(.borderedProminent)
      .help(tr("公开重置公告")).accessibilityLabel("One Reset")
      .disabled(v.modal)
    }
    ToolbarItemGroup(placement: .primaryAction) {
      if v.expandable {
        let name = v.advanced ? tr("返回概览") : tr("详细工具")
        let short = v.advanced ? tr("概览") : tr("工具箱")
        Button {
          model.send(v.advanced ? "summary" : "advanced")
        } label: {
          HStack(spacing: 5) {
            if toolbarSize != .narrow {
              Image(systemName: v.advanced ? "rectangle.grid.2x2" : "wrench.and.screwdriver")
            }
            Text(toolbarSize == .narrow ? short : name).font(.system(size: 13, weight: .medium))
          }.fixedSize()
        }.help(v.advanced ? name : tr("在详细工具中打开完整表格、编辑和导出功能"))
          .accessibilityLabel(name).disabled(v.modal)
      }
      Button {
        model.send("sync")
      } label: {
        Label(tr("立即同步"), systemImage: "arrow.clockwise")
      }
      .help(tr("立即同步")).disabled(v.busy || v.modal).keyboardShortcut("r", modifiers: .command)
      Button {
        model.send("alerts")
      } label: {
        Label(tr("提醒"), systemImage: v.alerts > 0 ? "bell.badge" : "bell")
      }.help(tr("提醒")).disabled(v.modal).accessibilityValue(String(v.alerts))
    }
  }
}
