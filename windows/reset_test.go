package main

import (
	"encoding/json"
	"testing"
)

func TestOneResetTray(t *testing.T) {
	for _, tc := range []struct{ data, want string }{
		{`{}`, "One Reset"},
		{`{"resetFeed":{"unread":true}}`, "One Reset"},
		{`{"oneReset":{"unread":false,"sources":[{"unread":true}]}}`, "One Reset"},
		{`{"oneReset":{"unread":true}}`, "● One Reset"},
	} {
		var s struct{ OneReset oneResetStatus }
		if err := json.Unmarshal([]byte(tc.data), &s); err != nil {
			t.Fatal(err)
		}
		if got := s.OneReset.title(); got != tc.want {
			t.Errorf("%s produced %q, want %q", tc.data, got, tc.want)
		}
	}
}

func TestOneResetNavigation(t *testing.T) {
	var r oneResetRoute
	if r.open() || r.open() || !r.mount() || r.mount() {
		t.Error("coalesce early clicks and deliver exactly once after mount")
	}
	if !r.open() || !r.open() || r.mount() {
		t.Error("handled requests should not reopen the page on refresh")
	}
	r.ready = false
	if r.mount() || !r.open() {
		t.Error("ordinary renderer recovery must not trigger navigation")
	}
	r.ready = false
	if r.open() || !r.mount() || r.mount() {
		t.Error("a click during renderer recovery must survive the reload")
	}
}
