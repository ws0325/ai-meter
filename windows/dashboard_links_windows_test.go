package main

import "testing"

func TestTrustedDashboardLinks(t *testing.T) {
	for _, raw := range []string{"https://codex-reset.com/", "https://x.com/thsottiaux/status/123", "https://github.com/new"} {
		if !trustedDashboardLink(raw) {
			t.Errorf("expected to permit %s", raw)
		}
	}
	for _, raw := range []string{
		"http://codex-reset.com/", "https://codex-reset.com/api/timeline", "https://codex-reset.com/?redirect=test",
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
