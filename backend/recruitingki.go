package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
)

// ---- recruiting.ki connector (spec SET-16, INB-8). The practice's existing recruiting software hands over applicants; here they arrive as
// PROPOSALS in the applications inbox, with the source shown, and follow the same rules as a pasted message (INB-1..6). Nothing becomes a
// candidate before a person accepts. Ads, campaigns and funnels stay in the vendor's product.
//
// Checked against the vendor's API reference (app.recruiting.ki/api-docs, read 26 Dec 2026; Postman collection in docs/vendor/recruitingki):
//   - GET /v1/candidates?page=&per_page= (max 100), answer {data: [...], pagination: {has_next, ...}}, scope candidates:read.
//     Fields: id, name, email, phone, location, source, pipeline_status, additional_data {position, ...}, created_at. No message, no files.
//   - Webhooks: POST /v1/webhooks {url, events} (scope webhooks:manage) returns the signing secret once (whsec_...). The vendor first sends a
//     POST with X-Webhook-Event: webhook.verification and data.challenge; the endpoint answers with the challenge. Events are signed:
//     X-Webhook-Signature = "sha256=" + hex(HMAC-SHA256(secret, timestamp + "." + raw body)).
//
// ASSUMED (not in the reference): the timestamp comes in X-Webhook-Timestamp, and an event body is {event, data} with data = the candidate.
// Check both with the first real delivery (POST /v1/webhooks/{id}/test).
//
// Key: the secret RECRUITINGKI_TOKEN (Bearer rki_live_..., 100 requests a minute). Webhook secret: RECRUITINGKI_WEBHOOK_SECRET; without it
// every event is refused.
const rkiSource = "recruiting.ki"

// rkiJobs maps an applicant list id and a job id to the job title (GET /jobs/feed, all statuses; scope jobs:read).
type rkiJobs map[string]string

func (a *App) rkiLoadJobs(r *Req) (rkiJobs, error) {
	jobs := rkiJobs{}
	for page := 1; page <= 5; page++ {
		res, err := a.adapters.do(r.Ctx, "recruitingki", fmt.Sprintf("jobs%d", page), "GET", fmt.Sprintf("%s/jobs/feed?status=draft,active,published,internal,paused,closed&per_page=100&page=%d", a.adapters.base["recruitingki"], page), nil)
		if err != nil {
			return jobs, err
		}
		if res.Status >= 300 {
			return jobs, rkiErr(res, "jobs:read")
		}
		items := list(res.JSON["data"])
		for _, j := range items {
			t := strings.TrimSpace(bs(j, "title"))
			if t == "" {
				continue
			}
			if id := bs(j, "id"); id != "" {
				jobs[id] = t
			}
			if ap, ok := j["apply"].(map[string]any); ok && bs(ap, "list_id") != "" {
				jobs[bs(ap, "list_id")] = t
			}
		}
		pg, _ := res.JSON["pagination"].(map[string]any)
		if len(items) == 0 || pg["has_next"] != true {
			break
		}
	}
	return jobs, nil
}

// rkiJobTitle finds the job a candidate applied for: its applicant list, else the job id in the vendor's AI rating.
func rkiJobTitle(m map[string]any, jobs rkiJobs) string {
	if t := jobs[bs(m, "list_id")]; t != "" {
		return t
	}
	ad, _ := m["additional_data"].(map[string]any)
	for _, k := range []string{"ki_bewertung", "ki_match_score"} {
		if o, ok := ad[k].(map[string]any); ok {
			if t := jobs[bs(o, "job_id")]; t != "" {
				return t
			}
		}
	}
	return ""
}

// rkiProfGuess suggests doctor or MFA, most reliable source first: the job title, the qualification, the ad, an answer about the
// Approbation. It returns the profession, where it came from and the text it came from. A person confirms it on accept.
func rkiProfGuess(m map[string]any, jobs rkiJobs) (prof, from, why string) {
	ad, _ := m["additional_data"].(map[string]any)
	meta, _ := ad["meta"].(map[string]any)
	var adText []string
	for _, k := range []string{"campaign_name", "adset_name", "ad_name"} {
		if t := strings.TrimSpace(bs(meta, k)); t != "" {
			adText = append(adText, t)
		}
	}
	for _, c := range [][2]string{{"job", rkiJobTitle(m, jobs)}, {"position", strings.TrimSpace(bs(ad, "position"))}, {"qualification", strings.TrimSpace(bs(ad, "qualification"))}, {"ad", strings.Join(adText, " / ")}} {
		if c[1] == "" {
			continue
		}
		if p := rulesFacts(c[1]).Prof; p != "" {
			return p, c[0], c[1]
		}
	}
	if al, ok := ad["answer_labels"].(map[string]any); ok { // "Haben Sie eine abgeschlossene Approbation?" answered yes: a doctor
		keys := make([]string, 0, len(al))
		for k := range al {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			if strings.Contains(k, "approb") && strings.HasPrefix(fold(bs(al, k)), "ja") {
				return "doctor", "answer", "Approbation: " + bs(al, k)
			}
		}
	}
	return "", "", ""
}

// rkiApplicantBody turns one candidate of the vendor into the body of an inbound message. The vendor has no free text, so the text is built
// from the job applied for, the qualification, the ad, the town and the vendor's own source; a custom field "nachricht" or "message" is
// added when the funnel sets one. Personal details the vendor also holds (date of birth, nationality, CV data, salary) are left out.
func rkiApplicantBody(m map[string]any, jobs rkiJobs) map[string]any {
	ad, _ := m["additional_data"].(map[string]any)
	meta, _ := ad["meta"].(map[string]any)
	var parts []string
	if t := rkiJobTitle(m, jobs); t != "" {
		parts = append(parts, "Bewerbung als "+t+".")
	} else if pos := strings.TrimSpace(bs(ad, "position")); pos != "" {
		parts = append(parts, "Bewerbung als "+pos+".")
	}
	if q := strings.TrimSpace(bs(ad, "qualification")); q != "" {
		parts = append(parts, "Qualifikation: "+q+".")
	}
	if c := strings.TrimSpace(bs(meta, "campaign_name")); c != "" {
		parts = append(parts, "Anzeige: "+c+".")
	}
	if loc := strings.TrimSpace(bs(m, "location")); loc != "" {
		parts = append(parts, "Ort: "+loc+".")
	}
	for _, k := range []string{"nachricht", "message"} {
		if t := strings.TrimSpace(bs(ad, k)); t != "" {
			parts = append(parts, t)
			break
		}
	}
	if src := strings.TrimSpace(bs(m, "source")); src != "" {
		parts = append(parts, "(Quelle bei recruiting.ki: "+src+")")
	}
	prof, from, why := rkiProfGuess(m, jobs)
	return map[string]any{"kind_hint": "application", "prof_hint": prof, "prof_from": from, "prof_why": why,
		"text": strings.Join(parts, "\n"), "channel": "web", "from_name": bs(m, "name"), "from_email": bs(m, "email"), "from_mobile": bs(m, "phone")}
}

func (a *App) rkiKeyOn() bool { return a.cred("RECRUITINGKI_TOKEN", "") != "" }

// rkiErr turns a refusal of the vendor into a message a person can act on.
func rkiErr(res *HTTPResult, need string) error {
	switch res.Status {
	case 401:
		return fmt.Errorf("the key was refused (401)")
	case 403:
		return fmt.Errorf("the key was refused (403): it needs the permission %s", need)
	}
	msg := ""
	if e, ok := res.JSON["error"].(map[string]any); ok {
		msg = ": " + bs(e, "code")
	}
	return fmt.Errorf("unexpected answer (%d%s)", res.Status, msg)
}

const rkiMaxPages = 20 // 2,000 applicants a read; the vendor allows 100 requests a minute

// rkiSync pulls candidates page by page and hands every new one to the inbox. A failing vendor API returns an error and changes nothing else.
func (a *App) rkiSync(r *Req) (imported, seen int, err error) {
	// stored before every recruiting.ki applicant counted as an application: put those right (only undecided ones)
	a.run("UPDATE inbound SET kind='application' WHERE source=? AND kind='other' AND state='new'", rkiSource)
	jobs, jerr := a.rkiLoadJobs(r) // without jobs:read the profession is guessed from the other fields; the status says why
	if jerr != nil {
		jobs = nil // without the job list, stored rows keep their text and suggestion
		a.setSetting("rki_jobs_error", jerr.Error())
	} else {
		a.setSetting("rki_jobs_error", "")
	}
	stages, tried := a.rkiStages(), false
	for page := 1; page <= rkiMaxPages; page++ {
		res, e := a.adapters.do(r.Ctx, "recruitingki", fmt.Sprintf("page%d", page), "GET", fmt.Sprintf("%s/candidates?page=%d&per_page=100&sort=created_at&order=desc", a.adapters.base["recruitingki"], page), nil)
		if e != nil {
			return imported, seen, e
		}
		if res.Status >= 300 {
			return imported, seen, rkiErr(res, "candidates:read")
		}
		items := list(res.JSON["data"])
		for _, m := range items {
			id := bs(m, "id")
			if id == "" {
				continue
			}
			seen++
			if st := strings.ToLower(strings.TrimSpace(bs(m, "pipeline_status"))); !tried && reUUID.MatchString(st) && stages[st].Name == "" {
				tried = true // an unknown stage id: read the pipelines once; without them the id is shown as it is
				if s, serr := a.rkiLoadStages(r); serr == nil {
					stages = s
					a.setSetting("rki_stages_error", "")
				} else {
					a.setSetting("rki_stages_error", serr.Error())
				}
			}
			if a.rkiTake(r, m, jobs, stages) {
				imported++
			}
		}
		pg, _ := res.JSON["pagination"].(map[string]any)
		if len(items) == 0 || pg["has_next"] != true {
			break
		}
	}
	return imported, seen, nil
}

// rkiStage is a pipeline stage in recruiting.ki: its name and type (default, hired, rejected).
type rkiStage struct{ Name, Type string }

// In a real read, pipeline_status holds either a text ("neu") or the id of a custom pipeline stage. Stage ids are looked up through
// GET /processes and GET /processes/{id}/pipeline (scopes processes:read, pipeline:read) and kept in the setting rki_stages, so a
// webhook can use them too. Read only when a read meets an id it does not know: at most 3 pages of processes and 40 pipelines.
func (a *App) rkiStages() map[string]rkiStage {
	out := map[string]rkiStage{}
	if v, ok := a.setting("rki_stages"); ok {
		b, _ := json.Marshal(v)
		json.Unmarshal(b, &out)
	}
	return out
}

func (a *App) rkiLoadStages(r *Req) (map[string]rkiStage, error) {
	base, ids := a.adapters.base["recruitingki"], []string{}
	for page := 1; page <= 3; page++ {
		res, err := a.adapters.do(r.Ctx, "recruitingki", fmt.Sprintf("processes%d", page), "GET", fmt.Sprintf("%s/processes?per_page=100&page=%d", base, page), nil)
		if err != nil {
			return nil, err
		}
		if res.Status >= 300 {
			return nil, rkiErr(res, "processes:read")
		}
		items := list(res.JSON["data"])
		for _, p := range items {
			if id := bs(p, "id"); reUUID.MatchString(id) {
				ids = append(ids, id)
			}
		}
		pg, _ := res.JSON["pagination"].(map[string]any)
		if len(items) == 0 || pg["has_next"] != true {
			break
		}
	}
	if len(ids) > 40 {
		ids = ids[:40]
	}
	out := map[string]rkiStage{}
	for _, id := range ids {
		res, err := a.adapters.do(r.Ctx, "recruitingki", "pipeline", "GET", base+"/processes/"+id+"/pipeline", nil)
		if err != nil {
			return nil, err
		}
		if res.Status >= 300 {
			return nil, rkiErr(res, "pipeline:read")
		}
		for _, s := range list(res.JSON["data"]) {
			if sid := strings.ToLower(bs(s, "id")); reUUID.MatchString(sid) {
				out[sid] = rkiStage{Name: clip(strings.TrimSpace(bs(s, "name")), 60), Type: clip(strings.TrimSpace(bs(s, "type")), 20)}
			}
		}
	}
	a.setSetting("rki_stages", out)
	return out, nil
}

var reUUID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func clip(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// rkiStatusOf turns a pipeline_status into the stored status and its type: a known stage id becomes the stage's name and type; a
// text keeps its words, with the type for the documented names; anything else stays as it is (shown escaped, never an error).
func rkiStatusOf(st string, stages map[string]rkiStage) (string, string) {
	st = clip(strings.TrimSpace(st), 60)
	if s, ok := stages[strings.ToLower(st)]; ok && s.Name != "" {
		return s.Name, s.Type
	}
	switch strings.ToLower(st) {
	case "abgelehnt", "rejected":
		return st, "rejected"
	case "eingestellt", "hired":
		return st, "hired"
	}
	return st, ""
}

// rkiStatus stores the applicant's pipeline_status as read from recruiting.ki, with its type and the time (spec INB-13). Only these
// columns change: never our own state, the decision, the corrections or the retention clock. A purged row gets nothing back. Without a
// status in the answer the last known one stays.
func (a *App) rkiStatus(extID string, m map[string]any, stages map[string]rkiStage) {
	raw, ok := m["pipeline_status"].(string)
	if !ok || extID == "" || strings.TrimSpace(raw) == "" {
		return
	}
	if stages == nil {
		stages = a.rkiStages()
	}
	st, typ := rkiStatusOf(raw, stages)
	a.run("UPDATE inbound SET rki_status=?, rki_status_type=?, rki_status_at=? WHERE source=? AND ext_id=? AND state<>'purged'", st, typ, a.clock.ISO(), rkiSource, extID)
}

// rkiTake stores one vendor candidate as a proposal unless it is known already. It reports whether a new proposal was made. Known ones,
// decided or not, get their recruiting.ki status brought up to date.
func (a *App) rkiTake(r *Req, m map[string]any, jobs rkiJobs, stages map[string]rkiStage) bool {
	id := bs(m, "id")
	body := rkiApplicantBody(m, jobs)
	defer a.rkiStatus(id, m, stages)
	if old := a.one("SELECT id, state, extracted FROM inbound WHERE source=? AND ext_id=?", rkiSource, id); old != nil {
		if str(old, "state") == "new" && jobs != nil { // not decided yet (and the job list was read): bring the text and the suggested profession up to date
			var f map[string]any
			json.Unmarshal([]byte(str(old, "extracted")), &f)
			if f == nil {
				f = map[string]any{}
			}
			if p := bs(body, "prof_hint"); p != "" {
				f["prof"], f["prof_from"], f["prof_why"] = p, body["prof_from"], body["prof_why"]
				ex, _ := json.Marshal(f)
				a.run("UPDATE inbound SET text=?, prof=?, extracted=? WHERE id=? AND state='new'", body["text"], p, string(ex), num(old, "id"))
			} else {
				a.run("UPDATE inbound SET text=? WHERE id=? AND state='new'", body["text"], num(old, "id"))
			}
		}
		return false
	}
	out := a.ingestInbound(r, body, rkiSource, id)
	return out["duplicate"] == nil && out["id"] != nil
}

// rkiSigOK checks X-Webhook-Signature against the stored secret: sha256=HMAC(secret, timestamp + "." + body).
func rkiSigOK(secret string, r *Req) bool {
	ts, sig := r.Hdr("x-webhook-timestamp"), r.Hdr("x-webhook-signature")
	if ts == "" || sig == "" {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "."))
	mac.Write(r.Raw)
	return hmac.Equal([]byte(sig), []byte("sha256="+hex.EncodeToString(mac.Sum(nil))))
}

func (a *App) rkiRun(r *Req) Row {
	imported, seen, err := a.rkiSync(r)
	a.setSetting("rki_last_attempt", a.clock.ISO()) // drives the schedule; rki_last_sync is the last read that worked
	out := Row{"imported": imported, "seen": seen, "ok": err == nil}
	if err != nil {
		msg := err.Error()
		a.setSetting("rki_last_error", msg)
		if was, _ := a.setting("rki_error_alerted"); was != true {
			a.setSetting("rki_error_alerted", true)
			a.alert("rki_failed", "recruiting.ki could not be read: "+msg, 0)
		}
		out["error"] = msg
		return out
	}
	a.setSetting("rki_last_sync", a.clock.ISO())
	a.setSetting("rki_last_error", "")
	a.setSetting("rki_error_alerted", false)
	return out
}

// rkiTick reads the vendor on a schedule when a key is stored (setting rki_sync_minutes, default 15, 0 = off). A failure is recorded, not raised.
func (a *App) rkiTick() {
	if !a.rkiKeyOn() {
		return
	}
	mins := a.settingInt("rki_sync_minutes", 15)
	if mins <= 0 {
		return
	}
	if v, ok := a.setting("rki_last_attempt"); ok {
		if t, err := time.Parse(isoFmt, fmt.Sprint(v)); err == nil && a.clock.Now().Sub(t) < time.Duration(mins)*time.Minute {
			return
		}
	}
	defer func() { recover() }()
	a.rkiRun(&Req{Ctx: context.Background(), Body: map[string]any{}})
}

// rkiShape describes records without their values: for every field path, its JSON type and how many of the records fill it.
// Used to check the vendor's real fields against the reference without moving personal data (owner only).
func rkiShape(recs []map[string]any) map[string]string {
	type st struct {
		typ    string
		filled int
	}
	acc := map[string]*st{}
	var walk func(prefix string, v any)
	walk = func(prefix string, v any) {
		t, filled := "null", false
		switch x := v.(type) {
		case map[string]any:
			t, filled = "object", len(x) > 0
			for k, c := range x {
				walk(prefix+"."+k, c)
			}
		case []any:
			t, filled = "array", len(x) > 0
		case string:
			t, filled = "string", strings.TrimSpace(x) != ""
		case float64:
			t, filled = "number", true
		case bool:
			t, filled = "bool", true
		}
		s := acc[prefix]
		if s == nil {
			s = &st{typ: t}
			acc[prefix] = s
		}
		if t != "null" {
			s.typ = t
		}
		if filled {
			s.filled++
		}
	}
	for _, r := range recs {
		for k, v := range r {
			walk(k, v)
		}
	}
	out := map[string]string{}
	for k, s := range acc {
		out[k] = fmt.Sprintf("%s, filled in %d of %d", s.typ, s.filled, len(recs))
	}
	return out
}

func (a *App) routesRecruitingKi() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("GET", "/api/recruitingki", ANY, func(r *Req) any {
		out := Row{"connected": a.rkiKeyOn(), "base": a.adapters.base["recruitingki"], "webhook_secret_set": a.cred("RECRUITINGKI_WEBHOOK_SECRET", "") != "",
			"webhook_id": a.settingStr("rki_webhook_id", ""), "webhook_status": a.settingStr("rki_webhook_status", ""),
			"sync_minutes": a.settingInt("rki_sync_minutes", 15), "jobs_error": a.settingStr("rki_jobs_error", ""),
			"imported": a.count("SELECT COUNT(*) n FROM inbound WHERE source=?", rkiSource)}
		if sc := a.one("SELECT last4 FROM secret WHERE name='RECRUITINGKI_TOKEN'"); sc != nil {
			out["key_hint"] = "…" + str(sc, "last4") // the key itself is never returned (NFR-8)
		}
		for k, n := range map[string]string{"last_sync": "rki_last_sync", "last_attempt": "rki_last_attempt", "last_error": "rki_last_error"} {
			if v, ok := a.setting(n); ok {
				out[k] = v
			}
		}
		return out
	})
	// The shape of the vendor's real records (field names, types, how often filled), never their values. Owner only.
	add("GET", "/api/recruitingki/shape", OWNER, func(r *Req) any {
		if !a.rkiKeyOn() {
			bad(409, "no recruiting.ki key stored")
		}
		base := a.adapters.base["recruitingki"]
		res, err := a.adapters.do(r.Ctx, "recruitingki", "shape-list", "GET", base+"/candidates?page=1&per_page=50", nil)
		if err != nil {
			bad(502, "recruiting.ki: "+err.Error())
		}
		if res.Status >= 300 {
			bad(502, "recruiting.ki: "+rkiErr(res, "candidates:read").Error())
		}
		items := list(res.JSON["data"])
		out := Row{"list": rkiShape(items), "list_count": len(items)}
		var details, calls []map[string]any
		for i, m := range items {
			if i >= 3 {
				break
			}
			if d, err := a.adapters.do(r.Ctx, "recruitingki", "shape-detail", "GET", base+"/candidates/"+bs(m, "id"), nil); err == nil && d.Status < 300 {
				if dd, ok := d.JSON["data"].(map[string]any); ok {
					details = append(details, dd)
				}
			}
			if c, err := a.adapters.do(r.Ctx, "recruitingki", "shape-calls", "GET", base+"/candidates/"+bs(m, "id")+"/calls", nil); err == nil && c.Status < 300 {
				calls = append(calls, list(c.JSON["data"])...)
			}
		}
		out["detail"], out["detail_count"] = rkiShape(details), len(details)
		out["calls"], out["calls_count"] = rkiShape(calls), len(calls)
		if pg, ok := res.JSON["pagination"].(map[string]any); ok {
			out["total"] = pg["total"]
		}
		a.audit(actor(r), "rki_shape", Row{"records": len(items)})
		return out
	})
	// Read the vendor now. Staff may do this; it only creates proposals.
	add("POST", "/api/recruitingki/sync", ANY, func(r *Req) any {
		if !a.rkiKeyOn() {
			bad(409, "no recruiting.ki key stored (PUT /api/secrets/RECRUITINGKI_TOKEN, owner)")
		}
		out := a.rkiRun(r)
		a.audit(actor(r), "rki_sync", Row{"imported": out["imported"], "ok": out["ok"]})
		return out
	})
	// Register our webhook at the vendor (owner, needs webhooks:manage). The vendor returns the signing secret only here; it is stored encrypted
	// at once and never shown. The vendor checks the address first (challenge, answered below), so PUBLIC_URL must be reachable over HTTPS.
	add("POST", "/api/recruitingki/webhook", OWNER, func(r *Req) any {
		if !a.rkiKeyOn() {
			bad(409, "no recruiting.ki key stored (PUT /api/secrets/RECRUITINGKI_TOKEN, owner)")
		}
		pub := env("PUBLIC_URL", "")
		if !strings.HasPrefix(pub, "https://") && !a.test {
			bad(409, "PUBLIC_URL must be a public https address: the vendor refuses others")
		}
		base := a.adapters.base["recruitingki"]
		res, err := a.adapters.do(r.Ctx, "recruitingki", "webhook-create", "POST", base+"/webhooks", Row{
			"url": strings.TrimRight(pub, "/") + "/webhooks/recruitingki", "events": []string{"candidate.created", "candidate.stage_changed"}, "description": "Praxis recruiting engine: applicants as proposals"})
		if err != nil {
			bad(502, "recruiting.ki: "+err.Error())
		}
		if res.Status >= 300 {
			bad(502, "recruiting.ki: "+rkiErr(res, "webhooks:manage").Error())
		}
		d, _ := res.JSON["data"].(map[string]any)
		id, secret, status := bs(d, "id"), bs(d, "secret"), bs(d, "verification_status")
		if id == "" || secret == "" {
			bad(502, "recruiting.ki: no webhook id or secret in the answer")
		}
		a.putSecret("RECRUITINGKI_WEBHOOK_SECRET", secret)
		a.setSetting("rki_webhook_id", id)
		if status != "verified" { // ask the vendor to send the challenge again now that the endpoint is known
			if v, err := a.adapters.do(r.Ctx, "recruitingki", "webhook-verify", "POST", base+"/webhooks/"+id+"/verify", nil); err == nil && v.Status < 300 {
				vd, _ := v.JSON["data"].(map[string]any)
				status = bs(vd, "verification_status")
			}
		}
		a.setSetting("rki_webhook_status", status)
		a.audit(actor(r), "rki_webhook_registered", Row{"webhook_id": id, "status": status})
		return Row{"webhook_id": id, "verification_status": status}
	})
	// The vendor's webhook. Signed by the vendor itself (SELFSIG), so APP_SECRET and WEBHOOK_SECRET do not apply here.
	add("POST", "/webhooks/recruitingki", SELFSIG, func(r *Req) any {
		event := r.Hdr("x-webhook-event")
		if event == "" {
			event = bs(r.Body, "event")
		}
		if event == "webhook.verification" { // answer the challenge; it carries no data and the secret may not be stored yet
			data, _ := r.Body["data"].(map[string]any)
			c := bs(data, "challenge")
			if c == "" {
				bad(400, "data.challenge is missing")
			}
			return Row{"challenge": c}
		}
		secret := a.cred("RECRUITINGKI_WEBHOOK_SECRET", "")
		if secret == "" {
			bad(503, "webhook secret is not configured")
		}
		if !rkiSigOK(secret, r) {
			bad(401, "bad webhook signature")
		}
		if event != "candidate.created" && event != "candidate.stage_changed" {
			return Row{"ignored": true}
		}
		data, _ := r.Body["data"].(map[string]any)
		id := bs(data, "id")
		if id == "" {
			bad(400, "data.id is missing")
		}
		if event == "candidate.stage_changed" { // only the status there changes; nothing here is created or decided (INB-13)
			a.rkiStatus(id, data, nil)
			return Row{"updated": a.exists("SELECT 1 x FROM inbound WHERE source=? AND ext_id=? AND state<>'purged'", rkiSource, id)}
		}
		out := a.ingestInbound(r, rkiApplicantBody(data, nil), rkiSource, id) // the next read adds the job title
		a.rkiStatus(id, data, nil)
		return Row{"id": out["id"], "state": out["state"], "duplicate": out["duplicate"] == true}
	})
	return rs
}
