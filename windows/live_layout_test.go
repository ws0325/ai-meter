package main

import "testing"

func TestLiveCornerScalingAndInsets(t *testing.T) {
	work := liveRect{60, 32, 1920, 1040}
	if got := liveBounds(work, 280, 60, 144); got != (liveRect{1479, 929, 1899, 1019}) {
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
	a := liveShape{liveRect{122, 288, 386, 344}, 48}
	b := liveShape{liveRect{26, 0, 386, 344}, 36}
	prev := a
	for ms := int64(0); ms <= 320; ms += 10 {
		frame := liveBetween(a, b, ms)
		if frame.box.Left > prev.box.Left || frame.box.Top > prev.box.Top || frame.box.Right != 386 || frame.box.Bottom != 344 || frame.diameter > prev.diameter {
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
