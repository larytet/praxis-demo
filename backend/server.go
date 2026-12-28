package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// HTTP API + worker loop in one process (design D3).

type Req struct {
	Body map[string]any
	User Row
	P    map[string]string
	Q    url.Values
	Ctx  context.Context
	H    http.Header
	Raw  []byte // the request body as received (webhooks that sign it)
}

func (r *Req) Hdr(k string) string {
	if r.H == nil {
		return ""
	}
	return r.H.Get(k)
}

// Raw is a handler result that is sent as it is, not as JSON.
type Raw struct {
	Type, Name, Body string
	Inline           bool   // shown in the page (an image), not downloaded
	Private          bool   // behind a sign-in: never kept by a shared cache
	CSP              string // a page of its own (the opt-out page): shown, with this policy
}

type opts struct{ public, owner, webhook, selfAuth bool } // selfAuth: a webhook that checks its own signature (not APP_SECRET or WEBHOOK_SECRET)
type route struct {
	method string
	re     *regexp.Regexp
	o      opts
	fn     func(*Req) any
}

var (
	PUBLIC  = opts{public: true}
	OWNER   = opts{owner: true}
	ANY     = opts{}
	WEBHOOK = opts{webhook: true}
	SELFSIG = opts{webhook: true, selfAuth: true}
)
var paramRe = regexp.MustCompile(`:(\w+)`)

func compile(pattern string) *regexp.Regexp {
	return regexp.MustCompile("^" + paramRe.ReplaceAllString(pattern, `(?P<$1>[^/]+)`) + "$")
}

func jsonMarshal(v any) ([]byte, error) { return json.Marshal(v) }

func (a *App) sha(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func rid() string                  { b := make([]byte, 12); rand.Read(b); return hex.EncodeToString(b) }

// body helpers
func bs(b map[string]any, k string) string {
	if v, ok := b[k]; ok && v != nil {
		if s, ok := v.(string); ok {
			return s
		}
		return fmt.Sprint(v)
	}
	return ""
}
func bi(b map[string]any, k string) int64 {
	if f, ok := b[k].(float64); ok {
		return int64(f)
	}
	return 0
}
func bb(b map[string]any, k string) bool { v, _ := b[k].(bool); return v }

// seedUsers makes the environment the source of truth for the two access tokens: rotating a token means editing .env and restarting.
func (a *App) seedUsers() {
	o, m := os.Getenv("OWNER_TOKEN"), os.Getenv("MANAGER_TOKEN")
	if a.test {
		if o == "" {
			o = "owner-token"
		}
		if m == "" {
			m = "manager-token"
		}
	}
	if o == "" || m == "" {
		log.Fatal("OWNER_TOKEN and MANAGER_TOKEN are required (outside TEST_MODE)")
	}
	for _, u := range []struct{ role, name, tok string }{{"owner", "Owner", o}, {"manager", "Practice manager", m}} {
		if a.exists("SELECT 1 x FROM user WHERE role=? AND seeded=1", u.role) { // only the users made from the environment; named users are not touched
			a.run("UPDATE user SET token_hash=?, disabled=0 WHERE role=? AND seeded=1", a.sha(u.tok), u.role)
		} else {
			a.run("INSERT INTO user(name,role,token_hash,seeded,created_at) VALUES (?,?,?,1,?)", u.name, u.role, a.sha(u.tok), a.clock.ISO())
		}
	}
}

func (a *App) candOr404(id any) Row {
	c := a.one("SELECT * FROM candidate WHERE id=?", id)
	if c == nil {
		bad(404, "candidate not found")
	}
	return c
}
func uid(r *Req) int64    { return num(r.User, "id") }
func actor(r *Req) string { return fmt.Sprintf("user:%d", uid(r)) }
func newCandidateRow(a *App, name, prof, email, mobile, lang, source, token string, verified bool, score any) int64 {
	if a.sourcePaused(source) {
		bad(409, "source_paused")
	}
	if a.suppressed(email, mobile) {
		bad(409, "on the do-not-contact list")
	}
	var em, mo any
	if email != "" {
		em = strings.ToLower(email)
	}
	if mobile != "" {
		mo = mobile
	}
	if lang == "" {
		lang = "de"
	}
	v := 0
	if verified {
		v = 1
	}
	id := a.run("INSERT INTO candidate(name,prof,email,email_verified,mobile,lang,source,state,score,optout_token,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", name, prof, em, v, mo, lang, source, "matched", score, token, a.clock.ISO())
	a.dupCheck(id) // SRC-5: runs when a new result arrives
	return id
}

var (
	reMWD = regexp.MustCompile(`(?i)\(m/w/d\)`)
	reAge = regexp.MustCompile(`\bjung(e|es|er)?\b|\bbis \d{2} jahre|\bunter \d{2}\b|\bberufsanfänger`)
)

func (a *App) routes() []route {
	var rs []route
	add := func(method, pattern string, o opts, fn func(*Req) any) {
		rs = append(rs, route{method, compile(pattern), o, fn})
	}
	ok := func() any { return Row{"ok": true} }

	add("GET", "/healthz", PUBLIC, func(r *Req) any { return Row{"ok": true} })
	a.practiceRoutes(add)
	a.sendersRoutes(add)
	add("GET", "/readyz", PUBLIC, func(r *Req) any {
		a.setSetting("_ready", 1)
		return Row{"ok": true, "schema": schemaVersion}
	})
	if a.test { // registered only in TEST_MODE: otherwise the router answers 404 (OPS-3)
		add("POST", "/test/reset", PUBLIC, func(r *Req) any { must(wipe(a.db)); a.clock.Set(nil); a.seedUsers(); return ok() })
		add("POST", "/test/clock", PUBLIC, func(r *Req) any {
			if s := bs(r.Body, "now"); s != "" {
				t, err := time.Parse(time.RFC3339, s)
				if err != nil {
					bad(400, "now must be RFC 3339")
				}
				a.clock.Set(&t)
			} else {
				a.clock.Set(nil)
			}
			return Row{"now": a.clock.ISO()}
		})
		add("POST", "/test/advance-business-days", PUBLIC, func(r *Req) any {
			d := int(bi(r.Body, "days"))
			if _, has := r.Body["days"]; !has {
				d = 1
			}
			t := addBusinessDays(a.clock.Now(), d)
			a.clock.Set(&t)
			return Row{"now": a.clock.ISO()}
		})
		add("POST", "/test/tick", PUBLIC, func(r *Req) any { return a.tick(r.Ctx) })
		// SET-22 tests: which tables hold a text anywhere (every column read as text), to show a pasted message is stored nowhere
		add("POST", "/test/db-contains", PUBLIC, func(r *Req) any {
			needle := bs(r.Body, "text")
			if needle == "" {
				bad(400, "text is required")
			}
			found := []string{}
			for _, t := range a.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'") {
				tn := str(t, "name")
				cols := a.all("SELECT name FROM pragma_table_info(?)", tn)
				parts := []string{}
				for _, c := range cols {
					parts = append(parts, "instr(CAST(\""+str(c, "name")+"\" AS TEXT), ?) > 0")
				}
				if len(parts) == 0 {
					continue
				}
				args := make([]any, len(parts))
				for i := range args {
					args[i] = needle
				}
				if a.one("SELECT 1 AS x FROM \""+tn+"\" WHERE "+strings.Join(parts, " OR ")+" LIMIT 1", args...) != nil {
					found = append(found, tn)
				}
			}
			return Row{"tables": found}
		})
	}

	// ---- positions, candidates
	add("POST", "/api/positions", ANY, func(r *Req) any {
		if bs(r.Body, "title") == "" {
			bad(400, "title")
		}
		st := bs(r.Body, "state")
		if st == "" {
			st = "open"
		}
		req, _ := json.Marshal(r.Body["requirements"])
		checkPositionSearch(r.Body)
		id := a.run("INSERT INTO position(title,state,requirements,created_at) VALUES (?,?,?,?)", bs(r.Body, "title"), st, string(req), a.clock.ISO())
		a.setPositionSearch(id, r.Body)
		a.audit(actor(r), "position_created", Row{"id": id})
		return Row{"id": id}
	})
	add("GET", "/api/positions", ANY, func(r *Req) any { return a.all("SELECT * FROM position") })
	add("POST", "/api/positions/:id/state", ANY, func(r *Req) any {
		st := bs(r.Body, "state")
		switch st {
		case "draft", "open", "on_hold", "filled", "closed":
		default:
			bad(400, "state")
		}
		a.run("UPDATE position SET state=? WHERE id=?", st, r.P["id"])
		var cancelled int64
		if st == "closed" || st == "filled" {
			cancelled = a.changes("UPDATE message SET state='cancelled' WHERE state IN ('draft','scheduled') AND position_id=?", r.P["id"])
			a.audit(actor(r), "position_closed", Row{"id": r.P["id"], "cancelled": cancelled})
		}
		return Row{"ok": true, "cancelled": cancelled}
	})
	add("POST", "/api/candidates", ANY, func(r *Req) any {
		prof := bs(r.Body, "prof")
		if prof != "doctor" && prof != "mfa" {
			bad(400, "prof")
		}
		if bs(r.Body, "source") == "" {
			bad(400, "source is required (NFR-5)")
		}
		raw, _ := json.Marshal(r.Body)
		if s := strings.ToLower(string(raw)); strings.Contains(s, "gewerkschaft") || strings.Contains(s, "union") {
			bad(422, "special-category data is never stored (ELG-9)")
		}
		if bs(r.Body, "name") == "" {
			bad(400, "name")
		}
		var score any
		if v, has := r.Body["score"]; has {
			score = v
		}
		checkProfile(r.Body)
		id := newCandidateRow(a, bs(r.Body, "name"), prof, bs(r.Body, "email"), bs(r.Body, "mobile"), bs(r.Body, "lang"), bs(r.Body, "source"), rid(), bb(r.Body, "email_verified"), score)
		a.setProfile(id, r.Body)
		if ps, ok := r.Body["position_ids"].([]any); ok {
			for _, p := range ps {
				a.run("INSERT OR IGNORE INTO candidate_position VALUES (?,?)", id, p)
			}
		}
		return Row{"id": id}
	})
	add("GET", "/api/candidates", ANY, func(r *Req) any { return a.searchPool(r) })
	add("GET", "/api/candidates/:id", ANY, func(r *Req) any { return a.candOr404(r.P["id"]) })
	add("DELETE", "/api/candidates/:id", OWNER, func(r *Req) any { // right to deletion (NFR-4)
		a.eraseCandidate(a.candOr404(r.P["id"]), actor(r))
		return ok()
	})
	add("POST", "/api/candidates/:id/propose-first", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		var pos any
		if v, has := r.Body["position_id"]; has {
			pos = v
		}
		return Row{"message_id": a.proposeFirst(num(c, "id"), pos)}
	})
	add("POST", "/api/dnc", ANY, func(r *Req) any {
		c := a.candOr404(r.Body["candidate_id"])
		reason := bs(r.Body, "reason")
		if reason == "" {
			reason = "manual"
		}
		a.markDNC(num(c, "id"), "dnc_added:"+reason, actor(r))
		return ok()
	})

	// ---- messages, tasks
	add("GET", "/api/messages", ANY, func(r *Req) any {
		q := "SELECT m.*, c.name AS cand_name, c.prof AS cand_prof FROM message m LEFT JOIN candidate c ON c.id=m.candidate_id"
		if s := r.Q.Get("state"); s != "" {
			return a.all(q+" WHERE m.state=? ORDER BY m.id", s)
		}
		return a.all(q + " ORDER BY m.id")
	})
	add("POST", "/api/messages/:id/approve", ANY, func(r *Req) any {
		m := a.one("SELECT * FROM message WHERE id=?", r.P["id"])
		if m == nil {
			bad(404, "message")
		}
		if !a.claimDraft(num(m, "id")) { // MSG-8: not twice, and not while it is being discarded
			bad(409, "message is "+str(a.one("SELECT state FROM message WHERE id=?", num(m, "id")), "state"))
		}
		defer a.releaseDraft(num(m, "id"))
		return deliverJSON(a.approveMessage(r.Ctx, num(m, "id"), uid(r), bs(r.Body, "body")))
	})
	add("POST", "/api/messages/:id/undo", ANY, func(r *Req) any {
		return Row{"undone": a.undoAuto(toInt(r.P["id"]), uid(r))}
	})
	add("GET", "/api/tasks", ANY, func(r *Req) any {
		q := "SELECT t.*, c.name AS cand_name, c.prof AS cand_prof FROM task t LEFT JOIN candidate c ON c.id=t.candidate_id WHERE t.state='open'"
		var rows []Row
		if k := r.Q.Get("kind"); k != "" {
			rows = a.all(q+" AND t.kind=? ORDER BY t.id", k)
		} else {
			rows = a.all(q + " ORDER BY t.id")
		}
		for _, t := range rows { // autonomy level of the rule for this kind and profession: 1 manual, 2 one click, 3 batch (HIL-5)
			t["level"] = int64(1)
			if rl := a.ruleFor(str(t, "kind"), str(t, "cand_prof")); rl != nil {
				t["level"] = num(rl, "level")
			}
		}
		return rows
	})
	add("POST", "/api/tasks/:id/approve", ANY, func(r *Req) any {
		t := a.one("SELECT * FROM task WHERE id=? AND state='open'", r.P["id"])
		if t == nil {
			bad(404, "task")
		}
		if str(t, "kind") != "follow_up" {
			a.run("UPDATE task SET state='done' WHERE id=?", num(t, "id"))
			return ok()
		}
		key := fmt.Sprintf("task:%d", num(t, "id"))
		if !a.claim(key) { // MSG-9: a double click sends once
			bad(409, "already being sent")
		}
		defer a.release(key)
		if !a.exists("SELECT 1 x FROM task WHERE id=? AND state='open'", num(t, "id")) {
			bad(409, "task is done")
		}
		return deliverJSON(a.approveTask(r.Ctx, t, uid(r), bs(r.Body, "body")))
	})
	add("POST", "/api/tasks/:id/reject", ANY, func(r *Req) any {
		t := a.one("SELECT * FROM task WHERE id=? AND state='open'", r.P["id"])
		if t == nil {
			bad(404, "task")
		}
		a.run("UPDATE task SET state='rejected' WHERE id=?", num(t, "id"))
		a.recordDecision(str(t, "kind"), a.candOr404(num(t, "candidate_id")), "rejected", uid(r))
		return ok()
	})

	// ---- replies, webhooks, opt-out
	add("POST", "/api/replies", ANY, func(r *Req) any {
		ch := bs(r.Body, "channel")
		if ch == "" {
			ch = "manual"
		}
		cls, err := a.ingestReply(r.Ctx, a.candOr404(r.Body["candidate_id"]), bs(r.Body, "text"), ch)
		if err != nil {
			panic(err)
		}
		return clsJSON(cls)
	})
	add("GET", "/api/replies", ANY, func(r *Req) any {
		rows := a.all("SELECT r.*, c.name AS cand_name, c.state AS cand_state FROM reply r LEFT JOIN candidate c ON c.id=r.candidate_id ORDER BY r.id DESC")
		files := map[int64][]Row{} // INB-30: attachments of mail replies, as listed
		for _, f := range a.all("SELECT id,reply_id,name,type,size,ai_text,ai_hints,ai_by,ai_at,ai_cents FROM mail_file WHERE reply_id IS NOT NULL ORDER BY id") {
			files[num(f, "reply_id")] = append(files[num(f, "reply_id")], fileView(f))
		}
		for _, x := range rows {
			x["files"] = files[num(x, "id")]
			if x["files"] == nil {
				x["files"] = []Row{}
			}
		}
		return rows
	})
	add("POST", "/api/replies/:id/classify", ANY, func(r *Req) any {
		if !a.classifyByPerson(toInt(r.P["id"]), uid(r), bs(r.Body, "intent"), bs(r.Body, "remind_at")) {
			bad(404, "reply")
		}
		return ok()
	})
	add("POST", "/webhooks/whatsapp", WEBHOOK, func(r *Req) any {
		n := 0
		for _, en := range list(r.Body["entry"]) {
			for _, ch := range list(en["changes"]) {
				v, _ := ch["value"].(map[string]any)
				for _, m := range list(v["messages"]) {
					from := strings.TrimPrefix(bs(m, "from"), "+")
					if c := a.one("SELECT * FROM candidate WHERE replace(mobile,'+','')=?", from); c != nil {
						tx, _ := m["text"].(map[string]any)
						if _, err := a.ingestReply(r.Ctx, c, bs(tx, "body"), "whatsapp"); err == nil {
							n++
						}
					}
				}
			}
		}
		return Row{"processed": n}
	})
	add("POST", "/webhooks/meta", WEBHOOK, func(r *Req) any {
		n := 0
		for _, en := range list(r.Body["entry"]) {
			for _, ch := range list(en["changes"]) {
				if bs(ch, "field") != "leadgen" {
					continue
				}
				v, _ := ch["value"].(map[string]any)
				res, err := a.adapters.metaLead(r.Ctx, bs(v, "leadgen_id"))
				if err != nil {
					panic(err)
				}
				f := map[string]string{}
				for _, x := range list(res.JSON["field_data"]) {
					if vals, ok := x["values"].([]any); ok && len(vals) > 0 {
						f[bs(x, "name")] = fmt.Sprint(vals[0])
					}
				}
				name := f["full_name"]
				if name == "" {
					name = "Unknown"
				}
				prof := "mfa"
				if f["profession"] == "doctor" {
					prof = "doctor"
				}
				newCandidateRow(a, name, prof, f["email"], "", "", "ad:meta", rid(), false, nil)
				n++
			}
		}
		return Row{"processed": n}
	})
	// MSG-10: the link in a mail shows a page with a button; only the button (a POST) opts out, so a link scanner that opens every
	// link does not. Mail programs' one-click unsubscribe (RFC 8058: POST with List-Unsubscribe=One-Click) opts out at once.
	add("GET", "/optout/:token", PUBLIC, func(r *Req) any {
		if !a.exists("SELECT 1 x FROM candidate WHERE optout_token=?", r.P["token"]) {
			bad(404, "unknown link")
		}
		return optoutPage(r.P["token"], false)
	})
	add("POST", "/optout/:token", PUBLIC, func(r *Req) any {
		if !a.optOut(r.P["token"]) {
			bad(404, "unknown link")
		}
		return optoutPage(r.P["token"], true)
	})

	// ---- decisions, suggestions, rules, kill switch
	add("GET", "/api/decisions", ANY, func(r *Req) any { return a.all("SELECT * FROM decision") })
	add("GET", "/api/suggestions", ANY, func(r *Req) any { return a.all("SELECT * FROM suggestion") })
	add("POST", "/api/suggestions/:id/accept", OWNER, func(r *Req) any {
		s := a.one("SELECT * FROM suggestion WHERE id=? AND state='open'", r.P["id"])
		if s == nil {
			bad(404, "suggestion")
		}
		if str(s, "kind") == "switch_off_autopilot" {
			a.setSetting("autopilot", 0)
			a.audit(actor(r), "autopilot_off", Row{"reason": "suggestion"})
		} else if strings.HasPrefix(str(s, "kind"), "switch_off") {
			a.run("UPDATE rule SET paused=1 WHERE kind='follow_up' AND prof=?", str(s, "prof"))
		} else {
			lvl := int(bi(r.Body, "level"))
			if lvl == 0 {
				lvl = 2
			}
			a.setRule(str(s, "kind"), str(s, "prof"), lvl, uid(r))
		}
		a.run("UPDATE suggestion SET state='accepted' WHERE id=?", num(s, "id"))
		return ok()
	})
	add("POST", "/api/rules", OWNER, func(r *Req) any {
		lvl := int(bi(r.Body, "level"))
		if lvl < 1 || lvl > 4 {
			bad(400, "level must be 1..4")
		}
		a.setRule(bs(r.Body, "kind"), bs(r.Body, "prof"), lvl, uid(r))
		return ok()
	})
	add("GET", "/api/rules", ANY, func(r *Req) any { return a.all("SELECT * FROM rule") })
	add("POST", "/api/rules/:id/pause", OWNER, func(r *Req) any {
		p := 0
		if bb(r.Body, "paused") {
			p = 1
		}
		if a.changes("UPDATE rule SET paused=? WHERE id=?", p, r.P["id"]) == 0 {
			bad(404, "rule")
		}
		a.audit(actor(r), "rule_paused", Row{"id": r.P["id"], "paused": p})
		return ok()
	})
	add("POST", "/api/suggestions/:id/dismiss", ANY, func(r *Req) any {
		if a.changes("UPDATE suggestion SET state='dismissed' WHERE id=? AND state='open'", r.P["id"]) == 0 {
			bad(404, "suggestion")
		}
		return ok()
	})
	add("GET", "/api/state", ANY, func(r *Req) any {
		return Row{"mail_open": a.settingStr("mail_open", "gmail"), "gmail_account": a.settingStr("gmail_account", ""), "user": r.User, "kill": a.settingInt("kill", 0) == 1, "test_mode": a.test, "now": a.clock.ISO(), "follow_days": a.followDays(),
			"quiet_from": a.settingInt("quiet_from", 20), "quiet_to": a.settingInt("quiet_to", 8), "daily_limit_email": a.settingInt("daily_limit_email", 50), "use_llm": a.settingInt("use_llm", 0) == 1, "autopilot": a.settingInt("autopilot", 0) == 1, "autopilot_today": a.autopilotUsed(), "autopilot_limit": a.settingInt("autopilot_limit", 20), "autopilot_min_score": a.settingInt("autopilot_min_score", 85), "llm_available": a.llmAvailable(), "retention_months": a.retentionMonths(), "search_provider": a.searchProvider()}
	})
	add("POST", "/api/settings/loosen", OWNER, func(r *Req) any {
		v := 0
		if bb(r.Body, "on") {
			v = 1
		}
		a.setSetting("loosen_"+bs(r.Body, "kind"), v)
		a.audit(actor(r), "loosen", r.Body)
		return ok()
	})
	add("POST", "/api/settings", ANY, func(r *Req) any {
		if len(r.Body) == 0 {
			bad(400, "nothing to change")
		}
		// every key and value is checked first; one bad value saves nothing
		for k, v := range r.Body {
			rule, known := settingRule(k)
			if !known {
				bad(400, "unknown setting "+k)
			}
			if rule.owner && str(r.User, "role") != "owner" {
				bad(403, k+": owner only") // these decide how long personal data is kept, so deleting it earlier is the owner's call
			}
			if msg := rule.check(v); msg != "" {
				bad(400, k+": "+msg)
			}
		}
		for k, v := range r.Body {
			old, _ := a.setting(k)
			a.setSetting(k, v)
			a.audit(actor(r), "setting_changed", Row{"key": k, "old": old, "new": v})
		}
		return ok()
	})
	add("POST", "/api/kill", ANY, func(r *Req) any {
		v := 0
		if bb(r.Body, "on") {
			v = 1
		}
		a.setSetting("kill", v)
		a.audit(actor(r), "kill_switch", r.Body)
		return Row{"kill": v == 1}
	})

	// ---- search, sources, ads
	add("POST", "/api/search", ANY, func(r *Req) any {
		qs := []string{}
		if q := bs(r.Body, "q"); q != "" {
			qs = append(qs, q)
		}
		if l, ok := r.Body["queries"].([]any); ok {
			for _, x := range l {
				if q, ok := x.(string); ok && q != "" {
					qs = append(qs, q)
				}
			}
		}
		if len(qs) == 0 || len(qs) > 100 {
			bad(400, "q, or 1 to 100 queries")
		}
		// SET-15: a search whose estimated cost is above the threshold needs a person's approval first (the estimate itself costs nothing).
		prov := a.searchProvider()
		est := float64(len(qs)) * a.priceCents(prov)
		limit := a.settingFloat("search_approval_cents", 10)
		if len(qs) > 1 && est > limit && !bb(r.Body, "approved") {
			panic(&HTTPError{Status: 409, Msg: "approval_required", Issues: []string{fmt.Sprintf("estimated %.2f cents for %d queries, above the limit of %.2f cents", est, len(qs), limit)}})
		}
		seen := map[string]bool{}
		results := []Row{}
		for _, q := range qs {
			found, _, err := a.adapters.webSearch(r.Ctx, q, "search", prov)
			if err != nil {
				panic(err)
			}
			items := []Row{}
			for _, i := range found {
				if len(qs) > 1 && i.Link != "" && seen[i.Link] { // the same page found by two queries is listed once
					continue
				}
				seen[i.Link] = true
				items = append(items, Row{"title": i.Title, "link": i.Link, "snippet": i.Snippet})
			}
			results = append(results, Row{"q": q, "items": items})
		}
		if len(qs) == 1 {
			return Row{"items": results[0]["items"], "estimated_cents": est, "provider": prov}
		}
		return Row{"results": results, "estimated_cents": est, "provider": prov}
	})
	add("GET", "/api/linkedin/search", ANY, func(r *Req) any {
		res, err := a.adapters.linkedinSearch(r.Ctx, r.Q.Get("q"))
		if err != nil {
			panic(err)
		}
		if res.Status == 403 {
			return Row{"available": false, "reason": "LinkedIn offers no open candidate search (partner program only)"}
		}
		return Row{"available": true, "items": res.JSON}
	})
	add("POST", "/api/jobboards/:board/publish", ANY, func(r *Req) any {
		pos := a.one("SELECT * FROM position WHERE id=?", r.Body["position_id"])
		if pos == nil {
			bad(404, "position")
		}
		res, err := a.adapters.boardPublish(r.Ctx, r.P["board"], map[string]any{"title": str(pos, "title")})
		if err != nil {
			panic(err)
		}
		return res.JSON
	})
	add("POST", "/api/jobboards/:board/import", ANY, func(r *Req) any {
		res, err := a.adapters.boardApplicants(r.Ctx, r.P["board"])
		if err != nil {
			panic(err)
		}
		n := 0
		for _, ap := range list(res.JSON["applicants"]) {
			prof := "mfa"
			if bs(ap, "profession") == "doctor" {
				prof = "doctor"
			}
			newCandidateRow(a, bs(ap, "name"), prof, bs(ap, "email"), "", "", "jobboard:"+r.P["board"], rid(), false, nil)
			n++
		}
		return Row{"imported": n}
	})
	add("POST", "/api/ads/campaigns", ANY, func(r *Req) any { // ADS-7 a person decides, ADS-9 compliance check before approval
		if !bb(r.Body, "approved_by_person") {
			bad(422, "approval_required")
		}
		text := bs(r.Body, "text")
		var issues []string
		if !reMWD.MatchString(text) {
			issues = append(issues, "missing (m/w/d)")
		}
		if reAge.MatchString(strings.ToLower(text)) {
			issues = append(issues, "age reference")
		}
		if len(issues) > 0 {
			panic(&HTTPError{422, "compliance_failed", issues})
		}
		res, err := a.adapters.metaCreateCampaign(r.Ctx, bs(r.Body, "name"), "ads")
		if err != nil {
			panic(err)
		}
		if res.Status >= 400 {
			j, _ := json.Marshal(res.JSON)
			bad(502, "meta rejected: "+string(j))
		}
		var pos any
		if v, has := r.Body["position_id"]; has {
			pos = v
		}
		id := a.run("INSERT INTO campaign(name,position_id,meta_id,state,created_at) VALUES (?,?,?,?,?)", bs(r.Body, "name"), pos, bs(res.JSON, "id"), "paused", a.clock.ISO())
		a.audit(actor(r), "campaign_created", Row{"id": id})
		return Row{"id": id, "meta_id": bs(res.JSON, "id")}
	})

	// ---- usage, audit, alerts, exports
	add("GET", "/api/usage", ANY, func(r *Req) any {
		return Row{
			"rows":           a.all("SELECT u.*, " + usageCents + " AS cents, (SELECT state FROM usage_event e WHERE e.usage_id=u.id ORDER BY e.id DESC LIMIT 1) last_state FROM usage u"),
			"by_integration": a.all("SELECT u.integration, COUNT(*) calls, ROUND(SUM(" + usageCents + "),4) cents FROM usage u GROUP BY u.integration"),
		}
	})
	add("GET", "/api/audit", ANY, func(r *Req) any { return a.all("SELECT * FROM audit_log") })
	add("GET", "/api/alerts", ANY, func(r *Req) any { return a.alertsShown() }) // INB-25
	add("GET", "/api/export/decisions", ANY, func(r *Req) any {
		return Row{"decisions": a.all("SELECT kind,prof,channel,stage,outcome,created_at FROM decision"), "rules": a.all("SELECT * FROM rule")}
	})
	rs = append(rs, a.routesExt()...)
	rs = append(rs, a.routesExt2()...)
	rs = append(rs, a.routesExt3()...)
	rs = append(rs, a.routesUsers()...)
	rs = append(rs, a.routesAutopilot()...)
	rs = append(rs, a.routesMetrics()...)
	rs = append(rs, a.routesSources()...)
	rs = append(rs, a.routesData()...)
	rs = append(rs, a.routesAfter()...)
	rs = append(rs, a.routesIntegrations()...)
	rs = append(rs, a.routesWebSearch()...)
	rs = append(rs, a.routesAI()...)
	rs = append(rs, a.routesUndo()...)
	rs = append(rs, a.routesSmart()...)
	rs = append(rs, a.routesTemplates()...)
	rs = append(rs, a.routesPool()...)
	rs = append(rs, a.routesDup()...)
	rs = append(rs, a.routesProfile()...)
	rs = append(rs, a.routesExternal()...)
	rs = append(rs, a.routesWaterfall()...)
	rs = append(rs, a.routesInbound()...)
	rs = append(rs, a.routesPublications()...)
	rs = append(rs, a.routesConnections()...)
	rs = append(rs, a.routesMailbox()...)
	rs = append(rs, a.routesAttachments()...)
	rs = append(rs, a.routesInboundFix()...)
	rs = append(rs, a.routesRecruitingKi()...)
	return rs
}

func list(v any) []map[string]any {
	var out []map[string]any
	if l, ok := v.([]any); ok {
		for _, x := range l {
			if m, ok := x.(map[string]any); ok {
				out = append(out, m)
			}
		}
	}
	return out
}
func deliverJSON(d DeliverResult) any {
	if d.Sent {
		return Row{"sent": true, "channel": d.Channel}
	}
	return Row{"sent": false, "reason": d.Reason}
}
func clsJSON(c Classification) any {
	r := Row{"intent": c.Intent, "confidence": c.Confidence}
	if c.RemindAt != "" {
		r["remind_at"] = c.RemindAt
	}
	return r
}

type Server struct {
	mu     sync.Mutex
	fails  map[string][]time.Time // failed logins per client address, last minute
	a      *App
	routes []route
}

func (s *Server) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	t0 := time.Now()
	send := func(code int, v any) {
		// the time the server spent on the request, waiting for the one database writer included (E2E-OPS-7 measures this)
		w.Header().Set("server-timing", fmt.Sprintf("app;dur=%.1f", float64(time.Since(t0).Microseconds())/1000))
		w.Header().Set("content-type", "application/json")
		w.Header().Set("x-content-type-options", "nosniff")
		w.WriteHeader(code)
		json.NewEncoder(w).Encode(v)
	}
	defer func() {
		if rec := recover(); rec != nil {
			switch e := rec.(type) {
			case *HTTPError:
				r := Row{"error": e.Msg}
				if e.Issues != nil {
					r["issues"] = e.Issues
				}
				send(e.Status, r)
			case *Blocked: // the provider call was not made
				code := 503
				switch e.Reason {
				case "budget_exceeded":
					code = 402
				case "daily_limit_exceeded":
					code = 429
				}
				send(code, Row{"error": e.Reason})
			case *StatusErr:
				send(e.Status, Row{"error": e.Error()})
			case *SearchErr: // what failed, never the query
				send(e.Status, Row{"error": e.Code, "provider": e.Provider, "message": e.Msg})
			default:
				log.Printf("error: %v", rec)
				send(500, Row{"error": fmt.Sprint(rec)})
			}
		}
	}()
	limit := int64(1 << 20)
	if req.Method == "POST" && req.URL.Path == "/api/practice/logos" { // a logo of up to 2 MB as base64 (SET-19); every other route keeps 1 MB
		limit = 3 << 20
	}
	raw, err := io.ReadAll(io.LimitReader(req.Body, limit+1))
	if err != nil || int64(len(raw)) > limit {
		bad(413, "too large")
	}
	body := map[string]any{}
	if len(raw) > 0 && strings.HasPrefix(req.URL.Path, "/optout/") { // MSG-10: a form or a one-click unsubscribe, not JSON
		body["form"] = string(raw)
	} else if len(raw) > 0 {
		if json.Unmarshal(raw, &body) != nil {
			bad(400, "invalid json")
		}
	}
	ctx := req.Context()
	if s.a.test && req.Header.Get("x-fail-metering") != "" {
		ctx = context.WithValue(ctx, failMeteringKey, true)
	}
	for _, rt := range s.routes {
		if rt.method != req.Method {
			continue
		}
		m := rt.re.FindStringSubmatch(req.URL.Path)
		if m == nil {
			continue
		}
		params := map[string]string{}
		for i, n := range rt.re.SubexpNames() {
			if n != "" {
				params[n] = m[i]
			}
		}
		var user Row
		if !rt.o.public && !rt.o.webhook {
			ip := clientIP(req)
			if s.limited(ip) {
				w.Header().Set("retry-after", "60")
				bad(429, "too many failed logins, try again in a minute")
			}
			tok := strings.TrimPrefix(req.Header.Get("authorization"), "Bearer ")
			if tok != "" {
				user = s.a.one("SELECT id,name,role FROM user WHERE token_hash=? AND disabled=0", s.a.sha(tok))
			}
			if user == nil {
				s.fail(ip)
				bad(401, "unauthorized")
			}
			if rt.o.owner && str(user, "role") != "owner" {
				bad(403, "owner only")
			}
		}
		if rt.o.webhook && !rt.o.selfAuth {
			if app := os.Getenv("APP_SECRET"); app != "" { // Meta and WhatsApp sign the raw body: X-Hub-Signature-256 = sha256=HMAC(app secret, body)
				mac := hmac.New(sha256.New, []byte(app))
				mac.Write(raw)
				if !hmac.Equal([]byte(req.Header.Get("x-hub-signature-256")), []byte("sha256="+hex.EncodeToString(mac.Sum(nil)))) {
					bad(401, "bad webhook signature")
				}
			}
		}
		if sec := os.Getenv("WEBHOOK_SECRET"); rt.o.webhook && !rt.o.selfAuth && sec != "" && req.Header.Get("x-webhook-secret") != sec {
			bad(401, "bad webhook secret")
		}
		out := rt.fn(&Req{Body: body, User: user, P: params, Q: req.URL.Query(), Ctx: ctx, H: req.Header, Raw: raw})
		if raw, isRaw := out.(*Raw); isRaw { // not JSON: for example a CSV download
			w.Header().Set("content-type", raw.Type)
			if raw.Inline {
				if raw.Private {
					w.Header().Set("cache-control", "private, no-store")
				} else {
					w.Header().Set("cache-control", "public, max-age=86400") // the address carries the content hash
				}
				w.Header().Set("content-security-policy", "default-src 'none'; sandbox")
			} else {
				disp := `attachment; filename="` + asciiName(raw.Name) + `"`
				if asciiName(raw.Name) != raw.Name { // INB-30: the real name for browsers that read it (RFC 6266)
					disp += `; filename*=UTF-8''` + url.PathEscape(raw.Name)
				}
				w.Header().Set("content-disposition", disp)
				w.Header().Set("content-security-policy", "default-src 'none'; sandbox")
				if raw.Private {
					w.Header().Set("cache-control", "private, no-store")
				}
			}
			if raw.CSP != "" {
				w.Header().Set("content-security-policy", raw.CSP)
				w.Header().Del("content-disposition")
			}
			w.Header().Set("x-content-type-options", "nosniff")
			w.Write([]byte(raw.Body))
			return
		}
		send(200, out)
		return
	}
	bad(404, "not found")
}

func main() {
	db, err := openDB(env("DB_PATH", "app.db"))
	if err != nil {
		log.Fatal(err)
	}
	a := &App{db: db, clock: &Clock{}, test: os.Getenv("TEST_MODE") == "1"}
	a.adapters = newAdapters(a)
	a.seedUsers()
	a.reconcile()
	srv := &http.Server{Addr: "0.0.0.0:" + env("PORT", "8080"), Handler: &Server{a: a, routes: a.routes()}}
	tick := time.NewTicker(30 * time.Second)
	go func() {
		for range tick.C {
			if a.test {
				continue
			}
			func() {
				defer func() {
					if r := recover(); r != nil {
						log.Printf("worker: %v", r)
					}
				}()
				a.tick(context.Background())
			}()
			func() { // INB-29, review: a failure in the timers above never stops reading the mailbox
				defer func() {
					if r := recover(); r != nil {
						log.Printf("mailbox worker: %v", r)
					}
				}()
				a.pollMailAuto(context.Background())
			}()
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, syscall.SIGINT)
	go func() {
		<-stop
		tick.Stop()
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		srv.Shutdown(ctx)
	}()
	log.Printf("app listening on %s (test mode: %v)", srv.Addr, a.test)
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
	db.Close()
}

// ---- failed-login throttle: AUTH_FAIL_LIMIT failures per minute and client address (default 30) block that address for the rest of the minute.
func clientIP(req *http.Request) string {
	if os.Getenv("TRUST_PROXY") == "1" { // behind Caddy: the first X-Forwarded-For entry is the client
		if x := strings.TrimSpace(strings.Split(req.Header.Get("x-forwarded-for"), ",")[0]); x != "" {
			return x
		}
	}
	h, _, err := net.SplitHostPort(req.RemoteAddr)
	if err != nil {
		return req.RemoteAddr
	}
	return h
}

func (s *Server) failLimit() int {
	if n, err := strconv.Atoi(os.Getenv("AUTH_FAIL_LIMIT")); err == nil && n > 0 {
		return n
	}
	return 30
}

func (s *Server) recent(ip string) []time.Time {
	cut := time.Now().Add(-time.Minute)
	var keep []time.Time
	for _, t := range s.fails[ip] {
		if t.After(cut) {
			keep = append(keep, t)
		}
	}
	if len(keep) == 0 {
		delete(s.fails, ip)
	} else {
		s.fails[ip] = keep
	}
	return keep
}

func (s *Server) limited(ip string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.recent(ip)) >= s.failLimit()
}

func (s *Server) fail(ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fails == nil {
		s.fails = map[string][]time.Time{}
	}
	s.recent(ip)
	s.fails[ip] = append(s.fails[ip], time.Now())
}
