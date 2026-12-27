package main

import (
	"context"
	"fmt"
	"strings"
	"time"
)

// Second set of routes: role details, matching with scoring, register check, publications, appointments with the calendar, contract vault.
func mkRoute(method, pattern string, o opts, fn func(*Req) any) route {
	return route{method, compile(pattern), o, fn}
}

func (a *App) posOr404(id any) Row {
	p := a.one("SELECT * FROM position WHERE id=?", id)
	if p == nil {
		bad(404, "position not found")
	}
	return p
}

func parseTime(s string) time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		bad(400, "time must be RFC 3339, for example 2026-12-21T10:00:00Z")
	}
	return t
}

func (a *App) routesExt() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	ok := func() any { return Row{"ok": true} }

	// ---- role details (ROL)
	add("POST", "/api/positions/:id/update", ANY, func(r *Req) any {
		p := a.posOr404(r.P["id"])
		for _, k := range []string{"title", "specialty", "hours", "salary", "must_have", "nice_have", "description"} {
			if v, has := r.Body[k]; has {
				s, _ := v.(string)
				if k == "title" && strings.TrimSpace(s) == "" {
					bad(400, "title")
				}
				a.run("UPDATE position SET "+k+"=? WHERE id=?", s, num(p, "id"))
			}
		}
		checkPositionSearch(r.Body)
		a.setPositionSearch(num(p, "id"), r.Body)
		a.audit(actor(r), "position_updated", Row{"id": num(p, "id")})
		return a.posOr404(r.P["id"])
	})

	// ---- matching: web search, must-have filter, model score (SRC)
	add("POST", "/api/positions/:id/match", ANY, func(r *Req) any {
		pos := a.posOr404(r.P["id"])
		q := bs(r.Body, "q")
		if q == "" {
			q = str(pos, "title") + " " + str(pos, "specialty")
		}
		prof := bs(r.Body, "prof")
		if prof == "" {
			prof = "doctor"
		}
		found, prov, err := a.adapters.webSearch(r.Ctx, q, fmt.Sprintf("match:%d", num(pos, "id")), "")
		if err != nil {
			panic(err)
		}
		sp, _ := searchProvByID(prov)
		minScore := a.settingInt("min_score", 60)
		var out []Row
		for _, it := range found {
			title, link, snippet := it.Title, it.Link, it.Snippet
			name := strings.TrimSpace(strings.SplitN(title, " - ", 2)[0])
			if name == "" || a.exists("SELECT 1 x FROM candidate WHERE lower(name)=lower(?)", name) { // duplicates are skipped (SRC)
				out = append(out, Row{"name": name, "skipped": "duplicate"})
				continue
			}
			profile := title + " " + snippet
			state, reason := "found", ""
			var score any
			filtered := false
			for _, mh := range strings.Split(str(pos, "must_have"), ",") {
				if mh = strings.TrimSpace(mh); mh != "" && !strings.Contains(strings.ToLower(profile), strings.ToLower(mh)) {
					state, reason, filtered = "filtered", "must-have missing: "+mh, true
				}
			}
			if !filtered && a.llmOn() {
				if sc, why, err := a.scoreCandidate(r.Ctx, profile, pos); err == nil {
					score, reason = sc, why
					if sc >= minScore {
						state = "matched"
					}
				} else {
					reason = "not scored: " + err.Error()
				}
			}
			if !sp.Store { // this provider's terms forbid keeping results (SRC-34): show them; a person adds the ones they want to the pool
				out = append(out, Row{"name": name, "link": link, "state": state, "score": score, "reason": reason, "saved": false, "badges": []string{prov}})
				continue
			}
			id := newCandidateRow(a, name, prof, "", "", "", link, rid(), false, score)
			a.run("UPDATE candidate SET state=?, score_reason=? WHERE id=?", state, reason, id)
			a.startInfoDuty(id, []string{prov}) // saving a person found outside starts the information-duty clock, as when a person adds a result
			a.run("INSERT OR IGNORE INTO candidate_position VALUES (?,?)", id, num(pos, "id"))
			out = append(out, Row{"id": id, "name": name, "state": state, "score": score, "reason": reason})
		}
		a.audit(actor(r), "match_run", Row{"position": num(pos, "id"), "found": len(out), "provider": prov})
		return Row{"results": out, "provider": prov, "saved": sp.Store}
	})

	// ---- register check and publications
	add("POST", "/api/candidates/:id/verify-register", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		reg := bs(r.Body, "register")
		if reg == "" {
			reg = "aerztekammer-nordrhein"
		}
		hits, err := a.adapters.registerSearch(r.Ctx, reg, str(c, "name"))
		if err != nil {
			panic(err)
		}
		status := "not_found"
		var hit any
		for _, h := range hits {
			if h.Status == "active" {
				status, hit = "verified", h
				break
			}
			status, hit = "inactive", h
		}
		raw, _ := jsonMarshal(hit)
		a.run("UPDATE candidate SET register_status=?, register_json=? WHERE id=?", status, string(raw), num(c, "id"))
		if status != "verified" {
			a.alert("register_check", "Register check "+status+": "+str(c, "name"), num(c, "id"))
		}
		a.audit(actor(r), "register_checked", Row{"candidate": num(c, "id"), "status": status})
		return Row{"status": status, "hit": hit}
	})
	add("GET", "/api/candidates/:id/publications", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		pubs, err := a.adapters.pubSearch(r.Ctx, str(c, "name"))
		if err != nil { // SRC-35: the reason, never "nothing found"
			if pe, ok := err.(*PubErr); ok {
				st := 502
				if pe.Code == "off" {
					st = 409
				}
				bad(st, "pubmed: "+pe.Msg)
			}
			panic(err)
		}
		keepMarks(str(c, "pubs_json"), pubs)
		raw, _ := jsonMarshal(pubs)
		a.run("UPDATE candidate SET pubs_json=? WHERE id=?", string(raw), num(c, "id"))
		return Row{"publications": visiblePubs(pubs)}
	})

	// ---- appointments with the calendar (SCH)
	add("POST", "/api/candidates/:id/appointments", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", num(c, "id")) {
			bad(409, "do_not_contact")
		}
		start := parseTime(bs(r.Body, "start"))
		mins := int(bi(r.Body, "minutes"))
		if mins <= 0 {
			mins = 30
		}
		end := start.Add(time.Duration(mins) * time.Minute)
		if !start.After(a.clock.Now()) {
			bad(422, "start is in the past")
		}
		if !isBusinessDay(start) || hourBerlin(start) < 8 || hourBerlin(end.Add(-time.Minute)) >= 18 {
			bad(422, "outside business hours (Mon–Fri 08:00–18:00 Berlin, no holidays)")
		}
		busy, err := a.adapters.calBusy(r.Ctx, iso(start), iso(end))
		if err != nil {
			panic(err)
		}
		for _, b := range busy {
			bs0, e1 := parseTimeLoose(b["start"]), parseTimeLoose(b["end"])
			if !bs0.IsZero() && !e1.IsZero() && bs0.Before(end) && e1.After(start) {
				bad(409, "calendar conflict")
			}
		}
		if lunch := lunchOverlap(start, end); lunch {
			bad(409, "calendar conflict (lunch 12:00–13:00)")
		}
		kind := bs(r.Body, "kind")
		if kind == "" {
			kind = "call"
		}
		eid, err := a.adapters.calCreate(r.Ctx, fmt.Sprintf("%s (candidate %d)", kind, num(c, "id")), iso(start), iso(end), fmt.Sprint(num(c, "id")))
		if err != nil {
			panic(err)
		}
		id := a.run("INSERT INTO appointment(candidate_id,kind,start_at,end_at,event_id,created_at) VALUES (?,?,?,?,?,?)", num(c, "id"), kind, iso(start), iso(end), eid, a.clock.ISO())
		if str(c, "state") == "interested" {
			a.run("UPDATE candidate SET state='screen' WHERE id=?", num(c, "id"))
		}
		a.audit(actor(r), "appointment_booked", Row{"id": id, "candidate": num(c, "id")})
		return Row{"id": id, "event_id": eid}
	})
	add("GET", "/api/appointments", ANY, func(r *Req) any {
		return a.all("SELECT a.*, c.name AS cand_name FROM appointment a LEFT JOIN candidate c ON c.id=a.candidate_id ORDER BY a.start_at")
	})
	add("POST", "/api/appointments/:id/cancel", ANY, func(r *Req) any {
		ap := a.one("SELECT * FROM appointment WHERE id=?", r.P["id"])
		if ap == nil {
			bad(404, "appointment not found")
		}
		if str(ap, "state") != "booked" {
			bad(409, "not booked")
		}
		if err := a.adapters.calDelete(r.Ctx, str(ap, "event_id")); err != nil {
			panic(err)
		}
		a.run("UPDATE appointment SET state='cancelled' WHERE id=?", num(ap, "id"))
		a.audit(actor(r), "appointment_cancelled", Row{"id": num(ap, "id")})
		return ok()
	})
	add("POST", "/api/appointments/:id/outcome", ANY, func(r *Req) any {
		o := bs(r.Body, "state")
		if o != "done" && o != "no_show" {
			bad(400, "state must be done or no_show")
		}
		if a.changes("UPDATE appointment SET state=? WHERE id=? AND state='booked'", o, r.P["id"]) == 0 {
			bad(409, "not booked")
		}
		a.audit(actor(r), "appointment_"+o, Row{"id": r.P["id"]})
		return ok()
	})

	// ---- contract vault: owner only, hash, signature with timestamp, audited and watermarked export (VLT)
	add("POST", "/api/contracts", OWNER, func(r *Req) any {
		c := a.candOr404(r.Body["candidate_id"])
		title, kind := bs(r.Body, "title"), bs(r.Body, "kind")
		if title == "" {
			bad(400, "title")
		}
		res, err := a.adapters.vaultDo(r.Ctx, "POST", "/vault/v1/documents", map[string]any{"title": title, "kind": kind}, fmt.Sprint(num(c, "id")))
		if err != nil {
			panic(err)
		}
		rid2, _ := res.JSON["id"].(string)
		h, _ := res.JSON["hash"].(string)
		id := a.run("INSERT INTO contract(candidate_id,title,kind,remote_id,state,hash,created_at) VALUES (?,?,?,?,?,?,?)", num(c, "id"), title, kind, rid2, "draft", h, a.clock.ISO())
		a.audit(actor(r), "contract_created", Row{"id": id})
		return Row{"id": id}
	})
	add("GET", "/api/contracts", OWNER, func(r *Req) any { return a.all("SELECT * FROM contract ORDER BY id") })
	add("POST", "/api/contracts/:id/sign", OWNER, func(r *Req) any {
		ct := a.one("SELECT * FROM contract WHERE id=?", r.P["id"])
		if ct == nil {
			bad(404, "contract not found")
		}
		if str(ct, "state") != "draft" {
			bad(409, "already signed")
		}
		res, err := a.adapters.vaultDo(r.Ctx, "POST", "/vault/v1/documents/"+str(ct, "remote_id")+"/sign", Row{}, fmt.Sprint(num(ct, "id")))
		if err != nil {
			panic(err)
		}
		ts, _ := res.JSON["timestamp"].(string)
		a.run("UPDATE contract SET state='signed', signed_at=? WHERE id=?", a.clock.ISO(), num(ct, "id"))
		a.audit(actor(r), "contract_signed", Row{"id": num(ct, "id"), "timestamp": ts})
		return Row{"ok": true, "timestamp": ts}
	})
	add("POST", "/api/contracts/:id/export", OWNER, func(r *Req) any {
		ct := a.one("SELECT * FROM contract WHERE id=?", r.P["id"])
		if ct == nil {
			bad(404, "contract not found")
		}
		res, err := a.adapters.vaultDo(r.Ctx, "POST", "/vault/v1/documents/"+str(ct, "remote_id")+"/export", Row{"by": actor(r)}, fmt.Sprint(num(ct, "id")))
		if err != nil {
			panic(err)
		}
		a.audit(actor(r), "contract_exported", Row{"id": num(ct, "id")})
		return Row{"watermark": res.JSON["watermark"], "content_b64": res.JSON["content_b64"]}
	})
	return rs
}

func parseTimeLoose(s string) time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return time.Time{}
	}
	return t
}

// lunch 12:00-13:00 Berlin is never offered
func lunchOverlap(start, end time.Time) bool {
	s := start.In(berlin)
	l0 := time.Date(s.Year(), s.Month(), s.Day(), 12, 0, 0, 0, berlin)
	return start.Before(l0.Add(time.Hour)) && end.After(l0)
}

// timers that are not tied to a message: 24 h and 1 h reminders, no-show, role open too long (AFT, SCH, ALR)
func (a *App) timersExt(ctx context.Context) {
	now := a.clock.Now()
	for _, ap := range a.all("SELECT a.*, c.name AS cand_name FROM appointment a LEFT JOIN candidate c ON c.id=a.candidate_id WHERE a.state='booked'") {
		start, end := parseTimeLoose(str(ap, "start_at")), parseTimeLoose(str(ap, "end_at"))
		id, cid := num(ap, "id"), num(ap, "candidate_id")
		if num(ap, "r24") == 0 && now.After(start.Add(-24*time.Hour)) && now.Before(start) {
			a.run("UPDATE appointment SET r24=1 WHERE id=?", id)
			a.alert("reminder_24h", "Appointment tomorrow: "+str(ap, "cand_name"), cid)
		}
		if num(ap, "r1") == 0 && now.After(start.Add(-time.Hour)) && now.Before(start) {
			a.run("UPDATE appointment SET r1=1 WHERE id=?", id)
			a.alert("reminder_1h", "Appointment in 1 hour: "+str(ap, "cand_name"), cid)
		}
		if num(ap, "noshow_alerted") == 0 && now.After(end.Add(30*time.Minute)) {
			a.run("UPDATE appointment SET noshow_alerted=1 WHERE id=?", id)
			a.alert("no_show", "Appointment not marked as done: "+str(ap, "cand_name"), cid)
		}
	}
	days := a.settingInt("role_open_days", 30)
	for _, p := range a.all("SELECT * FROM position WHERE state='open'") {
		created := parseTimeLoose(str(p, "created_at"))
		if created.IsZero() || now.Sub(created) < time.Duration(days)*24*time.Hour {
			continue
		}
		text := fmt.Sprintf("Role open for more than %d days: %s", days, str(p, "title"))
		if !a.exists("SELECT 1 x FROM alert WHERE kind='role_open_long' AND text=?", text) {
			a.alert("role_open_long", text, 0)
		}
	}
}
