package main

import (
	"unsafe"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const (
	frameLight    uint32 = 0xf3f5f8
	frameDark     uint32 = 0x191c22
	cornerSurface uint32 = 0x15181e
)

var (
	dwm          = windows.NewLazySystemDLL("dwmapi.dll")
	setDWM       = dwm.NewProc("DwmSetWindowAttribute")
	windowGDI    = windows.NewLazySystemDLL("gdi32.dll")
	dcBrush      = windowGDI.NewProc("GetStockObject")
	dcColor      = windowGDI.NewProc("SetDCBrushColor")
	fillRect     = ui.NewProc("FillRect")
	clientBounds = ui.NewProc("GetClientRect")
)

func colorRef(rgb uint32) uint32 { return (rgb >> 16) | (rgb & 0xff00) | ((rgb & 255) << 16) }
func dwmValue(hwnd, attr uintptr, value uint32) bool {
	if setDWM.Find() != nil {
		return false
	}
	result, _, _ := setDWM.Call(hwnd, attr, uintptr(unsafe.Pointer(&value)), 4)
	return result == 0
}
func windowsDark() bool {
	key, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer key.Close()
	light, _, err := key.GetIntegerValue("AppsUseLightTheme")
	return err == nil && light == 0
}

func paintSurface(hwnd, dc uintptr, color uint32) uintptr {
	var bounds [4]int32
	clientBounds.Call(hwnd, uintptr(unsafe.Pointer(&bounds[0])))
	brush, _, _ := dcBrush.Call(18) // DC_BRUSH, no allocation on resize.
	previous, _, _ := dcColor.Call(dc, uintptr(colorRef(color)))
	fillRect.Call(dc, uintptr(unsafe.Pointer(&bounds[0])), brush)
	dcColor.Call(dc, previous)
	return 1
}

func configureController(view *edge.Chromium, color uint32, init bool) {
	if view == nil || view.GetController() == nil {
		return
	}
	ctrl := view.GetController()
	if c := ctrl.GetICoreWebView2Controller2(); c != nil {
		_ = c.PutDefaultBackgroundColor(edge.COREWEBVIEW2_COLOR{R: uint8(color >> 16), G: uint8(color >> 8), B: uint8(color), A: 255})
		(*edge.ICoreWebView2Controller)(unsafe.Pointer(c)).Release()
	}
	if init {
		// The wrapper opts out of monitor-scale changes by default. Our bounds
		// are physical pixels, but CSS must still follow per-monitor scaling.
		if c := ctrl.GetICoreWebView2Controller3(); c != nil {
			_ = c.PutShouldDetectMonitorScaleChanges(true)
			(*edge.ICoreWebView2Controller)(unsafe.Pointer(c)).Release()
		}
	}
}

// Preserve non-client hit testing, caption buttons, Alt+Space, Snap and
// system resize handling. Older builds ignore unsupported DWM attributes.
func (d *desktopWindow) frame(dark bool) {
	d.surface = frameLight
	mode, text := uint32(0), uint32(0x171a21)
	if dark {
		mode, text, d.surface = 1, 0xf3f5f8, frameDark
	}
	if !dwmValue(d.hwnd, 20, mode) {
		dwmValue(d.hwnd, 19, mode)
	}
	dwmValue(d.hwnd, 34, 0xfffffffe) // DWMWA_COLOR_NONE
	dwmValue(d.hwnd, 35, colorRef(d.surface))
	dwmValue(d.hwnd, 36, colorRef(text))
	if d.ready {
		configureController(d.view, d.surface, false)
	}
}

// Observe the existing preference directly. No general window-control
// commands or page polling are exposed to the dashboard.
const dashboardAppearance = `window.addEventListener('DOMContentLoaded',()=>{
 const root=document.documentElement;
 let sent='';
 function sync(){
  const theme=['dark','light'].includes(root.dataset.theme)?root.dataset.theme:'auto';
  if(theme!==sent){sent=theme;window.chrome.webview.postMessage('appearance:'+theme)}
 }
 new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-theme']});
 sync();
},{once:true})`

// On a small or high-DPI display the minimum must never push caption
// buttons or the lower resize edge outside that monitor's work area.
func minimumFrame(hwnd uintptr) (int32, int32) {
	var dpi uintptr
	if liveDPI.Find() == nil {
		dpi, _, _ = liveDPI.Call(hwnd)
	}
	width, height := liveScale(760, uint32(dpi)), liveScale(560, uint32(dpi))
	monitor, _, _ := ui.NewProc("MonitorFromWindow").Call(hwnd, 2)
	var info struct {
		size         uint32
		screen, work liveRect
		flags        uint32
	}
	info.size = uint32(unsafe.Sizeof(info))
	if ok, _, _ := ui.NewProc("GetMonitorInfoW").Call(monitor, uintptr(unsafe.Pointer(&info))); ok != 0 {
		width = min(width, info.work.Right-info.work.Left)
		height = min(height, info.work.Bottom-info.work.Top)
	}
	return width, height
}
