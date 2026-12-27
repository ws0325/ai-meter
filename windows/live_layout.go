package main

// Work areas can have a nonzero origin when the taskbar is at the top or left.
// Keep all intermediate positions signed, even in the 32-bit desktop build.
type liveRect struct{ Left, Top, Right, Bottom int32 }

func liveScale(value int32, dpi uint32) int32 {
	if dpi < 48 || dpi > 960 {
		dpi = 96
	}
	return (value*int32(dpi) + 48) / 96
}

func liveBounds(work liveRect, width, height int32, dpi uint32) liveRect {
	margin := liveScale(14, dpi)
	right, bottom := work.Right-margin, work.Bottom-margin
	return liveRect{max(work.Left+margin, right-liveScale(width, dpi)), max(work.Top+margin, bottom-liveScale(height, dpi)), right, bottom}
}

func (r liveRect) coversPrimary(width, height int32) bool {
	return width > 0 && height > 0 && r.Left <= 0 && r.Top <= 0 && r.Right >= width && r.Bottom >= height
}
func (r liveRect) contains(x, y int32) bool {
	return x >= r.Left && x < r.Right && y >= r.Top && y < r.Bottom
}

type liveShape struct {
	box      liveRect
	diameter int32
}

// Cubic ease-out over a fixed interval. Interpolate only the top and left
// edges so the distance to the taskbar cannot drift or oscillate by a pixel.
func liveBetween(a, b liveShape, ms int64) liveShape {
	if ms <= 0 {
		return a
	}
	if ms >= 320 {
		return b
	}
	rem := 320 - ms
	mix := func(from, to int32) int32 {
		return to + int32(int64(from-to)*rem*rem*rem/(320*320*320))
	}
	return liveShape{liveRect{mix(a.box.Left, b.box.Left), mix(a.box.Top, b.box.Top), b.box.Right, b.box.Bottom}, mix(a.diameter, b.diameter)}
}
