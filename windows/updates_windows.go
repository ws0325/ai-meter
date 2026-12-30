package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"golang.org/x/sys/windows"
)

// Keep a deny-write/delete handle open from final verification until CreateProcess.
// NSIS waits for both the tray and its local service before touching installed files.
func (u *desktopUpdates) prepareQuit() {
	if err := u.installOnQuit(); err != nil {
		alert(tr("更新未安装，已保留当前版本。"))
	}
}

func (u *desktopUpdates) installOnQuit() error {
	v := u.takeInstaller()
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

// The tray event loop is the only owner of the download, version and path.
// The embedded dashboard can request a verified update, never name a binary.
func (u *desktopUpdates) publish(d *desktopWindow, open bool) {
	if open {
		d.notify(wmOpen)
	}
	d.enqueue("update:" + string(u.view(open)))
}

// Both tray and standalone windows use the same local clock. Only the owner
// loop touches update state. Disabling app updates does not disable FX.
type dashboardChecks struct {
	dailySchedule
	timer *time.Timer
}

func (c *dashboardChecks) stop() {
	if c.timer != nil {
		c.timer.Stop()
	}
}

func (c *dashboardChecks) run(d *desktopWindow, u *desktopUpdates, opening bool) bool {
	now := time.Now()
	due := !c.next.IsZero() && !now.Before(c.next)
	run := c.advance(now, opening)
	c.stop()
	c.timer = time.AfterFunc(time.Until(c.next), func() { d.scheduleCheck(false) })
	if !run {
		return false
	}
	op := "auto-fx"
	if due {
		op = "daily-fx"
	}
	go post(d.service, op, nil)
	if !u.automatic || u.result != nil || (u.pending != nil && u.pending.Path != "") {
		return false
	}
	u.check()
	u.publish(d, false)
	return true
}

func (u *desktopUpdates) command(d *desktopWindow, req wireRequest) bool {
	switch req.Op {
	case "app-quit":
		// WM_CLOSE alone only hides a tray-backed dashboard. Route explicit
		// Quit through the same owner and shutdown path as the tray command.
		u.prepareQuit()
		d.respond(wireReply{ID: req.ID, Result: json.RawMessage("true")})
		return true
	case "update-check":
		if u.pending == nil {
			u.check()
		}
	case "update-toggle":
		var setting struct{ Automatic *bool }
		if json.Unmarshal(req.Payload, &setting) != nil || setting.Automatic == nil || (*setting.Automatic != u.automatic && u.toggle() != nil) {
			d.respond(wireReply{ID: req.ID, Error: "无法保存自动更新设置。"})
			return false
		}
	case "update-download":
		if !u.accepts(req.Payload, false) {
			d.respond(wireReply{ID: req.ID, Error: "下载失败，请重试"})
			return false
		}
		u.start(true)
	case "update-install":
		if err := u.restart(req.Payload, func(v *upgrade) error {
			return v.launch("/S", "/ARGUSUPDATE", "/ARGUSRESTART")
		}); err != nil {
			u.publish(d, false)
			d.respond(wireReply{ID: req.ID, Error: "更新未安装，已保留当前版本。"})
			return false
		}
		d.respond(wireReply{ID: req.ID, Result: u.view(false)})
		return true
	}
	d.respond(wireReply{ID: req.ID, Result: u.view(false)})
	return false
}

// The same update flow also runs when Explorer rejects the tray icon.
func (u *desktopUpdates) runWindow(d *desktopWindow, show func() error, closeWindow func()) error {
	done := make(chan error, 1)
	closed := make(chan struct{})
	var serviceFailed bool
	go func() {
		defer close(closed)
		var checks dashboardChecks
		defer checks.stop()
		stopped := d.service.stopped
		for {
			select {
			case <-stopped:
				// Without a tray there is no other service watchdog. A closed
				// pipe would otherwise leave a permanently disconnected window.
				serviceFailed = true
				closeWindow()
				return
			case req := <-d.updates:
				if u.command(d, req) {
					closeWindow()
				}
			case opening := <-d.checks:
				checks.run(d, u, opening)
			case <-u.tick():
				u.check()
				u.publish(d, false)
			case percent := <-u.progress:
				u.percent = percent
				u.publish(d, false)
			case result := <-u.result:
				u.finish(result)
				u.publish(d, false)
			case err := <-done:
				if err == nil {
					u.prepareQuit()
				}
				return
			}
		}
	}()
	err := show()
	done <- err
	<-closed
	if serviceFailed {
		return io.ErrUnexpectedEOF
	}
	return err
}
