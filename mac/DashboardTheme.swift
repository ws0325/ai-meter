import SwiftUI

// One set of colors, type sizes and surfaces for the island and the main
// window. The window is a pane of frosted glass, the island a clear one.
enum DashboardTheme {
  fileprivate static func rgb(_ hex: UInt32) -> Color {
    Color(
      .sRGB, red: Double(hex >> 16) / 255, green: Double((hex >> 8) & 255) / 255,
      blue: Double(hex & 255) / 255)
  }

  // Announcements and monetary values keep their existing semantic color.
  static let notice = rgb(0xE07A38)
  static let healthy = rgb(0x22C55E)
  static let warning = rgb(0xF59E0B)
  static let critical = rgb(0xEF4444)
  static let soft = Color.white.opacity(0.80)
  static let secondary = Color.white.opacity(0.68)
  static let faint = Color.white.opacity(0.56)

  static func health(usedPercent: Double) -> Color {
    guard usedPercent.isFinite else { return secondary }
    if usedPercent >= 85 { return critical }
    if usedPercent >= 65 { return warning }
    return healthy
  }
}

/// The dashboard and island read the same bundled table as the WebKit pages.
/// Only a preset ID crosses the bridge. No colors come from user input.
struct DashboardAccent: Equatable {
  let primary, fill, rim: Color

  private struct Preset: Decodable {
    let primary, fill, rim: String
    let fillOpacity, rimOpacity: Double
    func color(_ hex: String) -> Color {
      DashboardTheme.rgb(UInt32(hex.dropFirst(), radix: 16) ?? 0)
    }
  }
  static let presets: [String: DashboardAccent] = {
    #if ISLAND_TESTS
      let url = URL(fileURLWithPath: "shared/accents.json")
    #else
      guard let url = Bundle.main.url(forResource: "accents", withExtension: "json") else { return [:] }
    #endif
    guard let data = try? Data(contentsOf: url),
      let table = try? JSONDecoder().decode([String: Preset].self, from: data)
    else { return [:] }
    return table.mapValues {
      DashboardAccent(
        primary: $0.color($0.primary), fill: $0.color($0.fill).opacity($0.fillOpacity),
        rim: $0.color($0.rim).opacity($0.rimOpacity))
    }
  }()
  static let amber = presets["amber"] ?? DashboardAccent(
    primary: DashboardTheme.rgb(0xE07A47), fill: DashboardTheme.rgb(0xC86432).opacity(0.32),
    rim: DashboardTheme.rgb(0xF29B6E).opacity(0.45))
}

private enum DashboardAccentKey: EnvironmentKey {
  static let defaultValue = DashboardAccent.amber
}
extension EnvironmentValues {
  var dashboardAccent: DashboardAccent {
    get { self[DashboardAccentKey.self] }
    set { self[DashboardAccentKey.self] = newValue }
  }
}

extension View {
  /// Floating controls are pieces of real glass above the window.
  @ViewBuilder func dashboardGlass<S: InsettableShape>(_ shape: S) -> some View {
    if #available(macOS 26.0, *) {
      glassEffect(.regular, in: shape)
    } else {
      background(.regularMaterial, in: shape)
        .overlay(shape.strokeBorder(.white.opacity(0.14), lineWidth: 0.5))
    }
  }

  @ViewBuilder func dashboardButton(prominent: Bool = false) -> some View {
    if #available(macOS 26.0, *) {
      if prominent { buttonStyle(.glassProminent) } else { buttonStyle(.glass) }
    } else {
      if prominent { buttonStyle(.borderedProminent) } else { buttonStyle(.bordered) }
    }
  }
}
