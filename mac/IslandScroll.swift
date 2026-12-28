import SwiftUI

private typealias Local<Value> = SwiftUI.State<Value>

// Both lists share one overlay. The usable width is independent of the
// system scroller style, including the legacy "Always" preference.
struct IslandScroll<Content: View>: View {
  enum ListKind { case usage, live }
  let kind: ListKind
  let content: Content
  @Namespace private var viewport
  @Local private var hovering = false

  init(_ kind: ListKind, @ViewBuilder content: () -> Content) {
    self.kind = kind
    self.content = content()
  }

  var body: some View {
    ScrollView {
      content.background {
        GeometryReader { proxy in
          Color.clear.preference(key: ListBounds.self, value: proxy.frame(in: .named(viewport)))
        }
      }
    }
    // .hidden still defers to "Always" and subtracts a legacy scroller.
    .scrollIndicators(.never)
    .scrollBounceBehavior(.basedOnSize)
    .coordinateSpace(name: viewport)
    .mask {
      VStack(spacing: 0) {
        if kind == .live {
          LinearGradient(colors: [.clear, .white], startPoint: .top, endPoint: .bottom)
            .frame(height: IslandMetrics.group)
        }
        Color.white
        LinearGradient(colors: [.white, .clear], startPoint: .top, endPoint: .bottom)
          .frame(height: kind == .live ? IslandMetrics.group : 12)
      }
    }
    .onHover { hovering = $0 }
    .overlayPreferenceValue(ListBounds.self) { bounds in
      if let bounds {
        IslandScrollIndicator(bounds: bounds, hovering: hovering, usage: kind == .usage)
          .allowsHitTesting(false).accessibilityHidden(true)
      }
    }
  }

  private struct ListBounds: PreferenceKey {
    static var defaultValue: CGRect? { nil }
    static func reduce(value: inout CGRect?, nextValue: () -> CGRect?) {
      value = nextValue() ?? value
    }
  }
}

struct IslandScrollIndicator: View {
  let bounds: CGRect
  let hovering: Bool
  let usage: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Local private var visible = false
  @Local private var fade: Task<Void, Never>?

  static func thumb(in viewport: CGSize, bounds: CGRect, usage: Bool) -> CGRect? {
    let range = bounds.height - viewport.height
    guard range > 0 else { return nil }
    // The usage table has 12 pt of outside padding. Session cards have
    // vertical breathing space before and after each scroll viewport.
    let top = usage ? 3 : IslandMetrics.group + 3
    let track = viewport.height - 2 * top
    guard track >= 24 else { return nil }
    let length = max(24, track * viewport.height / bounds.height)
    let progress = min(1, max(0, -bounds.minY / range))
    return CGRect(
      x: viewport.width + (usage ? 12 : 0) - 6, y: top + progress * (track - length),
      width: 3, height: length)
  }

  private func reveal() {
    fade?.cancel()
    visible = true
    guard !hovering else { return }
    fade = Task { @MainActor in
      try? await Task.sleep(for: .milliseconds(800))
      guard !Task.isCancelled else { return }
      withAnimation(reduceMotion ? nil : .easeOut(duration: 0.16)) { visible = false }
    }
  }

  var body: some View {
    GeometryReader { proxy in
      if let thumb = Self.thumb(in: proxy.size, bounds: bounds, usage: usage) {
        Capsule().fill(.white.opacity(0.28))
          .frame(width: thumb.width, height: thumb.height)
          .offset(x: thumb.minX, y: thumb.minY)
          .opacity(visible ? 1 : 0)
      }
    }
    .onChange(of: bounds.minY) { _, _ in if !hovering { reveal() } }
    .onChange(of: hovering) { _, _ in reveal() }
    .onAppear { if hovering { reveal() } }
    .onDisappear {
      fade?.cancel()
      visible = false
    }
  }
}

extension View {
  func islandColumnProbe(_ period: String, header: Bool) -> some View {
    #if ISLAND_TESTS
      self.background(IslandColumnProbe(period: period, header: header))
    #else
      self
    #endif
  }
}

#if ISLAND_TESTS
  struct IslandColumnProbe: NSViewRepresentable {
    let period: String
    let header: Bool
    final class Marker: NSView {
      var period = ""
      var header = false
      override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }
    func makeNSView(context: Context) -> Marker { Marker() }
    func updateNSView(_ view: Marker, context: Context) {
      view.period = period
      view.header = header
    }
  }
#endif
