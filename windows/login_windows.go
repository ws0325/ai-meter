package main

import (
	"os"
	"path/filepath"
	"strings"
)

// Mirror the service's fixed npm launch locations. Never evaluate a .cmd
// shim or allow the dashboard to choose an arbitrary JavaScript entry point.
func validNpmEntry(script, entry string) bool {
	prefixes := []string{os.Getenv("NPM_CONFIG_PREFIX"), filepath.Join(os.Getenv("APPDATA"), "npm")}
	for _, key := range []string{"ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"} {
		prefixes = append(prefixes, filepath.Join(os.Getenv(key), "nodejs"))
	}
	for _, root := range prefixes {
		if filepath.IsAbs(root) && !strings.HasPrefix(root, `\\`) &&
			strings.EqualFold(script, filepath.Join(root, "node_modules", entry)) {
			return true
		}
	}
	return false
}

func validLoginExecutable(provider, file string) bool {
	if !filepath.IsAbs(file) || strings.HasPrefix(filepath.Clean(file), `\\`) {
		return false
	}
	clean := strings.ToLower(filepath.Clean(file))
	aliases := strings.ToLower(filepath.Join(os.Getenv("LOCALAPPDATA"), "Microsoft", "WindowsApps"))
	if provider != "gh" && strings.HasPrefix(clean, aliases+`\`) {
		return false
	}
	// A packaged app and its helper can have the same filename. Only a
	// resources directory is a known CLI location inside an MSIX package.
	if strings.Contains(clean, `\windowsapps\`) && provider != "gh" &&
		!strings.Contains(clean, `\resources\`) {
		return false
	}
	name := strings.ToLower(filepath.Base(file))
	if provider == "gemini" {
		return name == "agy.exe"
	}
	if name == provider+".exe" {
		return true
	}
	if provider != "codex" || (name != "codex-x86_64-pc-windows-msvc.exe" && name != "codex-aarch64-pc-windows-msvc.exe") {
		return false
	}
	dir := filepath.Dir(file)
	return strings.HasPrefix(strings.ToLower(filepath.Base(dir)), "openai.codex_") &&
		strings.EqualFold(filepath.Base(filepath.Dir(dir)), "Packages") &&
		strings.EqualFold(filepath.Base(filepath.Dir(filepath.Dir(dir))), "WinGet")
}
