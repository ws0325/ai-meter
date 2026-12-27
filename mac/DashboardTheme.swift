import SwiftUI

// One set of colors, type sizes and surfaces for the island and the main
// window. The window is a pane of frosted glass, the island a clear one.
enum DashboardTheme {
  private static func rgb(_ hex: UInt32) -> Color {
    Color(
      .sRGB, red: Double(hex >> 16) / 255, green: Double((hex >> 8) & 255) / 255,
      blue: Double(hex & 255) / 255)
  }

  static let accent = rgb(0xE07A38)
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
