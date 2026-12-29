import Foundation

enum IslandMode: String, Codable, CaseIterable { case smart, live, pinned }
enum IslandStyle: String, Codable, CaseIterable { case icon, status, pure }
enum IslandNoNotchPosition: String, Codable, CaseIterable { case center, menuBar }
enum IslandDisplayTarget: String, Codable, CaseIterable { case auto, main }

// Stable keys are shared with the local service. Display names may change independently.
struct IslandPreferences: Equatable, Codable {
  var slotCount: Int
  var mode: IslandMode
  var pinned: [IslandProvider]
  var style = IslandStyle.status
  var noNotch = IslandNoNotchPosition.center
  var display = IslandDisplayTarget.auto

  init(
    slotCount: Int = 2, mode: IslandMode = .smart, pinned: [IslandProvider] = [.claude, .codex],
    style: IslandStyle = .status, noNotch: IslandNoNotchPosition = .center,
    display: IslandDisplayTarget = .auto
  ) {
    self.slotCount = slotCount == 1 ? 1 : 2
    self.mode = mode
    self.style = style
    self.noNotch = noNotch
    self.display = display
    var seen = Set<IslandProvider>()
    self.pinned = Array(
      (pinned + [.claude, .codex]).filter { seen.insert($0).inserted }.prefix(self.slotCount))
  }
  func normalized() -> Self {
    Self(slotCount: slotCount, mode: mode, pinned: pinned, style: style, noNotch: noNotch, display: display)
  }

  func slots(for ranked: [IslandProvider]) -> [IslandProvider] {
    let selected = normalized()
    if selected.mode == .pinned { return selected.pinned }
    var seen = Set<IslandProvider>()
    return Array(ranked.filter { seen.insert($0).inserted }.prefix(selected.slotCount))
  }

  private enum Keys: String, CodingKey, CaseIterable {
    case islandSlotCount, islandMode, islandPinnedProviders
    case islandStyle, islandNoNotchPosition, islandDisplayTarget
  }
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    self.init(
      slotCount: (try? c.decode(Int.self, forKey: .islandSlotCount)) ?? 2,
      mode: (try? c.decode(IslandMode.self, forKey: .islandMode)) ?? .smart,
      pinned: ((try? c.decode([String].self, forKey: .islandPinnedProviders)) ?? [])
        .compactMap(IslandProvider.resolve),
      style: (try? c.decode(IslandStyle.self, forKey: .islandStyle)) ?? .status,
      noNotch: (try? c.decode(IslandNoNotchPosition.self, forKey: .islandNoNotchPosition)) ?? .center,
      display: (try? c.decode(IslandDisplayTarget.self, forKey: .islandDisplayTarget)) ?? .auto)
  }
  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Keys.self)
    let settings = normalized()
    try c.encode(settings.style, forKey: .islandStyle)
    try c.encode(settings.noNotch, forKey: .islandNoNotchPosition)
    try c.encode(settings.display, forKey: .islandDisplayTarget)
    try c.encode(settings.slotCount, forKey: .islandSlotCount)
    try c.encode(settings.mode, forKey: .islandMode)
    try c.encode(settings.pinned.map(\.key), forKey: .islandPinnedProviders)
  }
  static func saved(in defaults: UserDefaults = .standard) -> Self? {
    guard Keys.allCases.contains(where: { defaults.object(forKey: $0.rawValue) != nil }) else { return nil }
    return Self(
      slotCount: defaults.integer(forKey: Keys.islandSlotCount.rawValue),
      mode: IslandMode(rawValue: defaults.string(forKey: Keys.islandMode.rawValue) ?? "") ?? .smart,
      pinned: (defaults.stringArray(forKey: Keys.islandPinnedProviders.rawValue) ?? [])
        .compactMap(IslandProvider.resolve),
      style: IslandStyle(rawValue: defaults.string(forKey: Keys.islandStyle.rawValue) ?? "") ?? .status,
      noNotch: IslandNoNotchPosition(rawValue: defaults.string(forKey: Keys.islandNoNotchPosition.rawValue) ?? "") ?? .center,
      display: IslandDisplayTarget(rawValue: defaults.string(forKey: Keys.islandDisplayTarget.rawValue) ?? "") ?? .auto)
  }
  func save(in defaults: UserDefaults = .standard) {
    let value = normalized()
    defaults.set(value.style.rawValue, forKey: Keys.islandStyle.rawValue)
    defaults.set(value.noNotch.rawValue, forKey: Keys.islandNoNotchPosition.rawValue)
    defaults.set(value.display.rawValue, forKey: Keys.islandDisplayTarget.rawValue)
    defaults.set(value.slotCount, forKey: Keys.islandSlotCount.rawValue)
    defaults.set(value.mode.rawValue, forKey: Keys.islandMode.rawValue)
    defaults.set(value.pinned.map(\.key), forKey: Keys.islandPinnedProviders.rawValue)
  }
}
