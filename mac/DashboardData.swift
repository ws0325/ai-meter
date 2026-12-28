import AppKit
import ImageIO
import UniformTypeIdentifiers

/// What the pages tell the window about themselves. The figures stay in the
/// pages. A missing field never hides the rest.
struct DashboardSnapshot: Decodable, Equatable {
  struct Period: Decodable, Equatable {
    struct Option: Decodable, Equatable, Identifiable {
      let id, label: String
      var note: String?
    }
    let id, from, to: String
    let options: [Option]
    var label: String {
      guard id != "自定义" else {
        let short = { (day: String) in String(day.suffix(5)).replacingOccurrences(of: "-", with: "/") }
        return from == to ? short(from) : short(from) + " – " + short(to)
      }
      return options.first { $0.id == id }?.label ?? id
    }
  }
  struct Alert: Decodable, Equatable, Identifiable {
    let id, kind, title, detail: String
  }

  var loading = false
  var error = ""
  var route = ""
  var back = false
  var forward = false
  var language = "auto"
  var accentColor = "amber"
  var accent: DashboardAccent { DashboardAccent.presets[accentColor] ?? .amber }
  var modal = false
  var tour = false
  var busy = false
  var sync = ""
  var issue = ""
  var issueRoute = ""
  var toast = ""
  /// The sidebar shows two live figures: the next reset and who is working.
  var nextReset = ""
  var unread = false
  var running = 0
  var awaiting = 0
  var terms: [String: [String]] = [:]
  var period: Period?
  var alerts: [Alert] = []

  init() {}
  private enum Key: String, CodingKey {
    case loading, error, route, back, forward, language, modal, tour, busy, sync, issue, issueRoute
    case toast, nextReset, unread, running, awaiting, terms, period, alerts, accentColor
  }
  init(from decoder: Decoder) throws {
    let box = try decoder.container(keyedBy: Key.self)
    func read<T: Decodable>(_ key: Key, _ fallback: T) -> T {
      (try? box.decodeIfPresent(T.self, forKey: key)) ?? fallback
    }
    loading = read(.loading, loading)
    error = read(.error, error)
    route = read(.route, route)
    back = read(.back, back)
    forward = read(.forward, forward)
    language = read(.language, language)
    let preset = read(.accentColor, accentColor)
    if DashboardAccent.presets[preset] != nil { accentColor = preset }
    modal = read(.modal, modal)
    tour = read(.tour, tour)
    busy = read(.busy, busy)
    sync = read(.sync, sync)
    issue = read(.issue, issue)
    issueRoute = read(.issueRoute, issueRoute)
    toast = read(.toast, toast)
    nextReset = read(.nextReset, nextReset)
    unread = read(.unread, unread)
    running = read(.running, running)
    awaiting = read(.awaiting, awaiting)
    terms = read(.terms, terms)
    period = read(.period, nil)
    alerts = read(.alerts, alerts)
  }
}


/// The only binary transfer accepted from the local dashboard. Validate size
/// before decoding, and keep the same PNG for the clipboard and save panel.
enum DashboardShareImage {
  static func png(_ base64: String) -> Data? {
    guard base64.utf8.count <= 20 * 1024 * 1024,
      let data = Data(base64Encoded: base64),
      let source = CGImageSourceCreateWithData(data as CFData, nil),
      CGImageSourceGetType(source) as String? == UTType.png.identifier,
      CGImageSourceGetCount(source) == 1,
      CGImageSourceGetStatus(source) == .statusComplete,
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      properties[kCGImagePropertyPixelWidth] as? Int == 2400,
      properties[kCGImagePropertyPixelHeight] as? Int == 1350,
      CGImageSourceCreateImageAtIndex(source, 0, nil) != nil
    else { return nil }
    return data
  }

  @MainActor static func copy(_ data: Data, to pasteboard: NSPasteboard) -> Bool {
    pasteboard.clearContents()
    return pasteboard.setData(data, forType: .png)
  }
}
