import SwiftUI

// One subject, one place. Everything about a reset lives under One Reset,
// everything about money under one group, and nothing appears twice.
enum DashboardPage: String, CaseIterable, Identifiable {
  case overview, reset, live
  case usage, billing, prices
  case accounts, sources, sync, backup
  case island, general, privacy
  var id: String { rawValue }

  enum Group: CaseIterable {
    case now, ledger, data, settings
    var title: String {
      switch self {
      case .now: return tr("现在")
      case .ledger: return tr("用量与花费")
      case .data: return tr("数据与连接")
      case .settings: return tr("设置")
      }
    }
    var pages: [DashboardPage] {
      switch self {
      case .now: return [.overview, .reset, .live]
      case .ledger: return [.usage, .billing, .prices]
      case .data: return [.accounts, .sources, .sync, .backup]
      case .settings: return [.island, .general, .privacy]
      }
    }
  }

  var title: String {
    switch self {
    case .overview: return tr("总览")
    case .reset: return "One Reset"
    case .live: return tr("实时会话")
    case .usage: return tr("用量分析")
    case .billing: return tr("账单与预算")
    case .prices: return tr("价格与汇率")
    case .accounts: return tr("账号")
    case .sources: return tr("数据来源")
    case .sync: return tr("设备同步")
    case .backup: return tr("导入与备份")
    case .island: return tr("灵动岛与菜单栏")
    case .general: return tr("通用")
    case .privacy: return tr("隐私")
    }
  }

  // Flat line symbols of equal weight. The selected one takes the accent color.
  var symbol: String {
    switch self {
    case .overview: return "square.grid.2x2"
    case .reset: return "clock.arrow.circlepath"
    case .live: return "waveform.path.ecg"
    case .usage: return "chart.bar.xaxis"
    case .billing: return "creditcard"
    case .prices: return "tag"
    case .accounts: return "person.crop.circle"
    case .sources: return "folder"
    case .sync: return "arrow.triangle.2.circlepath"
    case .backup: return "tray.and.arrow.down"
    case .island: return "menubar.rectangle"
    case .general: return "gearshape"
    case .privacy: return "hand.raised"
    }
  }

  /// A page can hold several views of one subject. The value is also the name
  /// of the dataset that the engine prepares for it.
  struct Tab: Identifiable, Hashable {
    let id, label, route: String
  }
  var tabs: [Tab] {
    switch self {
    case .usage:
      return [
        Tab(id: "days", label: tr("时间"), route: "6"),
        Tab(id: "platforms", label: tr("平台"), route: "1"),
        Tab(id: "models", label: tr("模型"), route: "2"),
        Tab(id: "projects", label: tr("项目"), route: "3"),
      ]
    case .billing:
      return [
        Tab(id: "bills", label: tr("账单"), route: "4"),
        Tab(id: "budgets", label: tr("项目预算"), route: "budgets"),
        Tab(id: "api", label: tr("API 对账"), route: "api"),
      ]
    case .prices:
      return [
        Tab(id: "models", label: tr("模型价格"), route: "prices"),
        Tab(id: "rates", label: tr("汇率"), route: "rates"),
      ]
    default: return []
    }
  }
  func route(_ tab: String?) -> String {
    if let first = tabs.first { return tabs.first { $0.id == tab }?.route ?? first.route }
    switch self {
    case .overview: return "0"
    case .live: return "5"
    default: return rawValue
    }
  }
  // Only these pages show figures for the chosen dates.
  var dated: Bool { self == .overview || self == .usage || self == .billing }

  static let expectedRoutes = Set(
    allCases.flatMap { page in
      page.tabs.isEmpty ? [page.route(nil)] : page.tabs.map(\.route)
    })
  /// ⌘1 to ⌘9 follow the sidebar from the top.
  static let shortcuts = Array(Group.allCases.flatMap(\.pages).prefix(9))

  /// Destinations that other parts of the app know by name.
  static func resolve(_ target: String) -> DashboardPlace? {
    switch target {
    case "models": return DashboardPlace(page: .usage, tab: "models")
    case "settings": return DashboardPlace(page: .general)
    case "island-settings": return DashboardPlace(page: .island)
    case "one-reset": return DashboardPlace(page: .reset)
    case "monitoring": return DashboardPlace(page: .general)
    case "gateway": return DashboardPlace(page: .sources)
    case "claude": return DashboardPlace(page: .accounts)
    default:
      if let page = Self(rawValue: target) { return DashboardPlace(page: page) }
      for page in allCases {
        if page.tabs.isEmpty, page.route(nil) == target { return DashboardPlace(page: page) }
        if let tab = page.tabs.first(where: { $0.route == target }) {
          return DashboardPlace(page: page, tab: tab.id)
        }
      }
      return nil
    }
  }
}

struct DashboardPlace: Hashable {
  let page: DashboardPage
  var tab: String?
  init(page: DashboardPage, tab: String? = nil) {
    self.page = page
    self.tab = page.tabs.isEmpty ? nil : tab ?? page.tabs.first?.id
  }
  var route: String { page.route(tab) }
}

// Search fixed names only: no account data, paths, credentials or figures.
struct DashboardSearch {
  struct Result: Identifiable, Hashable {
    let place: DashboardPlace
    let title, detail: String
    let score: Int
    var id: String { place.page.id + (place.tab ?? "") }
  }
  static func fold(_ text: String) -> String {
    let base = text.folding(
      options: [.caseInsensitive, .widthInsensitive, .diacriticInsensitive], locale: nil)
    return String(
      base.unicodeScalars.filter {
        !CharacterSet.whitespaces.contains($0) && !"·&/・、-".unicodeScalars.contains($0)
      })
  }
  static func find(_ query: String, terms: [String: [String]]) -> [Result] {
    let needle = fold(query)
    guard !needle.isEmpty else { return [] }
    let matches = { (text: String) in fold(text).contains(needle) }
    var found = [Result]()
    for page in DashboardPage.allCases {
      let tabs = page.tabs
      let places =
        tabs.isEmpty
        ? [(DashboardPlace(page: page), page.title)]
        : tabs.map { (DashboardPlace(page: page, tab: $0.id), $0.label) }
      for (place, title) in places {
        let aliases = own(place) + (terms[place.route] ?? [])
        let direct = matches(title)
        let alias = aliases.first(where: matches)
        let parent = !tabs.isEmpty && place.tab == tabs.first?.id && matches(page.title)
        guard direct || alias != nil || parent else { continue }
        let detail = direct || parent ? (tabs.isEmpty ? "" : page.title) : alias ?? ""
        found.append(
          Result(
            place: place, title: direct || !parent ? title : page.title,
            detail: parent && !direct ? title : detail, score: direct || parent ? 0 : 1))
      }
    }
    return found.sorted { $0.score < $1.score }
  }
  private static func own(_ place: DashboardPlace) -> [String] {
    switch place.page {
    case .reset:
      return [
        tr("重置时间"), tr("提醒"), tr("公开重置公告"), tr("倒计时"), tr("额度"), "reset", "reminder",
        "notification",
      ]
    case .general: return [tr("额度显示"), tr("扫描间隔"), tr("界面强调色"), "zoom"]
    case .island: return [tr("启动时仅显示菜单栏")]
    case .sources: return [tr("API 网关"), "gateway", "proxy"]
    case .backup: return [tr("Claude 云端历史"), "claude history"]
    default: return []
    }
  }
}
