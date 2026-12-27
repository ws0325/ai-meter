package main

import "encoding/json"

// Explorer can reject the tray icon. In that case no tray loop reads status,
// so subscribe directly to the service's coalesced change and expiry events.
// The service stops on window close. Never wait on this worker to quit.
func (s *desktopService) followLive(changes, refresh <-chan struct{}, update func(json.RawMessage)) {
	for {
		var result struct{ Live json.RawMessage }
		if post(s, "status", &result) != nil {
			result.Live = nil
		}
		update(result.Live)
		select {
		case <-s.stopped:
			return
		case <-changes:
		case <-refresh:
			_ = post(s, "sync", nil)
		}
	}
}
