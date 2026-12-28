package main

import "strings"

/* MSG-8: a person discards a draft that waits for approval. The row stays, marked 'discarded' with who and when; it leaves the list
   and the count and is never sent: approval wants 'draft', the worker sends only 'scheduled', and the autopilot does not draft a first
   message again for someone whose first draft was discarded.

   INB-17: a person undoes an accept. The application goes back to 'new' (its corrections stay), and what the accept made goes: the
   candidate, the copy of the text as a reply, alerts, name tokens, the role link and open duplicate pairs; the drafted thank-you is
   discarded. Only while nothing else happened with the candidate. Which tables hold something of the candidate is read from the schema,
   so a table added later with a candidate_id column blocks the undo until it is named here. */

// claimDraft marks a draft as being sent; false when it is no draft or already claimed
func (a *App) claimDraft(id int64) bool {
	a.msgMu.Lock()
	defer a.msgMu.Unlock()
	if a.msgBusy[id] || !a.exists("SELECT 1 x FROM message WHERE id=? AND state='draft'", id) {
		return false
	}
	if a.msgBusy == nil {
		a.msgBusy = map[int64]bool{}
	}
	a.msgBusy[id] = true
	return true
}

// claim: one click at a time for a task or an offer (MSG-9); false when it is being sent already. release afterwards.
func (a *App) claim(key string) bool {
	a.msgMu.Lock()
	defer a.msgMu.Unlock()
	if a.busy == nil {
		a.busy = map[string]bool{}
	}
	if a.busy[key] {
		return false
	}
	a.busy[key] = true
	return true
}

func (a *App) release(key string) {
	a.msgMu.Lock()
	delete(a.busy, key)
	a.msgMu.Unlock()
}

func (a *App) releaseDraft(id int64) {
	a.msgMu.Lock()
	delete(a.msgBusy, id)
	a.msgMu.Unlock()
}

// candRefs: every (table, column) in the schema that points at a candidate
func (a *App) candRefs() [][2]string {
	var out [][2]string
	for _, r := range a.all(`SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p
		WHERE m.type='table' AND m.name<>'candidate' AND p.name IN ('candidate_id','a_id','b_id','keep_id','dropped_id') ORDER BY m.name, p.name`) {
		out = append(out, [2]string{str(r, "t"), str(r, "c")})
	}
	return out
}

// what the accept itself made and the undo removes (per table: which rows are allowed)
var undoAllowed = map[string]string{
	"alert":              "1",                                                                 // alerts about the person go with them
	"name_token":         "1",                                                                 // search keys
	"candidate_position": "(SELECT COUNT(*) FROM candidate_position WHERE candidate_id=?)<=1", // the one role link
	"reply":              "(SELECT COUNT(*) FROM reply WHERE candidate_id=?)<=1",              // the copy of the application text
	"eligibility":        "done=0",                                                            // the checklist rows a view creates, nothing ticked
	"message":            "state IN ('discarded','cancelled') OR (kind='ack' AND state='draft')",
	"dup_pair":           "state='open'", // pairs found automatically, not decided
}

// undoBlockers: why an accept cannot be undone, as short codes (empty: it can)
func (a *App) undoBlockers(in Row) []string {
	cid := num(in, "candidate_id")
	c := a.one("SELECT state FROM candidate WHERE id=?", cid)
	if c == nil {
		return []string{"candidate_gone"}
	}
	var out []string
	add := func(s string) {
		for _, x := range out {
			if x == s {
				return
			}
		}
		out = append(out, s)
	}
	if st := str(c, "state"); st != "applied" {
		add("state")
	}
	for _, tc := range a.candRefs() {
		t, col := tc[0], tc[1]
		if t == "inbound" {
			if a.exists("SELECT 1 x FROM inbound WHERE candidate_id=? AND id<>?", cid, num(in, "id")) {
				add("inbound")
			}
			continue
		}
		if t == "message" { // say what kind of message stands in the way
			for _, m := range a.all("SELECT DISTINCT state FROM message WHERE candidate_id=? AND NOT ("+undoAllowed["message"]+")", cid) {
				switch str(m, "state") {
				case "sent":
					add("message_sent")
				case "scheduled":
					add("message_scheduled")
				case "blocked":
					add("message_approved")
				default:
					add("message")
				}
			}
			continue
		}
		cond, known := undoAllowed[t]
		if !known {
			cond = "0"
		}
		args := []any{cid}
		if strings.Contains(cond, "?") {
			args = append(args, cid)
		}
		if a.exists("SELECT 1 x FROM "+t+" WHERE "+col+"=? AND NOT ("+cond+")", args...) {
			add(t)
		}
	}
	// manual work recorded in the audit since the accept: edits, contact searches, information given, …
	acc := a.one("SELECT MAX(id) AS id FROM audit_log WHERE action='inbound_accepted' AND CASE WHEN json_valid(detail) THEN json_extract(detail,'$.id') END=?", num(in, "id"))
	for _, r := range a.all(`SELECT DISTINCT action FROM audit_log WHERE id>? AND action NOT IN ('message_discarded','inbound_accepted','inbound_accept_undone')
		AND CASE WHEN json_valid(detail) THEN (json_extract(detail,'$.candidate')=? OR json_extract(detail,'$.candidate_id')=? OR (action LIKE 'candidate%' AND json_extract(detail,'$.id')=?)) END`,
		num(acc, "id"), cid, cid, cid) {
		if str(r, "action") == "candidate_updated" {
			add("edit")
		} else {
			add("action:" + str(r, "action"))
		}
	}
	return out
}

func (a *App) routesUndo() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	add("POST", "/api/messages/:id/discard", ANY, func(r *Req) any {
		id := toInt(r.P["id"])
		a.msgMu.Lock()
		defer a.msgMu.Unlock()
		m := a.one("SELECT * FROM message WHERE id=?", id)
		if m == nil {
			bad(404, "message")
		}
		if a.msgBusy[id] {
			bad(409, "message is being sent")
		}
		if a.changes("UPDATE message SET state='discarded', discarded_by=?, discarded_at=? WHERE id=? AND state='draft'", uid(r), a.clock.ISO(), id) == 0 {
			bad(409, "message is "+str(m, "state"))
		}
		a.audit(actor(r), "message_discarded", Row{"message": id, "candidate": num(m, "candidate_id"), "kind": str(m, "kind")})
		return Row{"ok": true, "id": id, "state": "discarded"}
	})

	add("POST", "/api/applications/:id/undo-accept", ANY, func(r *Req) any {
		a.msgMu.Lock() // no approval of the thank-you can start meanwhile
		defer a.msgMu.Unlock()
		in := a.inboundOr404(r.P["id"])
		if str(in, "state") != "accepted" {
			bad(409, "only an accepted application can be undone")
		}
		cid := num(in, "candidate_id")
		for _, m := range a.all("SELECT id FROM message WHERE candidate_id=?", cid) {
			if a.msgBusy[num(m, "id")] {
				bad(409, "undo not possible: message_sending")
			}
		}
		if bl := a.undoBlockers(in); len(bl) > 0 {
			bad(409, "undo not possible: "+strings.Join(bl, ", "))
		}
		refs := a.candRefs()
		now := a.clock.ISO()
		var drafts []int64
		for _, m := range a.all("SELECT id FROM message WHERE candidate_id=? AND state='draft'", cid) {
			drafts = append(drafts, num(m, "id"))
		}
		// one transaction (the pool has one connection, so nothing else runs between the steps); the last check counts what is left
		tx, err := a.db.Begin()
		must(err)
		defer tx.Rollback()
		ex := func(q string, args ...any) {
			_, err := tx.Exec(q, args...)
			must(err)
		}
		ex("UPDATE message SET state='discarded', discarded_by=?, discarded_at=? WHERE candidate_id=? AND state='draft'", uid(r), now, cid)
		// the messages stay as a record, detached (ids can be given again) and without the text: the application keeps the text
		ex("UPDATE message SET candidate_id=0, body='' WHERE candidate_id=?", cid)
		for _, t := range []string{"reply", "alert", "name_token", "candidate_position", "eligibility"} {
			ex("DELETE FROM "+t+" WHERE candidate_id=?", cid)
		}
		ex("DELETE FROM dup_pair WHERE state='open' AND (a_id=? OR b_id=?)", cid, cid)
		ex("UPDATE inbound SET state='new', candidate_id=NULL, decided_by=NULL, decided_at=NULL WHERE id=? AND state='accepted'", num(in, "id"))
		ex("DELETE FROM candidate WHERE id=?", cid)
		for _, tc := range refs { // anything still pointing at the candidate (a table nobody named above): stop, change nothing
			var n int
			must(tx.QueryRow("SELECT COUNT(*) FROM "+tc[0]+" WHERE "+tc[1]+"=?", cid).Scan(&n))
			if n > 0 {
				tx.Rollback()
				bad(409, "undo not possible: "+tc[0])
			}
		}
		must(tx.Commit())
		a.audit(actor(r), "inbound_accept_undone", Row{"id": num(in, "id"), "candidate": cid, "drafts_discarded": drafts})
		return a.inboundView(a.inboundOr404(num(in, "id")))
	})
	return rs
}
