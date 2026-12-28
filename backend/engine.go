package main

// Hiring automation core: guards, sending, timers, follow-ups, replies, decision memory, rules.
// Principle (spec 4.5): nothing leaves the system and no candidate changes state without a person, unless the owner approved a rule.

import (
	"context"
	"fmt"
	"html"
	"regexp"
	"strings"
	"time"
)

var neverAutomatic = map[string]bool{"first": true, "offer": true, "reject": true, "delete": true}

func (a *App) followDays() int { return a.settingInt("follow_days", 2) }

func channelOf(c Row) string {
	if str(c, "email") != "" {
		return "email"
	}
	if str(c, "mobile") != "" {
		return "whatsapp"
	}
	return "none"
}

type Guard struct {
	OK      bool
	Channel string
	Reason  string
}

// canSend is the only path to send (design 2.2): the same checks for manual and automatic sends.
func (a *App) canSend(c Row, kind string, auto bool, positionID any) Guard {
	now := a.clock.Now()
	ch := channelOf(c)
	if auto && a.settingInt("kill", 0) == 1 {
		return Guard{Reason: "kill_switch"}
	}
	if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", num(c, "id")) || a.suppressed(str(c, "email"), str(c, "mobile")) { // review: a second record too
		return Guard{Reason: "do_not_contact"}
	}
	if ch == "none" {
		return Guard{Reason: "no_channel"}
	}
	h := hourBerlin(now)
	if h < a.settingInt("quiet_to", 8) || h >= a.settingInt("quiet_from", 20) || !isBusinessDay(now) {
		return Guard{Reason: "quiet_hours"}
	}
	today := dayKey(now)
	n := 0
	for _, m := range a.all("SELECT sent_at FROM message WHERE state='sent' AND channel=?", ch) {
		if t, err := time.Parse(isoFmt, str(m, "sent_at")); err == nil && dayKey(t) == today {
			n++
		}
	}
	if n >= a.settingInt("daily_limit_"+ch, 50) {
		return Guard{Reason: "daily_limit"}
	}
	if kind == "first" && a.exists("SELECT 1 x FROM message WHERE candidate_id=? AND kind='first' AND state='sent'", num(c, "id")) {
		return Guard{Reason: "first_contact_done"}
	}
	if positionID != nil {
		if p := a.one("SELECT state FROM position WHERE id=?", positionID); p != nil && str(p, "state") != "open" {
			return Guard{Reason: "role_not_open"}
		}
	}
	return Guard{OK: true, Channel: ch}
}

// draft: the owner's template for this kind and language if there is one, else the built-in text. {{name}} is filled here; {{clinic}}
// and {{signature}} stay until the message is sent (SET-20), so the entry can still be picked.
func (a *App) draft(c Row, kind string) string {
	lang := str(c, "lang")
	if lang != "en" {
		lang = "de"
	}
	if r := a.one("SELECT body FROM template WHERE kind=? AND lang=?", kind, lang); r != nil {
		return strings.ReplaceAll(str(r, "body"), "{{name}}", str(c, "name"))
	}
	return draftFor(c, kind)
}

func optoutLink(c Row) string {
	return env("PUBLIC_URL", "http://localhost:8080") + "/optout/" + str(c, "optout_token")
}

func (a *App) hasWaWindow(c Row) bool {
	r := a.one("SELECT created_at FROM reply WHERE candidate_id=? AND channel='whatsapp' ORDER BY id DESC LIMIT 1", num(c, "id"))
	if r == nil {
		return false
	}
	t, err := time.Parse(isoFmt, str(r, "created_at"))
	return err == nil && a.clock.Now().Sub(t) < 24*time.Hour
}

// sendLater: reasons that pass (time, limits, a provider or mail server down, the budget); the message is kept (MSG-9)
var sendLater = map[string]bool{"quiet_hours": true, "daily_limit": true, "provider_error": true, "daily_limit_exceeded": true, "budget_exceeded": true,
	"metering_failed": true, "kill_switch": true, "not_connected": true, "timeout": true}

type DeliverResult struct {
	Sent    bool
	Channel string
	Reason  string
}

func (a *App) deliver(ctx context.Context, msgID int64, auto bool) DeliverResult {
	m := a.one("SELECT * FROM message WHERE id=?", msgID)
	c := a.one("SELECT * FROM candidate WHERE id=?", num(m, "candidate_id"))
	g := a.canSend(c, str(m, "kind"), auto, m["position_id"])
	block := func(reason, action string) DeliverResult {
		if sendLater[reason] { // MSG-9: a passing reason loses nothing: a person's message stays a draft that can be sent again,
			// an automatic one stays scheduled and is tried again later
			if auto {
				a.run("UPDATE message SET state='scheduled', block_reason=?, send_after=? WHERE id=?", reason, iso(a.clock.Now().Add(15*time.Minute)), msgID)
			} else {
				a.run("UPDATE message SET state='draft', block_reason=? WHERE id=?", reason, msgID)
			}
			a.audit("system", action, map[string]any{"message": msgID, "reason": reason, "kept": true})
			return DeliverResult{Reason: reason}
		}
		a.run("UPDATE message SET state='blocked', block_reason=? WHERE id=?", reason, msgID)
		a.audit("system", action, map[string]any{"message": msgID, "reason": reason})
		return DeliverResult{Reason: reason}
	}
	if !g.OK {
		return block(g.Reason, "send_blocked")
	}
	if why := a.prepareSend(msgID); why != "" { // SET-20: the sender is fixed and the placeholders filled; an open one holds it back
		return block(why, "send_blocked")
	}
	m = a.one("SELECT * FROM message WHERE id=?", msgID)
	var err error
	cid := fmt.Sprint(num(c, "id"))
	if g.Channel == "email" {
		subject := "Stellenangebot"
		stop := "Keine Nachrichten mehr"
		if str(m, "kind") == "ack" {
			subject = "Ihre Bewerbung"
		}
		if str(c, "lang") == "en" {
			subject, stop = "Job opportunity", "Stop messages"
			if str(m, "kind") == "ack" {
				subject = "Your application"
			}
		}
		err = a.adapters.smtpSend(ctx, cid, env("MAIL_FROM", "recruiting@praxis.test"), str(c, "email"), subject,
			str(m, "body")+"\n\n"+stop+": "+optoutLink(c), map[string]string{"List-Unsubscribe": "<" + optoutLink(c) + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"})
	} else {
		var res *HTTPResult
		if a.hasWaWindow(c) {
			res, err = a.adapters.waSend(ctx, str(c, "mobile"), map[string]any{"type": "text", "text": map[string]any{"body": str(m, "body")}}, cid)
		} else {
			tpl := "follow_up"
			if str(m, "kind") == "first" {
				tpl = "first_contact"
			}
			lang := str(c, "lang")
			if lang == "" {
				lang = "de"
			}
			res, err = a.adapters.waSend(ctx, str(c, "mobile"), map[string]any{"type": "template", "template": map[string]any{"name": tpl, "language": map[string]any{"code": lang},
				"components": []any{map[string]any{"type": "body", "parameters": []any{map[string]any{"type": "text", "text": str(c, "name")}}}}}}, cid)
		}
		if err == nil && res.Status >= 400 {
			err = fmt.Errorf("provider status %d", res.Status)
		}
	}
	if err != nil {
		reason := "provider_error"
		if b, ok := err.(*Blocked); ok {
			reason = b.Reason
		}
		return block(reason, "send_failed")
	}
	if str(m, "kind") == "ack" { // an acknowledgement answers the person's own application: no follow-up clock, no change of stage
		a.run("UPDATE message SET state='sent', channel=?, sent_at=? WHERE id=?", g.Channel, a.clock.ISO(), msgID)
		a.run("UPDATE candidate SET info_sent_at=COALESCE(info_sent_at,?) WHERE id=?", a.clock.ISO(), num(c, "id")) // it carries the privacy notice
		a.audit("person", "message_sent", map[string]any{"message": msgID, "channel": g.Channel, "auto": auto})
		return DeliverResult{Sent: true, Channel: g.Channel}
	}
	attempts := int64(1)
	if str(m, "kind") != "first" {
		cur := num(c, "attempts")
		if cur == 0 {
			cur = 1
		}
		attempts = cur + 1
	}
	due := iso(addBusinessDays(a.clock.Now(), a.followDays()))
	state := "sent"
	if attempts >= 2 {
		state = "second_sent"
	}
	a.run("UPDATE message SET state='sent', channel=?, sent_at=? WHERE id=?", g.Channel, a.clock.ISO(), msgID)
	a.run("UPDATE candidate SET state=?, attempts=?, due_at=? WHERE id=?", state, attempts, due, num(c, "id"))
	if str(m, "kind") == "first" { // the first message carries the opt-out link and says where the data came from: it counts as the information given
		a.run("UPDATE candidate SET info_sent_at=COALESCE(info_sent_at,?) WHERE id=?", a.clock.ISO(), num(c, "id"))
	}
	actor := "person"
	if auto {
		actor = "rule"
	}
	a.audit(actor, "message_sent", map[string]any{"message": msgID, "channel": g.Channel, "auto": auto})
	return DeliverResult{Sent: true, Channel: g.Channel}
}

// ---- decision memory and suggestions (4.5, HIL-1..5)
func (a *App) recordDecision(kind string, c Row, outcome string, userID int64, editPct ...float64) {
	var ep any
	if len(editPct) > 0 {
		ep = editPct[0]
	}
	a.run("INSERT INTO decision(kind,prof,channel,stage,outcome,user_id,created_at,edit_pct) VALUES (?,?,?,?,?,?,?,?)", kind, str(c, "prof"), channelOf(c), str(c, "state"), outcome, userID, a.clock.ISO(), ep)
	rows := a.all("SELECT outcome FROM decision WHERE kind=? AND prof=?", kind, str(c, "prof"))
	allOK := true
	for _, r := range rows {
		if str(r, "outcome") != "accepted" {
			allOK = false
		}
	}
	if len(rows) >= a.settingInt("suggest_after", 8) && allOK && !neverAutomatic[kind] {
		a.run("INSERT OR IGNORE INTO suggestion(kind,prof,evidence,created_at) VALUES (?,?,?,?)", kind, str(c, "prof"), len(rows), a.clock.ISO())
	}
}

func (a *App) setRule(kind, prof string, level int, owner int64) {
	if neverAutomatic[kind] && level >= 3 && a.settingInt("loosen_"+kind, 0) == 0 {
		bad(403, "never_automatic")
	}
	review := a.clock.Now().Add(90 * 24 * time.Hour).Format("2006-01-02")
	a.run("INSERT INTO rule(kind,prof,level,owner_id,review_date,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(kind,prof) DO UPDATE SET level=excluded.level, owner_id=excluded.owner_id, paused=0",
		kind, prof, level, owner, review, a.clock.ISO())
	a.audit(fmt.Sprintf("user:%d", owner), "rule_set", map[string]any{"kind": kind, "prof": prof, "level": level})
}

func (a *App) ruleFor(kind, prof string) Row {
	if a.settingInt("kill", 0) == 1 {
		return nil
	}
	return a.one("SELECT * FROM rule WHERE kind=? AND prof=? AND paused=0", kind, prof)
}

// ---- messages
func draftFor(c Row, kind string) string {
	name := str(c, "name")
	if str(c, "lang") == "en" {
		if kind == "ack" {
			return "Hello " + name + ", thank you for your application. We will read it and get back to you within a few working days. We use your data only for this application (Art. 6(1)(b) GDPR). You can ask for access or deletion at any time."
		}
		if kind == "first" {
			return "Hello " + name + ", we have an open position that fits your profile. May we call you?"
		}
		return "Hello " + name + ", a short reminder about my earlier message. Are you interested?"
	}
	if kind == "ack" {
		return "Guten Tag " + name + ", vielen Dank für Ihre Bewerbung. Wir lesen sie und melden uns in den nächsten Werktagen. Wir verwenden Ihre Daten nur für diese Bewerbung (Art. 6 Abs. 1 b DSGVO). Sie können jederzeit Auskunft oder Löschung verlangen."
	}
	if kind == "first" {
		return "Guten Tag " + name + ", wir haben eine offene Stelle, die zu Ihrem Profil passt. Dürfen wir Sie anrufen?"
	}
	return "Guten Tag " + name + ", eine kurze Erinnerung an meine frühere Nachricht. Haben Sie Interesse?"
}

func (a *App) proposeFirst(candID int64, positionID any) int64 {
	c := a.one("SELECT * FROM candidate WHERE id=?", candID)
	return a.run("INSERT INTO message(candidate_id,position_id,kind,channel,body,state,created_at) VALUES (?,?,?,?,?,'draft',?)", candID, positionID, "first", channelOf(c), a.draft(c, "first"), a.clock.ISO())
}

func (a *App) approveMessage(ctx context.Context, msgID, userID int64, edited string) DeliverResult {
	m := a.one("SELECT * FROM message WHERE id=?", msgID)
	c := a.one("SELECT * FROM candidate WHERE id=?", num(m, "candidate_id"))
	wasEdited := edited != "" && edited != str(m, "body")
	if wasEdited {
		a.run("UPDATE message SET body=? WHERE id=?", edited, msgID)
	}
	r := a.deliver(ctx, msgID, false)
	kind, outcome := "follow_up", "accepted"
	if k := str(m, "kind"); k == "first" || k == "ack" {
		kind = k
	}
	if wasEdited {
		outcome = "edited"
	}
	if wasEdited {
		a.recordDecision(kind, c, outcome, userID, editShare(str(m, "body"), edited))
	} else {
		a.recordDecision(kind, c, outcome, userID)
	}
	return r
}

// tick: one worker pass. Timers create tasks with prepared drafts; they never send by themselves (4.3).
func (a *App) tick(ctx context.Context) map[string]int {
	now := a.clock.Now()
	out := map[string]int{"tasks": 0, "auto": 0, "sent_scheduled": 0, "verify": 0}
	due := a.all("SELECT * FROM candidate WHERE state IN ('sent','second_sent') AND due_at IS NOT NULL AND due_at<=?", iso(now))
	for _, c := range due {
		id := num(c, "id")
		if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", id) {
			continue
		}
		if str(c, "state") == "second_sent" {
			a.run("UPDATE candidate SET state='verify', due_at=NULL WHERE id=?", id)
			a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,created_at) VALUES (?,?,?,?)", id, "verify_contact", "open", a.clock.ISO())
			a.alert("verify", "No reply after second attempt: "+str(c, "name"), id)
			out["verify"]++
			continue
		}
		if a.exists("SELECT 1 x FROM task WHERE candidate_id=? AND kind='follow_up' AND state='open'", id) || a.exists("SELECT 1 x FROM message WHERE candidate_id=? AND state='scheduled'", id) {
			continue
		}
		if a.repliedSince(id) { // MSG-9: a reply waits for a person's look: no reminder to someone who answered
			continue
		}
		rule := a.ruleFor("follow_up", str(c, "prof"))
		body := a.draft(c, "follow")
		if (rule != nil && num(rule, "level") >= 4) || a.autopilotTake("follow_up", id) { // automatic, with an undo window before sending
			after := iso(now.Add(time.Duration(a.settingInt("undo_minutes", 10)) * time.Minute))
			mid := a.run("INSERT INTO message(candidate_id,kind,channel,body,state,send_after,auto,created_at) VALUES (?,?,?,?,'scheduled',?,1,?)", id, "follow", channelOf(c), body, after, a.clock.ISO())
			a.auditAuto(rule, rule != nil && num(rule, "level") >= 4, "auto_followup_scheduled", map[string]any{"message": mid, "candidate": id,
				"evidence": a.count("SELECT COUNT(*) n FROM decision WHERE kind='follow_up' AND prof=? AND outcome='accepted'", str(c, "prof"))})
			out["auto"]++
		} else {
			a.run("INSERT INTO task(candidate_id,kind,state,draft,created_at) VALUES (?,?,?,?,?)", id, "follow_up", "open", body, a.clock.ISO())
			a.alert("follow_up_due", "Follow-up due: "+str(c, "name"), id)
			out["tasks"]++
		}
	}
	for _, m := range a.all("SELECT * FROM message WHERE state='scheduled' AND send_after<=?", iso(now)) {
		if m["kind"] != "first" && a.repliedSince(num(m, "candidate_id")) { // MSG-9: the person answered meanwhile: no reminder
			a.run("UPDATE message SET state='cancelled', block_reason='replied' WHERE id=?", num(m, "id"))
			continue
		}
		if r := a.deliver(ctx, num(m, "id"), true); r.Sent {
			out["sent_scheduled"]++
		}
	}
	for _, c := range a.all("SELECT * FROM candidate WHERE state='call_later' AND remind_at IS NOT NULL AND remind_at<=?", iso(now)) {
		id := num(c, "id")
		a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,created_at) VALUES (?,?,?,?)", id, "call_later_reminder", "open", a.clock.ISO())
		a.run("UPDATE candidate SET remind_at=NULL WHERE id=?", id)
		a.alert("reminder", "Call-later reminder: "+str(c, "name"), id)
		out["tasks"]++
	}
	out["autopilot"] = a.autopilotFirst()
	out["retention"] = a.retention()
	a.afterTimers()
	a.infoDutyTimers()
	a.savedSearchTimers()
	a.inboundTimers()
	a.rkiTick()
	a.timersExt(ctx)
	a.offerTimers()
	return out
}

func (a *App) undoAuto(msgID, userID int64) bool {
	m := a.one("SELECT * FROM message WHERE id=?", msgID)
	if m == nil || str(m, "state") != "scheduled" {
		return false
	}
	if t, err := time.Parse(isoFmt, str(m, "send_after")); err != nil || !a.clock.Now().Before(t) {
		return false
	}
	a.run("UPDATE message SET state='cancelled' WHERE id=?", msgID)
	c := a.one("SELECT * FROM candidate WHERE id=?", num(m, "candidate_id"))
	if str(m, "kind") == "first" { // the autopilot sent it: an undo is an override, three of them suggest switching the autopilot off (HIL-11)
		a.run("UPDATE candidate SET due_at=NULL WHERE id=?", num(c, "id"))
		a.recordDecision("autopilot_override", c, "rejected", userID)
		a.audit(fmt.Sprintf("user:%d", userID), "auto_undone", map[string]any{"message": msgID, "autopilot": true})
		if a.count("SELECT COUNT(*) n FROM decision WHERE kind='autopilot_override'") >= int64(a.settingInt("override_suggest_after", 3)) {
			a.run("INSERT OR IGNORE INTO suggestion(kind,prof,evidence,created_at) VALUES (?,?,?,?)", "switch_off_autopilot", "all", 3, a.clock.ISO())
		}
		return true
	}
	a.recordDecision("auto_follow_up_override", c, "rejected", userID)
	a.audit(fmt.Sprintf("user:%d", userID), "auto_undone", map[string]any{"message": msgID})
	if a.count("SELECT COUNT(*) n FROM decision WHERE kind='auto_follow_up_override' AND prof=?", str(c, "prof")) >= int64(a.settingInt("override_suggest_after", 3)) {
		a.run("INSERT OR IGNORE INTO suggestion(kind,prof,evidence,created_at) VALUES (?,?,?,?)", "switch_off_follow_up", str(c, "prof"), 3, a.clock.ISO())
	}
	return true
}

// ---- replies (5.5)
func (a *App) ingestReply(ctx context.Context, c Row, text, channel string) (Classification, error) {
	cls, _, err := a.ingestReplyFull(ctx, c, text, channel, "")
	return cls, err
}

// ingestReplyFull: a reply is classified by the person's own words (INB-27: the quoted old message is kept apart in reply.quoted);
// a mail reply carries its Message-Id and is stored once (INB-29). Returns the reply's id (0 when it was there already).
func (a *App) ingestReplyFull(ctx context.Context, c Row, text, channel, extID string) (Classification, int64, error) {
	now := a.clock.Now()
	own, quoted := splitQuoted(text)
	var extArg, quotedArg any
	if extID != "" {
		extArg = extID
		if a.exists("SELECT 1 x FROM reply WHERE ext_id=?", extID) {
			return Classification{}, 0, nil
		}
	}
	if quoted != "" {
		quotedArg = quoted
	}
	var cls Classification
	if a.llmOn() {
		cls, _ = a.classifyLLM(ctx, own, now)
	} else {
		res, err := a.metered(ctx, "llm", fmt.Sprint(num(c, "id")), llmQty(own), func() (any, error) { return classify(own, now), nil })
		if err != nil {
			return Classification{}, 0, err
		}
		cls = res.(Classification)
	}
	id := num(c, "id")
	rid := a.run("INSERT INTO reply(candidate_id,channel,text,intent,confidence,created_at,ext_id,quoted) VALUES (?,?,?,?,?,?,?,?)", id, channel, own, cls.Intent, cls.Confidence, a.clock.ISO(), extArg, quotedArg)
	// A person confirms the class (RSP-5, 4.5). Only an owner-made rule ("classify" for this profession, level 3 or 4) lets a confident class be applied at once.
	rule := a.ruleFor("classify", str(c, "prof"))
	trusted := rule != nil && num(rule, "level") >= 3
	if cls.Confidence < a.settingFloat("min_confidence", 0.6) || (!trusted && !a.autopilotTake("classify", id)) {
		a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,created_at) VALUES (?,?,?,?)", id, "review_reply", "open", a.clock.ISO())
		return cls, rid, nil
	}
	a.auditAuto(rule, trusted, "auto_classified", map[string]any{"candidate": id, "intent": cls.Intent, "confidence": cls.Confidence,
		"evidence": a.count("SELECT COUNT(*) n FROM decision WHERE kind='classify' AND prof=? AND outcome='accepted'", str(c, "prof"))})
	a.applyIntent(c, cls.Intent, cls.RemindAt)
	return cls, rid, nil
}

// repliedSince: the person answered after our last message (any reply, whatever its class)
func (a *App) repliedSince(cid int64) bool {
	return a.exists(`SELECT 1 x FROM reply r WHERE r.candidate_id=? AND r.created_at >= COALESCE((SELECT MAX(sent_at) FROM message m WHERE m.candidate_id=? AND m.state='sent'),'')`, cid, cid)
}

// applyIntent moves the candidate according to a reply class. Used for confident classifications and for a person's choice.
func (a *App) applyIntent(c Row, intent, remindAt string) {
	id := num(c, "id")
	now := a.clock.Now()
	setState := func(s string) { a.run("UPDATE candidate SET state=?, due_at=NULL WHERE id=?", s, id) }
	task := func(kind, draft string) {
		a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,draft,created_at) VALUES (?,?,?,?,?)", id, kind, "open", draft, a.clock.ISO())
	}
	switch intent {
	case "interested":
		setState("interested")
		a.alert("positive_reply", "Positive reply: "+str(c, "name"), id)
		task("propose_screening", "Propose a short first call")
	case "not_relevant":
		setState("not_relevant")
	case "not_looking":
		setState("not_looking")
	case "call_later":
		if remindAt == "" {
			remindAt = iso(now.Add(30 * 24 * time.Hour))
		}
		a.run("UPDATE candidate SET state='call_later', due_at=NULL, remind_at=? WHERE id=?", remindAt, id)
	case "no_such_person", "email_invalid", "left_practice":
		setState("invalid_contact")
		task("verify_contact", intent)
		a.checkSource(str(c, "source"))
	case "out_of_office": // eligible for automation: postpone the follow-up
		if rule := a.ruleFor("ooo", str(c, "prof")); rule != nil && num(rule, "level") >= 4 {
			a.run("UPDATE candidate SET due_at=? WHERE id=?", iso(addBusinessDays(now, 5)), id)
			a.audit(fmt.Sprintf("rule:%d", num(rule, "id")), "auto_ooo_postpone", map[string]any{"candidate": id})
		} else {
			task("review_ooo", "")
		}
	}
}

// classifyByPerson: a person chooses the class of a reply (also the way out of a low-confidence review).
func (a *App) classifyByPerson(replyID, userID int64, intent, remindAt string) bool {
	r := a.one("SELECT * FROM reply WHERE id=?", replyID)
	if r == nil {
		return false
	}
	c := a.one("SELECT * FROM candidate WHERE id=?", num(r, "candidate_id"))
	if c == nil {
		return false
	}
	a.applyIntent(c, intent, remindAt)
	a.run("UPDATE task SET state='done' WHERE candidate_id=? AND kind IN ('review_reply','review_ooo') AND state='open'", num(c, "id"))
	outcome := "accepted"
	if intent != str(r, "intent") {
		outcome = "edited"
	}
	a.recordDecision("classify", c, outcome, userID)
	a.audit(fmt.Sprintf("user:%d", userID), "reply_classified", map[string]any{"reply": replyID, "intent": intent})
	return true
}

// optoutPage: plain HTML, German and English, no script; the form posts to the same address.
func optoutPage(token string, done bool) *Raw {
	body := `<p>Möchten Sie keine Nachrichten mehr von uns bekommen? / Do you want to stop receiving messages from us?</p>
<form method="post" action="/optout/` + html.EscapeString(token) + `"><button type="submit" style="font-size:1.1em;padding:.6em 1.2em">Keine Nachrichten mehr / Stop messages</button></form>`
	if done {
		body = `<p><b>Erledigt.</b> Sie bekommen keine Nachrichten mehr von uns.</p><p><b>Done.</b> You will not receive any more messages from us.</p>`
	}
	return &Raw{Type: "text/html; charset=utf-8", Inline: true, Private: true, CSP: "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
		Body: `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Abmelden / Unsubscribe</title></head><body style="font-family:sans-serif;max-width:36em;margin:2em auto;padding:0 1em;line-height:1.5">` + body + `</body></html>`}
}

func (a *App) optOut(token string) bool {
	c := a.one("SELECT * FROM candidate WHERE optout_token=?", token)
	if c == nil {
		return false
	}
	a.markDNC(num(c, "id"), "opt_out", fmt.Sprintf("candidate:%d", num(c, "id")))
	return true
}

// markDNC is the one way onto the do-not-contact list (opt-out link or a person): blocks sends, sets the state, cancels pending drafts.
func (a *App) markDNC(id int64, reason, actor string) {
	a.run("INSERT OR IGNORE INTO dnc(candidate_id,reason,created_at) VALUES (?,?,?)", id, reason, a.clock.ISO())
	if c := a.one("SELECT email, mobile FROM candidate WHERE id=?", id); c != nil {
		a.suppress(str(c, "email"), str(c, "mobile"), reason)
	}
	a.run("UPDATE candidate SET state='dnc', due_at=NULL WHERE id=?", id)
	a.run("UPDATE message SET state='cancelled' WHERE candidate_id=? AND state IN ('draft','scheduled')", id)
	a.audit(actor, reason, map[string]any{"candidate": id})
}

// editShare is the share of words that changed between the draft and the edited text: 1 - (common words in order) / (words in the longer text).
func editShare(before, after string) float64 {
	x, y := strings.Fields(before), strings.Fields(after)
	prev := make([]int, len(y)+1)
	for i := 1; i <= len(x); i++ {
		cur := make([]int, len(y)+1)
		for j := 1; j <= len(y); j++ {
			if x[i-1] == y[j-1] {
				cur[j] = prev[j-1] + 1
			} else if prev[j] >= cur[j-1] {
				cur[j] = prev[j]
			} else {
				cur[j] = cur[j-1]
			}
		}
		prev = cur
	}
	longer := len(x)
	if len(y) > longer {
		longer = len(y)
	}
	if longer == 0 {
		return 0
	}
	return 1 - float64(prev[len(y)])/float64(longer)
}

var reAddr = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}`)

// handleBounce finds the failed recipient in a delivery-failure notice and treats it like a reply "email invalid".
func (a *App) handleBounce(text string) bool {
	for _, addr := range reAddr.FindAllString(text, -1) {
		c := a.one("SELECT * FROM candidate WHERE lower(email)=? AND state IN ('sent','second_sent','matched','interested','verify')", strings.ToLower(addr))
		if c == nil {
			continue
		}
		id := num(c, "id")
		a.run("UPDATE candidate SET state='invalid_contact', due_at=NULL WHERE id=?", id)
		a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,created_at) VALUES (?,?,?,?)", id, "verify_contact", "open", a.clock.ISO())
		a.alert("bounce", "Email bounced: "+str(c, "name"), id)
		a.audit("system", "email_bounced", Row{"candidate": id})
		a.checkSource(str(c, "source"))
		return true
	}
	return false
}

// auditAuto records an automatic action (NFR-11): by which rule, on which evidence, and who approved the rule. Without a rule the autopilot did it.
func (a *App) auditAuto(rule Row, byRule bool, action string, detail map[string]any) {
	actor := "autopilot"
	if byRule && rule != nil {
		actor = fmt.Sprintf("rule:%d", num(rule, "id"))
		detail["rule"] = num(rule, "id")
		detail["rule_kind"], detail["rule_level"] = str(rule, "kind"), num(rule, "level")
		detail["rule_approved_by"] = num(rule, "owner_id")
	}
	a.audit(actor, action, detail)
}
