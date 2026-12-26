// Copied into the pinned 1.5.1 tree only on a disposable Windows runner.
// This exercises the original updater, including its real on-quit handoff.
package main

import (
	"context"
	"os"
	"testing"
)

func TestProductionUpgrade(t *testing.T) {
	if os.Getenv("GITHUB_ACTIONS") != "true" || os.Getenv("RUNNER_ENVIRONMENT") != "github-hosted" {
		t.Skip("hosted Windows runner only")
	}
	root := os.Getenv("ARGUS_TEST_INSTALL")
	expected := os.Getenv("ARGUS_TEST_VERSION")
	if root == "" || expected == "" {
		t.Fatal("test environment missing")
	}
	releaseVersion = "1.5.1"
	updater := newDesktopUpdates(root, false)
	defer updater.stop()
	if updater.variant != "Universal" || !updater.automatic {
		t.Fatal("previous install was not identified")
	}
	next, err := checkOfficialRelease(context.Background(), updater.dir, updater.variant)
	if err != nil || next == nil || next.Version != expected {
		t.Fatalf("expected %s from the live release feed, got %+v (%v)", expected, next, err)
	}
	updater.finish(updateResult{ready: next})
	t.Log("previous client verified and staged", next.Version, next.Variant, next.Size)
	if err := updater.installOnQuit(); err != nil {
		t.Fatal(err)
	}
}
