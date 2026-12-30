package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"github.com/wailsapp/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

const (
	appOrigin  = "https://argus.invalid/"
	wmOpen     = 0x8041
	wmData     = 0x8042
	wmReplies  = 0x8043
	wmFailed   = 0x8044
	wmVerified = 0x8045
	wmOneReset = 0x8047
)

var (
	missingRuntime    = errors.New("WebView2 Runtime unavailable")
	defaultWindowProc = ui.NewProc("DefWindowProcW")
	showWindow        = ui.NewProc("ShowWindow")
	foregroundWindow  = ui.NewProc("SetForegroundWindow")
	exitLoop          = ui.NewProc("PostQuitMessage")
	allowedAsset      = regexp.MustCompile(`^assets/[a-zA-Z0-9_-]+\.(js|css|svg|woff2)$`)
)

type windowClass struct {
	size, style                        uint32
	proc                               uintptr
	clsExtra, wndExtra                 int32
	instance, icon, cursor, background uintptr
	menu, name                         *uint16
	smallIcon                          uintptr
}

type desktopWindow struct {
	resetRoute                                                      oneResetRoute
	surface                                                         uint32
	followsSystem                                                   bool
	hwnd, icon                                                      uintptr
	root                                                            string
	view                                                            *edge.Chromium
	service                                                         *desktopService
	mu                                                              sync.Mutex
	replies                                                         []string
	updates                                                         chan wireRequest
	checks                                                          chan bool
	ready, visible, minimized, quitOnClose, smoke, verified, failed bool
	smokeData                                                       string
}

func newDesktopWindow(root string, service *desktopService, smoke bool) (*desktopWindow, error) {
	// This is the same locked UI thread that pumps the tray and COM messages.
	runtime.LockOSThread()
	if _, err := webviewloader.GetAvailableCoreWebView2BrowserVersionString(""); err != nil {
		return nil, missingRuntime
	}
	if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); err != nil && err != syscall.Errno(1) {
		return nil, err
	}
	if fn := ui.NewProc("SetProcessDpiAwarenessContext"); fn.Find() == nil {
		fn.Call(^uintptr(3))
	}
	instance, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	icon, _, _ := loadImage.Call(0, uintptr(unsafe.Pointer(wide(filepath.Join(root, "app.ico")))), 1, 0, 0, 0x50)
	cursor, _, _ := ui.NewProc("LoadCursorW").Call(0, 32512)
	d := &desktopWindow{service: service, updates: make(chan wireRequest, 8), root: filepath.Join(root, "dist"), icon: icon, smoke: smoke}
	if !smoke {
		d.checks = make(chan bool, 4)
	}
	cls := windowClass{proc: windows.NewCallback(d.handle), instance: instance, icon: icon, smallIcon: icon, cursor: cursor, background: 6, name: wide("ArgusUsageDashboard")}
	cls.size = uint32(unsafe.Sizeof(cls))
	if ok, _, err := ui.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&cls))); ok == 0 {
		return nil, fmt.Errorf("window class: %w", err)
	}
	metric := ui.NewProc("GetSystemMetrics")
	sw, _, _ := metric.Call(0)
	sh, _, _ := metric.Call(1)
	var dpi uintptr
	if fn := ui.NewProc("GetDpiForSystem"); fn.Find() == nil {
		dpi, _, _ = fn.Call()
	}
	w, h := min(sw*9/10, uintptr(liveScale(1500, uint32(dpi)))), min(sh*86/100, uintptr(liveScale(1000, uint32(dpi))))
	hwnd, _, err := ui.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(cls.name)), uintptr(unsafe.Pointer(wide("QuotaWink"))), 0x02cf0000, (sw-w)/2, (sh-h)/2, w, h, 0, 0, instance, 0)
	if hwnd == 0 {
		return nil, fmt.Errorf("create dashboard: %w", err)
	}
	d.hwnd = hwnd
	d.followsSystem = true
	d.frame(windowsDark())
	e := edge.NewChromium()
	d.view = e
	cache, err := os.UserCacheDir()
	if err != nil {
		return nil, err
	}
	e.DataPath = filepath.Join(cache, "Argus AI Usage", "WebView2")
	if smoke {
		e.DataPath, err = os.MkdirTemp("", "Argus-WebView2-")
		if err != nil {
			return nil, err
		}
		d.smokeData = e.DataPath
	}
	e.SetErrorCallback(func(err error) {
		if d.smoke {
			fmt.Fprintln(os.Stderr, "WebView2", err)
		}
		if !d.ready {
			d.failed = true
			exitLoop.Call(1)
		}
	})
	e.ProcessFailedCallback = func(_ *edge.ICoreWebView2, _ *edge.ICoreWebView2ProcessFailedEventArgs) { d.notify(wmFailed) }
	e.WebResourceRequestedCallback = d.resource
	e.MessageCallback = d.message
	if smoke {
		e.NavigationCompletedCallback = func(_ *edge.ICoreWebView2, _ *edge.ICoreWebView2NavigationCompletedEventArgs) {
			// Exercise the actual prompt and both commands in a disposable profile.
			// Smoke requests use a synthetic offer and never start an installer.
			e.Eval(`(()=>{
				let n=0, requested=false
				const t=setInterval(()=>{
					if(++n>160){
						clearInterval(t)
						window.chrome.webview.postMessage('test:page '+location.origin+' '+document.body.innerText.slice(0,170))
						window.chrome.webview.postMessage('failed')
						return
					}
					if(location.origin!=='https://argus.invalid'|| location.hash || !document.querySelector('main[data-page]') || !document.querySelector('[data-section], .sidebar, nav')) return
					const download=document.querySelector('[data-update-download="1.0.1"]')
					if(download && !requested && !download.disabled){requested=true; download.click(); return}
					const restart=document.querySelector('[data-update-install="1.0.1"]')
					if(requested && restart && !restart.disabled && document.querySelector('[data-update-ready="1.0.1"]')){
						clearInterval(t)
						restart.click()
					}
				},100)
			})()`)
		}
	}
	if !e.Embed(hwnd) || d.failed || e.GetController() == nil {
		return nil, missingRuntime
	}
	configureController(e, d.surface, true)
	e.Init(dashboardAppearance)
	settings, err := e.GetSettings()
	if err != nil {
		return nil, err
	}
	defer settings.Release()
	for _, apply := range []func(bool) error{settings.PutAreDevToolsEnabled, settings.PutAreHostObjectsAllowed, settings.PutIsStatusBarEnabled, settings.PutAreDefaultContextMenusEnabled} {
		if err := apply(false); err != nil {
			return nil, err
		}
	}
	_ = e.AllowExternalDrag(false)
	_ = e.PutIsPasswordAutosaveEnabled(false)
	_ = e.PutIsGeneralAutofillEnabled(false)
	e.AddWebResourceRequestedFilter("*", edge.COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)
	if smoke {
		e.Init(`window.addEventListener('error',e=>window.chrome.webview.postMessage('test:error '+(e.message||'resource failed')+' '+e.lineno),true);window.addEventListener('unhandledrejection',e=>window.chrome.webview.postMessage('test:rejection '+String(e.reason).slice(0,160)))`)
	}
	d.ready = true
	e.Resize()
	e.Navigate(appOrigin)
	return d, nil
}

func (d *desktopWindow) notify(msg uintptr) { postMessage.Call(d.hwnd, msg, 0, 0) }
func (d *desktopWindow) scheduleCheck(opening bool) {
	// Never block the Win32 message pump on network or IPC.
	select {
	case d.checks <- opening:
	default:
	}
}
func (d *desktopWindow) close() {
	d.ready = false
	d.view.ShuttingDown()
	ui.NewProc("DestroyWindow").Call(d.hwnd)
	if d.icon != 0 {
		destroyIcon.Call(d.icon)
	}
	windows.CoUninitialize()
	if d.smokeData != "" {
		os.RemoveAll(d.smokeData)
	}
}
func (d *desktopWindow) verify() error {
	timer := time.AfterFunc(40*time.Second, func() { d.notify(wmFailed) })
	defer timer.Stop()
	d.notify(wmOpen)
	if err := pumpTray(); err != nil {
		return err
	}
	ok := smokeService(d.service)
	fmt.Fprintln(os.Stderr, "native dashboard ready", d.verified, "window errors", d.failed, "private IPC ready", ok)
	if !d.verified || d.failed || !ok {
		return errors.New("dashboard did not render the private service data")
	}
	fmt.Println("Argus AI Usage smoke: dashboard")
	return nil
}

func (d *desktopWindow) send(data string) {
	if !d.ready {
		return
	}
	w, err := d.view.GetController().GetCoreWebView2()
	if err != nil {
		return
	}
	defer w.Release()
	if location, err := w.GetSource(); err == nil && location == appOrigin {
		err = w.PostWebMessageAsString("argus:" + data)
		if d.smoke {
			fmt.Fprintln(os.Stderr, "reply", len(data), err)
		}
	} else if d.smoke {
		fmt.Fprintln(os.Stderr, "unexpected origin", err, location)
	}
}
func (d *desktopWindow) respond(answer wireReply) {
	data, err := json.Marshal(answer)
	if err != nil {
		return
	}
	d.enqueue(string(data))
}
func (d *desktopWindow) enqueue(data string) {
	d.mu.Lock()
	d.replies = append(d.replies, data)
	d.mu.Unlock()
	d.notify(wmReplies)
}
func (d *desktopWindow) handle(hwnd, msg, wp, lp uintptr) uintptr {
	switch msg {
	case 0x14: // WM_ERASEBKGND
		if d.surface != 0 {
			return paintSurface(hwnd, wp, d.surface)
		}
		return 0
	case 0x001e: // WM_TIMECHANGE
		d.scheduleCheck(false)
		return 0
	case 0x0218: // WM_POWERBROADCAST
		if wp == 18 || wp == 7 { // PBT_APMRESUMEAUTOMATIC / PBT_APMRESUMESUSPEND
			d.scheduleCheck(false)
		}
		return 1
	case 0x001a, 0x031a, 0x031e: // system preferences, theme, DWM restart
		if d.hwnd != 0 {
			if d.followsSystem {
				d.frame(windowsDark())
			} else {
				d.frame(d.surface == frameDark)
			}
		}
		ret, _, _ := defaultWindowProc.Call(hwnd, msg, wp, lp)
		return ret
	case wmOpen, wmOneReset:
		if d.ready {
			if msg == wmOpen || !d.visible || d.minimized {
				d.scheduleCheck(true)
			}
			d.visible, d.minimized = true, false
			_ = d.view.Show()
			if minimized, _, _ := ui.NewProc("IsIconic").Call(hwnd); minimized != 0 {
				showWindow.Call(hwnd, 9)
			} else {
				showWindow.Call(hwnd, 5)
			}
			foregroundWindow.Call(hwnd)
			d.view.Resize()
			d.view.Focus()
			d.send("active")
			d.send("changed")
			if msg == wmOneReset && d.resetRoute.open() {
				d.send(oneResetMessage)
			}
		}
	case 0x10: // WM_CLOSE
		if d.quitOnClose {
			exitLoop.Call(0)
		} else {
			d.visible = false
			if d.ready {
				_ = d.view.Hide()
			}
			showWindow.Call(hwnd, 0)
		}
	case 5: // WM_SIZE
		if d.ready {
			wasMinimized := d.minimized
			d.minimized = wp == 1
			if d.minimized {
				_ = d.view.Hide()
			} else if d.visible {
				_ = d.view.Show()
				d.view.Resize()
				if wasMinimized {
					d.scheduleCheck(true)
					// Coalesce all changes missed while minimized into one read.
					d.send("changed")
				}
			}
		}
	case 3: // WM_MOVE
		if d.ready {
			_ = d.view.NotifyParentWindowPositionChanged()
		}
	case 6: // WM_ACTIVATE after interactive account sign-in
		if d.ready && d.visible && !d.minimized && wp&0xffff != 0 {
			d.send("active")
		}
		ret, _, _ := defaultWindowProc.Call(hwnd, msg, wp, lp)
		return ret
	case 7: // WM_SETFOCUS
		if d.ready && d.visible {
			d.view.Focus()
		}
	case 0x02E0: // WM_DPICHANGED
		r := *(**[4]int32)(unsafe.Pointer(&lp))
		ui.NewProc("SetWindowPos").Call(hwnd, 0, uintptr(r[0]), uintptr(r[1]), uintptr(r[2]-r[0]), uintptr(r[3]-r[1]), 0x14)
	case 0x24: // WM_GETMINMAXINFO
		info := *(**[10]int32)(unsafe.Pointer(&lp))
		info[6], info[7] = minimumFrame(hwnd)
	case wmPicker:
		d.pickFolder(int64(wp))
	case wmData:
		if d.visible && !d.minimized {
			d.send("changed")
		}
	case wmReplies:
		d.mu.Lock()
		batch := d.replies
		d.replies = nil
		d.mu.Unlock()
		for _, text := range batch {
			d.send(text)
		}
	case wmVerified:
		if d.smoke {
			d.verified = true
			exitLoop.Call(0)
		}
	case wmFailed:
		d.failed = true
		if d.smoke {
			exitLoop.Call(1)
		} else if d.ready {
			d.resetRoute.ready = false
			d.view.Navigate(appOrigin)
		}
	default:
		ret, _, _ := defaultWindowProc.Call(hwnd, msg, wp, lp)
		return ret
	}
	return 0
}

// This origin is intercepted inside WebView2 only. Serve the build manifest's
// static resource types, never the Node bundle or arbitrary local files.
func (d *desktopWindow) resource(req *edge.ICoreWebView2WebResourceRequest, args *edge.ICoreWebView2WebResourceRequestedEventArgs) {
	uri, _ := req.GetUri()
	method, _ := req.GetMethod()
	name, local := strings.CutPrefix(uri, appOrigin)
	if name == "" {
		name = "index.html"
	}
	var body []byte
	if local && method == "GET" && (name == "index.html" || name == "mark.svg" || allowedAsset.MatchString(name)) {
		body, _ = os.ReadFile(filepath.Join(d.root, name))
	}
	if d.smoke {
		fmt.Fprintln(os.Stderr, "resource", method, uri, len(body))
	}
	status, reason := 200, "OK"
	if body == nil {
		status, reason = 404, "Not Found"
		body = []byte("Not Found")
	}
	mime := map[string]string{".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2"}[filepath.Ext(name)]
	headers := "Content-Type: " + mime + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'; form-action 'none'; connect-src 'none'\r\n"
	res, err := d.view.Environment().CreateWebResourceResponse(nil, status, reason, headers)
	if err != nil {
		d.notify(wmFailed)
		return
	}
	defer res.Release()
	// v1.0.23 shadows the content stream in CreateWebResourceResponse.
	// Attach the bytes explicitly so WebView2 receives the actual page.
	if res.PutByteContent(body) != nil || args.PutResponse(res) != nil {
		d.notify(wmFailed)
	}
}
func (d *desktopWindow) message(text string, _ *edge.ICoreWebView2, args *edge.ICoreWebView2WebMessageReceivedEventArgs) {
	if source, err := args.GetSource(); err != nil || source != appOrigin {
		if d.smoke {
			fmt.Fprintln(os.Stderr, "message origin rejected", source, err)
		}
		return
	}
	switch text {
	case "appearance:auto", "appearance:light", "appearance:dark":
		d.followsSystem = text == "appearance:auto"
		d.frame(text == "appearance:dark" || (d.followsSystem && windowsDark()))
		return
	}
	if d.smoke {
		fmt.Fprintln(os.Stderr, "renderer", text[:min(185, len(text))])
		if strings.HasPrefix(text, "test:") {
			return
		}
	}
	if d.smoke && (text == "verified" || text == "failed") {
		if text == "verified" {
			d.notify(wmVerified)
		} else {
			d.notify(wmFailed)
		}
		return
	}
	var req wireRequest
	if json.Unmarshal([]byte(text), &req) != nil || req.ID <= 0 || req.Op == "" {
		return
	}
	if req.Op == "state" && d.resetRoute.mount() {
		d.enqueue(oneResetMessage)
	}
	if req.Op == "app-quit" || req.Op == "update-state" || req.Op == "update-check" || req.Op == "update-download" || req.Op == "update-toggle" || req.Op == "update-install" {
		if d.smoke {
			var target struct{ Version string }
			if req.Op == "update-download" || req.Op == "update-install" {
				if json.Unmarshal(req.Payload, &target) != nil || target.Version != "1.0.1" {
					d.notify(wmFailed)
					return
				}
				if req.Op == "update-install" {
					d.notify(wmVerified)
					return
				}
			}
			data, _ := json.Marshal(updateView{Version: "1.0.0", Next: "1.0.1", Available: true, Automatic: true, Ready: req.Op == "update-download"})
			d.respond(wireReply{ID: req.ID, Result: data})
			return
		}
		select {
		case d.updates <- req:
		default:
			d.respond(wireReply{ID: req.ID, Error: "更新检查失败 · 重试"})
		}
		return
	}
	if req.Op == "pick-folder" {
		d.notifyPicker(req.ID)
		return
	}
	go func() {
		var reply wireReply
		var err error
		switch req.Op {
		case "external-link":
			var link struct{ URL string }
			if json.Unmarshal(req.Payload, &link) != nil {
				return
			}
			if !trustedDashboardLink(link.URL) {
				return
			}
			if !d.smoke {
				err = windows.ShellExecute(0, wide("open"), wide(link.URL), nil, nil, 1)
			}
			reply = wireReply{ID: req.ID, Result: json.RawMessage("true")}
		case "icloud-status":
			reply = d.cloudStatus().reply(req.ID)
		case "icloud-folders":
			data, _ := json.Marshal(findICloud())
			reply = wireReply{ID: req.ID, Result: data}
		default:
			reply, err = d.service.call(req)
		}
		if err != nil {
			reply = wireReply{ID: req.ID, Error: "操作失败，请检查数据格式或网络连接"}
		}
		d.respond(reply)
	}()
}
