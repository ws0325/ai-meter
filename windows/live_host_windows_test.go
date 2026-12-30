package main

import (
	"encoding/json"
	"fmt"
	"os"
	"runtime"
	"syscall"
	"testing"
	"time"
	"unsafe"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"github.com/wailsapp/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

// Real, non-activating WebView2 with a throwaway profile. Never touches the
// installed application, contact services or require developer credentials.
func TestLiveHostWindowLifecycle(t *testing.T) {
	if os.Getenv("RUNNER_ENVIRONMENT") != "github-hosted" && os.Getenv("ARGUS_LIVE_TEST") != "1" {
		t.Skip("needs a disposable interactive Windows desktop")
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if _, err := webviewloader.GetAvailableCoreWebView2BrowserVersionString(""); err != nil {
		t.Fatal(err)
	}
	if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); err != nil && err != syscall.Errno(1) {
		t.Fatal(err)
	}
	defer windows.CoUninitialize()
	if fn := ui.NewProc("SetThreadDpiAwarenessContext"); fn.Find() == nil {
		if prev, _, _ := fn.Call(^uintptr(3)); prev != 0 {
			defer fn.Call(prev)
		}
	}
	cache, err := os.MkdirTemp("", "ArgusLiveTest-")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(cache)
	var action string
	h, err := newLiveWindow("", func(text string) { action = text })
	if err != nil {
		t.Fatal(err)
	}
	defer h.close()
	h.cache = cache
	// Hosted desktops sometimes leave a full-screen console in front.
	// Simulate both states without touching that window or skipping WebView2.
	t.Log("Host foreground covers display:", h.fullscreen())
	fullscreen := true
	h.fullscreen = func() bool { return fullscreen }
	if h.view != nil || h.interval != 0 {
		t.Fatal("idle host created a browser or poller")
	}
	style, _, _ := ui.NewProc("GetWindowLongW").Call(h.hwnd, ^uintptr(19))
	if style&0x08000088 != 0x08000088 {
		t.Fatalf("unexpected extended style %x", style)
	}
	peek := ui.NewProc("PeekMessageW")
	pump := func(until func() bool) {
		var msg struct {
			hwnd              uintptr
			msg               uint32
			wp, lp            uintptr
			tm, x, y, private uint32
		}
		deadline := time.Now().Add(25 * time.Second)
		for !until() {
			if time.Now().After(deadline) {
				t.Fatal("live window timed out")
			}
			if ok, _, _ := peek.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0, 1); ok == 0 {
				time.Sleep(10 * time.Millisecond)
				continue
			}
			translateMessage.Call(uintptr(unsafe.Pointer(&msg)))
			dispatchMessage.Call(uintptr(unsafe.Pointer(&msg)))
		}
	}
	// Exercise the embedded page as well as the native shell. Keep the
	// runner's physical cursor from dismissing a programmatically opened card.
	expectPage := func(mode string) {
		t.Helper()
		h.timer(0)
		page := h.view
		forward := page.MessageCallback
		defer func() { page.MessageCallback = forward }()
		result := ""
		page.MessageCallback = func(text string, sender *edge.ICoreWebView2, args *edge.ICoreWebView2WebMessageReceivedEventArgs) {
			switch text {
			case "test:ready", "test:missing":
				result = text
			case "hover":
				return
			default:
				forward(text, sender, args)
			}
		}
		page.Eval(fmt.Sprintf(`(()=>{
    const expected=%q;
    const until=performance.now()+5000;
    const probe=()=>{
      const main=document.querySelector("main");
      if(main?.dataset.mode===expected&&(expected==='compact'||main.textContent.includes('Claude Code'))){
        chrome.webview.postMessage('test:ready');return
      }
      if(performance.now()>until){chrome.webview.postMessage('test:missing');return}
      setTimeout(probe,35)
    }
    probe()
  })()`, mode))
		pump(func() bool { return result != "" || h.view == nil })
		if result != "test:ready" {
			t.Fatal("missing live content", mode, result)
		}
	}
	for round := 0; round < 2; round++ {
		h.update(json.RawMessage(fmt.Sprintf(`{"language":"zh-Hans","zone":"Asia/Shanghai","today":"2026-12-27","display":"used","tools":[{"platform":"Claude Code","until":%d,"tokens":2000,"rows":2,"series":{"tokens":[0,0,0,0,0,0,2000],"rows":[0,0,0,0,0,0,2]},"limits":[]}]}`, time.Now().Add(time.Minute).UnixMilli())))
		if round == 0 {
			pump(func() bool { return len(h.data) > 0 })
			if h.visible || h.view != nil {
				t.Fatal("live window opened over a full-screen app")
			}
			fullscreen = false
			h.present()
		}
		pump(func() bool { return h.visible })
		if visible, _, _ := ui.NewProc("IsWindowVisible").Call(h.hwnd); visible == 0 || h.interval == 0 {
			t.Fatal("live window invisible")
		}
		if fg, _, _ := liveForeground.Call(); fg == h.hwnd {
			t.Fatal("live window took focus")
		}
		dpi, _, _ := liveDPI.Call(h.hwnd)
		var work liveRect
		liveSystem.Call(0x30, 0, uintptr(unsafe.Pointer(&work)), 0)
		expectAnchor := func() {
			t.Helper()
			pump(func() bool { return h.motion.start.IsZero() })
			var rect liveRect
			inset := liveScale(14, uint32(dpi))
			if ok, _, _ := liveGetRect.Call(h.hwnd, uintptr(unsafe.Pointer(&rect))); ok == 0 || rect.Left != work.Left+inset || rect.Bottom != work.Bottom-inset || rect != h.bounds {
				t.Fatalf("expected bottom-left above taskbar, got %v within %v at %d DPI", rect, work, dpi)
			}
		}
		h.command("close")
		if h.bounds != liveBounds(work, 142, 46, uint32(dpi)) {
			t.Fatal(h.bounds)
		}
		expectPage("compact")
		expectAnchor()
		h.command("hover")
		if h.bounds != liveBounds(work, 364, 158, uint32(dpi)) {
			t.Fatal(h.bounds)
		}
		expectPage("preview")
		expectAnchor()
		h.command("toggle")
		if h.bounds != liveBounds(work, 380, 360, uint32(dpi)) {
			t.Fatal(h.bounds)
		}
		expectPage("expanded")
		expectAnchor()
		if h.clip.box != h.bounds || h.frame != h.bounds || h.mode != "expanded" {
			t.Fatal("expansion did not settle", h.clip, h.frame, h.bounds)
		}
		h.handle(h.hwnd, wmLiveUpdate, 0, 0)
		if !h.visible || len(h.data) == 0 {
			t.Fatal("duplicate update hid the active window")
		}
		h.command("pin")
		if !h.interaction.pinned || h.mode != "expanded" {
			t.Fatal("pinning should preserve expansion")
		}
		h.command("app-quit")
		if action != "" {
			t.Fatal("unexpected desktop command")
		}
		h.command("refresh")
		if action != "refresh" {
			t.Fatal("refresh not forwarded")
		}
		action = ""
		h.command("close")
		pump(func() bool { return h.motion.start.IsZero() })
		if h.interaction.pinned || h.mode != "compact" || h.frame != h.bounds || h.clip.diameter != liveScale(46, uint32(dpi)) {
			t.Fatal("collapsed geometry", h.mode, h.frame, h.clip)
		}
		expectPage("compact")
		expectAnchor()
		h.update(nil)
		pump(func() bool { return !h.visible })
		if visible, _, _ := ui.NewProc("IsWindowVisible").Call(h.hwnd); visible != 0 || h.view != nil || h.interval != 0 {
			t.Fatal("idle WebView or timer still running")
		}
	}
}
