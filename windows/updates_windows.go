package main

import (
	"context"
	"encoding/base64"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/sys/windows"
)

type updateResult struct {
	ready *upgrade
	err   error
}

// The tray owns the state. Only the current request has a result channel in
// the select loop. Turning updates off discards any late completion.
type desktopUpdates struct {
	dir, variant       string
	automatic          bool
	timer              *time.Timer
	cancel             context.CancelFunc
	result             <-chan updateResult
	pending            *upgrade
	lastError, checked bool
}

func newDesktopUpdates(root string, smoke bool) *desktopUpdates {
	u := &desktopUpdates{}
	if smoke {
		return u
	}
	dir, err := os.UserCacheDir()
	if err != nil {
		return u
	}
	marker, err := os.ReadFile(filepath.Join(root, "installer.txt"))
	if err != nil {
		return u
	}
	u.variant = strings.TrimSpace(string(marker))
	u.dir = filepath.Join(dir, "Argus AI Usage", "Updates")
	_, err = os.Stat(filepath.Join(u.dir, "disabled"))
	u.automatic = os.IsNotExist(err)
	u.timer = time.NewTimer(15 * time.Second)
	if !u.automatic {
		u.timer.Stop()
	}
	return u
}

func (u *desktopUpdates) tick() <-chan time.Time {
	if u.timer == nil {
		return nil
	}
	return u.timer.C
}
func (u *desktopUpdates) stop() {
	if u.timer != nil {
		u.timer.Stop()
	}
	if u.cancel != nil {
		u.cancel()
	}
	u.result = nil
}
func (u *desktopUpdates) toggle() error {
	if u.timer == nil {
		return invalidUpdate
	}
	path := filepath.Join(u.dir, "disabled")
	if u.automatic {
		if err := os.MkdirAll(u.dir, 0700); err != nil {
			return err
		}
		if err := os.WriteFile(path, []byte("1"), 0600); err != nil {
			return err
		}
		u.stop()
		if u.pending != nil {
			os.Remove(u.pending.Path)
			u.pending = nil
		}
	} else {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return err
		}
		u.timer.Reset(time.Second)
	}
	u.automatic = !u.automatic
	u.checked, u.lastError = false, false
	return nil
}
func (u *desktopUpdates) check() {
	if u.timer == nil || u.result != nil {
		return
	}
	u.timer.Stop()
	ctx, cancel := context.WithCancel(context.Background())
	result := make(chan updateResult, 1)
	u.result, u.cancel = result, cancel
	go func() {
		next, err := checkOfficialRelease(ctx, u.dir, u.variant)
		result <- updateResult{next, err}
	}()
}
func (u *desktopUpdates) finish(r updateResult) {
	u.stop()
	u.checked, u.lastError = true, r.err != nil
	if r.err == nil {
		if u.pending != nil && (r.ready == nil || u.pending.Path != r.ready.Path) {
			os.Remove(u.pending.Path)
		}
		u.pending = r.ready
	}
	if u.automatic {
		u.timer.Reset(checkInterval)
	}
}
func (u *desktopUpdates) title() string {
	switch {
	case u.result != nil:
		return tr("正在检查并下载更新…")
	case u.pending != nil:
		return tr("退出时安装 {0}", u.pending.Version)
	case u.lastError:
		return tr("更新检查失败 · 重试")
	case u.checked:
		return tr("已是最新版 · 重新检查")
	default:
		return tr("检查更新…")
	}
}

// Keep a deny-write/delete handle open from final verification until CreateProcess.
// NSIS waits for both the tray and its local service before touching installed files.
func (u *desktopUpdates) installOnQuit() error {
	u.stop()
	v := u.pending
	if v == nil {
		return nil
	}
	return v.launch("/S", "/ARGUSUPDATE")
}
func (v *upgrade) launch(args ...string) error {
	handle, err := windows.CreateFile(wide(v.Path), windows.GENERIC_READ, windows.FILE_SHARE_READ,
		nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return err
	}
	f := os.NewFile(uintptr(handle), v.Path)
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || !v.matches(f, io.Discard) {
		return invalidUpdate
	}
	setup := exec.Command(v.Path, args...)
	setup.Dir = filepath.Dir(v.Path)
	if err := setup.Start(); err != nil {
		return err
	}
	return setup.Process.Release()
}

func (u *desktopUpdates) locationSetup() (*upgrade, error) {
	key, err := base64.StdEncoding.DecodeString(releaseKey)
	if err != nil {
		return nil, err
	}
	return fetchInstaller(context.Background(), releaseClient(), key, releaseVersion, u.variant, u.dir, true)
}

// Explorer can reject the tray. Keep automatic downloads working in that mode.
func (u *desktopUpdates) runWindow(show func() error) error {
	done := make(chan error, 1)
	closed := make(chan struct{})
	go func() {
		defer close(closed)
		for {
			select {
			case <-u.tick():
				u.check()
			case result := <-u.result:
				u.finish(result)
			case err := <-done:
				if err == nil && u.installOnQuit() != nil {
					alert(tr("更新未安装，已保留当前版本。"))
				}
				return
			}
		}
	}()
	err := show()
	done <- err
	<-closed
	return err
}
