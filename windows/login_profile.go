package main

import (
	"encoding/hex"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// For additional accounts only. The system login retains its original
// command and credential store. Both the native and npm CLIs receive the
// same fixed arguments after the validated executable or script path.
func profileLoginCommand(file string, prefix []string, provider, id string) *exec.Cmd {
	dir, env, ok := loginProfile(provider, id)
	if !ok {
		return nil
	}
	var verb []string
	switch provider {
	case "codex":
		verb = []string{"-c", `cli_auth_credentials_store="file"`, "login"}
	case "claude":
		verb = []string{"auth", "login", "--claudeai"}
	case "gemini":
		verb = []string{"--no-server", "login"}
	default:
		return nil
	}
	cmd := exec.Command(file, append(prefix, verb...)...)
	cmd.Dir = dir
	cmd.Env = env
	return cmd
}

// Only accept a service-generated ID. Recheck the physical path here because
// removal of an account can race delivery of the login request.
func loginProfile(provider, id string) (string, []string, bool) {
	if len(id) != 12 || strings.ToLower(id) != id {
		return "", nil, false
	}
	if _, err := hex.DecodeString(id); err != nil {
		return "", nil, false
	}
	if provider != "codex" && provider != "claude" && provider != "gemini" {
		return "", nil, false
	}
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base = filepath.Join(os.Getenv("USERPROFILE"), "AppData", "Local")
	}
	if !filepath.IsAbs(base) || strings.HasPrefix(base, "\\\\") {
		return "", nil, false
	}
	physical, err := filepath.EvalSymlinks(base)
	if err != nil {
		return "", nil, false
	}
	name := "Argus AI Usage"
	if _, err := os.Stat(filepath.Join(base, name, "usage.sqlite")); os.IsNotExist(err) {
		if _, err := os.Stat(filepath.Join(base, "AI Meter", "usage.sqlite")); err == nil {
			name = "AI Meter"
		}
	}
	dir := base
	for _, part := range []string{name, "profiles", provider, id} {
		dir = filepath.Join(dir, part)
		physical = filepath.Join(physical, part)
		st, err := os.Lstat(dir)
		if err != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
			return "", nil, false
		}
		if path, err := filepath.EvalSymlinks(dir); err != nil || !strings.EqualFold(path, physical) {
			return "", nil, false
		}
	}
	keys := []string{"SystemRoot", "WINDIR", "TEMP", "TMP", "PATH", "PATHEXT", "ProgramFiles", "ProgramW6432", "ProgramFiles(x86)", "USERNAME", "COMSPEC", "CLAUDE_CODE_GIT_BASH_PATH"}
	var env []string
	if provider == "gemini" {
		env = append(env, "HOME="+dir, "USERPROFILE="+dir, "APPDATA="+filepath.Join(dir, "AppData", "Roaming"), "LOCALAPPDATA="+filepath.Join(dir, "AppData", "Local"))
	} else {
		keys = append(keys, "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA")
		variable := "CODEX_HOME"
		if provider == "claude" {
			variable = "CLAUDE_CONFIG_DIR"
		}
		env = append(env, variable+"="+dir)
	}
	for _, key := range keys {
		if value := os.Getenv(key); value != "" {
			env = append(env, key+"="+value)
		}
	}
	return dir, env, true
}
