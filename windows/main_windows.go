//go:build windows

package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"fyne.io/systray"
	"golang.org/x/sys/windows"
)

func wide(v string) *uint16 { p, _ := windows.UTF16PtrFromString(v); return p }
func alert(message string) {
	windows.MessageBox(0, wide(message), wide("AI Meter"), windows.MB_ICONERROR)
}

var local = regexp.MustCompile(`^http://127\.0\.0\.1:[0-9]{1,5}/#[a-f0-9]{64}$`)
var client = &http.Client{Transport: &http.Transport{}, Timeout: 45 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}

func post(url, action string, dst any) error {
	origin, key, _ := strings.Cut(url, "/#")
	req, err := http.NewRequest("POST", origin+"/api/"+action, strings.NewReader("{}"))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return errors.New("server rejected request")
	}
	if dst == nil {
		_, err = io.Copy(io.Discard, resp.Body)
		return err
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(dst)
}

type summary struct {
	Currency, QuotaDisplay string
	DeviceCount            int
	Periods                []struct {
		Tokens int64
		Amount *float64
		Rows   int
	}
	Windows []struct {
		Platform, Origin string
		Percent          float64
		Minutes          int
		Reset            int64
	}
}

func compact(n int64) string {
	for _, d := range []struct {
		n    int64
		unit string
	}{{1e12, "万亿"}, {1e8, "亿"}, {1e4, "万"}} {
		if n >= d.n {
			return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.2f", float64(n)/float64(d.n)), "0"), ".") + d.unit
		}
	}
	return fmt.Sprint(n)
}
func (s summary) quota(name string) string {
	for _, w := range s.Windows {
		if w.Platform != name || w.Origin != "账号" {
			continue
		}
		mode, n := "已用", w.Percent
		if s.QuotaDisplay == "remaining" {
			mode, n = "剩余", 100-n
		}
		label := fmt.Sprintf("%d 分钟", w.Minutes)
		if w.Minutes%60 == 0 {
			label = fmt.Sprintf("%d 小时", w.Minutes/60)
		}
		if w.Minutes == 10080 {
			label = "每周"
		}
		return fmt.Sprintf("%s · %s%s %g%% · %s 重置", name, label, mode, n, time.UnixMilli(w.Reset).Format("01/02 15:04"))
	}
	return name + " · 暂无已核实额度"
}

// Only launch the discovered client with its provider's fixed interactive login verb.
func login(line, root string) {
	var tool struct {
		File, Provider string
		Args           []string
	}
	if json.Unmarshal([]byte(line), &tool) != nil || !filepath.IsAbs(tool.File) {
		return
	}
	command := "login"
	entry := `@openai\codex\bin\codex.js`
	switch tool.Provider {
	case "claude":
		command = "auth login --claudeai"
		entry = `@anthropic-ai\claude-code\cli.js`
	case "codex":
	case "gh":
		if len(tool.Args) != 0 {
			return
		}
		command = "auth login --web --hostname github.com --git-protocol https --skip-ssh-key"
	default:
		return
	}
	if len(tool.Args) == 1 {
		expected := filepath.Join(os.Getenv("APPDATA"), "npm", "node_modules", entry)
		if !strings.EqualFold(tool.File, filepath.Join(root, "node.exe")) || !strings.EqualFold(tool.Args[0], expected) {
			return
		}
		command = syscall.EscapeArg(expected) + " " + command
	} else if len(tool.Args) != 0 || !strings.EqualFold(filepath.Base(tool.File), tool.Provider+".exe") {
		return
	}
	if windows.ShellExecute(0, wide("open"), wide(tool.File), wide(command), wide(os.Getenv("USERPROFILE")), 1) != nil {
		alert("无法启动官方登录，请检查命令行安装。")
	}
}

// Both desktop entry points must reach the service and see the synthetic history.
func smokeService(url string) bool {
	var state struct {
		Events     []struct{ Total int }
		DeviceSync struct{ Enabled bool }
		OS         string
	}
	var s summary
	return post(url, "sync", nil) == nil && post(url, "state", &state) == nil &&
		post(url, "status", &s) == nil && state.OS == "Windows" && !state.DeviceSync.Enabled &&
		len(state.Events) == 1 && state.Events[0].Total == 12 && len(s.Periods) == 3
}

func (s summary) today() string {
	if len(s.Periods) == 0 {
		return "暂时无法读取用量"
	}
	p := s.Periods[0]
	cost := "—"
	if p.Amount != nil {
		cost = fmt.Sprintf("%s %.2f", s.Currency, *p.Amount)
	}
	text := "今日 " + compact(p.Tokens) + " Token · API 等效 " + cost
	if s.DeviceCount > 1 {
		text += fmt.Sprintf(" · %d 台", s.DeviceCount)
	}
	return text
}

func run(smoke bool) error {
	event, err := windows.CreateEvent(nil, 0, 0, wide(`Local\AI-Meter-Open-v1`))
	if event != 0 {
		defer windows.CloseHandle(event)
	}
	if errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		return windows.SetEvent(event)
	}
	if err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	root := filepath.Dir(exe)
	cmd := exec.Command(filepath.Join(root, "node.exe"), "--optimize-for-size", filepath.Join(root, "dist", "server.mjs"))
	cmd.Dir = root
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	for _, key := range []string{"USERPROFILE", "SystemRoot", "WINDIR", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "PATH", "PATHEXT", "ProgramFiles", "USERNAME", "COMSPEC", "OneDrive", "OneDriveConsumer"} {
		if value := os.Getenv(key); value != "" {
			cmd.Env = append(cmd.Env, key+"="+value)
		}
	}
	cmd.Env = append(cmd.Env, fmt.Sprintf("AIMETER_PARENT=%d", os.Getpid()), "AIMETER_DESKTOP=1")
	if smoke {
		// Self-test always uses synthetic history in a new private profile.
		dir, err := os.MkdirTemp("", "AI-Meter-Test-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(dir)
		path := filepath.Join(dir, ".claude", "projects", "example")
		if err = os.MkdirAll(path, 0700); err != nil {
			return err
		}
		line := `{"type":"assistant","timestamp":"2021-01-01T00:00:00Z","requestId":"test","message":{"id":"sample","model":"claude","usage":{"input_tokens":7,"output_tokens":5}}}`
		if err = os.WriteFile(filepath.Join(path, "old.jsonl"), []byte(line), 0600); err != nil {
			return err
		}
		cmd.Env = append(cmd.Env, "USERPROFILE="+dir, "APPDATA="+dir, "LOCALAPPDATA="+dir, "AI_METER_HOME="+filepath.Join(dir, "db"))
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	defer func() {
		in.Close()
		timer := time.AfterFunc(4*time.Second, func() { cmd.Process.Kill() })
		cmd.Wait()
		timer.Stop()
	}()
	lines := bufio.NewScanner(out)
	startup := time.AfterFunc(30*time.Second, func() { cmd.Process.Kill() })
	if !lines.Scan() || !local.MatchString(lines.Text()) {
		return errors.New("startup failed")
	}
	startup.Stop()
	url := lines.Text()
	changes := make(chan struct{}, 1)
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		for lines.Scan() {
			if !smoke && strings.HasPrefix(lines.Text(), "login ") {
				login(strings.TrimPrefix(lines.Text(), "login "), root)
			}
			if lines.Text() == "changed" {
				select {
				case changes <- struct{}{}:
				default:
				}
			}
		}
	}()
	open := func() {
		if windows.ShellExecute(0, wide("open"), wide(url), nil, nil, 1) != nil {
			alert("请先设置默认浏览器。")
		}
	}
	if !smoke {
		systray.SetOnTapped(open)
		go func() {
			for {
				result, e := windows.WaitForSingleObject(event, windows.INFINITE)
				if e != nil || result != windows.WAIT_OBJECT_0 {
					return
				}
				open()
			}
		}()
	}
	// Register synchronously on the locked UI thread. Run would enter GetMessage
	// even when Explorer rejects the icon, leaving the service unreachable.
	icon := filepath.Join(root, "app.ico")
	if smoke && len(os.Args) > 2 && os.Args[2] == "--window" {
		return controlWindow(icon, url, open, stopped, true)
	}
	systray.Register(nil, func() { in.Close() })
	if err := systray.SetIconFromFilePath(icon); err != nil {
		return controlWindow(icon, url, open, stopped, smoke)
	}
	var failed atomic.Bool
	systray.SetTooltip("AI Meter")
	show := systray.AddMenuItem("打开 AI Meter", "")
	systray.AddSeparator()
	today := systray.AddMenuItem("正在读取用量…", "")
	today.Disable()
	claude := systray.AddMenuItem("Claude Code", "")
	claude.Disable()
	codex := systray.AddMenuItem("Codex", "")
	codex.Disable()
	systray.AddSeparator()
	refresh := systray.AddMenuItem("立即同步", "")
	exit := systray.AddMenuItem("退出 AI Meter", "")
	go func() {
		if smoke {
			failed.Store(!smokeService(url))
			if !failed.Load() {
				fmt.Println("AI Meter smoke: tray")
			}
			systray.Quit()
			return
		}
		open()
		updates := make(chan *summary, 1)
		syncing := make(chan error, 1)
		busy, pending := false, false
		update := func() {
			if busy {
				pending = true
				return
			}
			busy = true
			go func() {
				var s summary
				if post(url, "status", &s) != nil || len(s.Periods) == 0 {
					updates <- nil
					return
				}
				updates <- &s
			}()
		}
		update()
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-show.ClickedCh:
				open()
			case <-refresh.ClickedCh:
				refresh.Disable()
				refresh.SetTitle("正在同步…")
				go func() { syncing <- post(url, "sync", nil) }()
			case err := <-syncing:
				refresh.Enable()
				if err != nil {
					refresh.SetTitle("同步失败，点击重试")
				} else {
					refresh.SetTitle("立即同步")
				}
				update()
			case <-ticker.C:
				update()
			case <-changes:
				update()
			case s := <-updates:
				busy = false
				if pending {
					pending = false
					update()
				}
				if s == nil {
					today.SetTitle("暂时无法读取用量")
					continue
				}
				text := s.today()
				today.SetTitle(text)
				systray.SetTooltip("AI Meter · " + text)
				claude.SetTitle(s.quota("Claude Code"))
				codex.SetTitle(s.quota("Codex"))
			case <-exit.ClickedCh:
				systray.Quit()
				return
			case <-stopped:
				failed.Store(true)
				systray.Quit()
				return
			}
		}
	}()
	if err := pumpTray(); err != nil {
		return err
	}
	if failed.Load() {
		return errors.New("tray or server unavailable")
	}
	return nil
}
func main() {
	smoke := len(os.Args) > 1 && os.Args[1] == "--smoke-test"
	if err := run(smoke); err != nil {
		if !smoke {
			alert("启动失败或本地服务已停止。请退出 AI Meter 后重新打开，或重新安装应用。")
		}
		os.Exit(1)
	}
}
