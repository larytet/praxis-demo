package main

import (
	"regexp"
	"strings"
	"sync"
	"unicode"
)

// ---- clinic names and signatures to send as (spec SET-20). One row per entry; exactly one is the default while there are any.
// A message stores which entry it goes out as, with a copy of the name and signature taken when the entry is picked (or, for a message
// nobody picked for, when it is sent), so later edits or removal of the entry never change a message already drafted or sent.
// Templates may use {{clinic}} and {{signature}} next to {{name}}; they are filled when the message is sent. A message with a
// placeholder still open after that is blocked (unfilled_placeholder) and never goes out. The header keeps the practice name (SET-19).
//
// The first entry is put in once (setting sender_seeded) with an empty name: an empty name means "the practice name" (saved in
// Settings, else the server's PRACTICE_NAME), so that name stays the source until someone saves one here. No signature is invented.

var senderSeedMu sync.Mutex

func (a *App) seedSender() {
	senderSeedMu.Lock()
	defer senderSeedMu.Unlock()
	if v, _ := a.setting("sender_seeded"); v == true {
		return
	}
	if !a.exists("SELECT 1 x FROM sender") {
		a.run("INSERT INTO sender(name,signature,is_default,created_at,created_by) VALUES ('','',1,?,'system:seed')", a.clock.ISO())
	}
	a.setSetting("sender_seeded", true)
}

// senderName: the entry's name, or the practice name when the entry has none
func (a *App) senderName(s Row) string {
	if n := strings.TrimSpace(str(s, "name")); n != "" {
		return n
	}
	n, _ := a.practice()
	return n
}

func (a *App) senders() []Row {
	a.seedSender()
	out := a.all("SELECT id, name, signature, is_default, created_at, updated_at FROM sender ORDER BY id")
	for _, s := range out {
		s["effective_name"] = a.senderName(s)
	}
	return out
}

func (a *App) defaultSender() Row {
	a.seedSender()
	return a.one("SELECT * FROM sender WHERE is_default=1")
}

// cleanSignature: several lines, at most 8 and 400 characters; no control characters but the line break; \r removed
func cleanSignature(s string) (string, bool) {
	s = strings.TrimSpace(strings.ReplaceAll(s, "\r", ""))
	for _, r := range s {
		if r != '\n' && unicode.IsControl(r) {
			return "", false
		}
	}
	return s, len([]rune(s)) <= 400 && strings.Count(s, "\n") < 8
}

// snapshot: the values a message keeps (id, name, signature) for an entry id; 0 = the default
func (a *App) senderSnapshot(id int64) (Row, bool) {
	var s Row
	if id == 0 {
		s = a.defaultSender()
	} else {
		s = a.one("SELECT * FROM sender WHERE id=?", id)
	}
	if s == nil {
		return Row{"id": nil, "name": "", "signature": ""}, id == 0
	}
	return Row{"id": num(s, "id"), "name": a.senderName(s), "signature": str(s, "signature")}, true
}

// fillSender puts the clinic name and signature into a text; it reports the placeholders still open (an empty value leaves its
// placeholder open, so the message is held back rather than sent with a gap)
func fillSender(body, name, sig string) (string, []string) {
	if name != "" {
		body = regexp.MustCompile(`\{\{\s*clinic\s*\}\}`).ReplaceAllLiteralString(body, name)
	}
	if sig != "" {
		body = regexp.MustCompile(`\{\{\s*signature\s*\}\}`).ReplaceAllLiteralString(body, sig)
	}
	var open []string
	for _, m := range rePlaceholder.FindAllStringSubmatch(body, -1) {
		open = append(open, m[1])
	}
	return body, open
}

// prepareSend fixes the sender of a message (the default when nobody picked one) and fills its placeholders. It returns the reason to
// hold the message back, or "".
func (a *App) prepareSend(msgID int64) string {
	m := a.one("SELECT * FROM message WHERE id=?", msgID)
	if m == nil {
		return "missing"
	}
	if m["sender_name"] == nil {
		s, _ := a.senderSnapshot(0)
		a.run("UPDATE message SET sender_id=?, sender_name=?, sender_signature=? WHERE id=?", s["id"], s["name"], s["signature"], msgID)
		m = a.one("SELECT * FROM message WHERE id=?", msgID)
	}
	body, open := fillSender(str(m, "body"), str(m, "sender_name"), str(m, "sender_signature"))
	if len(open) > 0 {
		return "unfilled_placeholder"
	}
	if body != str(m, "body") {
		a.run("UPDATE message SET body=? WHERE id=?", body, msgID) // the text as it goes out
	}
	return ""
}

func (a *App) sendersRoutes(add func(string, string, opts, func(*Req) any)) {
	check := func(r *Req) (string, string) {
		n, ok := cleanName(bs(r.Body, "name"))
		if !ok {
			bad(400, "name: one line, at most 80 characters")
		}
		sg, ok := cleanSignature(bs(r.Body, "signature"))
		if !ok {
			bad(400, "signature: at most 8 lines and 400 characters")
		}
		return n, sg
	}
	setDefault := func(id int64) bool {
		tx, err := a.db.Begin()
		if err != nil {
			panic(err)
		}
		defer tx.Rollback()
		if id == 0 && tx.QueryRow("SELECT id FROM sender ORDER BY id LIMIT 1").Scan(&id) != nil {
			return tx.Commit() == nil
		}
		tx.Exec("UPDATE sender SET is_default=0 WHERE is_default=1")
		res, _ := tx.Exec("UPDATE sender SET is_default=1 WHERE id=?", id)
		if n, _ := res.RowsAffected(); n != 1 {
			return false
		}
		return tx.Commit() == nil
	}
	add("GET", "/api/senders", ANY, func(r *Req) any { return a.senders() })
	add("POST", "/api/senders", OWNER, func(r *Req) any {
		a.seedSender()
		n, sg := check(r)
		if n == "" {
			bad(400, "name: required for a new entry")
		}
		id := a.run("INSERT INTO sender(name,signature,is_default,created_at,created_by) VALUES (?,?,0,?,?)", n, sg, a.clock.ISO(), actor(r))
		if bb(r.Body, "default") || !a.exists("SELECT 1 x FROM sender WHERE is_default=1") {
			setDefault(id)
		}
		a.audit(actor(r), "sender_added", Row{"id": id})
		return Row{"id": id}
	})
	add("PUT", "/api/senders/:id", OWNER, func(r *Req) any {
		id := int64(numP(r, "id"))
		n, sg := check(r)
		if a.changes("UPDATE sender SET name=?, signature=?, updated_at=? WHERE id=?", n, sg, a.clock.ISO(), id) == 0 {
			bad(404, "no such entry")
		}
		a.audit(actor(r), "sender_changed", Row{"id": id})
		return Row{"ok": true}
	})
	add("POST", "/api/senders/:id/default", OWNER, func(r *Req) any {
		id := int64(numP(r, "id"))
		if !setDefault(id) {
			bad(404, "no such entry")
		}
		a.audit(actor(r), "sender_default", Row{"id": id})
		return Row{"ok": true}
	})
	add("DELETE", "/api/senders/:id", OWNER, func(r *Req) any { // messages keep their copy; the default removed: the first left takes over
		id := int64(numP(r, "id"))
		s := a.one("SELECT is_default FROM sender WHERE id=?", id)
		if s == nil {
			bad(404, "no such entry")
		}
		a.run("DELETE FROM sender WHERE id=?", id)
		if num(s, "is_default") == 1 {
			setDefault(0)
		}
		a.audit(actor(r), "sender_removed", Row{"id": id})
		return Row{"ok": true}
	})
	// pick the entry a draft goes out as; the copy is taken now
	pick := func(table string) func(*Req) any {
		return func(r *Req) any {
			id := int64(numP(r, "id"))
			sid, _ := r.Body["sender_id"].(float64)
			s, ok := a.senderSnapshot(int64(sid))
			if !ok || sid <= 0 {
				bad(400, "no such entry")
			}
			state := "draft"
			if table == "task" {
				state = "open"
			}
			if a.changes("UPDATE "+table+" SET sender_id=?, sender_name=?, sender_signature=? WHERE id=? AND state=?", s["id"], s["name"], s["signature"], id, state) == 0 {
				bad(409, "only a draft can change who it is sent as")
			}
			return s
		}
	}
	add("PUT", "/api/messages/:id/sender", ANY, pick("message"))
	add("PUT", "/api/tasks/:id/sender", ANY, pick("task"))
}
