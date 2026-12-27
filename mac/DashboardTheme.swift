import SwiftUI

// The dashboard is an opaque, four-level workspace. System vibrancy would
// change the contrast of charts and table headers with the desktop behind it.
enum DashboardTheme {
  private static func rgb(_ hex: UInt32) -> Color {
    Color(
      .sRGB, red: Double(hex >> 16) / 255, green: Double((hex >> 8) & 255) / 255,
      blue: Double(hex & 255) / 255)
  }

  static let sidebar = rgb(0x111214)
  static let canvas = rgb(0x16171A)
  static let card = rgb(0x1E2025)
  static let well = rgb(0x141518)
  static let accent = rgb(0xE07A38)
  static let healthy = rgb(0x22C55E)
  static let warning = rgb(0xF59E0B)
  static let critical = rgb(0xEF4444)
  static let token = rgb(0x3B82F6)
  static let estimate = rgb(0xA855F7)
  static let secondary = Color.white.opacity(0.70)
  static let cardRadius: CGFloat = 14
  static let wellRadius: CGFloat = 10

  static func health(usedPercent: Double) -> Color {
    guard usedPercent.isFinite else { return secondary }
    if usedPercent >= 85 { return critical }
    if usedPercent >= 65 { return warning }
    return healthy
  }
}

extension Font {
  static let dashboardSection = Font.system(size: 17, weight: .bold)
  static let dashboardTitle = Font.system(size: 14, weight: .semibold)
  static let dashboardKPI = Font.system(size: 26, weight: .bold, design: .rounded)
}

private struct DashboardBackground: ViewModifier {
  let well: Bool
  @Environment(\.pixelLength) private var pixel
  @Environment(\.colorSchemeContrast) private var contrast

  func body(content: Content) -> some View {
    let radius = well ? DashboardTheme.wellRadius : DashboardTheme.cardRadius
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    let opacity = contrast == .increased ? 0.28 : (well ? 0.05 : 0.08)
    content.background(well ? DashboardTheme.well : DashboardTheme.card, in: shape)
      .overlay {
        shape.strokeBorder(.white.opacity(opacity), lineWidth: pixel).allowsHitTesting(false)
      }
  }
}

extension View {
  func dashboardCanvas() -> some View {
    background(DashboardTheme.canvas.ignoresSafeArea())
      .environment(\.colorScheme, .dark).tint(DashboardTheme.accent)
  }

  @ViewBuilder func dashboardCard(padding inset: CGFloat = 18) -> some View {
    let card = padding(inset).frame(maxWidth: .infinity, alignment: .leading)
    if inset == 0 {
      card.clipShape(RoundedRectangle(cornerRadius: DashboardTheme.cardRadius, style: .continuous))
        .modifier(DashboardBackground(well: false))
    } else {
      card.modifier(DashboardBackground(well: false))
    }
  }

  func dashboardWell(padding inset: CGFloat = 12) -> some View {
    padding(inset).frame(maxWidth: .infinity, alignment: .leading)
      .modifier(DashboardBackground(well: true))
  }

  func dashboardTableHeader() -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .background(DashboardTheme.well)
      .overlay(alignment: .bottom) { DashboardDivider() }
  }

  func dashboardToast() -> some View {
    modifier(DashboardBackground(well: false)).environment(\.colorScheme, .dark)
  }
}

struct DashboardDivider: View {
  @Environment(\.pixelLength) private var pixel
  @Environment(\.colorSchemeContrast) private var contrast
  var body: some View {
    Rectangle().fill(.white.opacity(contrast == .increased ? 0.28 : 0.09))
      .frame(height: pixel).accessibilityHidden(true)
  }
}

struct DashboardBadge: View {
  private let text: String
  private let tint: Color
  init(_ text: String, tint: Color = DashboardTheme.secondary) {
    self.text = text
    self.tint = tint
  }
  var body: some View {
    Text(text).font(.system(size: 11, weight: .semibold)).foregroundStyle(tint)
      .lineLimit(1).minimumScaleFactor(0.85).padding(.horizontal, 7).padding(.vertical, 3)
      .background(tint.opacity(0.12), in: Capsule())
  }
}

private typealias ThemeState<Value> = SwiftUI.State<Value>

struct DashboardHoverRow<Content: View>: View {
  @ThemeState private var hovering = false
  private let content: Content
  init(@ViewBuilder content: () -> Content) { self.content = content() }
  var body: some View {
    content.frame(maxWidth: .infinity, alignment: .leading)
      .background(
        hovering ? Color.white.opacity(0.055) : Color.clear,
        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
      )
      .contentShape(Rectangle())
      .onHover { hovering = $0 }
  }
}

struct DashboardMeterBar: View {
  let value: Double
  let tint: Color
  var height: CGFloat = 6
  private var fraction: Double { value.isFinite ? min(1, max(0, value)) : 0 }
  var body: some View {
    Capsule().fill(.white.opacity(0.105))
      .overlay(alignment: .leading) {
        GeometryReader { proxy in
          Capsule().fill(tint).frame(width: proxy.size.width * fraction)
        }
      }
      .frame(height: height)
      .accessibilityElement(children: .ignore)
      .accessibilityValue(Text(fraction, format: .percent.precision(.fractionLength(0...1))))
  }
}

// Display mode controls the bar and its figure. Health always describes
// consumption, even if the user has chosen to see their remaining allowance.
struct DashboardQuotaWindow: View {
  let label, reset, text, alternate: String
  let value: Double
  let usedPercent: Double?
  let remaining: Bool
  var showAlternate = false
  private var health: Color {
    // Only legacy snapshots lack the original, unrounded reading.
    DashboardTheme.health(usedPercent: usedPercent ?? (remaining ? 100 - value : value))
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 9) {
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
          title.fixedSize()
          Spacer(minLength: 0)
          resetTime.fixedSize()
          percentage
        }
        VStack(alignment: .leading, spacing: 5) {
          HStack(alignment: .firstTextBaseline) {
            title
            Spacer(minLength: 4)
            percentage
          }
          resetTime
        }
      }
      DashboardMeterBar(value: value / 100, tint: health).accessibilityHidden(true)
      if showAlternate {
        Text(alternate).font(.callout).foregroundStyle(DashboardTheme.secondary)
      }
    }.dashboardWell(padding: 11).help(alternate).accessibilityElement(children: .combine)
  }
  private var title: some View {
    Text(label).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true)
  }
  private var resetTime: some View {
    Text(reset).font(.callout).foregroundStyle(DashboardTheme.secondary)
      .fixedSize(horizontal: false, vertical: true)
  }
  private var percentage: some View {
    Text(text).font(.system(size: 17, weight: .semibold, design: .rounded))
      .foregroundStyle(health).fixedSize()
  }
}

struct DashboardMetricGrid<Content: View>: View {
  let count: Int
  let wide: Bool
  @ViewBuilder var item: (Int) -> Content

  var body: some View {
    let columns = wide ? 4 : 2
    Grid(horizontalSpacing: 12, verticalSpacing: 12) {
      ForEach(0..<((count + columns - 1) / columns), id: \.self) { row in
        GridRow {
          ForEach(0..<columns, id: \.self) { column in
            let i = row * columns + column
            if i < count { item(i) }
          }
        }
      }
    }
  }
}

struct DashboardMetricCard<Footer: View>: View {
  let title, value, icon: String
  let tint: Color
  let estimateLabel: String?
  let compact: Bool
  @ViewBuilder var footer: () -> Footer

  var body: some View {
    VStack(alignment: .leading, spacing: 7) {
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Image(systemName: icon).accessibilityHidden(true)
        Text(title).lineLimit(1).minimumScaleFactor(0.78).allowsTightening(true)
        if let estimateLabel { DashboardBadge(estimateLabel).fixedSize() }
      }.font(.system(size: compact ? 12 : 13, weight: .semibold)).foregroundStyle(tint)
        .frame(minHeight: 21, alignment: .leading)
      Text(value).font(.dashboardKPI).foregroundStyle(tint)
        .lineLimit(1).minimumScaleFactor(0.60).allowsTightening(true).help(value)
      footer().font(.callout)
    }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .dashboardCard(padding: compact ? 12 : 16)
  }
}
