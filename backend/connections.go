package main

import (
	"context"
	"net"
	"strings"
	"sync"
	"time"
)

// What is really connected (spec UI-8, for "Inner works" in the side panel): booleans and states only, never a host name, a key or
// an address. A mail host that is a local or test placeholder counts as not set up: approved emails cannot be delivered then.
func mailHostReal(h string) bool {
	h = strings.ToLower(strings.TrimSpace(h))
	if h == "" || h == "localhost" || strings.HasPrefix(h, "127.") || h == "::1" {
		return false
	}
	for _, s := range []string{".invalid", ".test", ".example", ".localhost", "example.com", "example.org"} {
		if strings.HasSuffix(h, s) {
			return false
		}
	}
	return true
}

// mailState: "not_set_up" (empty or a placeholder), "unreachable" (the name does not resolve), or "set_up". The lookup is cached.
var mailLook = struct {
	sync.Mutex
	at  map[string]time.Time
	val map[string]bool
}{at: map[string]time.Time{}, val: map[string]bool{}}

func mailState(h string) string {
	if !mailHostReal(h) {
		return "not_set_up"
	}
	mailLook.Lock()
	defer mailLook.Unlock()
	if t, ok := mailLook.at[h]; !ok || time.Since(t) > 10*time.Minute {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_, err := net.DefaultResolver.LookupHost(ctx, h)
		cancel()
		mailLook.at[h], mailLook.val[h] = time.Now(), err == nil
	}
	if !mailLook.val[h] {
		return "unreachable"
	}
	return "set_up"
}

func (a *App) routesConnections() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	add("GET", "/api/connections", ANY, func(r *Req) any {
		return Row{
			"email_send":   mailState(env("SMTP_HOST", "")),
			"email_inbox":  mailState(env("IMAP_HOST", "")),
			"whatsapp_api": a.cred("WHATSAPP_TOKEN", "") != "",
			"ai_available": a.llmAvailable(),
			"ai_on":        a.settingInt("use_llm", 0) == 1,
			"ai":           a.aiBrief(),
			"recruitingki": a.cred("RECRUITINGKI_TOKEN", "") != "",
			"mailbox":      a.mailStatus(), // INB-29: whether reading works, as states and times only
		}
	})
	return rs
}
