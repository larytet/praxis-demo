package main

import (
	"sync"
	"time"
)

// One Clock for the whole app. Production: system time. Tests (TEST_MODE=1): settable.
type Clock struct {
	mu    sync.Mutex
	fixed *time.Time
}

const isoFmt = "2006-01-02T15:04:05.000Z"

func (c *Clock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.fixed != nil {
		return *c.fixed
	}
	return time.Now().UTC()
}
func (c *Clock) Set(t *time.Time) { c.mu.Lock(); c.fixed = t; c.mu.Unlock() }
func (c *Clock) ISO() string      { return c.Now().UTC().Format(isoFmt) }
func iso(t time.Time) string      { return t.UTC().Format(isoFmt) }
