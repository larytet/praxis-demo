package main

import (
	"strconv"
	"time"
)

// Data rules: a person's data can be exported (Art. 15) and erased (Art. 17); rejected candidates are deleted after the retention period;
// decision memory can be deleted and has its own retention limit (NFR-12, NFR-13, spec 4.3 and 5.11).

// eraseCandidate removes everything about a person. The audit row keeps only the id. A do-not-contact person stays blocked by a hash.
func (a *App) eraseCandidate(c Row, by string) {
	id := num(c, "id")
	// INB-30/31: the list of attachments and any CV text read go with the person's replies and applications
	a.run("DELETE FROM mail_file WHERE reply_id IN (SELECT id FROM reply WHERE candidate_id=?) OR inbound_id IN (SELECT id FROM inbound WHERE candidate_id=?)", id, id)
	for _, t := range []string{"message", "task", "reply", "alert", "scorecard", "eligibility", "offer", "candidate_position", "appointment", "aftercare", "onboarding", "talent_pool"} {
		a.run("DELETE FROM "+t+" WHERE candidate_id=?", id)
	}
	if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", id) {
		a.suppress(str(c, "email"), str(c, "mobile"), "deleted_while_dnc")
	}
	a.run("DELETE FROM dnc WHERE candidate_id=?", id)
	a.run("DELETE FROM name_token WHERE candidate_id=?", id)
	a.run("DELETE FROM dup_pair WHERE a_id=? OR b_id=?", id, id)
	a.run("DELETE FROM merge_log WHERE keep_id=? OR dropped_id=?", id, id) // the dropped record holds personal data too
	a.run("DELETE FROM inbound_fix WHERE inbound_id IN (SELECT id FROM inbound WHERE candidate_id=?)", id)
	a.run("DELETE FROM inbound WHERE candidate_id=?", id) // the application text holds personal data too
	a.run("DELETE FROM candidate WHERE id=?", id)
	a.audit(by, "candidate_deleted", Row{"id": id})
}

// retention runs with every tick: rejected or declined candidates older than the period, and old decisions.
func (a *App) retention() int {
	n := 0
	cut := iso(a.clock.Now().AddDate(0, -a.retentionMonths(), 0))
	for _, c := range a.all("SELECT * FROM candidate WHERE state IN ('rejected','declined') AND state_at IS NOT NULL AND state_at<=? AND id NOT IN (SELECT candidate_id FROM talent_pool)", cut) {
		a.eraseCandidate(c, "system:retention")
		n++
	}
	n += a.inboundRetention()
	dcut := iso(a.clock.Now().AddDate(0, -a.decisionRetentionMonths(), 0))
	if k := a.changes("DELETE FROM decision WHERE created_at<=?", dcut); k > 0 {
		a.audit("system:retention", "decisions_expired", Row{"deleted": k})
	}
	return n
}

func (a *App) routesData() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	// A rejection is always a person's decision (never automatic). The owner decides; the person is kept until the retention period ends.
	add("POST", "/api/candidates/:id/reject", OWNER, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		a.run("UPDATE candidate SET state='rejected', state_at=?, due_at=NULL WHERE id=?", a.clock.ISO(), num(c, "id"))
		a.run("UPDATE task SET state='done' WHERE candidate_id=? AND state='open'", num(c, "id"))
		a.run("UPDATE message SET state='cancelled' WHERE candidate_id=? AND state='scheduled'", num(c, "id"))
		a.recordDecision("reject", c, "accepted", uid(r))
		a.audit(actor(r), "candidate_rejected", Row{"id": num(c, "id")})
		return Row{"deleted_after": iso(a.clock.Now().AddDate(0, a.retentionMonths(), 0))}
	})

	// Everything stored about one person, as JSON (Art. 15). Recorded in the audit log.
	add("GET", "/api/candidates/:id/export", OWNER, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		id := num(c, "id")
		delete(c, "optout_token")
		a.audit(actor(r), "candidate_exported", Row{"id": id})
		q := func(t string) []Row { return a.all("SELECT * FROM "+t+" WHERE candidate_id=? ORDER BY id", id) }
		return Row{"candidate": c, "messages": q("message"), "replies": q("reply"), "scorecards": q("scorecard"), "offers": q("offer"), "appointments": q("appointment"),
			"eligibility": a.all("SELECT item, done, done_at FROM eligibility WHERE candidate_id=?", id), "exported_at": a.clock.ISO(),
			"applications":            a.all("SELECT * FROM inbound WHERE candidate_id=? ORDER BY id", id), // the original as it arrived
			"application_corrections": a.all("SELECT f.* FROM inbound_fix f JOIN inbound i ON i.id=f.inbound_id WHERE i.candidate_id=? ORDER BY f.inbound_id, f.field", id)}
	})

	// What a retention period would delete at the next clean-up (counts only), shown before the owner shortens it (SET-18).
	add("GET", "/api/retention/preview", ANY, func(r *Req) any {
		m, err := strconv.Atoi(r.Q.Get("months"))
		if err != nil || m < 1 || m > 24 {
			bad(400, "months: 1 to 24")
		}
		out := a.retentionPreview(m)
		out["current"] = a.retentionMonths()
		return out
	})

	// Decision memory can be deleted by the owner (NFR-13); suggestions that came from it go with it.
	add("DELETE", "/api/decisions", OWNER, func(r *Req) any {
		k := a.changes("DELETE FROM decision")
		a.run("DELETE FROM suggestion WHERE state='open'")
		a.audit(actor(r), "decisions_deleted", Row{"deleted": k})
		return Row{"deleted": k}
	})
	_ = time.Now
	return rs
}
