//go:build windows

package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"fyne.io/systray"
	"golang.org/x/sys/windows"
)

func wide(v string) *uint16 { p, _ := windows.UTF16PtrFromString(v); return p }
func alert(message string) {
	windows.MessageBox(0, wide(message), wide("QuotaWink"), windows.MB_ICONERROR)
}

type summary struct {
	Live                             json.RawMessage
	OneReset                         oneResetStatus
	Currency, QuotaDisplay, Language string
	DeviceCount                      int
	Periods                          []struct {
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

func (s summary) quota(name string) string {
	for _, w := range s.Windows {
		if w.Platform != name || w.Origin != "账号" || w.Reset <= time.Now().UnixMilli() {
			continue
		}
		mode, n := tr("已用"), w.Percent
		if s.QuotaDisplay == "remaining" {
			mode, n = tr("剩余"), 100-n
		}
		label := tr("{0} 分钟", w.Minutes)
		if w.Minutes%60 == 0 {
			label = tr("{0} 小时", w.Minutes/60)
		}
		if w.Minutes == 10080 {
			label = tr("每周")
		}
		return fmt.Sprintf("%s · %s %s %g%% · %s", name, label, mode, n, tr("{0} 重置", time.UnixMilli(w.Reset).Format("01/02 15:04")))
	}
	return name + " " + tr("· 暂无额度")
}

// Only launch the discovered client with its provider's fixed interactive login verb.
func login(line, root string) {
	var tool struct {
		File, Provider string
		SlotID         string `json:"slotId"`
		Args           []string
	}
	if json.Unmarshal([]byte(line), &tool) != nil || !filepath.IsAbs(tool.File) {
		return
	}
	command := "login"
	entry := `@openai\codex\bin\codex.js`
	switch tool.Provider {
	case "claude":
		command = "auth login"
		entry = `@anthropic-ai\claude-code\cli.js`
	case "codex":
	case "gemini":
		if len(tool.Args) != 0 {
			return
		}
	case "gh":
		if tool.SlotID != "" {
			return
		}
		if len(tool.Args) != 0 {
			return
		}
		command = "auth login --web --hostname github.com --git-protocol https --skip-ssh-key"
	default:
		return
	}
	if len(tool.Args) == 1 {
		if !strings.EqualFold(tool.File, filepath.Join(root, "node.exe")) || !validNpmEntry(tool.Args[0], entry) {
			return
		}
		command = syscall.EscapeArg(tool.Args[0]) + " " + command
	} else if len(tool.Args) != 0 || !validLoginExecutable(tool.Provider, tool.File) {
		return
	}
	if tool.SlotID != "" && tool.SlotID != "default" {
		cmd := profileLoginCommand(tool.File, tool.Args, tool.Provider, tool.SlotID)
		if cmd == nil {
			return
		}
		cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NEW_CONSOLE}
		if err := cmd.Start(); err != nil {
			alert(tr("无法启动官方登录，请检查命令行安装。"))
			return
		}
		_ = cmd.Wait()
		return
	}
	if windows.ShellExecute(0, wide("open"), wide(tool.File), wide(command), wide(os.Getenv("USERPROFILE")), 1) != nil {
		alert(tr("无法启动官方登录，请检查命令行安装。"))
	}
}

// Both desktop entry points must reach the service and see the synthetic history.
func smokeService(service *desktopService) bool {
	var state struct {
		Events     []struct{ Total int }
		DeviceSync struct{ Enabled bool }
		OS         string
	}
	var s summary
	return post(service, "sync", nil) == nil && post(service, "state", &state) == nil &&
		post(service, "status", &s) == nil && state.OS == "Windows" && !state.DeviceSync.Enabled &&
		len(state.Events) == 1 && state.Events[0].Total == 12 && len(s.Periods) == 3
}

func (s summary) today() string {
	if len(s.Periods) == 0 {
		return tr("暂时无法读取用量")
	}
	p := s.Periods[0]
	cost := "—"
	if p.Amount != nil {
		cost = fmt.Sprintf("%s %.2f", s.Currency, *p.Amount)
	}
	text := tr("今日") + " " + compact(p.Tokens) + " " + tr("Token · API 等效") + " " + cost
	if s.DeviceCount > 1 {
		text += " " + tr("· {0} 台", s.DeviceCount)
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
	langID, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetUserDefaultUILanguage").Call()
	if err := loadLabels(root, langID); err != nil {
		return err
	}
	cmd := exec.Command(filepath.Join(root, "node.exe"), "--optimize-for-size", filepath.Join(root, "dist", "server.mjs"))
	cmd.Dir = root
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	for _, key := range []string{"USERPROFILE", "SystemRoot", "WINDIR", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "PATH", "PATHEXT", "ProgramFiles", "ProgramW6432", "ProgramFiles(x86)", "USERNAME", "COMSPEC", "OneDrive", "OneDriveConsumer", "OneDriveCommercial", "iCloudDrive"} {
		if value := os.Getenv(key); value != "" {
			cmd.Env = append(cmd.Env, key+"="+value)
		}
	}
	cmd.Env = append(cmd.Env, fmt.Sprintf("AIMETER_PARENT=%d", os.Getpid()), "AIMETER_DESKTOP=1", "ARGUS_DESKTOP_PIPE=1", "AIMETER_LOCALE="+systemLanguage)
	if !smoke {
		// Forward only to the private service. Never serialize configuration
		// paths or proxy settings into the dashboard state or diagnostic logs.
		for _, key := range []string{"HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_GIT_BASH_PATH", "CODEX_CLI_PATH", "NPM_CONFIG_PREFIX", "HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY"} {
			if value := os.Getenv(key); value != "" {
				cmd.Env = append(cmd.Env, key+"="+value)
			}
		}
		if folder := packageRoot("OpenAI.Codex_2p2nqsd0c76g0"); folder != "" {
			cmd.Env = append(cmd.Env, "ARGUS_CODEX_PACKAGE="+folder)
		}
		for _, family := range []string{"Claude_pzs8sxrjxfjjc", "AnthropicPBC.Claude_fnn82j28hfe8t"} {
			if folder := packageRoot(family); folder != "" {
				cmd.Env = append(cmd.Env, "ARGUS_CLAUDE_PACKAGE="+folder)
				break
			}
		}
	}
	if smoke {
		// Self-test always uses synthetic history in a new private profile.
		dir, err := os.MkdirTemp("", "Argus-AI-Usage-Test-")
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
		cmd.Env = append(cmd.Env, "USERPROFILE="+dir, "APPDATA="+dir, "LOCALAPPDATA="+dir, "ARGUS_OFFLINE_PRICES=1", "AI_METER_HOME="+filepath.Join(dir, "db"))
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
		// Close can block behind a full synchronous pipe on Windows. Arm the
		// watchdog before Close so a hung service cannot trap the installer.
		timer := time.AfterFunc(4*time.Second, func() { cmd.Process.Kill() })
		in.Close()
		cmd.Wait()
		timer.Stop()
	}()
	lines := bufio.NewScanner(out)
	lines.Buffer(make([]byte, 65536), 256<<20)
	startup := time.AfterFunc(30*time.Second, func() { cmd.Process.Kill() })
	if !lines.Scan() || lines.Text() != "argus-ready" {
		return errors.New("startup failed")
	}
	startup.Stop()
	changes := make(chan struct{}, 1)
	stopped := make(chan struct{})
	service := &desktopService{input: in, stopped: stopped, wait: make(map[int64]chan wireReply)}
	var dashboard atomic.Pointer[desktopWindow]
	go func() {
		defer close(stopped)
		for lines.Scan() {
			if len(lines.Bytes()) > 0 && lines.Bytes()[0] == '{' {
				service.receive(lines.Bytes())
				continue
			}
			if !smoke && strings.HasPrefix(lines.Text(), "login ") {
				// ShellExecute may wait for a system dialog. Keep draining IPC.
				go login(strings.TrimPrefix(lines.Text(), "login "), root)
			}
			if lines.Text() == "changed" {
				if d := dashboard.Load(); d != nil {
					d.notify(wmData)
				}
				select {
				case changes <- struct{}{}:
				default:
				}
			}
		}
	}()
	testDashboard := smoke && len(os.Args) > 2 && os.Args[2] == "--dashboard"
	if !smoke || testDashboard {
		d, err := newDesktopWindow(root, service, testDashboard)
		if err != nil {
			return err
		}
		dashboard.Store(d)
		defer d.close()
		if testDashboard {
			return d.verify()
		}
	}
	open := func() {
		if d := dashboard.Load(); d != nil {
			d.notify(wmOpen)
		}
	}
	if !smoke {
		systray.SetOnTapped(open)
		// Never close the single-instance event under a live Windows wait.
		var exiting atomic.Bool
		waitDone := make(chan struct{})
		defer func() {
			exiting.Store(true)
			if windows.SetEvent(event) == nil {
				<-waitDone
			}
		}()
		go func() {
			defer close(waitDone)
			for {
				result, e := windows.WaitForSingleObject(event, windows.INFINITE)
				if e != nil || result != windows.WAIT_OBJECT_0 || exiting.Load() {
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
		return controlWindow(icon, service, open, stopped, changes, true)
	}
	releases := newDesktopUpdates(root, smoke)
	var trayClosing atomic.Bool
	systray.Register(nil, func() {
		// Explorer or WM_CLOSE can initiate shutdown before the menu loop.
		// The resulting pipe EOF is deliberate, not a service crash.
		// The UI thread must return to the message pump before pipe shutdown.
		trayClosing.Store(true)
	})
	liveRefresh := make(chan struct{}, 1)
	var live *liveHost
	if !smoke {
		// The corner display is optional. A failed overlay must not take down
		// the main app or make the tray inaccessible.
		if h, e := newLiveHost(root, func(action string) {
			switch action {
			case "open":
				open()
			case "refresh":
				select {
				case liveRefresh <- struct{}{}:
				default:
				}
			}
		}); e == nil {
			live = h
			defer h.close()
		}
	}
	if err := systray.SetIconFromFilePath(icon); err != nil {
		if smoke {
			return controlWindow(icon, service, open, stopped, changes, true)
		}
		d := dashboard.Load()
		d.quitOnClose = true
		if live != nil {
			go service.followLive(changes, liveRefresh, live.update)
		}
		open()
		defer releases.stop()
		return releases.runWindow(d, pumpTray, func() { d.notify(0x10) })
	}
	var failed atomic.Bool
	systray.SetTooltip("QuotaWink")
	show := systray.AddMenuItem(tr("打开 QuotaWink"), "")
	systray.AddSeparator()
	today := systray.AddMenuItem(tr("正在读取用量…"), "")
	today.Disable()
	claude := systray.AddMenuItem("Claude Code", "")
	claude.Disable()
	codex := systray.AddMenuItem("Codex", "")
	codex.Disable()
	resetTitle := oneResetStatus{}.title()
	reset := systray.AddMenuItem(resetTitle, "")
	systray.AddSeparator()
	refresh := systray.AddMenuItem(tr("立即同步"), "")
	systray.AddSeparator()
	check := systray.AddMenuItem(releases.title(), "")
	automatic := systray.AddMenuItemCheckbox(tr("打开时和每天 9:00 自动检查更新"), "", releases.automatic)
	move := systray.AddMenuItem(tr("更改安装位置…"), "")
	if releases.timer == nil {
		move.Disable()
		check.Disable()
		automatic.Disable()
	}
	systray.AddSeparator()
	exit := systray.AddMenuItem(tr("退出 QuotaWink"), "")
	go func() {
		defer releases.stop()
		if smoke {
			failed.Store(!smokeService(service))
			if !failed.Load() {
				fmt.Println("Argus AI Usage smoke: tray")
			}
			systray.Quit()
			return
		}
		open()
		d := dashboard.Load()
		var checks dashboardChecks
		defer checks.stop()
		location := make(chan *upgrade, 1)
		updates := make(chan *summary, 1)
		syncing := make(chan error, 1)
		busy, pending, refreshing := false, false, false
		startRefresh := func() {
			if refreshing {
				return
			}
			refreshing = true
			refresh.Disable()
			refresh.SetTitle(tr("正在同步…"))
			go func() { syncing <- post(service, "sync", nil) }()
		}
		update := func() {
			if busy {
				pending = true
				return
			}
			busy = true
			go func() {
				var s summary
				if post(service, "status", &s) != nil || len(s.Periods) == 0 {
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
			case <-reset.ClickedCh:
				d.notify(wmOneReset)
			case <-move.ClickedCh:
				move.Disable()
				move.SetTitle(tr("正在准备安装向导…"))
				go func() { setup, _ := releases.locationSetup(); location <- setup }()
			case setup := <-location:
				move.SetTitle(tr("更改安装位置…"))
				move.Enable()
				if setup == nil {
					alert(tr("更新未安装，已保留当前版本。"))
					continue
				}
				ok, _ := windows.MessageBox(0, wide(tr("即将退出 QuotaWink 并打开安装向导。请先保存编辑内容，账本将保留在原位置。")), wide("QuotaWink"), windows.MB_OKCANCEL|windows.MB_ICONINFORMATION)
				if ok == 1 {
					if setup.launch("/ARGUSMOVE") != nil {
						alert(tr("更新未安装，已保留当前版本。"))
						continue
					}
					systray.Quit()
					return
				}
			case req := <-d.updates:
				if releases.command(d, req) {
					systray.Quit()
					return
				}
				if req.Op != "update-state" {
					check.SetTitle(releases.title())
					if releases.result != nil {
						check.Disable()
					} else {
						check.Enable()
					}
					if req.Op == "update-toggle" {
						if releases.automatic {
							automatic.Check()
						} else {
							automatic.Uncheck()
						}
					}
				}
			case <-check.ClickedCh:
				if releases.pending == nil {
					releases.check()
					check.SetTitle(releases.title())
					check.Disable()
				}
				releases.publish(d, true)
			case opening := <-d.checks:
				if checks.run(d, releases, opening) {
					check.SetTitle(releases.title())
					check.Disable()
				}
			case <-releases.tick():
				releases.check()
				releases.publish(d, false)
				check.SetTitle(releases.title())
				check.Disable()
			case percent := <-releases.progress:
				releases.percent = percent
				releases.publish(d, false)
			case r := <-releases.result:
				releases.finish(r)
				releases.publish(d, false)
				check.SetTitle(releases.title())
				check.Enable()
			case <-automatic.ClickedCh:
				if releases.toggle() != nil {
					alert(tr("无法保存自动更新设置。"))
					continue
				}
				releases.publish(d, false)
				if releases.automatic {
					automatic.Check()
				} else {
					automatic.Uncheck()
				}
				check.SetTitle(releases.title())
				check.Enable()
			case <-refresh.ClickedCh:
				startRefresh()
			case <-liveRefresh:
				startRefresh()
			case err := <-syncing:
				refreshing = false
				refresh.Enable()
				if err != nil {
					refresh.SetTitle(tr("同步失败，点击重试"))
				} else {
					refresh.SetTitle(tr("立即同步"))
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
				if live != nil {
					if s == nil {
						live.update(nil)
					} else {
						live.update(s.Live)
					}
				}
				if s == nil {
					today.SetTitle(tr("暂时无法读取用量"))
					continue
				}
				if selectLanguage(s.Language) {
					show.SetTitle(tr("打开 QuotaWink"))
					exit.SetTitle(tr("退出 QuotaWink"))
					check.SetTitle(releases.title())
					automatic.SetTitle(tr("打开时和每天 9:00 自动检查更新"))
					move.SetTitle(tr("更改安装位置…"))
					refresh.SetTitle(tr("立即同步"))
				}
				text := s.today()
				today.SetTitle(text)
				systray.SetTooltip("QuotaWink · " + text)
				claude.SetTitle(s.quota("Claude Code"))
				codex.SetTitle(s.quota("Codex"))
				if title := s.OneReset.title(); title != resetTitle {
					resetTitle = title
					reset.SetTitle(title)
				}
			case <-exit.ClickedCh:
				releases.prepareQuit()
				systray.Quit()
				return
			case <-stopped:
				if trayClosing.Load() {
					return
				}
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
	if len(os.Args) == 2 && os.Args[1] == "--live-window" {
		runLiveWindow()
		return
	}
	smoke := len(os.Args) > 1 && os.Args[1] == "--smoke-test"
	if err := run(smoke); err != nil {
		if smoke {
			fmt.Fprintln(os.Stderr, err)
		} else if errors.Is(err, missingRuntime) {
			alert(tr("请安装 Microsoft Edge WebView2 运行时，再打开 QuotaWink。"))
		} else {
			alert(tr("启动失败或本地服务已停止。请退出 QuotaWink 后重新打开，或重新安装应用。"))
		}
		os.Exit(1)
	}
}
