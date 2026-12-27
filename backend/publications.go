package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Publication sources (spec SRC-35): PubMed (NCBI E-utilities) for a doctor's articles, OpenAlex for authors with their institution.
// Each has its own address, an on/off switch that really acts on the server (owner), its last state, and a test. Rules of the services:
//   - a generic client name, no contact address and nothing about the practice in a request; no Authorization header;
//   - PubMed: at most 3 requests a second without a key (NCBI E-utilities usage guidelines); we keep a gap of 350 ms;
//   - OpenAlex: 10 requests a second without a key, and a small daily budget shared per IP address; a free key (api_key) has its own.
// A failed source is reported as an error or "limit reached", never as "nothing found". The searched name is not logged: the usage
// log gets a fixed label, and an error text never carries the address (it can hold the key).

const pubAgent = "recruiting-engine/1.0"

var pubSources = []struct{ ID, Name, Docs string }{
	{"pubmed", "PubMed (NCBI E-utilities)", "https://www.ncbi.nlm.nih.gov/books/NBK25497/"},
	{"openalex", "OpenAlex", "https://developers.openalex.org/api-reference/authors"},
}

// sources shown in Settings that are not built: they say so and have no working switch
var pubLater = []struct{ ID, Name string }{{"europepmc", "Europe PMC"}, {"crossref", "Crossref"}, {"orcid", "ORCID (public API)"}, {"semantic", "Semantic Scholar"}}

// PubErr is a failed publication call. Code: off, limit_reached, budget, timeout, unreachable, http_error, bad_answer.
type PubErr struct{ Code, Msg string }

func (e *PubErr) Error() string { return e.Msg }

// a gap between two calls to the same service
type pubPace struct {
	mu   sync.Mutex
	next map[string]time.Time
}

var pubGap = map[string]time.Duration{"pubmed": 350 * time.Millisecond, "openalex": 110 * time.Millisecond}
var pace = &pubPace{next: map[string]time.Time{}}

func (p *pubPace) wait(ctx context.Context, src string) error {
	p.mu.Lock()
	now := time.Now()
	at := p.next[src]
	if at.Before(now) {
		at = now
	}
	p.next[src] = at.Add(pubGap[src])
	p.mu.Unlock()
	if d := time.Until(at); d > 0 {
		select {
		case <-time.After(d):
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return nil
}

func (a *App) pubOn(src string) bool { return a.settingInt("pub_"+src, 1) == 1 }

// pubState remembers the last call of a source: when, and whether it worked (the error code and a short text, never a name or key).
func (a *App) pubState(src string, err error) {
	st := Row{"at": a.clock.ISO(), "ok": err == nil}
	if err != nil {
		var pe *PubErr
		if errors.As(err, &pe) {
			st["code"], st["error"] = pe.Code, pe.Msg
		} else {
			st["code"], st["error"] = "error", "failed"
		}
		if pe != nil && pe.Code == "off" {
			return // switched off is not a call
		}
	}
	a.setSetting("pub_state_"+src, st)
}

// pubGet makes one GET to a publication service and turns every failure into a PubErr.
func (ad *Adapters) pubGet(ctx context.Context, src, u string) (res *HTTPResult, err error) {
	defer func() { ad.app.pubState(src, err) }()
	if !ad.app.pubOn(src) {
		return nil, &PubErr{"off", src + " is switched off in Settings"}
	}
	if err := pace.wait(ctx, src); err != nil {
		return nil, &PubErr{"timeout", "no answer in time"}
	}
	res, err = ad.doH(ctx, "publications", src+"_search", "GET", u, nil, map[string]string{"user-agent": pubAgent, "accept": "application/json"})
	if err != nil {
		var se *StatusErr
		var bl *Blocked
		switch {
		case errors.As(err, &se) && se.Status == 429:
			return nil, &PubErr{"limit_reached", "limit reached (HTTP 429)"}
		case errors.As(err, &se):
			return nil, &PubErr{"http_error", fmt.Sprintf("HTTP %d", se.Status)}
		case errors.As(err, &bl):
			return nil, &PubErr{"budget", "own budget for publications used up (" + bl.Error() + ")"}
		case errors.Is(err, context.DeadlineExceeded) || strings.Contains(err.Error(), "deadline") || strings.Contains(err.Error(), "timeout"):
			return nil, &PubErr{"timeout", "no answer in time"}
		}
		return nil, &PubErr{"unreachable", "service cannot be reached"} // never the error's own text: it holds the address, which can hold the key
	}
	if res.Status != 200 {
		return nil, &PubErr{"http_error", fmt.Sprintf("HTTP %d", res.Status)}
	}
	if _, raw := res.JSON["raw"]; raw && len(res.JSON) == 1 {
		return nil, &PubErr{"bad_answer", "the answer is not JSON"}
	}
	return res, nil
}

// stripTitles removes academic and professional titles before a name search: "Prof. Dr. med. Anna von Müller-Lüdenscheidt" becomes
// "Anna von Müller-Lüdenscheidt". Double names, particles (von, van, de) and umlauts stay. PubMed finds nobody for "Dr. med. X".
var reTitlePart = `(?:dr|prof|pd|med|dent|vet|rer|nat|phil|habil|univ|priv|doz|dipl|ing|psych|mult|h\.c|sc|oec|pol|jur|apl|mph|msc|phd|md)`
var reTitle = regexp.MustCompile(`(?i)^(?:` + reTitlePart + `\.?-?)+$`)

func stripTitles(name string) string {
	var keep []string
	for _, w := range strings.Fields(strings.ReplaceAll(name, ",", " ")) {
		if reTitle.MatchString(w) && (strings.ContainsAny(w, ".-") || titleWord(w)) {
			continue
		}
		keep = append(keep, w)
	}
	return strings.Join(keep, " ")
}

// a title written without a dot: only the ones that are never a name
func titleWord(w string) bool {
	switch strings.ToLower(w) {
	case "dr", "prof", "pd", "dipl", "phd", "md", "mph", "msc":
		return true
	}
	return false
}

// pubSearch: articles in PubMed by an author's name. A hit is the same name, not yet the same person: each one is marked as such
// until a person confirms it.
func (ad *Adapters) pubSearch(ctx context.Context, name string) ([]map[string]any, error) {
	n := stripTitles(name)
	if n == "" {
		return nil, &PubErr{"bad_answer", "no name to search"}
	}
	base := ad.base["pubmed"]
	res, err := ad.pubGet(ctx, "pubmed", fmt.Sprintf("%s/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=20&tool=%s&term=%s", base, url.QueryEscape("recruiting-engine"), url.QueryEscape(n+"[Author]")))
	if err != nil {
		return nil, err
	}
	sr, ok := res.JSON["esearchresult"].(map[string]any)
	if !ok {
		return nil, &PubErr{"bad_answer", "unexpected answer from PubMed"}
	}
	if e, has := sr["ERROR"]; has {
		return nil, &PubErr{"bad_answer", clip("PubMed: "+fmt.Sprint(e), 120)}
	}
	ids, _ := sr["idlist"].([]any)
	if len(ids) == 0 {
		return []map[string]any{}, nil
	}
	var idl []string
	for _, i := range ids {
		idl = append(idl, fmt.Sprint(i))
	}
	sum, err := ad.pubGet(ctx, "pubmed", fmt.Sprintf("%s/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&tool=%s&id=%s", base, url.QueryEscape("recruiting-engine"), strings.Join(idl, ",")))
	if err != nil {
		return nil, err
	}
	out := []map[string]any{}
	rm, _ := sum.JSON["result"].(map[string]any)
	for _, i := range idl {
		if m, ok := rm[i].(map[string]any); ok {
			out = append(out, map[string]any{"pmid": i, "title": m["title"], "year": m["pubdate"], "journal": m["source"], "match": "name_only", "confirmed": false})
		}
	}
	return out, nil
}

// openAlexInst: the author's current institution; today's field is a list, with the old single field and the affiliations as fallbacks
func openAlexInst(r map[string]any) string {
	for _, i := range list(r["last_known_institutions"]) {
		if s, _ := i["display_name"].(string); s != "" {
			return s
		}
	}
	if i, ok := r["last_known_institution"].(map[string]any); ok {
		if s, _ := i["display_name"].(string); s != "" {
			return s
		}
	}
	for _, af := range list(r["affiliations"]) {
		if i, ok := af["institution"].(map[string]any); ok {
			if s, _ := i["display_name"].(string); s != "" {
				return s
			}
		}
	}
	return ""
}

// authorSearch: people in OpenAlex with their current institution (SRC-22). Doctors only. Same name, not yet the same person.
func (ad *Adapters) authorSearch(ctx context.Context, q string) ([]map[string]any, error) {
	n := stripTitles(q)
	if n == "" {
		n = q
	}
	u := fmt.Sprintf("%s/authors?search=%s", ad.base["openalex"], url.QueryEscape(n))
	if k := ad.app.cred("OPENALEX_API_KEY", ""); k != "" {
		u += "&api_key=" + url.QueryEscape(k)
	}
	res, err := ad.pubGet(ctx, "openalex", u)
	if err != nil {
		return nil, err
	}
	rs, ok := res.JSON["results"].([]any)
	if !ok {
		return nil, &PubErr{"bad_answer", "unexpected answer from OpenAlex"}
	}
	out := []map[string]any{}
	for _, r := range list(rs) {
		link, _ := r["orcid"].(string)
		if link == "" {
			link, _ = r["id"].(string)
		}
		out = append(out, map[string]any{"name": r["display_name"], "orcid": link, "employer": openAlexInst(r)})
	}
	return out, nil
}

func (a *App) routesPublications() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	// the real state of each source for Settings: on or off, the last call, whether a key is stored (OpenAlex)
	add("GET", "/api/pubsources", ANY, func(r *Req) any {
		out := []Row{}
		for _, s := range pubSources {
			row := Row{"id": s.ID, "name": s.Name, "docs": s.Docs, "built": true, "on": a.pubOn(s.ID)}
			if v, ok := a.setting("pub_state_" + s.ID); ok {
				row["state"] = v
			}
			if s.ID == "openalex" {
				row["key_set"] = a.cred("OPENALEX_API_KEY", "") != ""
				row["key_in_env"] = env("OPENALEX_API_KEY", "") != ""
			}
			out = append(out, row)
		}
		for _, s := range pubLater {
			out = append(out, Row{"id": s.ID, "name": s.Name, "built": false, "on": false})
		}
		return out
	})
	// a test with a well-known public name; nothing is stored but the state
	add("POST", "/api/pubsources/:id/test", OWNER, func(r *Req) any {
		ctx, cancel := context.WithTimeout(r.Ctx, 20*time.Second)
		defer cancel()
		var n int
		var err error
		switch r.P["id"] {
		case "pubmed":
			var p []map[string]any
			p, err = a.adapters.pubSearch(ctx, "Robert Koch")
			n = len(p)
		case "openalex":
			var p []map[string]any
			p, err = a.adapters.authorSearch(ctx, "Robert Koch")
			n = len(p)
		default:
			bad(404, "source")
		}
		a.audit(actor(r), "pubsource_tested", Row{"source": r.P["id"], "ok": err == nil})
		if err != nil {
			pe := &PubErr{"error", "failed"}
			errors.As(err, &pe)
			return Row{"ok": false, "code": pe.Code, "error": pe.Msg}
		}
		return Row{"ok": true, "count": n}
	})
	// a person confirms that a publication found by name is this person's, or says it is not
	add("POST", "/api/candidates/:id/publications/:pmid/confirm", ANY, func(r *Req) any {
		return a.pubMark(r, true)
	})
	add("DELETE", "/api/candidates/:id/publications/:pmid", ANY, func(r *Req) any {
		return a.pubMark(r, false)
	})
	return rs
}

func (a *App) pubMark(r *Req, confirm bool) any {
	c := a.candOr404(r.P["id"])
	var pubs []map[string]any
	json.Unmarshal([]byte(str(c, "pubs_json")), &pubs)
	hit := false
	for _, p := range pubs {
		if fmt.Sprint(p["pmid"]) == r.P["pmid"] {
			hit = true
			if confirm {
				p["confirmed"], p["rejected"] = true, false
			} else { // kept, marked: a new search does not bring it back (SRC-36)
				p["rejected"], p["confirmed"] = true, false
			}
		}
	}
	if !hit {
		bad(404, "publication")
	}
	out := visiblePubs(pubs)
	raw, _ := jsonMarshal(pubs)
	a.run("UPDATE candidate SET pubs_json=? WHERE id=?", string(raw), num(c, "id"))
	act := "publication_confirmed"
	if !confirm {
		act = "publication_rejected"
	}
	a.audit(actor(r), act, Row{"candidate": num(c, "id"), "pmid": r.P["pmid"]})
	return Row{"publications": out}
}

// keepMarks carries a person's earlier decisions over to a new search: confirmed stays confirmed, "not this person" stays rejected
// (stored, not shown), so the next search does not bring it back.
func keepMarks(old string, pubs []map[string]any) {
	var prev []map[string]any
	json.Unmarshal([]byte(old), &prev)
	done, rej := map[string]bool{}, map[string]bool{}
	for _, p := range prev {
		if b, _ := p["confirmed"].(bool); b {
			done[fmt.Sprint(p["pmid"])] = true
		}
		if b, _ := p["rejected"].(bool); b {
			rej[fmt.Sprint(p["pmid"])] = true
		}
	}
	for _, p := range pubs {
		id := fmt.Sprint(p["pmid"])
		if done[id] {
			p["confirmed"] = true
		}
		if rej[id] {
			p["rejected"] = true
		}
	}
}

// visiblePubs: the hits a person sees; rejected ones stay stored only
func visiblePubs(pubs []map[string]any) []map[string]any {
	out := []map[string]any{}
	for _, p := range pubs {
		if b, _ := p["rejected"].(bool); !b {
			out = append(out, p)
		}
	}
	return out
}
