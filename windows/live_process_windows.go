package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"runtime"
	"sync"
	"syscall"
	"time"

	"github.com/wailsapp/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

// The pinned Chromium wrapper may call os.Exit on COM failures. Keep this
// optional renderer outside the service owner and never pass it the RPC pipe.
type liveHost struct {
	readings   chan json.RawMessage
	stop, done chan struct{}
	mu         sync.Mutex
}

func newLiveHost(_ string, action func(string)) (*liveHost, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	h := &liveHost{readings: make(chan json.RawMessage, 1), stop: make(chan struct{}), done: make(chan struct{})}
	go h.run(exe, action)
	return h, nil
}

func (h *liveHost) update(data json.RawMessage) {
	if len(data) > 64000 || !json.Valid(data) || string(data) == "null" {
		data = nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	select {
	case <-h.readings:
	default:
	}
	h.readings <- append(json.RawMessage(nil), data...)
}
func (h *liveHost) close() {
	close(h.stop)
	<-h.done
}

type liveChild struct {
	cmd  *exec.Cmd
	in   io.WriteCloser
	done chan struct{}
}

func launchLive(exe string, action func(string)) (*liveChild, error) {
	cmd := exec.Command(exe, "--live-window")
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
	for _, key := range []string{"SystemRoot", "WINDIR", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "USERNAME", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"} {
		if v := os.Getenv(key); v != "" {
			cmd.Env = append(cmd.Env, key+"="+v)
		}
	}
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	c := &liveChild{cmd, in, make(chan struct{})}
	go func() {
		defer close(c.done)
		scanner := bufio.NewScanner(out)
		for scanner.Scan() {
			if op := scanner.Text(); (op == "open" || op == "refresh") && action != nil {
				action(op)
			}
		}
		_ = cmd.Wait()
	}()
	return c, nil
}
func (c *liveChild) close() {
	timer := time.AfterFunc(1500*time.Millisecond, func() { c.cmd.Process.Kill() })
	c.in.Close()
	<-c.done
	timer.Stop()
}
func (h *liveHost) run(exe string, action func(string)) {
	defer close(h.done)
	var child *liveChild
	var idle <-chan time.Time
	var stopped <-chan struct{}
	var retry time.Time
	release := func() {
		if child != nil {
			child.close()
		}
		child, stopped, idle = nil, nil, nil
	}
	defer release()
	for {
		select {
		case <-h.stop:
			return
		case <-stopped:
			release()
			retry = time.Now().Add(time.Minute)
		case <-idle:
			release()
		case data := <-h.readings:
			if child == nil {
				if len(data) == 0 || time.Now().Before(retry) {
					continue
				}
				var err error
				child, err = launchLive(exe, action)
				if err != nil {
					retry = time.Now().Add(time.Minute)
					continue
				}
				stopped = child.done
			}
			if len(data) == 0 {
				if idle != nil {
					continue
				}
				idle = time.After(12 * time.Second)
				data = json.RawMessage("null")
			} else {
				idle = nil
			}
			// Keep teardown bounded even when an unresponsive renderer stops reading.
			c := child
			timeout := time.AfterFunc(1500*time.Millisecond, func() { c.cmd.Process.Kill() })
			_, err := c.in.Write(append(data, '\n'))
			timeout.Stop()
			if err != nil {
				release()
				retry = time.Now().Add(time.Minute)
			}
		}
	}
}

func runLiveWindow() {
	info, err := os.Stdin.Stat()
	if err != nil || info.Mode()&os.ModeNamedPipe == 0 {
		return
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if _, err := webviewloader.GetAvailableCoreWebView2BrowserVersionString(""); err != nil {
		return
	}
	if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); err != nil && err != syscall.Errno(1) {
		return
	}
	defer windows.CoUninitialize()
	if fn := ui.NewProc("SetProcessDpiAwarenessContext"); fn.Find() == nil {
		fn.Call(^uintptr(3))
	}
	h, err := newLiveWindow("", func(action string) { fmt.Fprintln(os.Stdout, action) })
	if err != nil {
		return
	}
	defer h.close()
	h.keepWarm = true
	go func() {
		input := bufio.NewScanner(os.Stdin)
		for input.Scan() {
			h.update(input.Bytes())
		}
		// No parent means no UI, including a blocked nested WebView creation loop.
		time.AfterFunc(1200*time.Millisecond, func() { os.Exit(0) })
		postMessage.Call(h.hwnd, wmLiveQuit, 0, 0)
	}()
	_ = pumpTray()
}
