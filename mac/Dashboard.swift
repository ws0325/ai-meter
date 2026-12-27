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
    if snapshot?.route != next.route { dirty = false }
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
  @Local private var search = ""
  @Local private var resultIndex = 0
  @Local private var visibility = NavigationSplitViewVisibility.all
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
      .navigationTitle(current?.title ?? "Argus AI Usage")
      .toolbar { if let view = current { controls(view) } }
    }
    .navigationSplitViewStyle(.balanced)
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
      TextField(tr("搜索功能"), text: $search)
        .textFieldStyle(.roundedBorder)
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
        .padding(.horizontal, 13).padding(.vertical, 7)
        .accessibilityLabel(tr("搜索页面和设置"))
      if let view = current {
        if search.isEmpty {
          List(
            selection: Binding<String?>(
              get: { view.group },
              set: { if let id = $0, id != view.group { model.send("section", id) } })
          ) {
            ForEach(view.sections) { section in
              Label(section.label, systemImage: dashboardSymbol(section.id))
                .symbolRenderingMode(.monochrome)
                .foregroundStyle(.primary)
                .font(.system(size: 14, weight: view.group == section.id ? .medium : .regular))
                .padding(.vertical, 6)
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
          Button {
            model.send(view.issue.isEmpty ? "sync" : "issue")
          } label: {
            Label(
              view.sync,
              systemImage: view.issue.isEmpty ? "checkmark.circle" : "exclamationmark.triangle"
            )
            .font(.callout).lineLimit(2).foregroundStyle(view.issue.isEmpty ? .secondary : .primary)
          }.buttonStyle(.plain).help(view.issue.isEmpty ? tr("立即同步") : view.issue)
            .padding(.horizontal, 10).padding(.bottom, 16)
        }
      } else {
        Spacer()
      }
    }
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
          DashboardSettings(model: settings, action: model.send)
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
    .overlay(alignment: .bottom) {
      if !v.toast.isEmpty {
        Text(v.toast).lineLimit(4).padding(.horizontal, 16).padding(.vertical, 10)
          .dashboardGlass()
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
    if let section = v.sections.first(where: { $0.id == v.group }), section.items.count > 1 {
      ToolbarItem(placement: .principal) {
        Picker(
          section.label, selection: Binding(get: { v.selected }, set: { model.send("goto", $0) })
        ) {
          ForEach(section.items) { item in Text(item.short).tag(item.id) }
        }.pickerStyle(.segmented).labelsHidden().disabled(v.modal).fixedSize()
      }
    }
    ToolbarItemGroup(placement: .primaryAction) {
      if v.expandable {
        let name = v.advanced ? tr("返回概览") : tr("详细工具")
        Button {
          model.send(v.advanced ? "summary" : "advanced")
        } label: {
          Label(name, systemImage: v.advanced ? "rectangle.grid.2x2" : "slider.horizontal.3")
        }.help(name).disabled(v.modal)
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

extension View {
  @ViewBuilder fileprivate func dashboardGlass() -> some View {
    #if compiler(>=6.2)
      if #available(macOS 26.0, *) {
        self.glassEffect(.regular, in: .rect(cornerRadius: 16))
      } else {
        self.background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
      }
    #else
      self.background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
    #endif
  }
}
