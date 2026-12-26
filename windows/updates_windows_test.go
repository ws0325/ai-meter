package main

import (
	"encoding/json"
	"errors"
	"io"
	"testing"
	"time"
)

// The fallback must shut down when the private service disconnects. No built
// installer, real tray icon or user files are needed to exercise the loop.
func TestNoTrayServiceFailure(t *testing.T) {
	stopped := make(chan struct{})
	d := &desktopWindow{service: &desktopService{stopped: stopped}}
	requested := make(chan struct{}, 1)
	u := desktopUpdates{}
	err := u.runWindow(d, func() error {
		close(stopped)
		select {
		case <-requested:
			return nil
		case <-time.After(2 * time.Second):
			return errors.New("fallback did not close")
		}
	}, func() { requested <- struct{}{} })
	if !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("unexpected fallback result %v", err)
	}
}

func TestDashboardQuitWithoutTray(t *testing.T) {
	d := &desktopWindow{service: &desktopService{stopped: make(chan struct{})}, updates: make(chan wireRequest, 1)}
	requested := make(chan struct{}, 1)
	u := desktopUpdates{pending: &upgrade{Version: "1.5.5"}}
	err := u.runWindow(d, func() error {
		d.updates <- wireRequest{ID: 11, Op: "app-quit"}
		select {
		case <-requested:
			return nil
		case <-time.After(2 * time.Second):
			return errors.New("explicit Quit did not terminate the dashboard")
		}
	}, func() { requested <- struct{}{} })
	if err != nil || u.pending != nil || len(d.replies) != 1 {
		t.Fatalf("unexpected Quit: %v %v %v", err, u.pending, d.replies)
	}
	var reply wireReply
	if err := json.Unmarshal([]byte(d.replies[0]), &reply); err != nil || reply.ID != 11 || string(reply.Result) != "true" {
		t.Fatal("missing quit acknowledgement")
	}
}
