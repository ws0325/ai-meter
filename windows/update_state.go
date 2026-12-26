package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"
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
	downloading        bool
	percent            int
	progress           <-chan int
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
	u.result, u.progress, u.cancel = nil, nil, nil
	u.downloading = false
}

// A dashboard Quit can be followed by WM_CLOSE when no tray is present.
// Transfer ownership at most once and never install a metadata-only offer.
func (u *desktopUpdates) takeInstaller() *upgrade {
	u.stop()
	v := u.pending
	u.pending = nil
	if v == nil || v.Path == "" {
		return nil
	}
	return v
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
		// Turning off automatic checks must not delete an installer that
		// the user explicitly downloaded and verified.
		if u.pending == nil || u.pending.Path == "" {
			u.pending = nil
			u.percent = 0
		}
	} else {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return err
		}
		if u.pending == nil {
			u.timer.Reset(time.Second)
		}
	}
	u.automatic = !u.automatic
	u.checked, u.lastError = false, false
	return nil
}
func (u *desktopUpdates) check() {
	if u.timer == nil || u.result != nil || (u.pending != nil && u.pending.Path != "") {
		return
	}
	u.start(false)
}

func (u *desktopUpdates) accepts(payload json.RawMessage, install bool) bool {
	var target struct{ Version string }
	return u.timer != nil && u.pending != nil && u.result == nil && (u.pending.Path != "") == install &&
		json.Unmarshal(payload, &target) == nil && u.pending.Version == target.Version
}

// Never keep the "ready" state after a failed launch. Windows cleanup or
// antivirus can remove or quarantine the EXE after download. Let the user
// retry the same signed offer without closing the app or repeating the check.
func (u *desktopUpdates) restart(payload json.RawMessage, launch func(*upgrade) error) error {
	if !u.accepts(payload, true) {
		return invalidUpdate
	}
	if err := launch(u.pending); err != nil {
		u.pending.Path = ""
		u.percent = 0
		u.lastError = true
		if u.automatic {
			u.timer.Reset(checkInterval)
		}
		return err
	}
	u.stop()
	u.pending = nil
	return nil
}

func (u *desktopUpdates) start(download bool) {
	u.timer.Stop()
	ctx, cancel := context.WithCancel(context.Background())
	result := make(chan updateResult, 1)
	u.result, u.cancel = result, cancel
	u.lastError, u.downloading, u.percent = false, download, 0
	dir, variant := u.dir, u.variant
	if download {
		offer := *u.pending
		progress := make(chan int, 1)
		u.progress = progress
		go func() {
			next, err := offer.download(ctx, releaseClient(), dir, progress)
			result <- updateResult{next, err}
		}()
		return
	}
	go func() {
		key, err := base64.StdEncoding.DecodeString(releaseKey)
		if err != nil {
			result <- updateResult{nil, err}
			return
		}
		next, err := fetchOffer(ctx, releaseClient(), key, releaseVersion, variant, false)
		result <- updateResult{next, err}
	}()
}

// Promote only the result channel owned by the current event loop. Opening
// the prompt twice for one offer would override a user's Later decision.
func (u *desktopUpdates) finish(r updateResult) bool {
	download := u.downloading
	u.stop()
	u.checked, u.lastError = true, r.err != nil
	open := download
	if r.err == nil {
		open = open || (r.ready != nil && (u.pending == nil || r.ready.Version != u.pending.Version))
		u.pending = r.ready
		if u.pending != nil && u.pending.Path != "" {
			u.percent = 100
		}
	}
	if u.automatic && (u.pending == nil || u.pending.Path == "") {
		u.timer.Reset(checkInterval)
	}
	return open
}
func (u *desktopUpdates) title() string {
	switch {
	case u.downloading:
		return tr("正在下载更新…")
	case u.result != nil:
		return tr("正在检查更新…")
	case u.pending != nil && u.pending.Path == "":
		return tr("发现新版本 {0}", u.pending.Version)
	case u.pending != nil:
		return tr("安装更新 {0}…", u.pending.Version)
	case u.lastError:
		return tr("更新检查失败 · 重试")
	case u.checked:
		return tr("已是最新版 · 重新检查")
	default:
		return tr("检查更新…")
	}
}

type updateView struct {
	Ready       bool   `json:"ready"`
	Downloading bool   `json:"downloading"`
	Progress    int    `json:"progress"`
	Automatic   bool   `json:"automatic"`
	Version     string `json:"version"`
	Next        string `json:"next,omitempty"`
	Available   bool   `json:"available"`
	Checking    bool   `json:"checking"`
	Checked     bool   `json:"checked"`
	Failed      bool   `json:"failed"`
	Open        bool   `json:"open"`
}

func (u *desktopUpdates) view(open bool) json.RawMessage {
	state := updateView{Version: releaseVersion, Available: u.timer != nil, Checking: u.result != nil && !u.downloading, Downloading: u.downloading, Progress: u.percent, Automatic: u.automatic, Checked: u.checked, Failed: u.lastError, Open: open}
	if u.pending != nil {
		state.Next = u.pending.Version
		state.Ready = u.pending.Path != ""
	}
	data, _ := json.Marshal(state)
	return data
}
