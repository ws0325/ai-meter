package main

import "time"

// Keep the same wall-clock time over DST. A late timer and a wake message
// may arrive together, but only the first should consume the missed day.
type dailySchedule struct{ next time.Time }

func (c *dailySchedule) advance(now time.Time, opening bool) bool {
	due := !c.next.IsZero() && !now.Before(c.next)
	c.next = time.Date(now.Year(), now.Month(), now.Day(), 9, 0, 0, 0, now.Location())
	if !c.next.After(now) {
		c.next = c.next.AddDate(0, 0, 1)
	}
	return opening || due
}
