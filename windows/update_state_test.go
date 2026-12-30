package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDashboardUpdateStages(t *testing.T) {
	key, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	exe := bytes.Repeat([]byte("installer"), 20000)
	const version = "1.5.4"
	m := manifest{"ws0325/argus-ai-usage/windows/v1", version, map[string]asset{"arm64": {int64(len(exe)), fmt.Sprintf("%x", sha256.Sum256(exe))}}}
	data, _ := json.Marshal(m)
	signed, _ := json.Marshal(map[string][]byte{"payload": data, "signature": ed25519.Sign(priv, data)})
	calls := 0
	client := releaseClient()
	client.Transport = mockTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		body := signed
		switch r.URL.String() {
		case releaseBase + "latest/download/windows.json":
		case releaseBase + "download/v1.5.4/Argus-AI-Usage-1.5.4-Windows-arm64.exe":
			body = exe
		default:
			t.Fatal("unexpected URL", r.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body))}, nil
	})
	dir := t.TempDir()
	u := &desktopUpdates{automatic: true, dir: dir, timer: time.NewTimer(time.Hour)}
	defer u.stop()
	snapshot := func() updateView {
		var v updateView
		if err := json.Unmarshal(u.view(false), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	ctx := context.Background()
	offer, err := fetchOffer(ctx, client, key, "1.5.3", "arm64", false)
	if err != nil || offer == nil || calls != 1 || offer.Path != "" {
		t.Fatal("automatic check must only read the signed feed", calls, err)
	}
	if files, err := os.ReadDir(dir); err != nil || len(files) != 0 {
		t.Fatal("check staged a file")
	}
	u.finish(updateResult{ready: offer, manifest: signed})
	if v := snapshot(); v.Open || v.CheckedAt == 0 {
		t.Fatal("automatic check forced a dialog or lost its timestamp", v)
	}
	if v := snapshot(); !v.Automatic || v.Next != version || v.Ready || v.Downloading || v.Checking {
		t.Fatal(v)
	}
	target := json.RawMessage(`{"version":"1.5.4"}`)
	wrong := json.RawMessage(`{"version":"1.5.5"}`)
	if !u.accepts(target, false) || u.accepts(target, true) || u.accepts(wrong, false) {
		t.Fatal("invalid download or restart state")
	}
	u.downloading = true
	u.result = make(chan updateResult)
	if u.accepts(target, false) || u.accepts(target, true) || !snapshot().Downloading {
		t.Fatal("overlapping commands")
	}
	u.finish(updateResult{err: invalidUpdate})
	if !snapshot().Failed || !u.accepts(target, false) {
		t.Fatal("download retry unavailable")
	}
	u.downloading = true
	progress := make(chan int, 100)
	ready, err := offer.download(ctx, client, dir, progress)
	if err != nil || ready == nil || ready.Path == "" || offer.Path != "" || calls != 2 {
		t.Fatal("explicit download failed", err)
	}
	close(progress)
	prev := 0
	for p := range progress {
		if p <= prev || p >= 100 {
			t.Fatal("premature or unordered progress", p)
		}
		prev = p
	}
	u.finish(updateResult{ready: ready})
	if prev == 0 || !u.accepts(target, true) || u.accepts(wrong, true) || u.accepts(target, false) {
		t.Fatal("restart must require a verified installer")
	}
	if v := snapshot(); !v.Ready || v.Progress != 100 || v.Failed || v.Downloading || v.Checking {
		t.Fatal(v)
	}
}

func TestDashboardDisableDiscardsLateCompletions(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	u := desktopUpdates{automatic: true, dir: t.TempDir(), timer: time.NewTimer(time.Hour), cancel: cancel, downloading: true, pending: &upgrade{Version: "1.5.4"}, result: make(chan updateResult), progress: make(chan int)}
	defer u.stop()
	if err := u.toggle(); err != nil {
		t.Fatal(err)
	}
	if ctx.Err() == nil || u.result != nil || u.progress != nil || u.automatic || u.pending != nil || u.downloading {
		t.Fatal("disabled download retained state")
	}
}

func TestRetryAfterInstallerDisappears(t *testing.T) {
	u := desktopUpdates{automatic: true, dir: t.TempDir(), timer: time.NewTimer(time.Hour),
		pending: &upgrade{Version: "1.5.4", Path: "verified.exe"}, percent: 100}
	defer u.stop()
	target := json.RawMessage(`{"version":"1.5.4"}`)
	attempts := 0
	launch := func(v *upgrade) error {
		attempts++
		if attempts == 1 {
			return os.ErrNotExist
		}
		return nil
	}
	if err := u.restart(json.RawMessage(`{"version":"1.5.3"}`), launch); err == nil || attempts != 0 || !u.accepts(target, true) {
		t.Fatal("an outdated request invalidated a verified file")
	}
	if err := u.restart(target, launch); err != os.ErrNotExist || attempts != 1 {
		t.Fatal("missing file error swallowed")
	}
	if u.accepts(target, true) || !u.accepts(target, false) || u.percent != 0 || !u.lastError {
		t.Fatal("no retry path after installer disappeared")
	}
	if err := u.restart(target, launch); err == nil || attempts != 1 {
		t.Fatal("stale installer reused")
	}
	u.downloading = true
	u.finish(updateResult{ready: &upgrade{Version: "1.5.4", Path: "downloaded-again.exe"}})
	if err := u.restart(target, launch); err != nil || attempts != 2 || u.pending != nil {
		t.Fatal("verified retry did not finish")
	}
	if err := u.restart(target, launch); err == nil || attempts != 2 {
		t.Fatal("duplicate restart launched installer twice")
	}
}

func TestChangingAutomaticChecksKeepsVerifiedManualDownload(t *testing.T) {
	dir := t.TempDir()
	path := dir + string(os.PathSeparator) + "manual.exe"
	if err := os.WriteFile(path, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	u := desktopUpdates{automatic: true, dir: dir, timer: time.NewTimer(time.Hour),
		pending: &upgrade{Version: "1.5.4", Path: path}, percent: 100}
	defer u.stop()
	for _, want := range []bool{false, true} {
		if err := u.toggle(); err != nil || u.automatic != want {
			t.Fatal(err)
		}
		if _, err := os.Stat(path); err != nil || !u.accepts(json.RawMessage(`{"version":"1.5.4"}`), true) || u.percent != 100 {
			t.Fatal("manual download lost")
		}
	}
}

func TestQuitConsumesOnlyVerifiedInstallerOnce(t *testing.T) {
	for _, path := range []string{"", "verified.exe"} {
		ctx, cancel := context.WithCancel(context.Background())
		u := desktopUpdates{timer: time.NewTimer(time.Hour), cancel: cancel,
			pending: &upgrade{Version: "1.5.4", Path: path}}
		first := u.takeInstaller()
		if (first == nil) != (path == "") || ctx.Err() == nil {
			t.Fatal("incorrect quit handoff")
		}
		if u.takeInstaller() != nil {
			t.Fatal("duplicate launch after WM_CLOSE")
		}
	}
}

func TestManifestCacheLifetime(t *testing.T) {
	if checkInterval != 24*time.Hour {
		t.Fatalf("cache lifetime is %s", checkInterval)
	}
}

func TestSignedCacheDoesNotPostponeStartup(t *testing.T) {
	key, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	m := manifest{"ws0325/argus-ai-usage/windows/v1", "2.0.0", map[string]asset{"x64": {42, fmt.Sprintf("%x", sha256.Sum256(nil))}}}
	data, _ := json.Marshal(m)
	signed, _ := json.Marshal(map[string][]byte{"payload": data, "signature": ed25519.Sign(priv, data)})
	dir := t.TempDir()
	u := desktopUpdates{dir: dir, automatic: true, variant: "x64", timer: time.NewTimer(time.Hour)}
	defer u.stop()
	u.finish(updateResult{manifest: signed})
	stat, err := os.Stat(filepath.Join(dir, "daily.json"))
	if err != nil {
		t.Fatal(err)
	}
	last := stat.ModTime()
	for _, tc := range []struct {
		elapsed         time.Duration
		version         string
		offer, verified bool
	}{
		{3 * time.Hour, "1.0.0", true, true},
		{time.Minute, "2.0.0", false, true},
		{24 * time.Hour, "1.0.0", false, false},
		{-time.Second, "1.0.0", false, false},
	} {
		next := desktopUpdates{dir: dir, variant: "x64"}
		next.restoreCheck(key, tc.version, last.Add(tc.elapsed))
		if next.checked != tc.verified || (next.pending != nil) != tc.offer {
			t.Fatal("wrong cache state", next.checked, next.pending)
		}
		var clock dailySchedule
		if !clock.advance(last.Add(tc.elapsed), true) {
			t.Fatal("cached offer blocked launch check")
		}
		if tc.offer && (next.checkedAt != u.checkedAt || next.pending.Path != "") {
			t.Fatal("repeated or unverified download")
		}
	}
	if err := os.WriteFile(filepath.Join(dir, "daily.json"), []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	reloaded := desktopUpdates{dir: dir, variant: "x64"}
	reloaded.restoreCheck(key, "1.0.0", time.Now().Add(time.Hour))
	if reloaded.checked || reloaded.pending != nil {
		t.Fatal("untrusted cache reused")
	}
}

func TestDailyLocalScheduleAndReopen(t *testing.T) {
	now := time.Date(2026, 12, 29, 8, 58, 0, 0, time.Local)
	var clock dailySchedule
	if !clock.advance(now, true) || clock.next.Sub(now) != 2*time.Minute {
		t.Fatal("launch must check, then wait for 09:00")
	}
	if clock.advance(now.Add(time.Minute), false) {
		t.Fatal("early wake")
	}
	if !clock.advance(now.Add(2*time.Minute), false) {
		t.Fatal("missing daily check")
	}
	if clock.advance(now.Add(3*time.Minute), false) {
		t.Fatal("duplicate after wake")
	}
	if !clock.advance(now.Add(4*time.Minute), true) || clock.next.Hour() != 9 {
		t.Fatal("reopen did not check")
	}
	if !clock.advance(now.Add(72*time.Hour), false) || clock.next.Sub(now.Add(72*time.Hour)) != 2*time.Minute {
		t.Fatal("missed days must coalesce")
	}
}
