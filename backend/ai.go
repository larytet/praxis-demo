package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// ---- LLM (Anthropic Messages API; LLM_BASE points at the simulator in tests). Only the text needed for the task is sent, never names or contact data (NFR-15).

func (ad *Adapters) llmComplete(ctx context.Context, task, system, user, ref string) (string, error) {
	model := env("LLM_MODEL", "claude-haiku-5-5")
	if v, ok := ad.app.setting("llm_model"); ok {
		if s, ok := v.(string); ok && s != "" {
			model = s
		}
	}
	res, err := ad.do(ctx, "llm", ref, "POST", ad.base["llm"]+"/v1/messages", map[string]any{
		"model": model, "max_tokens": 600, "system": "TASK:" + task + "\n" + system,
		"messages": []map[string]any{{"role": "user", "content": user}}})
	if err != nil {
		return "", err
	}
	if res.Status != 200 {
		return "", fmt.Errorf("llm http %d", res.Status)
	}
	if parts, ok := res.JSON["content"].([]any); ok && len(parts) > 0 {
		if m, ok := parts[0].(map[string]any); ok {
			if t, ok := m["text"].(string); ok {
				return t, nil
			}
		}
	}
	return "", fmt.Errorf("llm: no text in answer")
}

func jsonObject(s string, v any) error {
	i, j := strings.Index(s, "{"), strings.LastIndex(s, "}")
	if i < 0 || j < i {
		return fmt.Errorf("no json object in answer")
	}
	return json.Unmarshal([]byte(s[i:j+1]), v)
}

// llmOn: a model is used when the owner switched it on (setting use_llm) and a key or an explicit base URL exists.
func (a *App) llmOn() bool {
	return a.settingInt("use_llm", 0) == 1 && a.llmAvailable()
}

var validIntent = map[string]bool{"interested": true, "not_relevant": true, "not_looking": true, "call_later": true, "no_such_person": true, "email_invalid": true, "left_practice": true, "out_of_office": true, "unknown": true}

// classifyLLM asks the model; any failure or nonsense falls back to the rules, and the answer is only ever a proposal (RSP-5).
func (a *App) classifyLLM(ctx context.Context, text string, now time.Time) (Classification, string) {
	out, err := a.adapters.llmComplete(ctx, "classify", `Classify a reply of a job candidate. Answer with JSON only: {"intent": one of interested|not_relevant|not_looking|call_later|no_such_person|email_invalid|left_practice|out_of_office|unknown, "confidence": 0..1, "remind_at": ISO date or empty}`, text, "classify")
	if err != nil {
		if _, blocked := err.(*Blocked); blocked {
			return classify(text, now), "blocked"
		}
		return classify(text, now), "fallback"
	}
	var o struct {
		Intent     string  `json:"intent"`
		Confidence float64 `json:"confidence"`
		RemindAt   string  `json:"remind_at"`
	}
	if jsonObject(out, &o) != nil || !validIntent[o.Intent] || o.Confidence < 0 || o.Confidence > 1 {
		return classify(text, now), "fallback"
	}
	return Classification{o.Intent, o.Confidence, o.RemindAt}, "llm"
}

// scoreCandidate: 0..100 match of a profile text against a role (SRC-14..). Cached in the candidate row by the caller.
func (a *App) scoreCandidate(ctx context.Context, profile string, pos Row) (int, string, error) {
	role := fmt.Sprintf("%s %s %s %s", str(pos, "title"), str(pos, "specialty"), str(pos, "must_have"), str(pos, "nice_have"))
	out, err := a.adapters.llmComplete(ctx, "score", `Rate how well the profile fits the role. Answer with JSON only: {"score": 0..100, "reason": short text}`, "PROFILE:"+profile+"\nROLE:"+role, "score")
	if err != nil {
		return 0, "", err
	}
	var o struct {
		Score  float64 `json:"score"`
		Reason string  `json:"reason"`
	}
	if err := jsonObject(out, &o); err != nil || o.Score < 0 || o.Score > 100 {
		return 0, "", fmt.Errorf("bad score answer")
	}
	return int(o.Score), o.Reason, nil
}

// ---- registers (chamber of physicians): verify that a doctor exists and is active (SRC verification)

type RegisterHit struct {
	Name, Specialty, Address, Phone, Status string
}

func (ad *Adapters) registerSearch(ctx context.Context, register, name string) ([]RegisterHit, error) {
	res, err := ad.do(ctx, "registers", register, "GET", fmt.Sprintf("%s/registers/v1/%s/search?name=%s", ad.base["registers"], url.PathEscape(register), url.QueryEscape(name)), nil)
	if err != nil {
		return nil, err
	}
	var hits []RegisterHit
	if rs, ok := res.JSON["results"].([]any); ok {
		for _, x := range rs {
			m, _ := x.(map[string]any)
			g := func(k string) string { s, _ := m[k].(string); return s }
			hits = append(hits, RegisterHit{g("name"), g("specialty"), g("address"), g("phone"), g("status")})
		}
	}
	return hits, nil
}

// ---- publications (PubMed E-utilities and OpenAlex): material for a personal first message

func (ad *Adapters) pubSearch(ctx context.Context, name string) ([]map[string]any, error) {
	res, err := ad.do(ctx, "publications", name, "GET", fmt.Sprintf("%s/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&term=%s", ad.base["publications"], url.QueryEscape(name+"[Author]")), nil)
	if err != nil {
		return nil, err
	}
	sr, _ := res.JSON["esearchresult"].(map[string]any)
	ids, _ := sr["idlist"].([]any)
	if len(ids) == 0 {
		return nil, nil
	}
	var idl []string
	for _, i := range ids {
		idl = append(idl, fmt.Sprint(i))
	}
	sum, err := ad.do(ctx, "publications", name, "GET", fmt.Sprintf("%s/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=%s", ad.base["publications"], strings.Join(idl, ",")), nil)
	if err != nil {
		return nil, err
	}
	var out []map[string]any
	rm, _ := sum.JSON["result"].(map[string]any)
	for _, i := range idl {
		if m, ok := rm[i].(map[string]any); ok {
			out = append(out, map[string]any{"pmid": i, "title": m["title"], "year": m["pubdate"], "journal": m["source"]})
		}
	}
	return out, nil
}

// ---- calendar (Google Calendar API shape)

func (ad *Adapters) calBusy(ctx context.Context, from, to string) ([]map[string]string, error) {
	res, err := ad.do(ctx, "calendar", "freebusy", "POST", ad.base["calendar"]+"/calendar/v3/freeBusy", map[string]any{"timeMin": from, "timeMax": to, "items": []map[string]string{{"id": "primary"}}})
	if err != nil {
		return nil, err
	}
	var out []map[string]string
	cals, _ := res.JSON["calendars"].(map[string]any)
	pr, _ := cals["primary"].(map[string]any)
	bz, _ := pr["busy"].([]any)
	for _, b := range bz {
		m, _ := b.(map[string]any)
		s, _ := m["start"].(string)
		e, _ := m["end"].(string)
		out = append(out, map[string]string{"start": s, "end": e})
	}
	return out, nil
}
func (ad *Adapters) calCreate(ctx context.Context, summary, start, end, ref string) (string, error) {
	res, err := ad.do(ctx, "calendar", ref, "POST", ad.base["calendar"]+"/calendar/v3/calendars/primary/events", map[string]any{
		"summary": summary, "start": map[string]string{"dateTime": start}, "end": map[string]string{"dateTime": end}})
	if err != nil {
		return "", err
	}
	id, _ := res.JSON["id"].(string)
	if res.Status >= 300 || id == "" {
		return "", fmt.Errorf("calendar http %d", res.Status)
	}
	return id, nil
}
func (ad *Adapters) calDelete(ctx context.Context, id string) error {
	_, err := ad.do(ctx, "calendar", id, "DELETE", ad.base["calendar"]+"/calendar/v3/calendars/primary/events/"+id, nil)
	return err
}

// ---- vault (contract storage with signing, timestamp and audited, watermarked export)

func (ad *Adapters) vaultDo(ctx context.Context, method, path string, body any, ref string) (*HTTPResult, error) {
	res, err := ad.do(ctx, "vault", ref, method, ad.base["vault"]+path, body)
	if err == nil && res.Status >= 300 {
		err = fmt.Errorf("vault http %d", res.Status)
	}
	return res, err
}

// ---- suppression list: do-not-contact must survive deletion of the person (NFR-4 vs. ELG), so only a hash of the contact is kept

var reDigits = regexp.MustCompile(`\D`)

func contactHashes(email, mobile string) []string {
	var hs []string
	h := func(s string) { x := sha256.Sum256([]byte("dnc:" + s)); hs = append(hs, hex.EncodeToString(x[:])) }
	if e := strings.ToLower(strings.TrimSpace(email)); e != "" {
		h("e:" + e)
	}
	if m := reDigits.ReplaceAllString(mobile, ""); m != "" {
		h("m:" + m)
		if n := mobileNorm(mobile); n != "" && n != m { // +49 171 ... and 0171 ... are the same number; the raw form stays for older entries
			h("m:" + n)
		}
	}
	return hs
}
func (a *App) suppress(email, mobile, reason string) {
	for _, h := range contactHashes(email, mobile) {
		a.run("INSERT OR IGNORE INTO suppression(hash,reason,created_at) VALUES (?,?,?)", h, reason, a.clock.ISO())
	}
}
func (a *App) suppressed(email, mobile string) bool {
	for _, h := range contactHashes(email, mobile) {
		if a.exists("SELECT 1 x FROM suppression WHERE hash=?", h) {
			return true
		}
	}
	return false
}

func (a *App) llmAvailable() bool {
	return a.cred("ANTHROPIC_API_KEY", "") != "" || env("LLM_BASE", "") != ""
}

// authorSearch: people in a publication database (OpenAlex authors) with their last known institution (SRC-22). Doctors only.
func (ad *Adapters) authorSearch(ctx context.Context, q string) ([]map[string]any, error) {
	res, err := ad.do(ctx, "publications", q, "GET", fmt.Sprintf("%s/openalex/authors?search=%s", ad.base["publications"], url.QueryEscape(q)), nil)
	if err != nil {
		return nil, err
	}
	var out []map[string]any
	for _, r := range list(res.JSON["results"]) {
		inst, _ := r["last_known_institution"].(map[string]any)
		out = append(out, map[string]any{"name": r["display_name"], "orcid": r["orcid"], "employer": inst["display_name"]})
	}
	return out, nil
}
