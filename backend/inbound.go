package main

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"
)

// ---- Unsolicited applications (inbound). A person or a mailbox hands over a message; a model (or, without one, plain rules)
// reads it and PROPOSES: what it is, who writes, which role fits, what is missing. A person accepts or dismisses.
// Nothing is created as a candidate, and nothing is sent, before a person accepts. The model never sees names or contact data (NFR-15)
// and nothing is read from age, photo, nationality or family status (NFR-9).

var (
	reEmailAny  = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}`)
	rePhoneAny  = regexp.MustCompile(`(?:\+|00)?\d[\d /().\-]{7,}\d`)
	reURLAny    = regexp.MustCompile(`https?://\S+`)
	reMFAWord   = regexp.MustCompile(`(?i)\bmfa\b|\bzfa\b|medizinische[rn]? fachangestellte|arzthelfer|praxisassistent`)
	reDocWord   = regexp.MustCompile(`(?i)ärztin|ärzte|\barzt\b|facharzt|fachärztin|approbation|dr\.? med|assistenzarzt|oberarzt|weiterbildung`)
	reApplyWord = regexp.MustCompile(`(?i)bewerbung|bewerbe mich|bewerben|lebenslauf|interessiere mich|stelle als|\bcv\b|résumé|resume|application|apply|cover letter`)
	reInquiry   = regexp.MustCompile(`(?i)offene stellen|gibt es|hospitation|praktikum|ausbildungsplatz|famulatur|nachfrage|do you have|any openings`)
	reAgency    = regexp.MustCompile(`(?i)personalvermittlung|personaldienstleist|unser angebot für sie|werbung|backlink|seo|newsletter|unsubscribe|abmelden|gewinn|zeitarbeit|headhunter|we can supply|our candidates`)
	reLangs     = regexp.MustCompile(`(?i)\b(deutsch|englisch|russisch|hebräisch|hebraeisch|arabisch|türkisch|tuerkisch|polnisch|französisch|franzoesisch|spanisch|italienisch|german|english|russian|hebrew|arabic|turkish|polish|french|spanish|italian)\b(?:\s*(?:\(|:|-)?\s*([ABC][12]|muttersprache|fließend|fliessend|native|fluent))?`)
	reEnglish   = regexp.MustCompile(`(?i)\b(the|and|my|with|dear|regards|experience|am applying)\b`)
	reGerman    = regexp.MustCompile(`(?i)\b(und|ich|der|die|das|mit|sehr geehrte|grüße|gruesse|erfahrung|bewerbe)\b`)
	reClose     = regexp.MustCompile(`(?i)^(mit freundlichen grüßen|mit freundlichen gruessen|viele grüße|viele gruesse|beste grüße|freundliche grüße|herzliche grüße|best regards|kind regards|regards|sincerely|mfg|gruß|grüße|gruss|gruesse|danke)[,.!]*$`)
)

type inboundFacts struct {
	Kind      string   `json:"kind"` // application | inquiry | agency_or_spam | other
	Prof      string   `json:"prof"`
	Title     string   `json:"title"`
	Specialty string   `json:"specialty"`
	Employer  string   `json:"employer"`
	Town      string   `json:"town"`
	Languages string   `json:"languages"`
	Summary   string   `json:"summary"`
	Missing   []string `json:"missing"`
	// where a suggested profession came from (job, qualification, ad, answer) and the text it came from; a person confirms it
	ProfFrom string `json:"prof_from,omitempty"`
	ProfWhy  string `json:"prof_why,omitempty"`
}

// redactForModel removes what identifies the writer: addresses, numbers, links and every word of the name (NFR-15).
func redactForModel(text, name string) string {
	t := reEmailAny.ReplaceAllString(text, "[email]")
	t = reURLAny.ReplaceAllString(t, "[link]")
	t = rePhoneAny.ReplaceAllString(t, "[phone]")
	for _, w := range strings.Fields(name) {
		w = strings.Trim(w, ".,")
		if len([]rune(w)) >= 3 && !strings.EqualFold(w, "dr") && !strings.EqualFold(w, "med") {
			t = regexp.MustCompile(`(?i)\b`+regexp.QuoteMeta(w)+`\b`).ReplaceAllString(t, "[name]")
		}
	}
	if len(t) > 6000 {
		t = t[:6000]
	}
	return t
}

// contactFrom takes the sender fields first and the text second; the name falls back to the line after the closing greeting.
func contactFrom(b map[string]any, text string) (name, email, mobile string) {
	name, email, mobile = strings.TrimSpace(bs(b, "from_name")), strings.ToLower(strings.TrimSpace(bs(b, "from_email"))), strings.TrimSpace(bs(b, "from_mobile"))
	if email == "" {
		email = strings.ToLower(reEmailAny.FindString(text))
	}
	if mobile == "" {
		for _, m := range rePhoneAny.FindAllString(text, -1) {
			if d := reDigits.ReplaceAllString(m, ""); len(d) >= 9 && len(d) <= 15 {
				mobile = strings.TrimSpace(m)
				break
			}
		}
	}
	if name == "" {
		lines := strings.Split(text, "\n")
		for i, l := range lines {
			if reClose.MatchString(strings.TrimSpace(l)) {
				for _, n := range lines[i+1:] {
					if n = strings.TrimSpace(n); n != "" {
						if len(n) <= 60 && !strings.ContainsAny(n, "@:0123456789") {
							name = n
						}
						break
					}
				}
				break
			}
		}
	}
	return
}

func detectLang(text string) string {
	if len(reEnglish.FindAllString(text, -1)) > len(reGerman.FindAllString(text, -1)) {
		return "en"
	}
	return "de"
}

// rulesFacts is the fallback when no model is on or its answer is unusable.
func rulesFacts(text string) inboundFacts {
	text = ruleText(text) // INB-27: own words only, white space made one space
	f := inboundFacts{Kind: "other"}
	fl := fold(text)
	switch {
	case reAgency.MatchString(text) && !reApplyWord.MatchString(text):
		f.Kind = "agency_or_spam"
	case reApplyWord.MatchString(text):
		f.Kind = "application"
	case reInquiry.MatchString(text):
		f.Kind = "inquiry"
	}
	switch {
	case reMFAWord.MatchString(text) && !reDocWord.MatchString(text):
		f.Prof = "mfa"
	case reDocWord.MatchString(text):
		f.Prof = "doctor"
	case reMFAWord.MatchString(text):
		f.Prof = "mfa"
	}
	if f.Prof == "doctor" {
		for _, k := range sortedKeys(specialtyCanon) {
			for _, v := range specialtyCanon[k] {
				if strings.Contains(fl, v) {
					f.Specialty = k
					break
				}
			}
			if f.Specialty != "" {
				break
			}
		}
	}
	for _, p := range places {
		if strings.Contains(fl, fold(p.Name)) {
			f.Town = p.Name
			break
		}
	}
	seen := map[string]bool{}
	var ls []string
	for _, m := range reLangs.FindAllStringSubmatch(text, -1) {
		k := strings.ToLower(m[1])
		if !seen[k] {
			seen[k] = true
			l := strings.ToUpper(k[:1]) + k[1:]
			if m[2] != "" {
				l += " " + strings.ToUpper(m[2][:1]) + m[2][1:]
			}
			ls = append(ls, l)
		}
	}
	f.Languages = strings.Join(ls, ", ")
	return f
}

// modelFacts asks the model about the redacted text. Any failure or nonsense returns ok=false, and the rules answer instead.
func (a *App) modelFacts(r *Req, text, name string) (inboundFacts, bool, string) {
	if !a.llmOn() {
		return inboundFacts{}, false, ""
	}
	out, err := a.adapters.llmComplete(r.Ctx, "applications", `Read a message to a medical practice. Answer with JSON only: {"kind": "application"|"inquiry"|"agency_or_spam"|"other", "prof": "doctor"|"mfa"|"", "title": text, "specialty": text, "employer": text, "town": text, "languages": text, "summary": one short sentence in German, "missing": list of missing items among ["Approbation","Lebenslauf","Zeugnisse","Kontakt"]}. Use only what the text says. Never guess age, origin or family status.`, redactForModel(text, name), "applications")
	if err != nil {
		if _, blocked := err.(*Blocked); blocked {
			return inboundFacts{}, false, "blocked"
		}
		return inboundFacts{}, false, "fallback"
	}
	var f inboundFacts
	if jsonObject(out, &f) != nil || !(f.Kind == "application" || f.Kind == "inquiry" || f.Kind == "agency_or_spam" || f.Kind == "other") || (f.Prof != "" && f.Prof != "doctor" && f.Prof != "mfa") {
		return inboundFacts{}, false, "fallback"
	}
	cut := func(s string, n int) string {
		if len(s) > n {
			return s[:n]
		}
		return s
	}
	f.Title, f.Specialty, f.Employer, f.Town, f.Languages, f.Summary = cut(f.Title, 200), cut(f.Specialty, 200), cut(f.Employer, 200), cut(f.Town, 200), cut(f.Languages, 200), cut(f.Summary, 300)
	return f, true, ""
}

// suggestRole proposes an open role: the profession must fit, a matching specialty counts most.
func (a *App) suggestRole(f inboundFacts) (int64, string) {
	var best int64
	bestScore, reason := 0, ""
	for _, p := range a.all("SELECT id,title,requirements FROM position WHERE state='open' ORDER BY id") {
		hay := fold(str(p, "title") + " " + str(p, "requirements"))
		isMFA := strings.Contains(hay, "mfa") || strings.Contains(hay, "zfa") || strings.Contains(hay, "fachangestellte")
		if (f.Prof == "mfa") != isMFA {
			continue
		}
		s := 1
		why := "Beruf passt"
		if f.Specialty != "" {
			if c := canonSpecialty(f.Specialty); c != "" && (strings.Contains(hay, c) || anyOf(hay, specialtyCanon[c])) {
				s, why = 3, "Fachgebiet passt"
			}
		}
		if f.Town != "" && strings.Contains(hay, fold(f.Town)) {
			s++
			why += ", Ort passt"
		}
		if s > bestScore {
			best, bestScore, reason = num(p, "id"), s, why+": "+str(p, "title")
		}
	}
	return best, reason
}

func anyOf(hay string, words []string) bool {
	for _, w := range words {
		if strings.Contains(hay, w) {
			return true
		}
	}
	return false
}

func missingItems(f inboundFacts, text, email, mobile string, files []string, mailOnly bool) []string {
	out := []string{}
	t := fold(ruleText(text))
	docs := 0 // attachments that can hold a document (PDF, Word, a picture or scan)
	for _, x := range files {
		if reDocFile.MatchString(x) {
			docs++
		}
	}
	has := func(words ...string) bool {
		for _, w := range words {
			for _, x := range files {
				if strings.Contains(fold(x), w) {
					return true
				}
			}
		}
		for _, w := range words {
			if strings.Contains(t, w) {
				// INB-27: in a mail, a word in the text counts only when a document is really attached ("Lebenslauf anbei" with a
				// file "Scan_001.pdf"); "Lebenslauf folgt" with nothing attached stays missing
				return !mailOnly || docs > 0
			}
		}
		return false
	}
	if email == "" && mobile == "" {
		out = append(out, "Kontakt")
	}
	if !has("lebenslauf", "cv", "resume", "vita") {
		out = append(out, "Lebenslauf")
	}
	if f.Prof == "doctor" && !has("approbation") {
		out = append(out, "Approbation")
	}
	if f.Prof == "mfa" && !has("zeugnis", "ausbildung") {
		out = append(out, "Zeugnisse")
	}
	return out
}

var reDocFile = regexp.MustCompile(`(?i)\.(pdf|docx?|odt|rtf|jpe?g|png|heic|tiff?)$`)

func (a *App) inboundOr404(id any) Row {
	r := a.one("SELECT * FROM inbound WHERE id=?", id)
	if r == nil {
		bad(404, "application not found")
	}
	return r
}

func (a *App) inboundView(r Row) Row {
	out := a.inboundApply(r)
	var ex any = map[string]any{}
	json.Unmarshal([]byte(str(out, "extracted")), &ex)
	out["extracted"] = ex
	var ms any = []any{}
	json.Unmarshal([]byte(str(out, "missing")), &ms)
	out["missing"] = ms
	// INB-11: the number for the WhatsApp button, from the corrected contact; none for a landline, an unclear number or anyone on the
	// do-not-contact list. lang: the language of the message, for the button's text.
	if str(out, "state") == "accepted" { // INB-17: what stands in the way of undoing the accept (empty: it can be undone)
		bl := a.undoBlockers(r)
		if bl == nil {
			bl = []string{}
		}
		out["undo_block"] = bl
	}
	out["wa_number"] = ""
	out["mail_ok"] = str(out, "from_email") != "" && !a.suppressed(str(out, "from_email"), str(out, "from_mobile")) // INB-20: a mail link only then
	if n := waNumber(str(out, "from_mobile")); n != "" && !a.suppressed(str(out, "from_email"), str(out, "from_mobile")) {
		out["wa_number"] = n
	}
	out["lang"] = detectLang(str(out, "text"))
	// INB-22: whether the smart search can act for this row, why not, and its rough cost before the click
	out["smart_why"], out["smart_est_cents"] = a.smartWhy(out), math.Round(a.smartEst()*100)/100
	out["rki_decided"] = rkiDecided(r) // INB-25: shown in its own list, left out of the open counts
	// INB-27: the person's own words and the quoted old message, folded away in the view; the stored text stays as it came
	own, quoted := splitQuoted(str(out, "text"))
	out["own_text"], out["quoted"] = own, quoted
	out["files"] = a.filesOf("inbound_id", num(r, "id")) // INB-30: attachments as listed (name, type, size), never their content
	return out
}

func (a *App) routesInbound() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	// A message arrives (pasted by staff, or handed over by a mailbox or form). It is read and stored as "new". Nothing is sent.
	add("POST", "/api/applications/inbound", ANY, func(r *Req) any {
		return a.ingestInbound(r, r.Body, "", "")
	})

	add("GET", "/api/applications", ANY, func(r *Req) any {
		q, args := "SELECT * FROM inbound", []any{}
		if s := r.Q.Get("state"); s != "" && s != "all" {
			q += " WHERE state=?"
			args = append(args, s)
		} else if s == "" {
			q += " WHERE state='new'"
		}
		out := []Row{}
		for _, x := range a.all(q+" ORDER BY id", args...) {
			out = append(out, a.inboundView(x))
		}
		return out
	})
	add("GET", "/api/applications/:id", ANY, func(r *Req) any { return a.inboundView(a.inboundOr404(r.P["id"])) })
	// INB-11: a person opened WhatsApp for this applicant. Nothing was sent by the app; the state and every clock stay as they are.
	// The audit holds the application id only: no number, no text.
	add("POST", "/api/applications/:id/whatsapp-opened", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		sid, _ := r.Body["sender_id"].(float64) // SET-20: who it was written as, kept in the audit (a copy of the name)
		snap, _ := a.senderSnapshot(int64(sid))
		a.audit(actor(r), "whatsapp_opened", Row{"application": num(in, "id"), "sender_id": snap["id"], "sender_name": snap["name"]})
		return Row{"ok": true}
	})

	// INB-20: a person opened Gmail (or the mail program) with a draft to this applicant. Nothing was sent by the app; the state stays.
	// The audit holds the application id and the sender only: no address, no text.
	add("POST", "/api/applications/:id/mail-opened", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		eff := a.inboundApply(in)
		if str(eff, "from_email") == "" {
			bad(409, "no email address")
		}
		if a.suppressed(str(eff, "from_email"), str(eff, "from_mobile")) {
			bad(409, "on the do-not-contact list")
		}
		how := bs(r.Body, "how")
		if how != "gmail" && how != "mailto" {
			bad(400, "how must be gmail or mailto")
		}
		sid, _ := r.Body["sender_id"].(float64)
		snap, _ := a.senderSnapshot(int64(sid))
		a.run("UPDATE inbound SET mail_opened_at=?, mail_opened_how=? WHERE id=?", a.clock.ISO(), how, num(in, "id"))
		a.audit(actor(r), "mail_opened", Row{"application": num(in, "id"), "how": how, "sender_id": snap["id"], "sender_name": snap["name"]})
		return Row{"ok": true, "mail_opened_at": a.clock.ISO()}
	})

	// A person accepts: the candidate is created (lawful basis: the application itself), the role is assigned, and a thank-you is DRAFTED. It is sent only when a person approves it.
	add("POST", "/api/applications/:id/accept", ANY, func(r *Req) any {
		in := a.inboundApply(a.inboundOr404(r.P["id"])) // corrected values where a person fixed them; the stored original stays as it is
		if str(in, "state") != "new" {
			bad(409, "already decided")
		}
		var f inboundFacts
		json.Unmarshal([]byte(str(in, "extracted")), &f)
		name := strings.TrimSpace(bs(r.Body, "name"))
		if name == "" {
			name = str(in, "from_name")
		}
		if name == "" {
			bad(400, "name is needed: the text gave none")
		}
		email, mobile := str(in, "from_email"), str(in, "from_mobile")
		if v, has := r.Body["email"]; has {
			email, _ = v.(string)
		}
		if v, has := r.Body["mobile"]; has {
			mobile, _ = v.(string)
		}
		if email == "" && mobile == "" {
			bad(400, "a contact (email or mobile) is needed")
		}
		prof := bs(r.Body, "prof")
		if prof == "" {
			prof = str(in, "prof")
		}
		if prof != "doctor" && prof != "mfa" {
			bad(400, "prof must be doctor or mfa")
		}
		var role any = in["suggested_role_id"]
		if v, has := r.Body["role_id"]; has {
			role = nil
			if v != nil {
				role = num(a.posOr404(v), "id")
			}
		}
		lang := detectLang(str(in, "text"))
		id := newCandidateRow(a, name, prof, email, mobile, lang, "inbound:"+str(in, "channel"), rid(), false, nil)
		a.run("UPDATE candidate SET state='applied', legal_basis='application', badges='[\"inbound\"]', info_due_at=?, title=?, specialty=?, employer=?, town=?, languages=?, notes=? WHERE id=?",
			iso(a.clock.Now().AddDate(0, 0, 7)), f.Title, f.Specialty, f.Employer, f.Town, f.Languages, f.Summary, id)
		a.run("INSERT INTO reply(candidate_id,channel,text,intent,confidence,created_at) VALUES (?,?,?,?,?,?)", id, str(in, "channel"), str(in, "text"), "interested", 1.0, a.clock.ISO())
		if role != nil {
			a.run("INSERT OR IGNORE INTO candidate_position VALUES (?,?)", id, role)
		}
		var mid int64
		if bb(r.Body, "ack") || r.Body["ack"] == nil {
			c := a.one("SELECT * FROM candidate WHERE id=?", id)
			body := a.draft(c, "ack")
			var ms []string
			json.Unmarshal([]byte(str(in, "missing")), &ms)
			var need []string
			for _, m := range ms {
				if m != "Kontakt" {
					need = append(need, m)
				}
			}
			if len(need) > 0 {
				if lang == "en" {
					body += " Please send us: " + strings.Join(need, ", ") + "."
				} else {
					body += " Bitte schicken Sie uns noch: " + strings.Join(need, ", ") + "."
				}
			}
			mid = a.run("INSERT INTO message(candidate_id,position_id,kind,channel,body,state,created_at) VALUES (?,?,?,?,?,'draft',?)", id, role, "ack", channelOf(c), body, a.clock.ISO())
		}
		a.run("UPDATE inbound SET state='accepted', candidate_id=?, decided_by=?, decided_at=? WHERE id=?", id, uid(r), a.clock.ISO(), num(in, "id"))
		a.audit(actor(r), "inbound_accepted", Row{"id": num(in, "id"), "candidate": id})
		return Row{"candidate_id": id, "ack_message_id": mid, "role_id": role}
	})

	add("POST", "/api/applications/:id/dismiss", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		if str(in, "state") != "new" {
			bad(409, "already decided")
		}
		reason := bs(r.Body, "reason")
		if reason != "not_suitable" && reason != "spam" && reason != "duplicate" && reason != "other" {
			bad(400, "reason must be not_suitable, spam, duplicate or other")
		}
		// every reason, spam included, only marks the row: nothing is erased here, so a mistake can be put back. The retention period
		// purges dismissed rows later (inboundRetention).
		a.run("UPDATE inbound SET state='dismissed', dismiss_reason=?, decided_by=?, decided_at=? WHERE id=?", reason, uid(r), a.clock.ISO(), num(in, "id"))
		a.audit(actor(r), "inbound_dismissed", Row{"id": num(in, "id"), "reason": reason})
		return Row{"ok": true}
	})

	// Put back: a dismissed application returns to the undecided list. Not after it was purged; not when the contact is on the
	// do-not-contact list now.
	add("POST", "/api/applications/:id/restore", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		if str(in, "state") != "dismissed" {
			bad(409, "only a dismissed application can be put back")
		}
		eff := a.inboundApply(in)
		if a.suppressed(str(eff, "from_email"), str(eff, "from_mobile")) {
			bad(409, "on the do-not-contact list")
		}
		a.run("UPDATE inbound SET state='new', dismiss_reason=NULL, decided_by=NULL, decided_at=NULL WHERE id=? AND state='dismissed'", num(in, "id"))
		a.audit(actor(r), "inbound_restored", Row{"id": num(in, "id"), "was": str(in, "dismiss_reason")})
		return a.inboundView(a.inboundOr404(num(in, "id")))
	})
	return append(rs, a.routesRkiDecided()...)
}

// inboundTimers: a message that waits longer than the allowed time raises one alert (a slow reply loses the person).
func (a *App) inboundTimers() {
	x := a.clock.Now()
	for left := a.settingInt("inbound_sla_days", 1); left > 0; { // back by business days
		x = x.Add(-24 * time.Hour)
		if isBusinessDay(x) {
			left--
		}
	}
	cut := iso(x)
	// INB-25: not for someone decided in recruiting.ki (if they come back to the open list, the alert follows then)
	for _, x := range a.all("SELECT id,from_name FROM inbound t WHERE state='new' AND alerted=0 AND created_at<=? AND NOT "+rkiDecidedSQL("t"), cut) {
		a.run("INSERT INTO alert(kind,text,candidate_id,created_at,inbound_id) VALUES ('inbound_waiting',?,0,?,?)", "Application waiting for a decision: "+str(x, "from_name"), a.clock.ISO(), num(x, "id"))
		a.run("UPDATE inbound SET alerted=1 WHERE id=?", num(x, "id"))
	}
}

// inboundRetention: a dismissed application (not suitable, spam, duplicate, other) keeps its data no longer than the retention period
// (setting retention_months, default 6); then text, contact, facts and corrections are erased and the row stays only as "purged".
func (a *App) inboundRetention() int {
	cut := iso(a.clock.Now().AddDate(0, -a.retentionMonths(), 0))
	a.run("DELETE FROM inbound_fix WHERE inbound_id IN (SELECT id FROM inbound WHERE state='dismissed' AND decided_at<=?)", cut)
	// INB-28: automatic mail nobody moved to the open list is kept no longer than the retention period either; attachments' list too
	a.run("DELETE FROM mail_file WHERE inbound_id IN (SELECT id FROM inbound WHERE (state='dismissed' AND decided_at<=?) OR (state='auto' AND created_at<=?))", cut, cut)
	a.run("UPDATE inbound SET state='dismissed', dismiss_reason='automatic', decided_at=created_at WHERE state='auto' AND created_at<=?", cut)
	n := int(a.changes("UPDATE inbound SET state='purged', text='', from_name='', from_email='', from_mobile='', subject='', extracted='{}', summary='', comment=NULL, comment_by=NULL, comment_at=NULL, rki_status=NULL, rki_status_type=NULL, rki_status_at=NULL WHERE state='dismissed' AND decided_at<=?", cut))
	if n > 0 {
		a.audit("system:retention", "inbound_purged", Row{"count": n})
	}
	return n
}

var _ = fmt.Sprintf

// ingestInbound is the one entry point for every way a message arrives (pasted, mailbox, form, another system). source and ext identify a
// message from another system ("recruiting.ki", its applicant id); the same pair is never stored twice.
func (a *App) ingestInbound(r *Req, body map[string]any, source, ext string) Row {
	text := strings.TrimSpace(bs(body, "text"))
	if text == "" || len(text) > 20000 {
		bad(400, "text: 1 to 20000 characters")
	}
	who := actor(r)
	var srcArg, extArg any
	if source != "" {
		who, srcArg = "source:"+source, source
		if ext != "" {
			extArg = ext
			if old := a.one("SELECT * FROM inbound WHERE source=? AND ext_id=?", source, ext); old != nil { // the same message again: nothing new
				out := a.inboundView(old)
				out["duplicate"] = true
				return out
			}
		}
	}
	ch := bs(body, "channel")
	if ch == "" {
		ch = "email"
	}
	if ch != "email" && ch != "whatsapp" && ch != "web" && ch != "post" {
		bad(400, "channel must be email, whatsapp, web or post")
	}
	name, email, mobile := contactFrom(body, text)
	if a.suppressed(email, mobile) { // the person asked not to be contacted: keep nothing but the fact
		a.audit(who, "inbound_suppressed", Row{"channel": ch})
		return Row{"state": "suppressed", "id": nil}
	}
	var files []string
	if l, ok := body["attachments"].([]any); ok {
		for _, x := range l {
			if s, ok := x.(string); ok {
				files = append(files, s)
			}
		}
	}
	own, _ := splitQuoted(text)
	facts, viaModel, note := a.modelFacts(r, own, name)
	if !viaModel {
		facts = rulesFacts(text)
	}
	if bs(body, "kind_hint") == "application" && facts.Kind != "agency_or_spam" { // the source says so: someone who answered a job ad applied
		facts.Kind = "application"
	}
	prof := facts.Prof
	if h := bs(body, "prof_hint"); h == "doctor" || h == "mfa" { // the source knows better than the text (e.g. the job applied for)
		prof, facts.ProfFrom, facts.ProfWhy = h, bs(body, "prof_from"), bs(body, "prof_why")
	}
	if prof == "" {
		prof = rulesFacts(text).Prof
	}
	facts.Prof = prof
	facts.Missing = missingItems(facts, text, email, mobile, files, bb(body, "mail_only")) // a model cannot see the attachments, so this is always computed here
	var role int64
	reason := ""
	if facts.Kind == "application" || facts.Kind == "inquiry" {
		role, reason = a.suggestRole(facts)
	}
	ex, _ := json.Marshal(facts)
	ms, _ := json.Marshal(facts.Missing)
	var roleArg any
	if role > 0 {
		roleArg = role
	}
	ai := 0
	if viaModel {
		ai = 1
	}
	// INB-28: automatic mail stays in the open list when it reads as an application (job portals send from noreply); everything
	// else automatic goes to the collapsed list "Automatic emails", not counted, and can be moved to the open list
	state, autoArg := "new", any(nil)
	if bb(body, "auto") {
		autoArg = 1
		if facts.Kind != "application" {
			state = "auto"
		}
	}
	id := a.run(`INSERT INTO inbound(source,ext_id,channel,from_name,from_email,from_mobile,subject,text,kind,prof,extracted,summary,missing,suggested_role_id,role_reason,ai,state,auto,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		srcArg, extArg, ch, name, email, mobile, bs(body, "subject"), text, facts.Kind, prof, string(ex), facts.Summary, string(ms), roleArg, reason, ai, state, autoArg, a.clock.ISO())
	out := a.inboundView(a.one("SELECT * FROM inbound WHERE id=?", id))
	out["model_note"] = note
	// a message from someone we already know joins that person's history and does not make a second record
	var known Row
	if email != "" {
		known = a.one("SELECT * FROM candidate WHERE lower(email)=?", email)
	}
	if known == nil && mobile != "" {
		for _, c := range a.all("SELECT * FROM candidate WHERE mobile IS NOT NULL") {
			if mobileNorm(str(c, "mobile")) == mobileNorm(mobile) {
				known = c
				break
			}
		}
	}
	if known != nil && state == "new" {
		cid := num(known, "id")
		a.run("INSERT INTO reply(candidate_id,channel,text,intent,confidence,created_at) VALUES (?,?,?,?,?,?)", cid, ch, text, "unknown", 0.0, a.clock.ISO())
		// review: the message is new for a person: it waits in "To review" on Replies like any reply (it was only an alert before)
		a.run("INSERT OR IGNORE INTO task(candidate_id,kind,state,created_at) VALUES (?,?,?,?)", cid, "review_reply", "open", a.clock.ISO())
		a.run("UPDATE inbound SET state='linked', candidate_id=? WHERE id=?", cid, id)
		a.alert("inbound_known", "Message from a known person: "+str(known, "name"), cid)
		out["state"], out["candidate_id"] = "linked", cid
	}
	a.audit(who, "inbound_received", Row{"id": id, "kind": facts.Kind, "ai": ai, "source": source})
	return out
}
