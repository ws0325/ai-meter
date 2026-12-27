package main

import (
	"path/filepath"
	"testing"
)

func TestLoginRecognizesFixedNpmAndWinGetPaths(t *testing.T) {
	t.Setenv("LOCALAPPDATA", `D:\App Data`)
	if validLoginExecutable("codex", `D:\App Data\Microsoft\WindowsApps\codex.exe`) {
		t.Fatal("a WindowsApps GUI alias must not be launched as a CLI")
	}
	t.Setenv("NPM_CONFIG_PREFIX", `D:\Node global`)
	entry := `@openai\codex\bin\codex.js`
	script := filepath.Join(`D:\Node global\node_modules`, entry)
	if !validNpmEntry(script, entry) || validNpmEntry(script+".cmd", entry) || validNpmEntry(`D:\Other\node_modules\`+entry, entry) {
		t.Fatal("custom npm prefix must only launch the expected npm script")
	}
	for _, arch := range []string{"x86_64", "aarch64"} {
		name := "codex-" + arch + "-pc-windows-msvc.exe"
		exe := filepath.Join(`C:\Program Files\WinGet\Packages\OpenAI.Codex_Microsoft.Winget.Source_x`, name)
		if !validLoginExecutable("codex", exe) || validLoginExecutable("claude", exe) || validLoginExecutable("codex", filepath.Join(`D:\Other`, name)) {
			t.Fatal("unexpected WinGet login detection")
		}
	}
}

func TestLoginBlocksGUIAndAliasPaths(t *testing.T) {
	t.Setenv("LOCALAPPDATA", `D:\App Data`)
	for _, path := range []string{
		`D:\App Data\Microsoft\WindowsApps\OpenAI.Codex_abc\codex.exe`,
		`C:\Program Files\WindowsApps\OpenAI.Codex_abc\app\Codex.exe`,
		`\\remote\tools\codex.exe`,
		`codex.exe`,
	} {
		if validLoginExecutable("codex", path) {
			t.Fatal("expected CLI-only local executable")
		}
	}
	if !validLoginExecutable("codex", `C:\Program Files\WindowsApps\OpenAI.Codex_abc\app\resources\codex.exe`) {
		t.Fatal("packaged CLI should be accepted")
	}
}
