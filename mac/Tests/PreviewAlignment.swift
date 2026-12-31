import AppKit

/// Check the dark window against the synthetic white document before sampling
/// any controls. A shifted image can be completely opaque. Do not use the
/// color or position of a control to locate the window.
enum PreviewAlignment {
  static func matches(_ image: NSBitmapImageRep, left: Int, top: Int) -> Bool {
    guard left >= 2, top >= 2, left + 240 < image.pixelsWide, top + 240 < image.pixelsHigh
    else { return false }
    func edge(_ x: Int, _ y: Int, dx: Int, dy: Int) -> Bool {
      guard let outside = image.colorAt(x: x - dx, y: y - dy)?.usingColorSpace(.sRGB),
        let inside = image.colorAt(x: x + dx, y: y + dy)?.usingColorSpace(.sRGB)
      else { return false }
      return outside.greenComponent > 0.75 && inside.greenComponent < 0.75
    }
    // Skip the rounded corner. Black glyphs on the document may obscure
    // individual transitions but the majority must agree along both edges.
    let offsets = Array(stride(from: 60, to: 240, by: 3))
    return offsets.filter { edge(left, top + $0, dx: 2, dy: 0) }.count > offsets.count / 2
      && offsets.filter { edge(left + $0, top, dx: 0, dy: 2) }.count > offsets.count / 2
  }
}
