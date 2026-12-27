package main

import "testing"

func TestTrustedDashboardLinks(t *testing.T) {
	for _, author := range []string{"thsottiaux", "_mohansolo", "ClaudeDevs", "lydiahallie", "AnthropicAI", "claudeai", "bcherny"} {
		if !trustedDashboardLink("https://x.com/" + author + "/status/123") {
			t.Errorf("missing One Reset author %s", author)
		}
	}
	for _, raw := range []string{
		"https://antigravity.google/docs/cli/commands/usage/", "https://github.com/new",
		"https://codex-reset.com/", "https://clauderesets.com/", "https://agyresets.com/",
		"https://support.claude.com/en/articles/12345678",
	} {
		if !trustedDashboardLink(raw) {
			t.Errorf("expected to permit %s", raw)
		}
	}
	for _, raw := range []string{
		"https://antigravity.google/docs/cli/commands/usage/?redirect=evil",
		"https://geminicli.com/docs/get-started/authentication/",
		"https://antigravity.google/docs/cli/commands/usage/#other", "https://antigravity.google/download/",
		"https://antigravity.google@evil.test/docs/cli/commands/usage/",
		"http://codex-reset.com/", "https://codex-reset.com/api/timeline", "https://codex-reset.com/?redirect=test",
		"https://clauderesets.com/api/timeline", "https://agyresets.com/#spoof", "https://agyresets.com:443/",
		"https://clauderesets.com@evil.test/", "https://agyresets.com.example.org/",
		"https://support.claude.com/en/articles/1234-title", "https://support.claude.com/en/articles/1234?to=elsewhere",
		"https://support.claude.com/fr/articles/123", "https://support.claude.com/en/articles/1%32",
		"https://x.com/ClaudeDevs2/status/12", "https://x.com/bcherny/status/abc",
		"https://x.com/another/status/1", "https://x.com/thsottiaux/status/12?redirect=test",
		"https://x.com/thsottiaux/status/12#fragment", "https://x.com/thsottiaux/status/12/../2",
		"https://x.com@evil.test/thsottiaux/status/12", "https://evil.test@x.com/thsottiaux/status/12",
		"https://x.com/thsottiaux/status/1%32", "https://x.com/thsottiaux/status/123456789012345678901",
	} {
		if trustedDashboardLink(raw) {
			t.Errorf("expected to deny %s", raw)
		}
	}
}
