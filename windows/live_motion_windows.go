package main

import (
	"time"
	"unsafe"
)

const (
	liveTick    = 1
	liveAnimate = 2
	liveHover   = 3
)

var liveEscape = ui.NewProc("GetAsyncKeyState")

type liveMotion struct {
	start     time.Time
	from, to  liveShape
	shrinking bool
}

func clientAnimations() bool {
	if remote, _, _ := liveMetric.Call(0x1000); remote != 0 {
		return false
	}
	var enabled int32
	ok, _, _ := liveSystem.Call(0x1042, 0, uintptr(unsafe.Pointer(&enabled)), 0)
	return ok != 0 && enabled != 0
}

func (h *liveWindow) stopMotion() {
	if !h.motion.start.IsZero() {
		liveStopTimer.Call(h.hwnd, liveAnimate)
		h.motion = liveMotion{}
	}
}

// Resize the document once per transition. Only its rounded native clip
// region moves on subsequent animation frames; no per-frame IPC or DOM work.
func (h *liveWindow) setFrame(box liveRect) error {
	if box == h.frame {
		return nil
	}
	w, b := uintptr(box.Right-box.Left), uintptr(box.Bottom-box.Top)
	if ok, _, err := livePosition.Call(h.hwnd, ^uintptr(0), uintptr(box.Left), uintptr(box.Top), w, b, 0x110); ok == 0 {
		return err
	}
	h.frame = box
	if h.ready {
		h.view.Resize()
		_ = h.view.NotifyParentWindowPositionChanged()
	}
	h.clip = liveShape{}
	return nil
}

func (h *liveWindow) setClip(shape liveShape) {
	if shape == h.clip {
		return
	}
	box := shape.box
	left, top := uintptr(box.Left-h.frame.Left), uintptr(box.Top-h.frame.Top)
	right, bottom := uintptr(box.Right-h.frame.Left), uintptr(box.Bottom-h.frame.Top)
	diameter := uintptr(shape.diameter)
	if region, _, _ := liveRound.Call(left, top, right+1, bottom+1, diameter, diameter); region != 0 {
		if ok, _, _ := liveRegion.Call(h.hwnd, region, 1); ok == 0 {
			liveGDI.NewProc("DeleteObject").Call(region)
		} else {
			h.clip = shape
		}
	}
}

func (h *liveWindow) transition(next liveShape) error {
	h.stopMotion()
	prev := h.clip
	animate := h.visible && prev.box.Left == next.box.Left && prev.box.Bottom == next.box.Bottom && prev != next && clientAnimations()
	h.bounds = next.box
	if animate {
		shrink := next.box.Top > prev.box.Top || next.box.Right < prev.box.Right
		if !shrink {
			if err := h.setFrame(next.box); err != nil {
				return err
			}
			h.setClip(prev)
		}
		h.motion = liveMotion{time.Now(), prev, next, shrink}
		if ok, _, _ := liveTimer.Call(h.hwnd, liveAnimate, 16, 0); ok != 0 {
			return nil
		}
		h.stopMotion()
	}
	if err := h.setFrame(next.box); err != nil {
		return err
	}
	h.setClip(next)
	return nil
}

func (h *liveWindow) animate() {
	m := h.motion
	if m.start.IsZero() {
		return
	}
	elapsed := time.Since(m.start).Milliseconds()
	h.setClip(liveBetween(m.from, m.to, elapsed))
	if elapsed < 320 {
		return
	}
	h.stopMotion()
	if m.shrinking {
		if h.setFrame(m.to.box) != nil {
			h.hide(false)
			return
		}
		h.setClip(m.to)
		h.present()
	}
}

func (h *liveWindow) inside() bool {
	var point [2]int32
	ok, _, _ := liveCursor.Call(uintptr(unsafe.Pointer(&point[0])))
	return ok != 0 && h.clip.box.contains(point[0], point[1])
}
