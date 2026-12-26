package main

import (
	"encoding/json"
	"errors"
	"io"
	"sync"
	"time"
)

type wireRequest struct {
	ID      int64           `json:"id"`
	Op      string          `json:"op"`
	Payload json.RawMessage `json:"payload"`
}
type wireReply struct {
	ID     int64           `json:"id"`
	Result json.RawMessage `json:"result,omitempty"`
	Error  string          `json:"error,omitempty"`
}

// The tray and the embedded window share one private, multiplexed stdio
// channel. Give each request its own host ID even after a window reload.
type desktopService struct {
	input   io.Writer
	stopped <-chan struct{}
	writes  sync.Mutex
	mu      sync.Mutex
	seq     int64
	wait    map[int64]chan wireReply
}

func (s *desktopService) receive(line []byte) {
	var response wireReply
	if json.Unmarshal(line, &response) != nil {
		return
	}
	s.mu.Lock()
	target := s.wait[response.ID]
	delete(s.wait, response.ID)
	s.mu.Unlock()
	if target != nil {
		target <- response
	}
}

func (s *desktopService) call(req wireRequest) (wireReply, error) {
	clientID := req.ID
	s.mu.Lock()
	s.seq++
	req.ID = s.seq
	ch := make(chan wireReply, 1)
	s.wait[req.ID] = ch
	s.mu.Unlock()
	defer func() { s.mu.Lock(); delete(s.wait, req.ID); s.mu.Unlock() }()
	line, err := json.Marshal(req)
	if err != nil {
		return wireReply{}, err
	}
	s.writes.Lock()
	_, err = s.input.Write(append(line, '\n'))
	s.writes.Unlock()
	if err != nil {
		return wireReply{}, err
	}
	timer := time.NewTimer(110 * time.Second)
	defer timer.Stop()
	select {
	case reply := <-ch:
		reply.ID = clientID
		return reply, nil
	case <-s.stopped:
		return wireReply{}, io.EOF
	case <-timer.C:
		return wireReply{}, errors.New("desktop request timed out")
	}
}
func post(service *desktopService, op string, dst any) error {
	reply, err := service.call(wireRequest{Op: op, Payload: json.RawMessage("{}")})
	if err != nil {
		return err
	}
	if reply.Error != "" {
		return errors.New(reply.Error)
	}
	if dst == nil {
		return nil
	}
	return json.Unmarshal(reply.Result, dst)
}
