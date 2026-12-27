package main

// The service aggregates all three feeds. The tray never queries a feed,
// marks anything read or interprets a post as an account quota change.
type oneResetStatus struct {
	Unread bool `json:"unread"`
}

func (s oneResetStatus) title() string {
	if s.Unread {
		return "● One Reset"
	}
	return "One Reset"
}

const oneResetMessage = "one-reset"

// WebView2 can be created before React registers its message handler. A first
// state request from the packaged page signals that the bridge is listening.
// Both methods run on the window thread, including after renderer recovery.
type oneResetRoute struct {
	ready, pending bool
}

func (r *oneResetRoute) open() bool {
	r.pending = !r.ready
	return r.ready
}

func (r *oneResetRoute) mount() bool {
	open := r.pending
	r.ready, r.pending = true, false
	return open
}
