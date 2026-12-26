package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Web search (spec SRC-34): one function, one selectable provider. All three callers use it: "Search outside too" (external.go),
// role matching (routes_ext.go) and general web search (POST /api/search). A search runs only when a person starts it; nothing in the
// timers calls it. Queries, keys and names never go into the log or the usage table.
//
// Providers, from their official API documentation (links in SYSTEM-REQUIREMENTS.md, SRC-34):
//   brave  GET https://api.search.brave.com/res/v1/web/search  header X-Subscription-Token  web.results[].title/url/description
//   staan  GET https://api.staan.ai/v2/search/web              header Authorization: Bearer web.results[].title/url/snippet
//   google GET https://www.googleapis.com/customsearch/v1       key and cx in the query      items[].title/link/snippet
// store: whether the provider's terms allow keeping results. Brave forbids storing or caching results beyond showing them; Staan's
// terms are given only at sign-up, so they are treated the same until someone has read them. Results of such a provider are shown,
// and a person may add a chosen person to the pool (name, link, workplace: the person's own record, no snippet), but role matching
// does not save every result as a candidate.

type searchProv struct {
	ID, Name, KeyName, Docs string
	Store                   bool
}

var searchProvs = []searchProv{
	{"brave", "Brave Search", "BRAVE_API_KEY", "https://api-dashboard.search.brave.com/api-reference/web/search/get", false},
	{"staan", "Staan", "STAAN_API_KEY", "https://docs.staan.ai/docs/web-search", false},
	{"google", "Google Custom Search", "GOOGLE_KEY", "https://developers.google.com/custom-search/v1/reference/rest/v1/cse/list", true},
}

func searchProvByID(id string) (searchProv, bool) {
	for _, p := range searchProvs {
		if p.ID == id {
			return p, true
		}
	}
	return searchProv{}, false
}

type SearchItem struct{ Title, Link, Snippet string }

// SearchErr: why a search gave no results. Code is stable (the UI shows its own German and English text for it); Msg is English.
type SearchErr struct {
	Code, Provider, Msg string
	Status              int
}

func (e *SearchErr) Error() string { return e.Code }

var searchMsgs = map[string]struct {
	status int
	msg    string
}{
	"search_off":           {409, "Web search is switched off (Settings, Web search)"},
	"no_key":               {409, "No key is stored for the chosen search provider"},
	"bad_key":              {502, "The search provider refused the key"},
	"rate_limited":         {429, "The search provider's rate limit was reached; try again in a minute"},
	"provider_quota":       {402, "The plan or credit at the search provider is used up"},
	"daily_limit_exceeded": {429, "The daily limit for web searches is reached"},
	"budget_exceeded":      {402, "The monthly budget for web searches is used up"},
	"provider_down":        {503, "The search provider is not reachable"},
	"timeout":              {504, "The search provider did not answer in time"},
	"provider_error":       {502, "The search provider refused the request"},
	"metering_failed":      {503, "The search was not made: its cost could not be recorded"},
}

func searchErr(code, prov string) *SearchErr {
	m := searchMsgs[code]
	return &SearchErr{Code: code, Provider: prov, Msg: m.msg, Status: m.status}
}

// The provider in use: the owner's choice; without one, Google when a Google key and engine id are already set up (as before this
// setting existed), else off. A fresh installation therefore searches nothing.
func (a *App) searchProvider() string {
	if v, ok := a.setting("search_provider"); ok {
		if s, isStr := v.(string); isStr && s != "" {
			return s
		}
	}
	if a.cred("GOOGLE_KEY", "") != "" && a.cred("GOOGLE_CX", "") != "" {
		return "google"
	}
	return "off"
}

var quotaCodes = map[string]bool{"QUOTA_LIMITED": true, "CREDIT_EXHAUSTED": true, "USAGE_LIMIT_EXCEEDED": true}

// providerCode reads an error code from a provider's error body: Brave {"error":{"code":"..."}}, Staan {"error":"CODE"} or {"code":"CODE"}.
func providerCode(raw []byte) string {
	var b map[string]any
	if json.Unmarshal(raw, &b) != nil {
		return ""
	}
	if e, ok := b["error"].(map[string]any); ok {
		if c, ok := e["code"].(string); ok {
			return c
		}
	}
	for _, k := range []string{"code", "error"} {
		if c, ok := b[k].(string); ok && strings.ToUpper(c) == c && c != "" {
			return c
		}
	}
	return ""
}

// webSearch runs one search with the provider in use (or prov, when given: the settings test). ref names the caller for the usage table;
// it never contains the query.
func (ad *Adapters) webSearch(ctx context.Context, q, ref, prov string) ([]SearchItem, string, error) {
	a := ad.app
	if prov == "" {
		prov = a.searchProvider()
	}
	p, known := searchProvByID(prov)
	if !known {
		return nil, prov, searchErr("search_off", prov)
	}
	key := a.cred(p.KeyName, "")
	if key == "" || (prov == "google" && a.cred("GOOGLE_CX", "") == "") {
		return nil, prov, searchErr("no_key", prov) // no call, nothing metered
	}
	cctx, cancel := context.WithTimeout(ctx, 9*time.Second)
	defer cancel()
	var res *HTTPResult
	var err error
	switch prov {
	case "brave":
		u := fmt.Sprintf("%s/res/v1/web/search?q=%s&count=10&country=DE&search_lang=de&ui_lang=de-DE&safesearch=moderate&text_decorations=false",
			ad.base["brave"], url.QueryEscape(q))
		res, err = ad.doH(cctx, "brave", ref, "GET", u, nil, map[string]string{"x-subscription-token": key, "accept": "application/json", "cache-control": "no-cache"})
	case "staan":
		u := fmt.Sprintf("%s/v2/search/web?q=%s&market=de-de&safesearch=off", ad.base["staan"], url.QueryEscape(q))
		res, err = ad.doH(cctx, "staan", ref, "GET", u, nil, map[string]string{"authorization": "Bearer " + key, "accept": "application/json"})
	case "google":
		u := fmt.Sprintf("%s/customsearch/v1?q=%s&cx=%s&key=%s", ad.base["google"], url.QueryEscape(q), url.QueryEscape(a.cred("GOOGLE_CX", "")), url.QueryEscape(key))
		res, err = ad.do(cctx, "google", ref, "GET", u, nil)
	}
	if err != nil {
		return nil, prov, classifySearchErr(err, prov, cctx)
	}
	if res.Status == 401 || res.Status == 403 || res.Status == 410 || res.Status == 422 || (prov == "brave" && res.Status == 404) ||
		(prov == "google" && res.Status == 400 && strings.Contains(fmt.Sprint(res.JSON["error"]), "API key")) {
		return nil, prov, searchErr("bad_key", prov)
	}
	if res.Status == 402 {
		return nil, prov, searchErr("provider_quota", prov)
	}
	if res.Status >= 400 {
		return nil, prov, searchErr("provider_error", prov)
	}
	out := []SearchItem{}
	switch prov {
	case "brave", "staan":
		web, _ := res.JSON["web"].(map[string]any)
		snipKey := map[string]string{"brave": "description", "staan": "snippet"}[prov]
		for _, i := range list(web["results"]) {
			t, _ := i["title"].(string)
			l, _ := i["url"].(string)
			s, _ := i[snipKey].(string)
			if l != "" {
				out = append(out, SearchItem{t, l, s})
			}
		}
	case "google":
		for _, i := range list(res.JSON["items"]) {
			t, _ := i["title"].(string)
			l, _ := i["link"].(string)
			s, _ := i["snippet"].(string)
			out = append(out, SearchItem{t, l, s})
		}
	}
	return out, prov, nil
}

func classifySearchErr(err error, prov string, ctx context.Context) *SearchErr {
	var b *Blocked
	if errors.As(err, &b) {
		if _, ok := searchMsgs[b.Reason]; ok {
			return searchErr(b.Reason, prov)
		}
		return searchErr("provider_down", prov)
	}
	var se *StatusErr
	if errors.As(err, &se) {
		if quotaCodes[se.Code] {
			return searchErr("provider_quota", prov)
		}
		if se.Status == 429 {
			return searchErr("rate_limited", prov)
		}
		return searchErr("provider_down", prov)
	}
	if ctx.Err() != nil || errors.Is(err, context.DeadlineExceeded) || strings.Contains(err.Error(), "deadline") || strings.Contains(err.Error(), "timeout") {
		return searchErr("timeout", prov)
	}
	return searchErr("provider_down", prov)
}

// Error texts kept in the usage table must not carry a query or a key that sits in a URL's query string (Google takes its key there).
var reURLQuery = regexp.MustCompile(`(https?://[^\s"?]+)\?[^\s"]*`)

func redactURLs(s string) string { return reURLQuery.ReplaceAllString(s, "$1?…") }

func (a *App) routesWebSearch() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	// what the settings card shows: no key, no query; everyone may look, only the owner changes it
	add("GET", "/api/websearch", ANY, func(r *Req) any {
		provs := []Row{}
		for _, p := range searchProvs {
			row := Row{"id": p.ID, "name": p.Name, "docs": p.Docs, "stores_results": p.Store, "key_set": a.cred(p.KeyName, "") != "",
				"key_in_env": env(p.KeyName, "") != "", "price_cents": a.priceCents(p.ID), "spent_cents": a.spent(p.ID), "calls_today": a.callsToday(p.ID),
				"calls_month": a.count("SELECT COUNT(*) n FROM usage WHERE integration=? AND month=?", p.ID, a.month())}
			if s := a.one("SELECT last4 FROM secret WHERE name=?", p.KeyName); s != nil && !row["key_in_env"].(bool) {
				row["key_hint"] = "…" + str(s, "last4")
			}
			if v, has := a.setting("daily_calls_" + p.ID); has {
				row["daily_limit"] = v
			}
			if v, has := a.setting("budget_cents_" + p.ID); has {
				row["budget_cents"] = v
			}
			if e := a.one("SELECT e.state, e.detail, e.created_at FROM usage_event e JOIN usage u ON u.id=e.usage_id WHERE u.integration=? AND e.state IN ('done','failed') ORDER BY e.id DESC LIMIT 1", p.ID); e != nil {
				row["last_call_at"], row["last_ok"] = str(e, "created_at"), str(e, "state") == "done"
			}
			provs = append(provs, row)
		}
		chosen, _ := a.setting("search_provider")
		return Row{"provider": a.searchProvider(), "chosen": chosen, "providers": provs}
	})
	// the settings test: one fixed query without a person's name, metered like any other search
	add("POST", "/api/websearch/test", OWNER, func(r *Req) any {
		prov := bs(r.Body, "provider")
		if prov == "" {
			prov = a.searchProvider()
		}
		if _, ok := searchProvByID(prov); !ok {
			bad(400, "provider must be brave, staan or google")
		}
		t0 := time.Now()
		items, _, err := a.adapters.webSearch(r.Ctx, "Hausarztpraxis Düsseldorf", "test", prov)
		a.audit(actor(r), "websearch_test", Row{"provider": prov, "ok": err == nil})
		if err != nil {
			e := err.(*SearchErr)
			return Row{"ok": false, "provider": prov, "error": e.Code, "message": e.Msg}
		}
		return Row{"ok": true, "provider": prov, "count": len(items), "ms": time.Since(t0).Milliseconds()}
	})
	return rs
}
