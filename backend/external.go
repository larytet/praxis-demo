package main

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"time"
)

// ---- Search outside the pool (SRC-13, SRC-22, SRC-23, SRC-24, SRC-16).
// Sources are searched in parallel; one slow or failing source does not block the rest, and a source that cannot do this kind of query is shown as "not supported".
// Results are merged and de-duplicated, carry badges for the sources they were found in, and are NOT saved. A person adds them to the pool; saving starts the
// information-duty clock (spec 7) and assigns the role that was selected in the search (SRC-23).

type extResult struct {
	Name, Link, Snippet, Employer string
	Badges                        []string
	Uncertain                     bool // found by the same name only (publications): a person checks before adding (SRC-35)
}

type srcStatus struct {
	Source, Status, Error string
	Provider              string `json:",omitempty"` // for the web search: which provider answered
	Count                 int
	MS                    int64
}

var extSources = []string{"google", "publications", "linkedin", "jobboards", "registers"}

func (a *App) runSource(ctx context.Context, src, q, prof string) ([]extResult, srcStatus) {
	st := srcStatus{Source: src, Status: "ok"}
	t0 := time.Now()
	defer func() { st.MS = time.Since(t0).Milliseconds() }()
	cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	var out []extResult
	switch src {
	case "google":
		found, prov, err := a.adapters.webSearch(cctx, q, "external", "")
		if err != nil { // the other sources still run; the page shows why the web search gave nothing (SRC-34)
			e := err.(*SearchErr)
			return nil, srcStatus{Source: src, Status: e.Code, Error: e.Msg, Provider: prov, MS: time.Since(t0).Milliseconds()}
		}
		st.Provider = prov
		for _, i := range found {
			name := strings.TrimSpace(strings.SplitN(i.Title, " - ", 2)[0])
			if name == "" {
				continue
			}
			out = append(out, extResult{Name: name, Link: i.Link, Snippet: i.Snippet, Badges: []string{prov}})
		}
	case "publications":
		if prof == "mfa" {
			return nil, srcStatus{Source: src, Status: "not_supported", Error: "publication databases apply to doctors only"}
		}
		authors, err := a.adapters.authorSearch(cctx, q)
		if err != nil { // a failed source says why (SRC-35): never shown as "nothing found"
			code := "error"
			if pe, ok := err.(*PubErr); ok {
				code = pe.Code
			}
			return nil, srcStatus{Source: src, Status: code, Error: err.Error(), MS: time.Since(t0).Milliseconds()}
		}
		for _, au := range authors {
			name, _ := au["name"].(string)
			emp, _ := au["employer"].(string)
			link, _ := au["orcid"].(string)
			if name != "" {
				out = append(out, extResult{Name: name, Link: link, Employer: emp, Badges: []string{"publications"}, Uncertain: true})
			}
		}
	case "linkedin":
		res, err := a.adapters.linkedinSearch(cctx, q)
		if err != nil {
			return nil, srcStatus{Source: src, Status: statusOf(err), Error: err.Error(), MS: time.Since(t0).Milliseconds()}
		}
		if res.Status == 403 {
			return nil, srcStatus{Source: src, Status: "not_supported", Error: "LinkedIn offers no open candidate search (partner program only)"}
		}
	case "jobboards":
		return nil, srcStatus{Source: src, Status: "not_supported", Error: "no candidate database is offered by the connected boards; use the job-ad search for market context"}
	case "registers":
		return nil, srcStatus{Source: src, Status: "not_supported", Error: "registers are checked per person by name, not searched by text"}
	default:
		return nil, srcStatus{Source: src, Status: "not_supported", Error: "unknown source"}
	}
	st.Count = len(out)
	return out, st
}

func statusOf(err error) string {
	if err == context.DeadlineExceeded || strings.Contains(err.Error(), "deadline") || strings.Contains(err.Error(), "timeout") {
		return "timeout"
	}
	return "error"
}

func (a *App) routesExternal() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("POST", "/api/search/external", ANY, func(r *Req) any {
		q := strings.TrimSpace(bs(r.Body, "q"))
		if q == "" {
			bad(400, "q")
		}
		var chosen []string
		switch v := r.Body["sources"].(type) {
		case string:
			if v == "all" {
				chosen = extSources
			}
		case []any:
			for _, x := range v {
				if s, ok := x.(string); ok {
					chosen = append(chosen, s)
				}
			}
		}
		if len(chosen) == 0 {
			chosen = []string{"google"}
		}
		prof := bs(r.Body, "prof")
		// cost preview from the price tables (USE-2); a search above the limit needs a person's approval (SET-15)
		est, plan := 0.0, []Row{}
		for _, s := range chosen {
			supported := s == "google" || (s == "publications" && prof != "mfa") || s == "linkedin"
			c := 0.0
			if s == "google" { // "google" is the web search source; its price is the chosen provider's
				if p := a.searchProvider(); p != "off" {
					c = a.priceCents(p)
				}
			} else if supported {
				c = a.priceCents(s)
			}
			est += c
			plan = append(plan, Row{"source": s, "price_cents": c})
		}
		limit := a.settingFloat("search_approval_cents", 10)
		if bb(r.Body, "preview") {
			return Row{"estimated_cents": est, "approval_required": est > limit, "limit_cents": limit, "sources": plan}
		}
		if est > limit && !bb(r.Body, "approved") {
			panic(&HTTPError{Status: 409, Msg: "approval_required", Issues: []string{fmt.Sprintf("estimated %.2f cents, above the limit of %.2f cents", est, limit)}})
		}
		var mu sync.Mutex
		var wg sync.WaitGroup
		statuses := make([]srcStatus, len(chosen))
		perSource := make([][]extResult, len(chosen)) // kept in the order of the request, so the result does not depend on which source answers first
		for i, s := range chosen {
			wg.Add(1)
			go func(i int, s string) {
				defer wg.Done()
				defer func() {
					if rec := recover(); rec != nil { // a blocked or failing source (budget, daily limit) is reported for that source only
						msg := fmt.Sprint(rec)
						if b, ok := rec.(*Blocked); ok {
							msg = b.Reason
						}
						statuses[i] = srcStatus{Source: s, Status: "error", Error: msg}
					}
				}()
				res, st := a.runSource(r.Ctx, s, q, prof)
				mu.Lock()
				statuses[i] = st
				perSource[i] = res
				mu.Unlock()
			}(i, s)
		}
		wg.Wait()
		var all []extResult
		for _, l := range perSource {
			all = append(all, l...)
		}
		// merge and de-duplicate: the same normalised name is one result with several badges
		merged := []Row{}
		idx2 := map[string][]int{}
		for _, x := range all {
			key, _, _ := nameKeys(x.Name)
			// the same name is one result only when the workplaces do not contradict each other: two people with a common name stay two (SRC-5)
			found := -1
			for _, i := range idx2[key] {
				e := merged[i]["employer"].(string)
				if e == "" || x.Employer == "" || fold(e) == fold(x.Employer) {
					found = i
					break
				}
			}
			if found >= 0 {
				i := found
				row := merged[i]
				b := row["badges"].([]string)
				for _, nb := range x.Badges {
					if !contains(b, nb) {
						b = append(b, nb)
					}
				}
				row["badges"] = b
				if x.Uncertain {
					row["uncertain"] = true
				}
				if row["employer"] == "" && x.Employer != "" {
					row["employer"] = x.Employer
				}
				if row["link"] == "" && x.Link != "" {
					row["link"] = x.Link
				}
				continue
			}
			idx2[key] = append(idx2[key], len(merged))
			row := Row{"name": x.Name, "link": x.Link, "snippet": x.Snippet, "employer": x.Employer, "badges": append([]string{}, x.Badges...), "uncertain": x.Uncertain}
			if c := a.one("SELECT id FROM candidate WHERE name_key=? LIMIT 1", key); c != nil {
				row["in_pool"] = num(c, "id")
			}
			merged = append(merged, row)
		}
		sort2 := make([]Row, 0, len(statuses))
		for _, s := range statuses {
			row := Row{"source": s.Source, "status": s.Status, "count": s.Count, "error": s.Error, "ms": s.MS}
			if s.Provider != "" {
				row["provider"] = s.Provider
			}
			sort2 = append(sort2, row)
		}
		a.audit(actor(r), "external_search", Row{"sources": chosen, "results": len(merged)}) // no query text in the log: it can contain a person's name
		return Row{"results": merged, "sources": sort2, "estimated_cents": est, "saved": false}
	})

	// A person adds results to the pool. Saving starts the information-duty clock and assigns the role chosen in the search (SRC-23).
	add("POST", "/api/search/external/add", ANY, func(r *Req) any {
		items, _ := r.Body["items"].([]any)
		if len(items) == 0 || len(items) > 100 {
			bad(400, "items: 1 to 100")
		}
		var role any
		if v, has := r.Body["role_id"]; has && v != nil {
			role = num(a.posOr404(v), "id")
		}
		prof := bs(r.Body, "prof")
		if prof == "" {
			prof = "doctor"
		}
		if prof != "doctor" && prof != "mfa" {
			bad(400, "prof must be doctor or mfa")
		}
		days := a.settingInt("info_duty_days", 30)
		added := []int64{}
		for _, x := range items {
			m, _ := x.(map[string]any)
			name := strings.TrimSpace(bs(m, "name"))
			if name == "" {
				bad(400, "every item needs a name")
			}
			badges := []string{}
			if l, ok := m["badges"].([]any); ok {
				for _, b := range l {
					if s, ok := b.(string); ok {
						badges = append(badges, s)
					}
				}
			}
			src := "external"
			if len(badges) > 0 {
				src = "external:" + badges[0]
			}
			id := newCandidateRow(a, name, prof, bs(m, "email"), bs(m, "mobile"), "", src, rid(), false, nil) // contact data may come from a source tool or a later lookup
			a.startInfoDuty(id, badges)
			a.run("UPDATE candidate SET state='found', notes=? WHERE id=?", bs(m, "link"), id)
			if e := bs(m, "employer"); e != "" {
				a.run("UPDATE candidate SET employer=? WHERE id=?", e, id)
			}
			if role != nil {
				a.run("INSERT OR IGNORE INTO candidate_position VALUES (?,?)", id, role)
			}
			added = append(added, id)
		}
		a.audit(actor(r), "external_results_added", Row{"count": len(added), "role": role})
		return Row{"added": added, "info_due_days": days}
	})

	// SRC-24: starting a search from a role pre-fills specialty, radius, own practice and the centre.
	add("GET", "/api/positions/:id/search-prefill", ANY, func(r *Req) any {
		p := a.posOr404(r.P["id"])
		out := Row{"role_id": num(p, "id"), "q": str(p, "title"), "own_practice": str(p, "own_practice")}
		if s := str(p, "specialty"); s != "" {
			out["specialty"] = strings.Join(splitSpecialties(s), ",")
		}
		if num(p, "radius_km") > 0 {
			out["radius_km"] = num(p, "radius_km")
		}
		if c := str(p, "centre"); c != "" {
			out["near"] = c
		}
		return out
	})

	// SRC-16: turn a search into a role description: the text of the box becomes a draft role with the filters of the search.
	add("POST", "/api/search/to-role", ANY, func(r *Req) any {
		q := bs(r.Body, "q")
		if q == "" {
			bad(400, "q")
		}
		pq := parseQuery(q)
		f := pq["filters"].(Row)
		title := bs(r.Body, "title")
		if title == "" {
			title = strings.TrimSpace(pq["q"].(string))
		}
		if title == "" {
			title = "New role from search"
		}
		spec := ""
		if s, ok := f["specialty"].(string); ok {
			spec = s
		}
		id := a.run("INSERT INTO position(title,state,requirements,specialty,created_at) VALUES (?,?,?,?,?)", title, "draft", "{}", spec, a.clock.ISO())
		pb := Row{}
		if v, ok := f["radius_km"].(string); ok {
			var n float64
			fmt.Sscan(v, &n)
			pb["radius_km"] = n
		}
		if v, ok := f["near"].(string); ok {
			pb["centre"] = v
		}
		if v, ok := f["own_practice"].(string); ok {
			pb["own_practice"] = v
		}
		a.setPositionSearch(id, pb)
		a.audit(actor(r), "position_from_search", Row{"id": id})
		return Row{"id": id, "title": title, "specialty": spec, "filters": f}
	})

	add("GET", "/api/information-duty", ANY, func(r *Req) any {
		now := a.clock.Now()
		out := []Row{}
		for _, c := range a.all("SELECT id,name,source,badges,info_due_at FROM candidate WHERE info_due_at IS NOT NULL AND info_sent_at IS NULL ORDER BY info_due_at") {
			due, _ := time.Parse(isoFmt, str(c, "info_due_at"))
			c["days_left"] = int(due.Sub(now).Hours() / 24)
			c["overdue"] = now.After(due)
			out = append(out, c)
		}
		return out
	})
	add("POST", "/api/candidates/:id/information-given", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		a.run("UPDATE candidate SET info_sent_at=? WHERE id=?", a.clock.ISO(), num(c, "id"))
		a.audit(actor(r), "information_given", Row{"candidate": num(c, "id")})
		return Row{"ok": true}
	})
	return rs
}

// infoDutyTimers raises one alert a week before the information is due and one when it is overdue.
func (a *App) infoDutyTimers() {
	now := a.clock.Now()
	for _, c := range a.all("SELECT id,name,info_due_at FROM candidate WHERE info_due_at IS NOT NULL AND info_sent_at IS NULL") {
		due, err := time.Parse(isoFmt, str(c, "info_due_at"))
		if err != nil {
			continue
		}
		id := num(c, "id")
		switch {
		case now.After(due):
			if !a.exists("SELECT 1 x FROM alert WHERE kind='info_overdue' AND candidate_id=?", id) {
				a.alert("info_overdue", "Information duty overdue: "+str(c, "name"), id)
			}
		case now.After(due.AddDate(0, 0, -7)):
			if !a.exists("SELECT 1 x FROM alert WHERE kind='info_due' AND candidate_id=?", id) {
				a.alert("info_due", "Information duty due within 7 days: "+str(c, "name"), id)
			}
		}
	}
}

// startInfoDuty records where a person was found, the lawful basis and the date by which the person must be informed (spec 7).
func (a *App) startInfoDuty(id int64, badges []string) {
	jb, _ := json.Marshal(badges)
	a.run("UPDATE candidate SET badges=?, legal_basis='legitimate_interest', info_due_at=? WHERE id=?", string(jb), iso(a.clock.Now().AddDate(0, 0, a.settingInt("info_duty_days", 30))), id)
}
