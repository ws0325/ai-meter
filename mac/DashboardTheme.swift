import SwiftUI

extension Font {
  static let dashboardSection = Font.system(size: 17, weight: .bold)
  static let dashboardTitle = Font.system(size: 14, weight: .semibold)
  static let dashboardKPI = Font.system(size: 26, weight: .bold, design: .rounded)
}

private enum DashboardSurface {
  case canvas, card, well, header
}

private struct DashboardBackground: ViewModifier {
  let surface: DashboardSurface
  @Environment(\.colorScheme) private var scheme
  @Environment(\.pixelLength) private var pixel
  @Environment(\.colorSchemeContrast) private var contrast

  private var dark: Bool { scheme == .dark }
  private var canvas: Color {
    dark
      ? Color(.sRGB, red: 21 / 255, green: 22 / 255, blue: 24 / 255)
      : Color(.sRGB, red: 244 / 255, green: 245 / 255, blue: 247 / 255)
  }
  private var card: Color {
    dark ? Color(.sRGB, red: 31 / 255, green: 32 / 255, blue: 36 / 255) : .white
  }
  private var line: Color {
    let opacity = contrast == .increased ? 0.27 : (dark ? 0.09 : 0.07)
    return (dark ? Color.white : .black).opacity(opacity)
  }

  @ViewBuilder func body(content: Content) -> some View {
    switch surface {
    case .canvas:
      content.background(canvas.ignoresSafeArea())
    case .card:
      let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
      content.background {
        shape.fill(card).shadow(color: .black.opacity(dark ? 0 : 0.045), radius: 3, y: 1)
      }.overlay {
        shape.strokeBorder(line, lineWidth: pixel).allowsHitTesting(false)
      }
    case .well:
      let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
      content.background {
        shape.fill(dark ? Color.white.opacity(0.055) : canvas)
          .overlay {
            if contrast == .increased { shape.strokeBorder(line, lineWidth: pixel) }
          }
      }
    case .header:
      content.background(dark ? Color.white.opacity(0.06) : .black.opacity(0.04))
    }
  }
}

extension View {
  func dashboardCanvas() -> some View {
    modifier(DashboardBackground(surface: .canvas))
  }

  @ViewBuilder func dashboardCard(padding inset: CGFloat = 18) -> some View {
    let card = padding(inset).frame(maxWidth: .infinity, alignment: .leading)
    if inset == 0 {
      // Full-bleed table headers and hover fills follow the outside corners.
      card.clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .modifier(DashboardBackground(surface: .card))
    } else {
      card.modifier(DashboardBackground(surface: .card))
    }
  }

  func dashboardWell(padding inset: CGFloat = 12) -> some View {
    padding(inset).frame(maxWidth: .infinity, alignment: .leading)
      .modifier(DashboardBackground(surface: .well))
  }

  func dashboardTableHeader() -> some View {
    modifier(DashboardBackground(surface: .header))
  }

  @ViewBuilder func dashboardToast() -> some View {
    #if compiler(>=6.2)
      if #available(macOS 26.0, *) {
        self.glassEffect(.regular, in: .rect(cornerRadius: 16))
      } else {
        background(.thickMaterial, in: RoundedRectangle(cornerRadius: 16))
      }
    #else
      background(.thickMaterial, in: RoundedRectangle(cornerRadius: 16))
    #endif
  }
}

struct DashboardDivider: View {
  @Environment(\.pixelLength) private var pixel
  @Environment(\.colorSchemeContrast) private var contrast
  var body: some View {
    Rectangle().fill(.primary.opacity(contrast == .increased ? 0.28 : 0.12))
      .frame(height: pixel).accessibilityHidden(true)
  }
}

struct DashboardBadge: View {
  private let text: String
  private let tint: Color
  init(_ text: String, tint: Color = .secondary) {
    self.text = text
    self.tint = tint
  }
  var body: some View {
    Text(text).font(.system(size: 11, weight: .semibold)).foregroundStyle(tint)
      .lineLimit(1).padding(.horizontal, 7).padding(.vertical, 3)
      .background(tint.opacity(0.12), in: Capsule())
  }
}

private typealias ThemeState<Value> = SwiftUI.State<Value>

// Keep pointer updates local to the row, including in long pricing lists.
struct DashboardHoverRow<Content: View>: View {
  @ThemeState private var hovering = false
  private let content: Content
  init(@ViewBuilder content: () -> Content) { self.content = content() }
  var body: some View {
    content.frame(maxWidth: .infinity, alignment: .leading)
      .background(
        hovering ? Color.accentColor.opacity(0.09) : Color.clear,
        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
      )
      .contentShape(Rectangle())
      .onHover { hovering = $0 }
  }
}

struct DashboardMeterBar: View {
  let value: Double
  let tint: Color
  var height: CGFloat = 7
  private var fraction: Double { value.isFinite ? min(1, max(0, value)) : 0 }
  var body: some View {
    Capsule().fill(.primary.opacity(0.095))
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
