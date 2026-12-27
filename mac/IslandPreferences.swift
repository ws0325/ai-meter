import Foundation

enum IslandMode: String, Codable, CaseIterable { case smart, live, pinned }

// Stable keys are shared with the local service. Display names may change independently.
struct IslandPreferences: Equatable, Codable {
  var slotCount: Int
  var mode: IslandMode
  var pinned: [IslandProvider]

  init(slotCount: Int = 2, mode: IslandMode = .smart, pinned: [IslandProvider] = [.claude, .codex])
  {
    self.slotCount = slotCount == 1 ? 1 : 2
    self.mode = mode
    var seen = Set<IslandProvider>()
    self.pinned = Array(
      (pinned + [.claude, .codex]).filter { seen.insert($0).inserted }.prefix(self.slotCount))
  }
  func normalized() -> Self { Self(slotCount: slotCount, mode: mode, pinned: pinned) }

  // Leave a favorite on its chosen side whenever possible. Visitors replace
  // unoccupied slots from the right, preserving the first favorite longest.
  func slots(for ranked: [IslandProvider]) -> [IslandProvider] {
    let selected = normalized()
    if selected.mode == .pinned { return selected.pinned }
    var seen = Set<IslandProvider>()
    let active = Array(ranked.filter { seen.insert($0).inserted }.prefix(selected.slotCount))
    if selected.mode == .live { return active }
    var slots = selected.pinned
    let guests = active.filter { !slots.contains($0) }
    let open = slots.indices.filter { !active.contains(slots[$0]) }.suffix(guests.count)
    for (index, provider) in zip(open, guests) { slots[index] = provider }
    return slots
  }

  private enum Keys: String, CodingKey {
    case islandSlotCount, islandMode, islandPinnedProviders
  }
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    self.init(
      slotCount: (try? c.decode(Int.self, forKey: .islandSlotCount)) ?? 2,
      mode: (try? c.decode(IslandMode.self, forKey: .islandMode)) ?? .smart,
      pinned: ((try? c.decode([String].self, forKey: .islandPinnedProviders)) ?? [])
        .compactMap(IslandProvider.resolve))
  }
  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Keys.self)
    let settings = normalized()
    try c.encode(settings.slotCount, forKey: .islandSlotCount)
    try c.encode(settings.mode, forKey: .islandMode)
    try c.encode(settings.pinned.map(\.key), forKey: .islandPinnedProviders)
  }
  static func saved(in defaults: UserDefaults = .standard) -> Self? {
    guard
      defaults.object(forKey: Keys.islandSlotCount.rawValue) != nil
        || defaults.object(forKey: Keys.islandMode.rawValue) != nil
        || defaults.object(forKey: Keys.islandPinnedProviders.rawValue) != nil
    else { return nil }
    return Self(
      slotCount: defaults.integer(forKey: Keys.islandSlotCount.rawValue),
      mode: IslandMode(rawValue: defaults.string(forKey: Keys.islandMode.rawValue) ?? "") ?? .smart,
      pinned: (defaults.stringArray(forKey: Keys.islandPinnedProviders.rawValue) ?? [])
        .compactMap(IslandProvider.resolve))
  }
  func save(in defaults: UserDefaults = .standard) {
    let value = normalized()
    defaults.set(value.slotCount, forKey: Keys.islandSlotCount.rawValue)
    defaults.set(value.mode.rawValue, forKey: Keys.islandMode.rawValue)
    defaults.set(value.pinned.map(\.key), forKey: Keys.islandPinnedProviders.rawValue)
  }
}
