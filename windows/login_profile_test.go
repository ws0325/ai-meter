package main

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func testLoginDirectory(t *testing.T, base, provider, id string) string {
	t.Helper()
	dir := filepath.Join(base, "Argus AI Usage", "profiles", provider, id)
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestAdditionalAccountLoginCommands(t *testing.T) {
	base := t.TempDir()
	t.Setenv("LOCALAPPDATA", base)
	const id = "abc012345678"
	for provider, args := range map[string][]string{
		"codex":  {"-c", `cli_auth_credentials_store="file"`, "login"},
		"claude": {"auth", "login", "--claudeai"},
		"gemini": {"--no-server", "login"},
	} {
		dir := testLoginDirectory(t, base, provider, id)
		for _, scenario := range []struct {
			file   string
			prefix []string
		}{{provider + ".exe", nil}, {"node.exe", []string{"test entry.js"}}} {
			if provider == "gemini" && scenario.prefix != nil {
				continue
			}
			file := filepath.Join(base, scenario.file)
			cmd := profileLoginCommand(file, scenario.prefix, provider, id)
			want := append(append([]string{file}, scenario.prefix...), args...)
			if cmd == nil || cmd.Dir != dir || !slices.Equal(cmd.Args, want) {
				t.Errorf("%s: expected isolated login arguments %q", provider, want)
			}
			if provider == "codex" && (cmd == nil || !slices.Contains(cmd.Env, "CODEX_HOME="+dir)) {
				t.Error("file login must stay inside its own CODEX_HOME")
			}
			for _, bad := range []string{"", "default", "../" + id} {
				if profileLoginCommand(file, scenario.prefix, provider, bad) != nil {
					t.Error("system or unvalidated ID reached an isolated login")
				}
			}
		}
	}
}

func TestIsolatedLogin(t *testing.T) {
	base := t.TempDir()
	t.Setenv("LOCALAPPDATA", base)
	t.Setenv("OPENAI_API_KEY", "sentinel")
	t.Setenv("CLAUDE_CONFIG_DIR", "unused")
	const id = "abc012345678"
	for provider, variable := range map[string]string{"codex": "CODEX_HOME", "claude": "CLAUDE_CONFIG_DIR", "gemini": "USERPROFILE"} {
		dir := testLoginDirectory(t, base, provider, id)
		for _, bad := range []string{"", "default", "../" + id, strings.ToUpper(id), "1234567890ff"} {
			if _, _, ok := loginProfile(provider, bad); ok {
				t.Fatal("unvalidated profile")
			}
		}
		cwd, env, ok := loginProfile(provider, id)
		if !ok || cwd != dir || !strings.Contains(strings.Join(env, "\n")+"\n", variable+"="+dir+"\n") || strings.Contains(strings.Join(env, ""), "sentinel") || strings.Contains(strings.Join(env, ""), "unused") {
			t.Fatal("profile environment")
		}
		if runtime.GOOS != "windows" {
			if err := os.Remove(dir); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(base, dir); err != nil {
				t.Fatal(err)
			}
			if _, _, ok := loginProfile(provider, id); ok {
				t.Fatal("symlink accepted")
			}
		}
	}
}
