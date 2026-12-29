import AppKit
import SwiftUI
import WebKit

/// Connects the native window to the pages. The pages own the route and its
/// history, so an unsaved form can keep the user where they are.
@MainActor final class DashboardModel: ObservableObject {
  @Published private(set) var place = DashboardPlace(page: .overview)
  @Published private(set) var shared = DashboardSnapshot()
  @Published private(set) var connected = false
  @Published private(set) var toast: Toast?
  @Published private(set) var searching = 0
  @Published var sidebarVisible = true
  struct UpdateOffer: Equatable, Codable {
    let version, build: String
  }
  @Published var updateOffer: UpdateOffer?
  var updateChoice: (UpdateOffer, Bool) -> Void = { _, _ in }
  var visibleOffer: UpdateOffer? {
    connected && !shared.modal && toast == nil ? updateOffer : nil
  }
  func chooseUpdate(_ offer: UpdateOffer, install: Bool) {
    guard visibleOffer == offer else { return }
    updateChoice(offer, install)
  }
  struct Toast: Equatable {
    let text: String
    let stamp = UUID()
  }

  /// Delivers one message to the pages. Previews and tests can record it.
  var deliver: (String, String) -> Void = { _, _ in }
  var retry: () -> Void = {}
  private var asked: String?
  private var revealActivity = false
  private var restoreAfterModal: String?
  private var tabs: [DashboardPage: String] = [:]
  private var latest = ""
  // The period belongs to the window. Pages that load again continue with it.
  private var period: (key: String, value: String)?

  var page: DashboardPage { place.page }

  func attach(_ web: WKWebView) {
    connected = false
    latest = ""
    asked = nil
    restoreAfterModal = nil
    deliver = { [weak web] key, value in
      web?.callAsyncJavaScript(
        "window.dispatchEvent(new CustomEvent('argus-native',{detail:{key,value}}))",
        arguments: ["key": key, "value": value], in: nil, in: .page, completionHandler: nil)
    }
    retry = { [weak web] in
      web?.evaluateJavaScript("window.argus?.retry()", completionHandler: nil)
    }
  }
  func detach() {
    deliver = { _, _ in }
    retry = {}
    connected = false
    asked = nil
    restoreAfterModal = nil
  }

  // MARK: Navigation

  func open(_ page: DashboardPage, tab: String? = nil) {
    open(DashboardPlace(page: page, tab: tab ?? tabs[page]))
  }
  // Deliver the destination and client together. This also handles a second
  // click while already on Live, without reopening the login sheet.
  func focusSession(_ provider: String) {
    guard connected, !shared.modal, !provider.isEmpty else { return }
    revealActivity = false
    place = DashboardPlace(page: .live, tab: nil)
    asked = shared.route == place.route ? nil : place.route
    deliver("focusSession", provider)
  }
  func openSearchResult(_ result: DashboardSearch.Result) {
    open(result.place)
    guard connected, result.place.route == "0",
      [tr("使用记录"), tr("生成分享卡"), "使用记录", "生成分享卡", "Share Card"].contains(result.title) else { return }
    // Wait for WebKit to accept the navigation (an unsaved form can cancel it).
    if asked != nil { revealActivity = true }
    else if !shared.modal { deliver("focusActivity", "") }
  }
  func open(_ next: DashboardPlace) {
    revealActivity = false
    // The sidebar answers at once. The page confirms, or refuses with a question.
    place = next
    // Remember toolbar tabs only. Selecting Overview always opens the top,
    // even after a search took us directly to the models or date table.
    if !next.page.tabs.isEmpty { tabs[next.page] = next.tab }
    guard connected, !next.route.isEmpty else { return }
    // React doesn't post a second snapshot for an unchanged route. Waiting
    // for one would swallow the next navigation originating inside the page.
    if next.route == shared.route && asked == nil {
      // Reopening the current grouping from search or the island must still
      // reveal the in-page table, without creating another history entry.
      if next.page == .overview && next.route != "0" && !shared.modal {
        deliver("focusDetails", next.route)
      }
      return
    }
    asked = next.route
    deliver("goto", next.route)
  }
  func back() { if shared.back { deliver("back", "") } }
  func forward() { if shared.forward { deliver("forward", "") } }
  func search() {
    sidebarVisible = true
    searching += 1
  }

  // MARK: Messages from the pages

  func update(_ text: String) {
    guard text != latest else { return }
    latest = text
    guard let next = try? JSONDecoder().decode(DashboardSnapshot.self, from: Data(text.utf8)) else {
      shared.error = tr("暂时读不到数据，请重试。")
      return
    }
    if next.loading {
      connected = false
      shared.error = next.error
      return
    }
    if next.toast != shared.toast, !next.toast.isEmpty { say(next.toast) }
    if next != shared { shared = next }
    if !connected {
      connected = true
      if let period { deliver(period.key, period.value) }
      if next.route != place.route { restoreAfterModal = next.route }
    }
    // The page rejects navigation while its welcome dialog is open. Replay
    // after dismissal, unless the guide already chose a different destination.
    if let initial = restoreAfterModal {
      if next.modal { return }
      restoreAfterModal = nil
      if next.route == initial { open(place); return }
    }
    // Ignore a message that was already on its way when the user clicked.
    if let asked, next.route != asked, !next.modal { return }
    asked = nil
    if revealActivity {
      revealActivity = false
      if next.route == "0", !next.modal { deliver("focusActivity", "") }
    }
    if next.route != place.route, let confirmed = DashboardPage.resolve(next.route) {
      place = confirmed
      if !confirmed.page.tabs.isEmpty { tabs[confirmed.page] = confirmed.tab }
    }
  }

  // MARK: Controls

  func choose(period id: String) {
    period = ("period", id)
    deliver("period", id)
  }
  func choose(from: Date, to: Date, calendar: Calendar) {
    let day = { (date: Date) -> String in
      let parts = calendar.dateComponents([.year, .month, .day], from: date)
      return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
    let value = ["from": day(min(from, to)), "to": day(max(from, to))]
    guard let data = try? JSONEncoder().encode(value) else { return }
    period = ("range", String(decoding: data, as: UTF8.self))
    deliver("range", String(decoding: data, as: UTF8.self))
  }
  func act(_ name: String) { deliver(name, "") }

  func say(_ text: String) {
    let next = Toast(text: text)
    toast = next
    Task { [weak self] in
      try? await Task.sleep(for: .seconds(4))
      if self?.toast == next { self?.dismissToast() }
    }
  }
  func dismissToast() {
    toast = nil
    // The next message may have the same words and has to show again.
    deliver("toast", "")
  }
}
