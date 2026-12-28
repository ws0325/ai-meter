import SwiftUI

/// The seven sidebar places are independent of the stable routes used by
/// WebKit history, menu commands, notifications and older links.
enum DashboardPage: String, CaseIterable, Identifiable {
  case overview, reset, live, billing, accounts, sources, general
  var id: String { rawValue }

  // Settings is anchored at the bottom and has its own ⌘, menu item.
  static let shortcuts = allCases.filter { $0 != .general }

  var title: String {
    switch self {
    case .overview: return tr("总览")
    case .reset: return "One Reset"
    case .live: return tr("实时会话")
    case .billing: return tr("花费")
    case .accounts: return tr("账号")
    case .sources: return tr("数据")
    case .general: return tr("设置")
    }
  }

  var symbol: String {
    switch self {
    case .overview: return "square.grid.2x2"
    case .reset: return "clock.arrow.circlepath"
    case .live: return "waveform.path.ecg"
    case .billing: return "creditcard"
    case .accounts: return "person.crop.circle"
    case .sources: return "internaldrive"
    case .general: return "gearshape"
    }
  }

  struct Tab: Identifiable, Hashable {
    let id, label, route: String
  }

  /// Only the top-level tabs belong in the toolbar. The usage grouping and
  /// exchange rates still have distinct routes so Back and Forward restore them.
  var tabs: [Tab] {
    switch self {
    case .billing:
      return [
        Tab(id: "bills", label: tr("账单"), route: "4"),
        Tab(id: "budgets", label: tr("项目预算"), route: "budgets"),
        Tab(id: "api", label: tr("API 对账"), route: "api"),
        Tab(id: "prices", label: tr("价格"), route: "prices"),
      ]
    case .sources:
      return [
        Tab(id: "sources", label: tr("来源"), route: "sources"),
        Tab(id: "sync", label: tr("同步"), route: "sync"),
        Tab(id: "backup", label: tr("备份"), route: "backup"),
      ]
    case .general:
      return [
        Tab(id: "general", label: tr("通用"), route: "general"),
        Tab(id: "island", label: tr("灵动岛"), route: "island"),
        Tab(id: "privacy", label: tr("隐私"), route: "privacy"),
      ]
    default: return []
    }
  }

  var destinations: [Tab] {
    switch self {
    case .overview:
      return [
        Tab(id: id, label: title, route: "0"),
        Tab(id: "models", label: tr("模型"), route: "2"),
        Tab(id: "platforms", label: tr("平台"), route: "1"),
        Tab(id: "projects", label: tr("项目"), route: "3"),
        Tab(id: "days", label: tr("日期"), route: "6"),
      ]
    case .billing:
      return tabs + [Tab(id: "rates", label: tr("汇率"), route: "rates")]
    case .live: return [Tab(id: id, label: title, route: "5")]
    case .reset, .accounts: return [Tab(id: id, label: title, route: id)]
    case .general, .sources: return tabs
    }
  }

  static let expectedRoutes = Set(allCases.flatMap(\.destinations).map(\.route))

  /// Resolve to an exact destination, even if another tab was used last.
  static func resolve(_ target: String) -> DashboardPlace? {
    let key: String
    switch target {
    case "usage": key = "models"
    case "settings", "monitoring": key = "general"
    case "island-settings": key = "island"
    case "one-reset": key = "reset"
    case "gateway": key = "sources"
    case "claude": key = "accounts"
    default: key = target
    }
    if let page = Self(rawValue: key) { return DashboardPlace(page: page) }
    for page in allCases {
      if let tab = page.destinations.first(where: { $0.route == key || $0.id == key }) {
        return DashboardPlace(page: page, tab: tab.id)
      }
    }
    return nil
  }
}

struct DashboardPlace: Hashable {
  let page: DashboardPage
  let tab, route: String

  init(page: DashboardPage, tab: String? = nil) {
    self.page = page
    let choices = page.destinations
    let choice = choices.first { $0.id == tab } ?? choices[0]
    self.tab = choice.id
    self.route = choice.route
  }

  var toolbarTab: String { tab == "rates" ? "prices" : tab }
  var dated: Bool { page == .overview || (page == .billing && toolbarTab != "prices") }
}

// Search fixed names only: no account data, paths, credentials or figures.
struct DashboardSearch {
  struct Result: Identifiable, Hashable {
    let place: DashboardPlace
    let title, detail: String
    let score: Int
    var id: String { place.route }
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
      for (index, tab) in page.destinations.enumerated() {
        let label = tab.route == "prices" ? tr("模型价格") : tab.label
        let direct = matches(label)
        let parent = index == 0 && matches(page.title)
        let title: String, score: Int
        if direct || parent {
          title = direct ? label : page.title
          score = fold(title) == needle ? 0 : 1
        } else {
          let aliases = own(tab.route) + (terms[tab.route] ?? [])
          guard let alias = aliases.first(where: matches) else { continue }
          title = alias
          score = 2
        }
        found.append(Result(
          place: DashboardPlace(page: page, tab: tab.id), title: title,
          detail: title == page.title ? "" : page.title, score: score))
      }
    }
    return found.sorted { $0.score < $1.score }
  }
  private static func own(_ route: String) -> [String] {
    switch route {
    case "reset":
      return [
        tr("重置时间"), tr("提醒"), tr("公开重置公告"), tr("倒计时"), tr("额度"), "reset", "reminder",
        "notification",
      ]
    case "2": return [tr("用量分析"), tr("用量明细")]
    case "6": return [tr("时间"), tr("报告导出")]
    case "4": return [tr("账单与预算")]
    case "prices": return [tr("价格"), tr("价格与汇率")]
    case "general": return [tr("额度显示"), tr("扫描间隔"), tr("界面强调色"), "zoom"]
    case "island": return [tr("灵动岛与菜单栏"), tr("启动时仅显示菜单栏")]
    case "sources": return [tr("数据来源"), tr("API 网关"), "gateway", "proxy"]
    case "sync": return [tr("设备同步")]
    case "backup": return [tr("导入与备份"), tr("Claude 云端历史"), "claude history"]
    default: return []
    }
  }
}
