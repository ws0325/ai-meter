package main

import (
	"encoding/json"
	"io"
	"testing"
)

func TestWindowAndTraySharePipe(t *testing.T) {
	reader, writer := io.Pipe()
	defer reader.Close()
	defer writer.Close()
	stopped := make(chan struct{})
	service := desktopService{input: writer, stopped: stopped, wait: make(map[int64]chan wireReply)}
	input := json.NewDecoder(reader)
	results := make(chan string, 2)
	// Same window-side ID, replies from the child process in reverse order.
	var requests [2]wireRequest
	for i, op := range []string{"status", "sync"} {
		go func() {
			result, err := service.call(wireRequest{ID: 1, Op: op})
			if err != nil || result.ID != 1 || string(result.Result) != "\""+op+"\"" {
				results <- "misrouted"
				return
			}
			results <- "ok"
		}()
		if err := input.Decode(&requests[i]); err != nil {
			t.Fatal(err)
		}
	}
	if requests[0].ID == requests[1].ID {
		t.Fatal("duplicate wire ID")
	}
	for i := 1; i >= 0; i-- {
		value, _ := json.Marshal(requests[i].Op)
		b, _ := json.Marshal(wireReply{ID: requests[i].ID, Result: value})
		service.receive(b)
	}
	for range 2 {
		if msg := <-results; msg != "ok" {
			t.Fatal(msg)
		}
	}
	close(stopped)
	service.input = io.Discard
	if _, err := service.call(wireRequest{ID: 1, Op: "status"}); err != io.EOF {
		t.Fatal("expected closed service")
	}
	if len(service.wait) != 0 {
		t.Fatal("pending requests leaked")
	}
}
