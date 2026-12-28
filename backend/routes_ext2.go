package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

var eligibilityItems = map[string][]string{
	"doctor": {"approbation", "register", "work_permit", "references"},
	"mfa":    {"qualification", "work_permit", "references"},
}

func (a *App) eligibility(c Row) []Row {
	id := num(c, "id")
	items := eligibilityItems[str(c, "prof")]
	for _, it := range items {
		a.run("INSERT OR IGNORE INTO eligibility(candidate_id,item) VALUES (?,?)", id, it)
	}
	return a.all("SELECT item, done, done_at FROM eligibility WHERE candidate_id=? ORDER BY rowid", id)
}

// Second extension set: secrets, scorecards, eligibility checklist, offers (OFR, ELG, SCR). Offers are never automatic: only the owner sends one.
func (a *App) routesExt2() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	ok := func() any { return Row{"ok": true} }

	// ---- encrypted keys, never returned
	add("PUT", "/api/secrets/:name", OWNER, func(r *Req) any {
		a.putSecret(r.P["name"], bs(r.Body, "value"))
		a.audit(actor(r), "secret_set", Row{"name": r.P["name"]}) // the value is never logged
		return ok()
	})
	add("GET", "/api/secrets", OWNER, func(r *Req) any {
		return a.all("SELECT name, last4, updated_at FROM secret ORDER BY name")
	})
	add("DELETE", "/api/secrets/:name", OWNER, func(r *Req) any {
		if a.changes("DELETE FROM secret WHERE name=?", r.P["name"]) == 0 {
			bad(404, "secret")
		}
		a.audit(actor(r), "secret_deleted", Row{"name": r.P["name"]})
		return ok()
	})

	// ---- scorecards after an interview
	add("POST", "/api/candidates/:id/scorecards", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		sc, _ := r.Body["scores"].(map[string]any)
		if len(sc) == 0 {
			bad(400, "scores")
		}
		sum := 0.0
		for k, v := range sc {
			f, isNum := v.(float64)
			if !isNum || f < 1 || f > 5 {
				bad(400, "score "+k+" must be 1..5")
			}
			sum += f
		}
		avg := sum / float64(len(sc))
		raw, _ := json.Marshal(sc)
		id := a.run("INSERT INTO scorecard(candidate_id,user_id,scores,avg,notes,created_at) VALUES (?,?,?,?,?,?)", num(c, "id"), uid(r), string(raw), avg, bs(r.Body, "notes"), a.clock.ISO())
		if st := str(c, "state"); st == "screen" || st == "interview" {
			next := "interview"
			if avg >= 4 {
				next = "shortlist"
			}
			a.run("UPDATE candidate SET state=? WHERE id=?", next, num(c, "id"))
		}
		a.audit(actor(r), "scorecard_added", Row{"id": id, "candidate": num(c, "id")})
		return Row{"id": id, "avg": avg}
	})
	add("GET", "/api/candidates/:id/scorecards", ANY, func(r *Req) any {
		return a.all("SELECT * FROM scorecard WHERE candidate_id=? ORDER BY id", r.P["id"])
	})

	// ---- eligibility checklist
	add("GET", "/api/candidates/:id/eligibility", ANY, func(r *Req) any { return a.eligibility(a.candOr404(r.P["id"])) })
	add("POST", "/api/candidates/:id/eligibility", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		a.eligibility(c)
		done := 0
		if bb(r.Body, "done") {
			done = 1
		}
		if a.changes("UPDATE eligibility SET done=?, done_at=? WHERE candidate_id=? AND item=?", done, a.clock.ISO(), num(c, "id"), bs(r.Body, "item")) == 0 {
			bad(404, "unknown item")
		}
		a.audit(actor(r), "eligibility_set", Row{"candidate": num(c, "id"), "item": bs(r.Body, "item"), "done": done})
		return ok()
	})

	// ---- offers: draft, send (owner, needs the full checklist), answer, withdraw, expiry
	add("POST", "/api/candidates/:id/offers", OWNER, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", num(c, "id")) {
			bad(409, "do_not_contact")
		}
		if a.exists("SELECT 1 x FROM offer WHERE candidate_id=? AND state IN ('draft','sent')", num(c, "id")) {
			bad(409, "an offer is already open")
		}
		days := int(bi(r.Body, "valid_days"))
		if days <= 0 {
			days = 7
		}
		id := a.run("INSERT INTO offer(candidate_id,position_id,salary,start_date,valid_days,created_at) VALUES (?,?,?,?,?,?)", num(c, "id"), r.Body["position_id"], bs(r.Body, "salary"), bs(r.Body, "start_date"), days, a.clock.ISO())
		a.audit(actor(r), "offer_drafted", Row{"id": id, "candidate": num(c, "id")})
		return Row{"id": id}
	})
	add("GET", "/api/offers", ANY, func(r *Req) any {
		return a.all("SELECT o.*, c.name AS cand_name FROM offer o LEFT JOIN candidate c ON c.id=o.candidate_id ORDER BY o.id DESC")
	})
	add("POST", "/api/offers/:id/send", OWNER, func(r *Req) any {
		o := a.one("SELECT * FROM offer WHERE id=?", r.P["id"])
		if o == nil {
			bad(404, "offer")
		}
		key := fmt.Sprintf("offer:%d", num(o, "id"))
		if !a.claim(key) { // MSG-9: a double click sends once
			bad(409, "offer is being sent")
		}
		defer a.release(key)
		if o = a.one("SELECT * FROM offer WHERE id=?", num(o, "id")); str(o, "state") != "draft" {
			bad(409, "offer is not a draft")
		}
		c := a.candOr404(num(o, "candidate_id"))
		var missing []string
		for _, e := range a.eligibility(c) {
			if num(e, "done") == 0 {
				missing = append(missing, str(e, "item"))
			}
		}
		if len(missing) > 0 {
			panic(&HTTPError{Status: 409, Msg: "eligibility_incomplete", Issues: missing})
		}
		body := fmt.Sprintf("Guten Tag %s, wir freuen uns, Ihnen ein Angebot zu machen. Gehalt: %s. Startdatum: %s. Das Angebot gilt %d Tage.", str(c, "name"), str(o, "salary"), str(o, "start_date"), num(o, "valid_days"))
		if str(c, "lang") == "en" {
			body = fmt.Sprintf("Hello %s, we are happy to make you an offer. Salary: %s. Start date: %s. The offer is valid for %d days.", str(c, "name"), str(o, "salary"), str(o, "start_date"), num(o, "valid_days"))
		}
		mid := a.run("INSERT INTO message(candidate_id,position_id,kind,channel,body,state,created_at) VALUES (?,?,?,?,?,'draft',?)", num(c, "id"), o["position_id"], "offer", channelOf(c), body, a.clock.ISO())
		d := a.deliver(r.Ctx, mid, false) // the owner's click is the approval; the guards still apply
		if !d.Sent {                      // MSG-9: the offer stays a draft and can be sent again; this attempt stays only as a record
			a.run("UPDATE message SET state='blocked' WHERE id=? AND state='draft'", mid)
			return Row{"sent": false, "reason": d.Reason}
		}
		now := a.clock.Now()
		a.run("UPDATE offer SET state='sent', sent_at=?, expires_at=? WHERE id=?", iso(now), iso(now.Add(time.Duration(num(o, "valid_days"))*24*time.Hour)), num(o, "id"))
		a.run("UPDATE candidate SET state='offer', due_at=NULL WHERE id=?", num(c, "id"))
		a.recordDecision("offer", c, "accepted", uid(r))
		return Row{"sent": true, "channel": d.Channel}
	})
	add("POST", "/api/offers/:id/respond", ANY, func(r *Req) any {
		st := bs(r.Body, "state")
		if st != "accepted" && st != "declined" {
			bad(400, "state must be accepted or declined")
		}
		o := a.one("SELECT * FROM offer WHERE id=?", r.P["id"])
		if o == nil {
			bad(404, "offer")
		}
		if a.changes("UPDATE offer SET state=? WHERE id=? AND state='sent'", st, num(o, "id")) == 0 {
			bad(409, "offer is not open")
		}
		a.run("UPDATE candidate SET state=?, state_at=? WHERE id=?", st, a.clock.ISO(), num(o, "candidate_id"))
		if st == "accepted" {
			a.alert("offer_accepted", "Offer accepted: "+str(a.candOr404(num(o, "candidate_id")), "name"), num(o, "candidate_id"))
		}
		a.audit(actor(r), "offer_"+st, Row{"id": num(o, "id")})
		return ok()
	})
	add("POST", "/api/offers/:id/withdraw", OWNER, func(r *Req) any {
		if a.changes("UPDATE offer SET state='withdrawn' WHERE id=? AND state IN ('draft','sent')", r.P["id"]) == 0 {
			bad(409, "offer is not open")
		}
		a.audit(actor(r), "offer_withdrawn", Row{"id": r.P["id"]})
		return ok()
	})
	return rs
}

// offer expiry: warn one day before, expire at the end (OFR)
func (a *App) offerTimers() {
	now := a.clock.Now()
	for _, o := range a.all("SELECT o.*, c.name AS cand_name FROM offer o LEFT JOIN candidate c ON c.id=o.candidate_id WHERE o.state='sent'") {
		exp := parseTimeLoose(str(o, "expires_at"))
		if exp.IsZero() {
			continue
		}
		cid := num(o, "candidate_id")
		if !now.Before(exp) {
			a.run("UPDATE offer SET state='expired' WHERE id=?", num(o, "id"))
			a.alert("offer_expired", "Offer expired without an answer: "+strings.TrimSpace(str(o, "cand_name")), cid)
		} else if num(o, "warned") == 0 && now.After(exp.Add(-24*time.Hour)) {
			a.run("UPDATE offer SET warned=1 WHERE id=?", num(o, "id"))
			a.alert("offer_expiring", "Offer expires within a day: "+str(o, "cand_name"), cid)
		}
	}
}
