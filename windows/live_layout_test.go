package main

import "testing"

func TestLiveCornerScalingAndInsets(t *testing.T) {
	work := liveRect{60, 32, 1920, 1040}
	if got := liveBounds(work, 280, 60, 144); got != (liveRect{81, 929, 501, 1019}) {
		t.Fatal(got)
	}
	if got := liveBounds(work, 3000, 1500, 96); got != (liveRect{74, 46, 1906, 1026}) {
		t.Fatal(got)
	}
	if !work.contains(60, 32) || work.contains(1920, 32) || work.contains(60, 1040) {
		t.Fatal("bad window boundary")
	}
}

func TestLivePrimaryFullscreen(t *testing.T) {
	for _, item := range []struct {
		rect liveRect
		full bool
	}{
		{liveRect{0, 0, 1920, 1080}, true},
		{liveRect{-8, -8, 1928, 1048}, false},
		{liveRect{1920, 0, 3840, 1080}, false},
		{liveRect{-1920, 0, 0, 1080}, false},
		{liveRect{-1920, -180, 1920, 1080}, true},
	} {
		if item.rect.coversPrimary(1920, 1080) != item.full {
			t.Fatal(item.rect)
		}
	}
}

func TestAnimationAnchoredAndInterruptible(t *testing.T) {
	a := liveShape{liveRect{26, 288, 290, 344}, 48}
	b := liveShape{liveRect{26, 0, 386, 344}, 36}
	prev := a
	for ms := int64(0); ms <= 320; ms += 10 {
		frame := liveBetween(a, b, ms)
		if frame.box.Right < prev.box.Right || frame.box.Top > prev.box.Top || frame.box.Left != 26 || frame.box.Bottom != 344 || frame.diameter > prev.diameter {
			t.Fatal(frame)
		}
		if got := liveBetween(frame, a, 0); got != frame {
			t.Fatal("jump on interrupt")
		}
		prev = frame
	}
	if prev != b || liveBetween(a, b, 500) != b {
		t.Fatal("animation failed to settle")
	}
}

func TestLiveBottomLeftAcrossModesAndScales(t *testing.T) {
	for _, work := range []liveRect{{0, 0, 1920, 1032}, {-1440, -200, 0, 700}, {60, 40, 1366, 768}, {0, 0, 640, 480}} {
		for _, dpi := range []uint32{96, 120, 144, 168, 192, 240, 288} {
			inset := liveScale(14, dpi)
			for _, size := range [][2]int32{{142, 46}, {272, 46}, {364, 158}, {380, 360}} {
				rect := liveBounds(work, size[0], size[1], dpi)
				if rect.Left != work.Left+inset || rect.Bottom != work.Bottom-inset || rect.Top < work.Top+inset || rect.Right > work.Right-inset || rect.Left >= rect.Right || rect.Top >= rect.Bottom {
					t.Fatalf("incorrect anchor or clipping at %d DPI: %v in %v", dpi, rect, work)
				}
			}
		}
	}
}

func TestLivePanelPinAndEscape(t *testing.T) {
	var panel liveInteraction
	queryCount := 0
	pressed := true
	query := func() bool { queryCount++; return pressed }
	if !panel.togglePin("expanded") || !panel.pinned {
		t.Fatal("pin failed")
	}
	if panel.shouldClose(false, true, query) || queryCount != 0 {
		t.Fatal("editor Esc or focus switch unpinned the panel")
	}
	if panel.shouldClose(true, false, query) {
		t.Fatal("held Esc triggered on entry")
	}
	pressed = false
	if panel.shouldClose(true, false, query) {
		t.Fatal("released Esc")
	}
	pressed = true
	if !panel.shouldClose(true, false, query) {
		t.Fatal("new Esc over panel missed")
	}
	panel.clear()
	if panel.pinned || panel.togglePin("compact") || panel.togglePin("preview") {
		t.Fatal("invalid pin")
	}
	if !panel.shouldClose(false, true, query) {
		t.Fatal("unlocked panel should still close on app change")
	}
}

func TestLivePollOnlyWhileInteracting(t *testing.T) {
	var panel liveInteraction
	if panel.pollInterval("compact", false) != 650 || panel.pollInterval("preview", true) != 80 {
		t.Fatal("wrong idle or hover polling interval")
	}
	panel.togglePin("expanded")
	if panel.pollInterval("expanded", false) != 650 || panel.pollInterval("expanded", true) != 80 {
		t.Fatal("pinned panel should stop fast polling outside the panel")
	}
	panel.togglePin("expanded")
	if panel.pollInterval("expanded", false) != 80 {
		t.Fatal("an unpinned panel needs to collapse promptly after leave")
	}
}

func TestLiveCornerCompactFitsActiveSlots(t *testing.T) {
	for _, count := range []int{1, 2} {
		w, h := liveSize("compact", count)
		if h > 48 || w > 280 || (count == 1 && w >= 160) {
			t.Fatalf("unexpected compact size %d %d", w, h)
		}
		for _, dpi := range []uint32{96, 120, 144, 192, 240} {
			work := liveRect{60, 32, 1920, 1040}
			for _, mode := range []string{"compact", "preview", "expanded"} {
				width, height := liveSize(mode, count)
				b := liveBounds(work, width, height, dpi)
				if b.Left != work.Left+liveScale(14, dpi) || b.Bottom != work.Bottom-liveScale(14, dpi) {
					t.Fatalf("anchor moved: %v", b)
				}
			}
		}
	}
}
