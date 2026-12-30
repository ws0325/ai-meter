package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
)

//go:embed live.html
var liveHTML []byte

const (
	liveOrigin   = "https://argus-live.invalid/"
	wmLiveUpdate = 0x80c1
	wmLiveLayout = 0x80c2
	wmLiveReady  = 0x80c3
	wmLiveFailed = 0x80c4
	wmLiveQuit   = 0x80c5
)

var (
	liveForeground = ui.NewProc("GetForegroundWindow")
	liveTimer      = ui.NewProc("SetTimer")
	liveStopTimer  = ui.NewProc("KillTimer")
	livePosition   = ui.NewProc("SetWindowPos")
	liveDPI        = ui.NewProc("GetDpiForWindow")
	liveCursor     = ui.NewProc("GetCursorPos")
	liveMetric     = ui.NewProc("GetSystemMetrics")
	liveGetRect    = ui.NewProc("GetWindowRect")
	liveClass      = ui.NewProc("GetClassNameW")
	liveSystem     = ui.NewProc("SystemParametersInfoW")
	liveGDI        = windows.NewLazySystemDLL("gdi32.dll")
	liveRound      = liveGDI.NewProc("CreateRoundRectRgn")
	liveRegion     = ui.NewProc("SetWindowRgn")
)

// Only update can run off the dashboard's locked COM thread. The latest
// reading replaces pending work, so a burst cannot queue stale frames.
type liveWindow struct {
	interaction              liveInteraction
	slots                    int
	fullscreen               func() bool
	frame                    liveRect
	clip                     liveShape
	motion                   liveMotion
	waitForLeave             bool
	hwnd                     uintptr
	cache                    string
	action                   func(string)
	mu                       sync.Mutex
	pending                  json.RawMessage
	posted, closed           bool
	data                     json.RawMessage
	view                     *edge.Chromium
	creating, ready, visible bool
	keepWarm, demo           bool
	bounds                   liveRect
	mode                     string
	away                     time.Time
	focus                    uintptr
	interval                 uintptr
}

// Called after newDesktopWindow has set up DPI awareness and STA COM.
func newLiveWindow(_ string, onAction func(string)) (*liveWindow, error) {
	cache, err := os.UserCacheDir()
	if err != nil {
		return nil, err
	}
	h := &liveWindow{cache: filepath.Join(cache, "Argus AI Usage", "WebView2"), action: onAction, mode: "compact"}
	h.fullscreen = h.foregroundCoversScreen
	instance, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	cls := windowClass{proc: windows.NewCallback(h.handle), instance: instance, name: wide("ArgusLiveUsage")}
	cls.size = uint32(unsafe.Sizeof(cls))
	if ok, _, err := ui.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&cls))); ok == 0 {
		return nil, err
	}
	// WS_EX_NOACTIVATE | TOOLWINDOW | TOPMOST, WS_POPUP | CLIPCHILDREN.
	hwnd, _, err := ui.NewProc("CreateWindowExW").Call(0x08000088, uintptr(unsafe.Pointer(cls.name)), uintptr(unsafe.Pointer(wide("QuotaWink"))), 0x82000000, 0, 0, 142, 46, 0, 0, instance, 0)
	if hwnd == 0 {
		return nil, err
	}
	h.hwnd = hwnd
	dwmValue(hwnd, 34, 0xfffffffe)
	dwmValue(hwnd, 33, 1) // the region already defines our custom corners
	return h, nil
}

func (h *liveWindow) update(data json.RawMessage) {
	if h == nil {
		return
	}
	if len(data) > 0 && (!json.Valid(data) || string(data) == "null") {
		data = nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return
	}
	h.pending = append(h.pending[:0], data...)
	if !h.posted {
		ok, _, _ := postMessage.Call(h.hwnd, wmLiveUpdate, 0, 0)
		h.posted = ok != 0
	}
}

func (h *liveWindow) close() {
	if h == nil {
		return
	}
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		return
	}
	h.closed = true
	h.mu.Unlock()
	h.hide(true)
	ui.NewProc("DestroyWindow").Call(h.hwnd)
}

func (h *liveWindow) timer(ms uintptr) {
	if ms == h.interval {
		return
	}
	if ms == 0 {
		liveStopTimer.Call(h.hwnd, 1)
	} else {
		liveTimer.Call(h.hwnd, 1, ms, 0)
	}
	h.interval = ms
}

func (h *liveWindow) hide(dispose bool) {
	h.interaction.clear()
	h.timer(0)
	h.stopMotion()
	liveStopTimer.Call(h.hwnd, liveHover)
	h.bounds = liveRect{}
	h.waitForLeave = false
	if h.visible {
		h.visible = false
		showWindow.Call(h.hwnd, 0)
		_ = h.view.Hide()
	}
	h.mode = "compact"
	h.away = time.Time{}
	if dispose && h.view != nil && !h.creating {
		e := h.view
		h.view = nil
		h.ready = false
		e.ShuttingDown()
		// The pinned edge wrapper exposes the controller but omits Close.
		// ICoreWebView2Controller::Close (slot 24, immediately before
		// get_CoreWebView2) releases the renderer and its event handlers.
		if ctrl := e.GetController(); ctrl != nil {
			table := *(**[26]uintptr)(unsafe.Pointer(ctrl))
			syscall.SyscallN(table[24], uintptr(unsafe.Pointer(ctrl)))
			ctrl.Release()
		}
	}
}

func (h *liveWindow) embed() {
	h.creating = true
	defer func() {
		h.creating = false
		h.mu.Lock()
		if h.posted {
			postMessage.Call(h.hwnd, wmLiveUpdate, 0, 0)
		}
		h.mu.Unlock()
	}()
	// Embed enters a nested COM loop. A damaged runtime must not leave an
	// unreachable background process or prevent a later retry.
	if h.keepWarm {
		watchdog := time.AfterFunc(25*time.Second, func() { os.Exit(1) })
		defer watchdog.Stop()
	}
	e := edge.NewChromium()
	h.view = e
	e.DataPath = h.cache
	e.SetGlobalPermission(edge.CoreWebView2PermissionStateDeny)
	failed := func() {
		if h.view == e {
			postMessage.Call(h.hwnd, wmLiveFailed, 0, 0)
		}
	}
	e.SetErrorCallback(func(error) { failed() })
	e.ProcessFailedCallback = func(*edge.ICoreWebView2, *edge.ICoreWebView2ProcessFailedEventArgs) { failed() }
	e.NavigationCompletedCallback = func(w *edge.ICoreWebView2, _ *edge.ICoreWebView2NavigationCompletedEventArgs) {
		if url, err := w.GetSource(); err == nil && url == liveOrigin && h.view == e {
			postMessage.Call(h.hwnd, wmLiveReady, 0, 0)
		}
	}
	e.MessageCallback = func(text string, _ *edge.ICoreWebView2, args *edge.ICoreWebView2WebMessageReceivedEventArgs) {
		if src, err := args.GetSource(); err == nil && src == liveOrigin && h.view == e && h.visible {
			if text == "leave" {
				if !h.inside() {
					h.waitForLeave = false
					h.interaction.over = false
					h.timer(h.interaction.pollInterval(h.mode, false))
					liveStopTimer.Call(h.hwnd, liveHover)
				}
				return
			}
			if text == "hover" {
				h.timer(h.interaction.pollInterval(h.mode, true))
				if h.mode == "compact" && !h.waitForLeave {
					liveTimer.Call(h.hwnd, liveHover, 110, 0)
				}
				return
			}
			h.command(text)
		}
	}
	e.WebResourceRequestedCallback = func(req *edge.ICoreWebView2WebResourceRequest, args *edge.ICoreWebView2WebResourceRequestedEventArgs) {
		url, _ := req.GetUri()
		method, _ := req.GetMethod()
		status, reason, body := 404, "Not Found", []byte("Not Found")
		if method == "GET" && url == liveOrigin {
			status, reason, body = 200, "OK", liveHTML
		}
		headers := "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; base-uri 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; frame-ancestors 'none'\r\n"
		r, err := e.Environment().CreateWebResourceResponse(nil, status, reason, headers)
		if err != nil {
			failed()
			return
		}
		defer r.Release()
		if r.PutByteContent(body) != nil || args.PutResponse(r) != nil {
			failed()
		}
	}
	if !e.Embed(h.hwnd) || e.GetController() == nil {
		failed()
		return
	}
	_ = e.Hide()
	configureController(e, cornerSurface, true)
	settings, err := e.GetSettings()
	if err != nil {
		failed()
		return
	}
	defer settings.Release()
	for _, apply := range []func(bool) error{settings.PutAreDevToolsEnabled, settings.PutAreHostObjectsAllowed, settings.PutIsStatusBarEnabled, settings.PutAreDefaultContextMenusEnabled, settings.PutIsZoomControlEnabled} {
		if apply(false) != nil {
			failed()
			return
		}
	}
	_ = e.AllowExternalDrag(false)
	e.AddWebResourceRequestedFilter("*", edge.COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)
	e.Init(`window.addEventListener("DOMContentLoaded",()=>{
 document.documentElement.addEventListener("pointerenter",()=>chrome.webview.postMessage("hover"))
 document.documentElement.addEventListener("pointerleave",()=>chrome.webview.postMessage("leave"))
},{once:true})`)
	e.Navigate(liveOrigin)
}

func (h *liveWindow) command(text string) {
	switch text {
	case "hover":
		if h.mode != "compact" {
			return
		}
		h.mode = "preview"
	case "toggle":
		if h.mode == "expanded" {
			h.mode = "compact"
		} else {
			h.mode = "expanded"
		}
	case "pin":
		if !h.interaction.togglePin(h.mode) {
			return
		}
	case "close", "open":
		h.mode = "compact"
	case "refresh":
	default:
		return
	}
	liveStopTimer.Call(h.hwnd, liveHover)
	if h.mode == "compact" {
		h.interaction.clear()
	}
	h.waitForLeave = h.mode == "compact" && h.inside()
	h.away = time.Time{}
	h.focus, _, _ = liveForeground.Call()
	h.present()
	if (text == "open" || text == "refresh") && h.action != nil {
		h.action(text)
	}
}

func (h *liveWindow) place() error {
	var work liveRect
	if ok, _, _ := liveSystem.Call(0x30, 0, uintptr(unsafe.Pointer(&work)), 0); ok == 0 {
		return errors.New("no work area")
	}
	dpi, _, _ := liveDPI.Call(h.hwnd)
	width, height := liveSize(h.mode, h.slots)
	box := liveBounds(work, width, height, uint32(dpi))
	if h.bounds == box {
		return nil
	}
	if box.Right <= box.Left || box.Bottom <= box.Top {
		return errors.New("invalid work area")
	}
	diameter := int32(36)
	if h.mode == "compact" {
		diameter = 46
	}
	return h.transition(liveShape{box, liveScale(diameter, uint32(dpi))})
}

func (h *liveWindow) foregroundCoversScreen() bool {
	fg, _, _ := liveForeground.Call()
	if fg == 0 || fg == h.hwnd {
		return false
	}
	var box liveRect
	if ok, _, _ := liveGetRect.Call(fg, uintptr(unsafe.Pointer(&box))); ok == 0 {
		return false
	}
	width, _, _ := liveMetric.Call(0)
	height, _, _ := liveMetric.Call(1)
	if !box.coversPrimary(int32(width), int32(height)) {
		return false
	}
	var name [64]uint16
	liveClass.Call(fg, uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)))
	switch windows.UTF16ToString(name[:]) {
	case "Progman", "WorkerW", "Shell_TrayWnd":
		return false
	}
	return true
}

func (h *liveWindow) present() {
	if h.creating {
		return
	}
	if len(h.data) == 0 {
		h.hide(!h.keepWarm)
		return
	}
	if h.fullscreen() || h.place() != nil {
		h.hide(false)
		h.timer(900)
		return
	}
	if h.view == nil {
		h.embed()
		return
	}
	if !h.ready || h.motion.shrinking {
		return
	}
	h.timer(h.interaction.pollInterval(h.mode, h.inside()))
	w, err := h.view.GetController().GetCoreWebView2()
	if err != nil {
		return
	}
	defer w.Release()
	if url, err := w.GetSource(); err != nil || url != liveOrigin {
		return
	}
	packet, _ := json.Marshal(struct {
		Mode   string          `json:"mode"`
		Pinned bool            `json:"pinned"`
		Data   json.RawMessage `json:"data"`
	}{h.mode, h.interaction.pinned, h.data})
	if w.PostWebMessageAsString(string(packet)) != nil {
		return
	}
	if !h.visible {
		h.view.Resize()
		_ = h.view.Show()
		showWindow.Call(h.hwnd, 4) // SW_SHOWNOACTIVATE
		h.visible = true
	}
}

func (h *liveWindow) tick() {
	if !h.visible || h.fullscreen() {
		h.present()
		return
	}
	if h.mode == "compact" {
		if h.waitForLeave && !h.inside() {
			h.waitForLeave = false
		}
		return
	}
	inside := h.inside()
	h.timer(h.interaction.pollInterval(h.mode, inside))
	fg, _, _ := liveForeground.Call()
	switched := fg != 0 && fg != h.hwnd && h.focus != 0 && h.focus != fg
	if h.interaction.shouldClose(inside, switched, func() bool {
		key, _, _ := liveEscape.Call(0x1b)
		return key&0x8000 != 0
	}) {
		h.command("close")
	} else if inside || h.interaction.pinned {
		h.away = time.Time{}
	} else if h.away.IsZero() {
		h.away = time.Now()
	} else if time.Since(h.away) >= 450*time.Millisecond {
		h.command("close")
	}
}

func (h *liveWindow) handle(hwnd, msg, wp, lp uintptr) uintptr {
	switch msg {
	case 0x14:
		return paintSurface(hwnd, wp, cornerSurface)
	case 0x21:
		return 3 // WM_MOUSEACTIVATE: MA_NOACTIVATE, deliver click.
	case 0x10:
		h.command("close")
	case wmLiveUpdate:
		if h.creating {
			return 0
		}
		h.mu.Lock()
		if !h.posted {
			h.mu.Unlock()
			return 0
		}
		h.data, h.pending, h.posted = h.pending, nil, false
		h.mu.Unlock()
		var packet struct {
			Tools []json.RawMessage
			Demo  bool
		}
		if len(h.data) > 0 && (json.Unmarshal(h.data, &packet) != nil || len(packet.Tools) == 0 || len(packet.Tools) > 2) {
			h.data = nil
		}
		// Do not carry a pin from sample data into a real task.
		if h.demo != packet.Demo {
			h.demo = packet.Demo
			h.interaction.clear()
			h.mode = "compact"
		}
		h.slots = len(packet.Tools)
		h.present()
	case wmLiveReady:
		if h.view != nil {
			h.ready = true
			h.present()
		}
	case wmLiveQuit:
		exitLoop.Call(0)
	case wmLiveFailed:
		h.hide(true)
		if h.keepWarm {
			exitLoop.Call(1)
		}
	case 0x0113:
		switch wp {
		case liveTick:
			if h.interval != 0 {
				h.tick()
			}
		case liveAnimate:
			h.animate()
		case liveHover:
			liveStopTimer.Call(h.hwnd, liveHover)
			if h.visible && !h.waitForLeave && h.inside() {
				h.command("hover")
			}
		}
	case 0x2e0, 0x007e, 0x001a: // DPI, display and taskbar/work-area changes
		postMessage.Call(hwnd, wmLiveLayout, 0, 0)
	case wmLiveLayout:
		if h.visible {
			h.bounds = liveRect{}
			h.present()
		}
	default:
		ret, _, _ := defaultWindowProc.Call(hwnd, msg, wp, lp)
		return ret
	}
	return 0
}
