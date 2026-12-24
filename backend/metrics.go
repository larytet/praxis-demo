package main

import (
	"fmt"
	"sort"
	"time"
)

// Metrics (5.10): funnel per profession, response rate, reply timing and length, source quality, and accuracy per kind of suggestion.
// An edit is minor when up to 20 % of the words changed (older decisions without a stored size count as major).
func (a *App) routesMetrics() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("GET", "/api/metrics", ANY, func(r *Req) any {
		funnel := a.all("SELECT prof, state, COUNT(*) n FROM candidate GROUP BY prof, state ORDER BY prof, state")
		contacted := a.count("SELECT COUNT(DISTINCT candidate_id) n FROM message WHERE state='sent' AND kind IN ('first','follow')")
		replied := a.count("SELECT COUNT(DISTINCT r.candidate_id) n FROM reply r WHERE r.candidate_id IN (SELECT candidate_id FROM message WHERE state='sent')")
		rate := 0.0
		if contacted > 0 {
			rate = float64(replied) / float64(contacted)
		}
		weekdays := map[string]int64{}
		var totalLen, nReply int64
		for _, rp := range a.all("SELECT text, created_at FROM reply") {
			if t, err := time.Parse(isoFmt, str(rp, "created_at")); err == nil {
				weekdays[t.Weekday().String()]++
			}
			totalLen += int64(len([]rune(str(rp, "text"))))
			nReply++
		}
		avgLen := 0.0
		if nReply > 0 {
			avgLen = float64(totalLen) / float64(nReply)
		}
		sources := a.all(`SELECT c.source, COUNT(*) candidates,
			SUM(CASE WHEN c.state IN ('interested','screen','interview','shortlist','offer','accepted') THEN 1 ELSE 0 END) positive,
			SUM(CASE WHEN EXISTS(SELECT 1 FROM reply r WHERE r.candidate_id=c.id) THEN 1 ELSE 0 END) replied,
			SUM(CASE WHEN c.email_verified=1 THEN 1 ELSE 0 END) verified
			FROM candidate c GROUP BY c.source ORDER BY candidates DESC`)
		acc := []Row{}
		for _, d := range a.all(`SELECT kind, COUNT(*) total,
			SUM(CASE WHEN outcome='accepted' THEN 1 ELSE 0 END) accepted, SUM(CASE WHEN outcome='edited' THEN 1 ELSE 0 END) edited,
			SUM(CASE WHEN outcome='edited' AND COALESCE(edit_pct,1)<=0.2 THEN 1 ELSE 0 END) minor,
			SUM(CASE WHEN outcome='edited' AND COALESCE(edit_pct,1)>0.2 THEN 1 ELSE 0 END) major,
			SUM(CASE WHEN outcome IN ('rejected','postponed') THEN 1 ELSE 0 END) not_accepted FROM decision GROUP BY kind ORDER BY kind`) {
			t := float64(num(d, "total"))
			acc = append(acc, Row{"kind": str(d, "kind"), "total": num(d, "total"), "accepted": num(d, "accepted"), "edited": num(d, "edited"), "minor": num(d, "minor"), "major": num(d, "major"), "not_accepted": num(d, "not_accepted"), "accept_rate": float64(num(d, "accepted")) / t})
		}
		// response time per integration (metered calls) and per person (first reply after the last sent message)
		lat := []Row{}
		for _, it := range a.all("SELECT u.integration, COUNT(*) calls, AVG(e.ms) avg_ms, MAX(e.ms) max_ms FROM usage_event e JOIN usage u ON u.id=e.usage_id WHERE e.state='done' AND e.ms IS NOT NULL GROUP BY u.integration ORDER BY u.integration") {
			var ms []float64
			for _, x := range a.all("SELECT e.ms FROM usage_event e JOIN usage u ON u.id=e.usage_id WHERE u.integration=? AND e.state='done' AND e.ms IS NOT NULL", str(it, "integration")) {
				ms = append(ms, float64(num(x, "ms")))
			}
			sort.Float64s(ms)
			p95 := 0.0
			if len(ms) > 0 {
				p95 = ms[int(float64(len(ms)-1)*0.95)]
			}
			it["p95_ms"] = p95
			lat = append(lat, it)
		}
		var mins []float64
		per := []Row{}
		for _, rp := range a.all("SELECT r.candidate_id, MIN(r.created_at) first_reply FROM reply r WHERE r.candidate_id IS NOT NULL GROUP BY r.candidate_id") {
			cid := num(rp, "candidate_id")
			sent := a.one("SELECT MAX(sent_at) t FROM message WHERE candidate_id=? AND state='sent' AND sent_at<=?", cid, str(rp, "first_reply"))
			if sent == nil || str(sent, "t") == "" {
				continue
			}
			t1, e1 := time.Parse(isoFmt, str(sent, "t"))
			t2, e2 := time.Parse(isoFmt, str(rp, "first_reply"))
			if e1 != nil || e2 != nil {
				continue
			}
			mm := t2.Sub(t1).Minutes()
			mins = append(mins, mm)
			per = append(per, Row{"candidate_id": cid, "minutes": mm})
		}
		avgMin := 0.0
		for _, v := range mins {
			avgMin += v / float64(len(mins))
		}
		srcQ := a.sourceStats()
		dups := a.all(`SELECT c.source, COUNT(*) candidates,
			(SELECT COUNT(*) FROM dup_pair p JOIN candidate n ON n.id=p.b_id WHERE n.source=c.source AND p.state!='different') duplicates
			FROM candidate c GROUP BY c.source ORDER BY c.source`)
		for _, d := range dups {
			d["rate"] = 0.0
			if n := num(d, "candidates"); n > 0 {
				d["rate"] = float64(num(d, "duplicates")) / float64(n)
			}
		}
		return Row{"duplicates_by_source": dups, "latency": lat, "response_minutes_avg": avgMin, "response_minutes": per, "source_accuracy": srcQ, "funnel": funnel, "contacted": contacted, "replied": replied, "response_rate": rate, "reply_weekdays": weekdays, "avg_reply_length": avgLen, "sources": sources, "ai_accuracy": acc,
			"human_decisions": a.count("SELECT COUNT(*) n FROM decision WHERE kind NOT LIKE 'autopilot%'")}
	})
	return rs
}

// ---- source accuracy: of the people reached from a source, how many had usable contact data? Poor accuracy raises an alert; the owner can pause the source.
func (a *App) sourceStats() []Row {
	minSample, minAcc := int64(a.settingInt("source_min_sample", 5)), a.settingFloat("source_min_accuracy", 0.6)
	out := []Row{}
	for _, s := range a.all(`SELECT c.source,
		SUM(CASE WHEN c.state='invalid_contact' THEN 1 ELSE 0 END) invalid,
		SUM(CASE WHEN c.state='invalid_contact' OR EXISTS(SELECT 1 FROM message m WHERE m.candidate_id=c.id AND m.state='sent') THEN 1 ELSE 0 END) reached
		FROM candidate c GROUP BY c.source ORDER BY c.source`) {
		reached, invalid := num(s, "reached"), num(s, "invalid")
		acc := 1.0
		if reached > 0 {
			acc = 1 - float64(invalid)/float64(reached)
		}
		src := str(s, "source")
		out = append(out, Row{"source": src, "reached": reached, "invalid": invalid, "accuracy": acc, "poor": reached >= minSample && acc < minAcc, "paused": a.sourcePaused(src)})
	}
	return out
}

func (a *App) sourcePaused(source string) bool {
	if source == "" {
		return false
	}
	v, has := a.setting("paused_source_" + source)
	f, ok := v.(float64)
	return has && ok && f == 1
}

// checkSource raises one alert per source when its contact accuracy falls below the limit.
func (a *App) checkSource(source string) {
	if source == "" || a.exists("SELECT 1 x FROM alert WHERE kind='source_poor' AND text LIKE ?", "%"+source+"%") {
		return
	}
	for _, s := range a.sourceStats() {
		if str(s, "source") == source && s["poor"] == true {
			a.alert("source_poor", fmt.Sprintf("Source %s has poor contact data: %.0f %% usable (%d of %d reached). You can pause it.", source, s["accuracy"].(float64)*100, num(s, "reached")-num(s, "invalid"), num(s, "reached")), 0)
		}
	}
}

func (a *App) routesSources() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	add("POST", "/api/sources/pause", OWNER, func(r *Req) any {
		src := bs(r.Body, "source")
		if src == "" {
			bad(400, "source")
		}
		on := 0
		if bb(r.Body, "on") {
			on = 1
		}
		a.setSetting("paused_source_"+src, on)
		a.audit(actor(r), map[int]string{0: "source_resumed", 1: "source_paused"}[on], Row{"source": src})
		return Row{"source": src, "paused": on == 1}
	})
	return rs
}
