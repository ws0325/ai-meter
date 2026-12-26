package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPlainFolderHasNoUploadConfirmation(t *testing.T) {
	folder := t.TempDir()
	for _, name := range []string{"11111111-111.0.aim.gz", "11111111-111.1.aim.gz", "11111111-111.x.aim.gz", "22222222-222.0.aim.gz"} {
		if err := os.WriteFile(filepath.Join(folder, name), []byte("fake"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	s := inspectDrive(folder, "11111111-111")
	if s.Uploaded != 0 || s.Pending != 0 || (s.Issue == "" && s.Total != 2) {
		t.Fatalf("An ordinary folder is not confirmed cloud delivery: %+v", s)
	}
}
