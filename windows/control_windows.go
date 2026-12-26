//go:build windows

package main

import (
	"errors"
	"fmt"
	"runtime"
	"time"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	ui               = windows.NewLazySystemDLL("user32.dll")
	getMessage       = ui.NewProc("GetMessageW")
	translateMessage = ui.NewProc("TranslateMessage")
	dispatchMessage  = ui.NewProc("DispatchMessageW")
	postMessage      = ui.NewProc("PostMessageW")
	sendMessage      = ui.NewProc("SendMessageW")
	dialogBox        = ui.NewProc("DialogBoxIndirectParamW")
	endDialog        = ui.NewProc("EndDialog")
	dialogItem       = ui.NewProc("GetDlgItem")
	setLabel         = ui.NewProc("SetDlgItemTextW")
	enableControl    = ui.NewProc("EnableWindow")
	loadImage        = ui.NewProc("LoadImageW")
	destroyIcon      = ui.NewProc("DestroyIcon")
)

// systray.Register supports an external message loop. MSG has pointer-sized
// fields on 64-bit Windows and four-byte fields on 32-bit Windows.
func pumpTray() error {
	var msg struct {
		hwnd                uintptr
		message             uint32
		wParam, lParam      uintptr
		time, x, y, private uint32
	}
	for {
		ret, _, err := getMessage.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		switch int32(ret) {
		case 0:
			return nil
		case -1:
			return err
		}
		translateMessage.Call(uintptr(unsafe.Pointer(&msg)))
		dispatchMessage.Call(uintptr(unsafe.Pointer(&msg)))
	}
}

const (
	idOpen       = 1
	idSync       = 101
	idExit       = 102
	idUsage      = 103
	idHint       = 104
	wmInitDialog = 0x0110
	wmCommand    = 0x0111
	wmClose      = 0x0010
	wmUpdated    = 0x8001
	wmStopped    = 0x8002
)

// A standard DLGTEMPLATE keeps Windows' font scaling, keyboard focus, default
// button and screen reader support. No second window is created in tray mode.
func controlTemplate() []uint16 {
	words := []uint16{}
	dword := func(v uint32) { words = append(words, uint16(v), uint16(v>>16)) }
	label := func(text string) { words = append(words, utf16.Encode([]rune(text))...); words = append(words, 0) }
	// Caption, system menu, minimize, DS_CENTER and DS_SETFONT.
	dword(0x80ca08c0)
	dword(0)
	words = append(words, 5, 0, 0, 275, 113, 0, 0)
	label("Argus AI Usage")
	words = append(words, 9)
	label("Segoe UI")
	item := func(id, class, x, y, width, height uint16, style uint32, text string) {
		if len(words)%2 != 0 {
			words = append(words, 0)
		}
		dword(0x50000000 | style)
		dword(0)
		words = append(words, x, y, width, height, id, 0xffff, class)
		label(text)
		words = append(words, 0)
	}
	item(idHint, 0x82, 12, 10, 251, 25, 0, tr("系统托盘暂不可用。最小化此窗口后，Argus AI Usage 会继续在后台统计用量。"))
	item(idUsage, 0x82, 12, 39, 251, 34, 0, tr("正在读取今日用量…"))
	item(idOpen, 0x80, 12, 81, 87, 20, 0x10001, tr("打开总览(&O)"))
	item(idSync, 0x80, 106, 81, 87, 20, 0x10000, tr("立即同步(&S)"))
	item(idExit, 0x80, 200, 81, 63, 20, 0x10000, tr("退出(&X)"))
	return words
}

// Some Windows desktops have an Explorer process but reject all notification
// icons. Keep a visible way to reopen the dashboard, refresh and quit.
func controlWindow(iconPath string, service *desktopService, open func(), stopped <-chan struct{}, changes <-chan struct{}, smoke bool) error {
	template := controlTemplate()
	icon, _, _ := loadImage.Call(0, uintptr(unsafe.Pointer(wide(iconPath))), 1, 0, 0, 0x50)
	if icon != 0 {
		defer destroyIcon.Call(icon)
	}
	done := make(chan struct{})
	defer close(done)
	result := make(chan string, 1)
	busy, opened := false, false
	set := func(hwnd uintptr, id uintptr, label string) {
		setLabel.Call(hwnd, id, uintptr(unsafe.Pointer(wide(label))))
	}
	refresh := func(hwnd uintptr, sync bool) {
		if busy {
			return
		}
		busy = true
		button, _, _ := dialogItem.Call(hwnd, idSync)
		enableControl.Call(button, 0)
		if sync {
			set(hwnd, idSync, tr("正在同步…"))
		}
		go func() {
			var data summary
			text := tr("暂时无法读取用量，请重试")
			if smoke {
				if smokeService(service) {
					text = "ok"
				} else {
					text = "failed"
				}
			} else if (!sync || post(service, "sync", nil) == nil) && post(service, "status", &data) == nil {
				selectLanguage(data.Language)
				text = data.today()
			}
			select {
			case result <- text:
				postMessage.Call(hwnd, wmUpdated, 0, 0)
			case <-done:
			}
		}()
	}
	proc := windows.NewCallback(func(hwnd uintptr, msg uint32, wparam, lparam uintptr) uintptr {
		switch msg {
		case wmInitDialog:
			if icon != 0 {
				sendMessage.Call(hwnd, 0x0080, 1, icon)
			}
			if smoke {
				for _, id := range []uintptr{idOpen, idSync, idExit, idUsage} {
					if control, _, _ := dialogItem.Call(hwnd, id); control == 0 {
						endDialog.Call(hwnd, 0)
						return 1
					}
				}
				postMessage.Call(hwnd, wmCommand, idOpen, 0)
				postMessage.Call(hwnd, wmCommand, idSync, 0)
			} else {
				go open()
				refresh(hwnd, false)
				go func() {
					ticker := time.NewTicker(time.Minute)
					defer ticker.Stop()
					for {
						select {
						case <-done:
							return
						case <-stopped:
							postMessage.Call(hwnd, wmStopped, 0, 0)
							return
						case <-changes:
							postMessage.Call(hwnd, wmCommand, idUsage, 0)
						case <-ticker.C:
							postMessage.Call(hwnd, wmCommand, idUsage, 0)
						}
					}
				}()
			}
		case wmCommand:
			switch uint16(wparam) {
			case idOpen:
				if smoke {
					opened = true
				} else {
					go open()
				}
			case idSync:
				refresh(hwnd, true)
			case idUsage:
				refresh(hwnd, false)
			case idExit, 2:
				endDialog.Call(hwnd, 1)
			default:
				return 0
			}
		case wmUpdated:
			select {
			case text := <-result:
				busy = false
				set(hwnd, idHint, tr("系统托盘暂不可用。最小化此窗口后，Argus AI Usage 会继续在后台统计用量。"))
				set(hwnd, idOpen, tr("打开总览(&O)"))
				set(hwnd, idExit, tr("退出(&X)"))
				set(hwnd, idUsage, text)
				set(hwnd, idSync, tr("立即同步(&S)"))
				button, _, _ := dialogItem.Call(hwnd, idSync)
				enableControl.Call(button, 1)
				if smoke {
					if !opened || text != "ok" {
						endDialog.Call(hwnd, 0)
					} else {
						postMessage.Call(hwnd, wmCommand, idExit, 0)
					}
				}
			default:
				return 0
			}
		case wmClose:
			endDialog.Call(hwnd, 1)
		case wmStopped:
			endDialog.Call(hwnd, 0)
		default:
			return 0
		}
		return 1
	})
	ret, _, err := dialogBox.Call(0, uintptr(unsafe.Pointer(&template[0])), 0, proc, 0)
	runtime.KeepAlive(template)
	if int32(ret) == -1 {
		return fmt.Errorf("create control window: %w", err)
	}
	if ret != 1 {
		return errors.New("control window or service unavailable")
	}
	if smoke {
		fmt.Println("Argus AI Usage smoke: window")
	}
	return nil
}
