package main

import "time"

// After the decision (5.9): status after an accepted offer, reminders during the notice period, onboarding checklist, and a talent pool
// that needs consent and has a time limit. Nothing here sends a message by itself; the reminders are tasks for a person.

var aftercareStages = map[string]bool{"contract_signed": true, "notice": true, "preboarding": true, "started": true}
var onboardingItems = []string{"contract_returned", "equipment", "system_access", "first_day_plan", "colleagues_informed", "uniform_keys"}

func (a *App) onboarding(id int64) []Row {
	for _, it := range onboardingItems {
		a.run("INSERT OR IGNORE INTO onboarding(candidate_id,item) VALUES (?,?)", id, it)
	}
	return a.all("SELECT item, done, done_at FROM onboarding WHERE candidate_id=? ORDER BY rowid", id)
}

func (a *App) afterTimers() {
	now := a.clock.Now()
	// AFT-2: during the notice period a person is reminded to stay in touch, every notice_reminder_days.
	for _, f := range a.all("SELECT f.*, c.name FROM aftercare f JOIN candidate c ON c.id=f.candidate_id WHERE f.stage IN ('notice','preboarding') AND f.next_contact IS NOT NULL AND f.next_contact<=?", iso(now)) {
		cid := num(f, "candidate_id")
		a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,created_at) VALUES (?,?,?,?)", cid, "notice_contact", "open", a.clock.ISO())
		a.alert("notice_contact", "Stay in touch during the notice period: "+str(f, "name"), cid)
		a.run("UPDATE aftercare SET next_contact=? WHERE candidate_id=?", iso(now.AddDate(0, 0, a.settingInt("notice_reminder_days", 14))), cid)
	}
	// AFT-4: a person leaves the pool when the consent period ends; until then a re-contact task appears every talent_recontact_months.
	for _, p := range a.all("SELECT p.*, c.name FROM talent_pool p JOIN candidate c ON c.id=p.candidate_id WHERE p.until<=?", iso(now)) {
		a.run("DELETE FROM talent_pool WHERE candidate_id=?", num(p, "candidate_id"))
		a.audit("system", "talent_pool_expired", Row{"candidate": num(p, "candidate_id")})
	}
	for _, p := range a.all("SELECT p.*, c.name FROM talent_pool p JOIN candidate c ON c.id=p.candidate_id WHERE p.recontact_at IS NOT NULL AND p.recontact_at<=?", iso(now)) {
		cid := num(p, "candidate_id")
		a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,created_at) VALUES (?,?,?,?)", cid, "talent_recontact", "open", a.clock.ISO())
		a.alert("talent_recontact", "Talent pool: time to get in touch with "+str(p, "name"), cid)
		a.run("UPDATE talent_pool SET recontact_at=? WHERE candidate_id=?", iso(now.AddDate(0, a.settingInt("talent_recontact_months", 6), 0)), cid)
	}
}

func (a *App) routesAfter() []route {
	var rs []route
	ok := func() any { return Row{"ok": true} }
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	// AFT-1: only after the offer was accepted.
	add("POST", "/api/candidates/:id/aftercare", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		st := bs(r.Body, "stage")
		if !aftercareStages[st] {
			bad(400, "stage must be contract_signed, notice, preboarding or started")
		}
		if str(c, "state") != "accepted" {
			bad(409, "the offer must be accepted first")
		}
		until := bs(r.Body, "notice_until")
		if st == "notice" && until == "" {
			bad(400, "notice_until is required in the notice period")
		}
		var next any
		if st == "notice" || st == "preboarding" {
			next = iso(a.clock.Now().AddDate(0, 0, a.settingInt("notice_reminder_days", 14)))
		}
		a.run("INSERT INTO aftercare(candidate_id,stage,start_date,notice_until,next_contact,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(candidate_id) DO UPDATE SET stage=excluded.stage, start_date=excluded.start_date, notice_until=excluded.notice_until, next_contact=excluded.next_contact, updated_at=excluded.updated_at",
			num(c, "id"), st, bs(r.Body, "start_date"), until, next, a.clock.ISO())
		a.onboarding(num(c, "id"))
		a.audit(actor(r), "aftercare_set", Row{"candidate": num(c, "id"), "stage": st})
		return ok()
	})
	add("GET", "/api/aftercare", ANY, func(r *Req) any {
		return a.all("SELECT f.*, c.name AS cand_name, c.prof AS cand_prof, (SELECT COUNT(*) FROM onboarding o WHERE o.candidate_id=f.candidate_id AND o.done=1) done_items, ? AS total_items FROM aftercare f JOIN candidate c ON c.id=f.candidate_id ORDER BY f.start_date, f.candidate_id", len(onboardingItems))
	})
	add("GET", "/api/candidates/:id/onboarding", ANY, func(r *Req) any { return a.onboarding(num(a.candOr404(r.P["id"]), "id")) })
	add("POST", "/api/candidates/:id/onboarding", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		a.onboarding(num(c, "id"))
		done := 0
		if bb(r.Body, "done") {
			done = 1
		}
		if a.changes("UPDATE onboarding SET done=?, done_at=? WHERE candidate_id=? AND item=?", done, a.clock.ISO(), num(c, "id"), bs(r.Body, "item")) == 0 {
			bad(404, "unknown item")
		}
		return ok()
	})

	// AFT-4: consent is required and recorded; the pool has a time limit (default 12 months, at most 24).
	add("POST", "/api/candidates/:id/talent-pool", OWNER, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		if !bb(r.Body, "consent") {
			bad(400, "consent is required: the person must have agreed to be kept in the talent pool")
		}
		if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", num(c, "id")) {
			bad(409, "do_not_contact")
		}
		months := int(bi(r.Body, "months"))
		if months == 0 {
			months = 12
		}
		if months < 1 || months > 24 {
			bad(400, "months must be 1..24")
		}
		now := a.clock.Now()
		until := iso(now.AddDate(0, months, 0))
		a.run("INSERT INTO talent_pool(candidate_id,consent_at,until,recontact_at,added_by) VALUES (?,?,?,?,?) ON CONFLICT(candidate_id) DO UPDATE SET consent_at=excluded.consent_at, until=excluded.until, recontact_at=excluded.recontact_at",
			num(c, "id"), a.clock.ISO(), until, iso(now.AddDate(0, a.settingInt("talent_recontact_months", 6), 0)), uid(r))
		a.audit(actor(r), "talent_pool_added", Row{"candidate": num(c, "id"), "until": until})
		return Row{"until": until}
	})
	add("DELETE", "/api/candidates/:id/talent-pool", OWNER, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		if a.changes("DELETE FROM talent_pool WHERE candidate_id=?", num(c, "id")) == 0 {
			bad(404, "not in the talent pool")
		}
		a.audit(actor(r), "talent_pool_removed", Row{"candidate": num(c, "id")})
		return ok()
	})
	add("GET", "/api/talent-pool", ANY, func(r *Req) any {
		return a.all("SELECT p.*, c.name AS cand_name, c.prof AS cand_prof FROM talent_pool p JOIN candidate c ON c.id=p.candidate_id ORDER BY p.until")
	})
	_ = time.Now
	return rs
}
