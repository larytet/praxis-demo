package main

import (
	"context"
	"fmt"
	"time"
)

// ---- Autopilot (HIL-11): owner opt-in, off by default. It runs good matches without a click: sends the first message (with the undo window),
// follows up, and applies clear replies. Daily limit, do-not-contact, quiet hours and the kill switch still apply. Offers, contracts,
// rejections and deletions stay manual, as do unclear replies and people without a contact channel.

func (a *App) autopilotOn() bool {
	return a.settingInt("autopilot", 0) == 1 && a.settingInt("kill", 0) == 0
}

func (a *App) autopilotUsed() int64 {
	today := dayKey(a.clock.Now())
	var n int64
	for _, r := range a.all("SELECT created_at FROM audit_log WHERE action='autopilot_action' ORDER BY id DESC LIMIT 500") {
		if t, err := time.Parse(isoFmt, str(r, "created_at")); err == nil && dayKey(t) == today {
			n++
		}
	}
	return n
}

// autopilotTake reserves one action for what ("first", "follow_up", "classify") of a candidate. False when off, killed or at the daily limit.
func (a *App) autopilotTake(what string, candID int64) bool {
	if !a.autopilotOn() || a.autopilotUsed() >= int64(a.settingInt("autopilot_limit", 20)) {
		return false
	}
	a.audit("autopilot", "autopilot_action", map[string]any{"what": what, "candidate": candID})
	return true
}

// autopilotFirst: first messages for matched people at or above the minimum score, as scheduled messages with the undo window.
func (a *App) autopilotFirst() int {
	if !a.autopilotOn() {
		return 0
	}
	now := a.clock.Now()
	n := 0
	for _, c := range a.all(`SELECT * FROM candidate WHERE state='matched' AND score IS NOT NULL AND score>=? ORDER BY score DESC, id`, a.settingInt("autopilot_min_score", 85)) {
		id := num(c, "id")
		// not again for someone who already has a first message, or whose autopilot message a person undid or whose draft a person discarded (MSG-8)
		if a.exists("SELECT 1 x FROM message WHERE candidate_id=? AND kind='first' AND (state IN ('draft','scheduled','sent','discarded') OR (state='cancelled' AND auto=1))", id) {
			continue
		}
		if g := a.canSend(c, "first", true, nil); !g.OK { // quiet hours, limits, no channel, do-not-contact: try again at the next tick
			continue
		}
		if !a.autopilotTake("first", id) {
			break // daily limit
		}
		after := iso(now.Add(time.Duration(a.settingInt("undo_minutes", 10)) * time.Minute))
		a.run("INSERT INTO message(candidate_id,kind,channel,body,state,send_after,auto,created_at) VALUES (?,?,?,?,'scheduled',?,1,?)", id, "first", channelOf(c), a.draft(c, "first"), after, a.clock.ISO())
		n++
	}
	return n
}

// approveTask sends the drafted follow-up of a task as a person's approval.
func (a *App) approveTask(ctx context.Context, t Row, userID int64, edited string) DeliverResult {
	c := a.one("SELECT * FROM candidate WHERE id=?", num(t, "candidate_id"))
	mid := a.run("INSERT INTO message(candidate_id,kind,channel,body,state,created_at,sender_id,sender_name,sender_signature) VALUES (?,?,?,?,?,?,?,?,?)", num(c, "id"), "follow", channelOf(c), str(t, "draft"), "draft", a.clock.ISO(), t["sender_id"], t["sender_name"], t["sender_signature"])
	res := a.approveMessage(ctx, mid, userID, edited)
	if !res.Sent { // MSG-9: nothing vanishes: the task stays open with the (edited) text; this attempt stays only as a record
		a.run("UPDATE message SET state='blocked' WHERE id=? AND state='draft'", mid)
		if edited != "" {
			a.run("UPDATE task SET draft=? WHERE id=?", edited, num(t, "id"))
		}
		return res
	}
	a.run("UPDATE task SET state='done' WHERE id=?", num(t, "id"))
	return res
}

func (a *App) routesAutopilot() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("POST", "/api/autopilot", OWNER, func(r *Req) any {
		on := 0
		if bb(r.Body, "on") {
			on = 1
		}
		if v, has := r.Body["limit"].(float64); has {
			if v < 1 || v > 500 {
				bad(400, "limit must be 1..500")
			}
			a.setSetting("autopilot_limit", v)
		}
		if v, has := r.Body["min_score"].(float64); has {
			if v < 50 || v > 100 {
				bad(400, "min_score must be 50..100")
			}
			a.setSetting("autopilot_min_score", v)
		}
		a.setSetting("autopilot", on)
		a.audit(actor(r), map[int]string{0: "autopilot_off", 1: "autopilot_on"}[on], r.Body)
		return Row{"autopilot": on == 1, "today": a.autopilotUsed(), "limit": a.settingInt("autopilot_limit", 20)}
	})

	// Effect of each rule (HIL-7): items handled, overrides, errors and an estimate of the time saved (2 minutes per item).
	add("GET", "/api/rules/stats", ANY, func(r *Req) any {
		var out []Row
		for _, ru := range a.all("SELECT * FROM rule ORDER BY id") {
			kind, prof := str(ru, "kind"), str(ru, "prof")
			handled, overrides, errs := int64(0), int64(0), int64(0)
			if kind == "follow_up" {
				handled = a.count("SELECT COUNT(*) n FROM message m JOIN candidate c ON c.id=m.candidate_id WHERE m.auto=1 AND m.kind='follow' AND m.state='sent' AND c.prof=?", prof)
				overrides = a.count("SELECT COUNT(*) n FROM decision WHERE kind='auto_follow_up_override' AND prof=?", prof)
				errs = a.count("SELECT COUNT(*) n FROM message m JOIN candidate c ON c.id=m.candidate_id WHERE m.auto=1 AND m.kind='follow' AND m.state='blocked' AND c.prof=?", prof)
			} else {
				handled = a.count("SELECT COUNT(*) n FROM decision WHERE kind=? AND prof=? AND outcome='accepted'", kind, prof)
			}
			out = append(out, Row{"id": num(ru, "id"), "kind": kind, "prof": prof, "level": num(ru, "level"), "paused": num(ru, "paused"), "handled": handled, "overrides": overrides, "errors": errs, "minutes_saved": handled * 2})
		}
		return Row{"rules": out, "autopilot": Row{"on": a.autopilotOn(), "today": a.autopilotUsed(), "limit": a.settingInt("autopilot_limit", 20),
			"total": a.count("SELECT COUNT(*) n FROM audit_log WHERE action='autopilot_action'"), "undone": a.count("SELECT COUNT(*) n FROM decision WHERE kind='autopilot_override'")}}
	})

	// Level 3 (pre-approved batch): one click approves many open follow-ups, but only those whose rule is at level 3 or higher.
	add("POST", "/api/tasks/approve-batch", ANY, func(r *Req) any {
		var ids []any
		if l, ok := r.Body["ids"].([]any); ok {
			ids = l
		}
		tasks := a.all("SELECT * FROM task WHERE kind='follow_up' AND state='open' ORDER BY id LIMIT 50")
		out := Row{"approved": 0, "sent": 0, "blocked": 0, "skipped_level": 0}
		for _, t := range tasks {
			if len(ids) > 0 {
				found := false
				for _, i := range ids {
					if f, ok := i.(float64); ok && int64(f) == num(t, "id") {
						found = true
					}
				}
				if !found {
					continue
				}
			}
			c := a.one("SELECT * FROM candidate WHERE id=?", num(t, "candidate_id"))
			if c == nil {
				continue
			}
			if rl := a.ruleFor("follow_up", str(c, "prof")); rl == nil || num(rl, "level") < 3 {
				out["skipped_level"] = out["skipped_level"].(int) + 1
				continue
			}
			res := a.approveTask(r.Ctx, t, uid(r), "")
			out["approved"] = out["approved"].(int) + 1
			if res.Sent {
				out["sent"] = out["sent"].(int) + 1
			} else {
				out["blocked"] = out["blocked"].(int) + 1
			}
		}
		a.audit(actor(r), "batch_approved", out)
		return out
	})
	_ = fmt.Sprint
	return rs
}
