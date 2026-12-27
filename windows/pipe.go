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
	input    io.Writer
	stopped  <-chan struct{}
	writer   sync.Once
	outbound chan pipeWrite
	mu       sync.Mutex
	seq      int64
	wait     map[int64]chan wireReply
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

type pipeWrite struct {
	line   []byte
	failed chan error
}

// Anonymous pipes have synchronous writes on Windows. Only this writer may
// block on a full pipe. The tray and dashboard keep independent deadlines.
func (s *desktopService) writeLoop() {
	for {
		select {
		case <-s.stopped:
			return
		case request := <-s.outbound:
			if _, err := s.input.Write(request.line); err != nil {
				request.failed <- err
			}
		}
	}
}

var requestTimeout = errors.New("desktop request timed out")

func (s *desktopService) call(req wireRequest) (wireReply, error) {
	return s.callWithin(req, 110*time.Second)
}

func (s *desktopService) callWithin(req wireRequest, limit time.Duration) (wireReply, error) {
	select {
	case <-s.stopped:
		return wireReply{}, io.EOF
	default:
	}
	s.writer.Do(func() {
		s.outbound = make(chan pipeWrite)
		go s.writeLoop()
	})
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
	timer := time.NewTimer(limit)
	defer timer.Stop()
	write := pipeWrite{line: append(line, '\n'), failed: make(chan error, 1)}
	select {
	case s.outbound <- write:
	case <-s.stopped:
		return wireReply{}, io.EOF
	case <-timer.C:
		return wireReply{}, requestTimeout
	}
	select {
	case err := <-write.failed:
		return wireReply{}, err
	case reply := <-ch:
		reply.ID = clientID
		return reply, nil
	case <-s.stopped:
		return wireReply{}, io.EOF
	case <-timer.C:
		return wireReply{}, requestTimeout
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
