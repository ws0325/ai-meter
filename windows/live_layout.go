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
	left, bottom := work.Left+margin, work.Bottom-margin
	return liveRect{left, max(work.Top+margin, bottom-liveScale(height, dpi)), min(work.Right-margin, left+liveScale(width, dpi)), bottom}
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

// Cubic ease-out over a fixed interval. Interpolate only the top and right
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
	return liveShape{liveRect{b.box.Left, mix(a.box.Top, b.box.Top), mix(a.box.Right, b.box.Right), b.box.Bottom}, mix(a.diameter, b.diameter)}
}

// All sizes are device-independent. Keep the corner and the hit target still
// through hover, resize, display scaling and a change in the number of tools.
func liveSize(mode string, slots int) (int32, int32) {
	switch mode {
	case "preview":
		return 364, 158
	case "expanded":
		return 380, 360
	}
	if slots == 1 {
		return 142, 46
	}
	return 272, 46
}

// A pin belongs to this expansion alone. It never changes tool preferences or
// captures input. Only sample Escape over this panel, on a new key-down edge.
type liveInteraction struct {
	pinned, over, down bool
}

func (i *liveInteraction) clear() { *i = liveInteraction{} }

// A pinned panel away from the pointer only needs to check for full screen.
// Pointer entry restores the normal cadence without waiting for a timer tick.
func (i *liveInteraction) pollInterval(mode string, inside bool) uintptr {
	if mode == "compact" || i.pinned && !inside {
		return 650
	}
	return 80
}

func (i *liveInteraction) togglePin(mode string) bool {
	if mode != "expanded" {
		return false
	}
	i.pinned = !i.pinned
	return true
}

func (i *liveInteraction) shouldClose(inside, switched bool, esc func() bool) bool {
	close := switched && !i.pinned
	if inside {
		down := esc()
		close = close || (i.over && !i.down && down)
		i.down = down
	}
	i.over = inside
	return close
}
