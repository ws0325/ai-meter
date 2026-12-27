package main

import (
	"encoding/json"
	"io"
	"testing"
	"time"
)

func TestLiveWithoutTray(t *testing.T) {
	reader, writer := io.Pipe()
	defer reader.Close()
	defer writer.Close()
	stop := make(chan struct{})
	service := &desktopService{input: writer, stopped: stop, wait: make(map[int64]chan wireReply)}
	changes, refresh := make(chan struct{}, 1), make(chan struct{}, 1)
	frames := make(chan string, 4)
	done := make(chan struct{})
	go func() {
		defer close(done)
		service.followLive(changes, refresh, func(data json.RawMessage) { frames <- string(data) })
	}()
	requests := make(chan wireRequest)
	go func() {
		dec := json.NewDecoder(reader)
		for {
			var req wireRequest
			if dec.Decode(&req) != nil {
				return
			}
			select {
			case requests <- req:
			case <-stop:
				return
			}
		}
	}()
	reply := func(op, data string) {
		t.Helper()
		select {
		case req := <-requests:
			if req.Op != op {
				t.Fatalf("expected %s, got %s", op, req.Op)
			}
			encoded, err := json.Marshal(wireReply{ID: req.ID, Result: json.RawMessage(data)})
			if err != nil {
				t.Fatal(err)
			}
			service.receive(encoded)
		case <-time.After(2 * time.Second):
			t.Fatal("missing request", op)
		}
	}
	expect := func(want string) {
		t.Helper()
		select {
		case frame := <-frames:
			if frame != want {
				t.Fatalf("bad frame %q, expected %q", frame, want)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("missing update")
		}
	}
	reply("status", "{}")
	expect("")
	changes <- struct{}{}
	reply("status", `{"live":{"tools":[1]},"language":"en"}`)
	expect(`{"tools":[1]}`)
	refresh <- struct{}{}
	reply("sync", "true")
	reply("status", `{"live":{"tools":[2]}}`)
	expect(`{"tools":[2]}`)
	changes <- struct{}{}
	reply("status", "{}")
	expect("")
	close(stop)
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("stalled on shutdown")
	}
}
