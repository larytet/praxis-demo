package main

import (
	"encoding/json"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

// SET-22: message templates in their own Settings tab. Ready-made templates (the three the engine uses for automatic messages, and
// three for Replies) keep their text in the table `template` (kind, lang), so saved texts are taken over; the owner's own templates
// are in `own_template`. Own templates are never sent automatically: only first, follow and ack are used by the engine.

var tplKinds = []string{"first", "follow", "ack", "docs", "call", "reject"}
var tplAuto = map[string]bool{"first": true, "follow": true, "ack": true} // used by automatic messages, follow-ups and approvals
var tplNames = map[string][2]string{
	"first": {"Erstnachricht", "First message"}, "follow": {"Nachfassen", "Follow-up"}, "ack": {"Dank nach Übernahme", "Thank-you after accepting"},
	"docs": {"Unterlagen fehlen", "Documents missing"}, "call": {"Einladung zum Telefonat", "Invitation to a call"}, "reject": {"Freundliche Absage", "Polite rejection"},
}

// placeholders: the automatic kinds know only the person, the practice and the signature; templates used on Replies also the role
// and the missing documents
var tplPhAuto = []string{"name", "clinic", "signature"}
var tplPhAll = []string{"name", "clinic", "signature", "role", "missing"}

func tplDefault(kind, lang string) string {
	if tplAuto[kind] {
		return draftFor(Row{"name": "{{name}}", "lang": lang}, kind)
	}
	en := lang == "en"
	switch kind {
	case "docs":
		if en {
			return "Hello {{name}},\n\nthank you for your application as {{role}}. To review it, we still need: {{missing}}; please send it to us by email.\n\nKind regards\n{{signature}}"
		}
		return "Guten Tag {{name}},\n\nvielen Dank für Ihre Bewerbung als {{role}}. Damit wir sie prüfen können, fehlt uns noch: {{missing}}; bitte senden Sie uns die Unterlagen per E-Mail.\n\nMit freundlichen Grüßen\n{{signature}}"
	case "call":
		if en {
			return "Hello {{name}},\n\nthank you for your application as {{role}}. We would like to get to know you in a short phone call. When can we reach you?\n\nKind regards\n{{signature}}"
		}
		return "Guten Tag {{name}},\n\nvielen Dank für Ihre Bewerbung als {{role}}. Wir würden Sie gern in einem kurzen Telefonat kennenlernen. Wann sind Sie gut erreichbar?\n\nMit freundlichen Grüßen\n{{signature}}"
	case "reject":
		if en {
			return "Hello {{name}},\n\nthank you for your application as {{role}} and your interest in {{clinic}}. After careful consideration we have decided on other applicants. We wish you all the best.\n\nKind regards\n{{signature}}"
		}
		return "Guten Tag {{name}},\n\nvielen Dank für Ihre Bewerbung als {{role}} und Ihr Interesse an {{clinic}}. Nach sorgfältiger Prüfung haben wir uns für andere Bewerbungen entschieden. Wir wünschen Ihnen alles Gute.\n\nMit freundlichen Grüßen\n{{signature}}"
	}
	return ""
}

var reTplLink = regexp.MustCompile(`(?i)(https?://|www\.)`)
var reTplTag = regexp.MustCompile(`<\s*/?\s*[a-zA-Z!]`)

// tplCheck: the rules for a template text in one language; "" is allowed only when empty is (own templates, one language alone)
func tplCheck(body string, allowed []string, emptyOK bool) string {
	if body == "" {
		if emptyOK {
			return ""
		}
		return "the text must not be empty"
	}
	if n := utf8.RuneCountInString(body); n < 20 || n > 2000 {
		return "the text must have 20 to 2000 characters"
	}
	if reTplLink.MatchString(body) {
		return "no links in a template; the engine adds the opt-out link itself"
	}
	if reTplTag.MatchString(body) {
		return "no HTML in a template"
	}
	ok := map[string]bool{}
	for _, p := range allowed {
		ok[p] = true
	}
	for _, m := range rePlaceholder.FindAllStringSubmatch(body, -1) {
		if !ok[strings.TrimSpace(m[1])] {
			return "unknown placeholder {{" + m[1] + "}}; allowed are {{" + strings.Join(allowed, "}}, {{") + "}}"
		}
	}
	return ""
}

var reTplSpaced = regexp.MustCompile(`\{\{\s*([a-z]+)\s*\}\}`)

// tplClean: line ends, outer spaces, and "{{ name }}" written as "{{name}}" (the engine fills only that form)
func tplClean(s string) string {
	return reTplSpaced.ReplaceAllString(strings.TrimSpace(strings.ReplaceAll(s, "\r\n", "\n")), "{{$1}}")
}

func tplName(s string) (string, bool) {
	s = strings.TrimSpace(s)
	return s, s != "" && !strings.ContainsAny(s, "\n\r<>") && utf8.RuneCountInString(s) <= 80
}

func (a *App) tplReady() []Row {
	out := []Row{}
	for _, kind := range tplKinds {
		x := Row{"kind": kind, "auto": tplAuto[kind], "name_de": tplNames[kind][0], "name_en": tplNames[kind][1]}
		for _, lang := range []string{"de", "en"} {
			def := tplDefault(kind, lang)
			body, over := def, false
			if t := a.one("SELECT body FROM template WHERE kind=? AND lang=?", kind, lang); t != nil {
				body, over = str(t, "body"), true
			}
			x[lang] = Row{"body": body, "default": def, "overridden": over}
		}
		out = append(out, x)
	}
	return out
}

// ---- turning a pasted message into a template: what our own code recognises is replaced before anything leaves the server

var reTplMail = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}`)
var reTplURL = regexp.MustCompile(`(?i)\b(?:https?://|www\.)[^\s<>"]+`)
var reTplPhone = regexp.MustCompile(`(?:\+|\b0)[0-9][0-9 ()/\-.]{6,}[0-9]`)
var reTplGreet = regexp.MustCompile(`(?im)^(\s*(?:liebe|lieber|hallo|guten tag|sehr geehrte|sehr geehrter|dear|hello|hi)(?:\s+(?:frau|herr|dr|prof|mr|ms|mrs)\.?)*)\s+([^\n,!:]{2,60})([,!:]|$)`)
var reTplClose = regexp.MustCompile(`(?im)^\s*(mit freundlichen grüßen|freundliche grüße|viele grüße|beste grüße|herzliche grüße|liebe grüße|kind regards|best regards|regards|best wishes|sincerely)\s*,?\s*$`)

type tplRedacted struct {
	Text     string
	Replaced []string // kinds of what was replaced, for the person (no values)
}

// tplRedact: emails, links, phone numbers, the greeting name, known applicants' and candidates' names, practice and sender names and
// the signature. Names the app does not know may stay; the page says so.
func (a *App) tplRedact(text string) tplRedacted {
	seen := map[string]bool{}
	note := func(k string) { seen[k] = true }
	t := text
	if reTplURL.MatchString(t) {
		t = reTplURL.ReplaceAllString(t, "")
		note("link")
	}
	if reTplMail.MatchString(t) {
		t = reTplMail.ReplaceAllString(t, "")
		note("email")
	}
	if reTplPhone.MatchString(t) {
		t = reTplPhone.ReplaceAllString(t, "")
		note("phone")
	}
	// the signature: everything after a closing line becomes {{signature}}
	if loc := reTplClose.FindStringIndex(t); loc != nil {
		t = strings.TrimRight(t[:loc[1]], " \t") + "\n{{signature}}"
		note("signature")
	}
	// practice and sender names
	names := []string{}
	if v, has := a.setting("practice_name"); has {
		if s, ok := v.(string); ok {
			names = append(names, s)
		}
	}
	for _, s := range a.all("SELECT name FROM sender") {
		names = append(names, str(s, "name"))
	}
	for _, n := range longestFirst(names) {
		if n = strings.TrimSpace(n); utf8.RuneCountInString(n) >= 3 && strings.Contains(strings.ToLower(t), strings.ToLower(n)) {
			t = replaceFold(t, n, "{{clinic}}")
			note("practice")
		}
	}
	// the greeting name
	if m := reTplGreet.FindStringSubmatchIndex(t); m != nil {
		t = t[:m[3]] + " {{name}}" + t[m[6]:]
		note("name")
	}
	// known applicants and candidates
	people := []string{}
	for _, r := range a.all("SELECT name FROM candidate WHERE name<>''") {
		people = append(people, str(r, "name"))
	}
	for _, r := range a.all("SELECT from_name FROM inbound WHERE state<>'purged' AND from_name<>''") {
		people = append(people, str(r, "from_name"))
	}
	for _, r := range a.all("SELECT value FROM inbound_fix WHERE field='name' AND value<>''") { // names corrected by hand
		people = append(people, str(r, "value"))
	}
	for _, n := range longestFirst(people) {
		n = strings.TrimSpace(n)
		if utf8.RuneCountInString(n) < 4 || !strings.Contains(n, " ") {
			continue // one word alone could be anything
		}
		if strings.Contains(strings.ToLower(t), strings.ToLower(n)) {
			t = replaceFold(t, n, "{{name}}")
			note("name")
		}
	}
	t = regexp.MustCompile(`[ \t]{2,}`).ReplaceAllString(t, " ")
	t = regexp.MustCompile(`\n{3,}`).ReplaceAllString(strings.TrimSpace(t), "\n\n")
	out := tplRedacted{Text: t}
	for _, k := range []string{"name", "practice", "signature", "email", "phone", "link"} {
		if seen[k] {
			out.Replaced = append(out.Replaced, k)
		}
	}
	if out.Replaced == nil {
		out.Replaced = []string{}
	}
	return out
}

func longestFirst(l []string) []string {
	c := append([]string{}, l...)
	sort.SliceStable(c, func(i, j int) bool { return utf8.RuneCountInString(c[i]) > utf8.RuneCountInString(c[j]) })
	return c
}

func replaceFold(s, old, repl string) string {
	return regexp.MustCompile(`(?i)`+regexp.QuoteMeta(old)).ReplaceAllLiteralString(s, repl)
}

// tplSafe: an answer is data too: no HTML, no links, only known placeholders (others are dropped), length limits
func tplSafe(body string) string {
	body = regexp.MustCompile(`<[^>]*>`).ReplaceAllString(body, "")
	body = reTplURL.ReplaceAllString(body, "")
	body = rePlaceholder.ReplaceAllStringFunc(body, func(p string) string {
		k := strings.TrimSpace(strings.Trim(p, "{}"))
		for _, ok := range tplPhAll {
			if k == ok {
				return "{{" + k + "}}"
			}
		}
		return ""
	})
	body = strings.TrimSpace(body)
	if r := []rune(body); len(r) > 2000 {
		body = string(r[:2000])
	}
	return body
}

const tplSystem = `You turn one message that a medical practice in Germany wrote to a job applicant into a reusable template.
Replace the applicant's name with {{name}}, the practice's name with {{clinic}}, the signature block (the lines after the closing
greeting) with {{signature}}, the job title the person applied for with {{role}} and a list of missing documents with {{missing}}.
Remove or make general every other personal or one-off detail: dates, times, phone numbers, addresses, places, and any health or
family detail. Keep the wording otherwise close to the original and in its language. Never add links or HTML.
Propose a short name for the template (at most 6 words) in the message's language. Answer only with this JSON:
{"name":"…","body":"…"}`

type tplResult struct {
	Name     string   `json:"name"`
	Body     string   `json:"body"`
	Lang     string   `json:"lang"`
	AI       bool     `json:"ai"`
	Why      string   `json:"why"` // why the rules made it: ai_off, no_key, limit, failed, "" (the AI made it)
	Cents    float64  `json:"cost_cents"`
	Est      float64  `json:"est_cents"`
	Replaced []string `json:"replaced"`
}

func (a *App) tplEst() float64 { return aiCost(a.aiModel(), 3000, 0, 0, 3000, 0) }

// tplWhy: why the AI cannot be used for this ("" = it can)
func (a *App) tplWhy() string {
	switch {
	case a.settingInt("use_llm", 0) != 1:
		return "ai_off"
	case !a.llmAvailable():
		return "no_key"
	case a.spent("llm")+a.tplEst() > a.aiLimitCents():
		return "limit"
	}
	return ""
}

// tplByRules: the simple conversion by our own rules (name, practice, signature, contact details)
func tplByRules(red tplRedacted, lang string) tplResult {
	n := map[bool]string{true: "Template from a message", false: "Vorlage aus Nachricht"}[lang == "en"]
	return tplResult{Name: n, Body: tplSafe(red.Text), Lang: lang, Replaced: red.Replaced}
}

func (a *App) routesTemplates() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("GET", "/api/msg-templates", ANY, func(r *Req) any {
		own := a.all("SELECT id,name,body_de,body_en,created_by,created_at,updated_by,updated_at FROM own_template ORDER BY lower(name), id")
		return Row{"ready": a.tplReady(), "own": own, "placeholders": Row{"auto": tplPhAuto, "all": tplPhAll},
			"ai": Row{"why": a.tplWhy(), "est_cents": a.tplEst()}}
	})
	ownBody := func(r *Req) (string, string, string) {
		name, ok := tplName(bs(r.Body, "name"))
		if !ok {
			bad(400, "name: one line, 1 to 80 characters")
		}
		de, en := tplClean(bs(r.Body, "body_de")), tplClean(bs(r.Body, "body_en"))
		if de == "" && en == "" {
			bad(400, "write the text in at least one language")
		}
		for _, b := range []string{de, en} {
			if why := tplCheck(b, tplPhAll, true); why != "" {
				bad(400, why)
			}
		}
		return name, de, en
	}
	add("POST", "/api/own-templates", OWNER, func(r *Req) any {
		name, de, en := ownBody(r)
		id := a.run("INSERT INTO own_template(name,body_de,body_en,created_by,created_at,updated_by,updated_at) VALUES (?,?,?,?,?,?,?)", name, de, en, actor(r), a.clock.ISO(), actor(r), a.clock.ISO())
		a.audit(actor(r), "template_own_created", Row{"id": id})
		return a.one("SELECT * FROM own_template WHERE id=?", id)
	})
	add("PUT", "/api/own-templates/:id", OWNER, func(r *Req) any {
		if a.one("SELECT id FROM own_template WHERE id=?", r.P["id"]) == nil {
			bad(404, "no such template")
		}
		name, de, en := ownBody(r)
		a.run("UPDATE own_template SET name=?, body_de=?, body_en=?, updated_by=?, updated_at=? WHERE id=?", name, de, en, actor(r), a.clock.ISO(), r.P["id"])
		a.audit(actor(r), "template_own_updated", Row{"id": r.P["id"]})
		return a.one("SELECT * FROM own_template WHERE id=?", r.P["id"])
	})
	add("DELETE", "/api/own-templates/:id", OWNER, func(r *Req) any {
		if a.changes("DELETE FROM own_template WHERE id=?", r.P["id"]) == 0 {
			bad(404, "no such template")
		}
		a.audit(actor(r), "template_own_deleted", Row{"id": r.P["id"]})
		return Row{"ok": true}
	})

	// "Turn message into template": the pasted text is only used for this answer; it is not stored, audited or logged.
	add("POST", "/api/templates/from-message", OWNER, func(r *Req) any {
		text := tplClean(bs(r.Body, "text"))
		if n := utf8.RuneCountInString(text); n < 10 || n > 8000 {
			bad(400, "paste a message of 10 to 8000 characters")
		}
		lang := detectLang(text)
		if lang != "en" {
			lang = "de"
		}
		red := a.tplRedact(text)
		why := a.tplWhy()
		res := tplByRules(red, lang)
		res.Est = a.tplEst()
		if why == "" {
			a.smartMu.Lock()
			if a.tplBusy {
				a.smartMu.Unlock()
				bad(409, "a conversion is running")
			}
			a.tplBusy = true
			a.smartMu.Unlock()
			defer func() { a.smartMu.Lock(); a.tplBusy = false; a.smartMu.Unlock() }()
			sys, user := aiData("template", tplSystem, red.Text)
			out, err := a.aiCall(r.Ctx, "template", sys, user, "template:"+strconv.FormatInt(a.clock.Now().Unix(), 10), 3000, "low")
			res.Cents = out.Cents
			var got struct{ Name, Body string }
			txt := out.Text
			if i, j := strings.Index(txt, "{"), strings.LastIndex(txt, "}"); err == nil && i >= 0 && j > i && json.Unmarshal([]byte(txt[i:j+1]), &got) == nil && strings.TrimSpace(got.Body) != "" {
				body := tplSafe(got.Body)
				name, ok := tplName(tplSafe(got.Name))
				if !ok {
					name = res.Name
				}
				if tplCheck(body, tplPhAll, false) == "" {
					res.Body, res.Name, res.AI = body, name, true
				} else {
					why = "failed"
				}
			} else {
				why = "failed"
				if e, ok := err.(*Blocked); ok && e.Reason == "budget_exceeded" {
					why = "limit"
				}
			}
		}
		res.Why = why
		a.audit(actor(r), "template_from_message", Row{"ai": res.AI, "why": why, "cost_cents": res.Cents, "replaced": red.Replaced})
		return res
	})
	return rs
}
