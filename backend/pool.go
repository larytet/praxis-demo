package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

// ---- Candidate pool: filters, sort, free-text search with tolerant matching (SRC-6, SRC-7, SRC-12), saved searches (SRC-28, SRC-31),
// search history (SRC-15) and bulk actions (SRC-9).

// fold lowercases and removes umlauts, ß, punctuation and academic titles, so "Dr. med. Müller" and "mueller" meet.
func fold(s string) string {
	r := strings.NewReplacer("ä", "ae", "ö", "oe", "ü", "ue", "ß", "ss", "Ä", "ae", "Ö", "oe", "Ü", "ue", "é", "e", "è", "e")
	s = strings.ToLower(r.Replace(s))
	var b strings.Builder
	for _, c := range s {
		if unicode.IsLetter(c) || unicode.IsDigit(c) {
			b.WriteRune(c)
		} else {
			b.WriteRune(' ')
		}
	}
	var out []string
	for _, w := range strings.Fields(b.String()) {
		if w == "dr" || w == "med" || w == "prof" || w == "dipl" {
			continue
		}
		out = append(out, w)
	}
	return strings.Join(out, " ")
}

// A word and its synonyms: a search for one finds the others.
var synonyms = [][]string{
	{"hausarzt", "hausaerztin", "allgemeinmediziner", "allgemeinmedizinerin", "allgemeinmedizin"},
	{"mfa", "zfa", "medizinische", "fachangestellte", "fachangestellter"},
	{"arzt", "aerztin", "doctor", "doktor", "mediziner", "medizinerin"},
	{"internist", "internistin", "innere", "internal"},
}

func expand(tok string) []string {
	for _, g := range synonyms {
		for _, w := range g {
			if w == tok {
				return g
			}
		}
	}
	return []string{tok}
}

func lev(a, b string) int {
	ra, rb := []rune(a), []rune(b)
	prev := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		cur := make([]int, len(rb)+1)
		cur[0] = i
		for j := 1; j <= len(rb); j++ {
			c := 1
			if ra[i-1] == rb[j-1] {
				c = 0
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+c)
		}
		prev = cur
	}
	return prev[len(rb)]
}

// tokenHits: does the search word (or a synonym) occur in the words of a text, exactly, as a prefix, or with a typo (1 for 4+ letters, 2 for 8+)?
func tokenHits(tok string, words []string) bool {
	for _, t := range expand(tok) {
		for _, w := range words {
			if w == t || (len(t) >= 3 && strings.HasPrefix(w, t)) {
				return true
			}
			if len(t) >= 4 {
				allow := 1
				if len(t) >= 8 {
					allow = 2
				}
				if d := lev(t, w); d <= allow && len([]rune(w)) >= len([]rune(t))-allow {
					return true
				}
			}
		}
	}
	return false
}

// matchFields returns the names of the fields in which ALL words of the query are found (any field per word); empty means no match.
func matchFields(q string, fields map[string]string) []string {
	toks := strings.Fields(fold(q))
	if len(toks) == 0 {
		return nil
	}
	words := map[string][]string{}
	for k, v := range fields {
		words[k] = strings.Fields(fold(v))
	}
	hit := map[string]bool{}
	for _, t := range toks {
		found := false
		for k, w := range words {
			if tokenHits(t, w) {
				hit[k], found = true, true
			}
		}
		if !found {
			return nil
		}
	}
	out := []string{}
	for k := range hit {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func (a *App) searchPool(r *Req) any {
	where, args := []string{"1=1"}, []any{}
	if v := r.Q.Get("prof"); v != "" {
		where, args = append(where, "c.prof=?"), append(args, v)
	}
	if v := r.Q.Get("state"); v != "" {
		where, args = append(where, "c.state=?"), append(args, v)
	}
	if v := r.Q.Get("source"); v != "" {
		where, args = append(where, "c.source LIKE ?"), append(args, v+"%")
	}
	if r.Q.Get("verified") == "1" {
		where = append(where, "c.email_verified=1")
	}
	if v := r.Q.Get("min_score"); v != "" {
		where, args = append(where, "c.score>=?"), append(args, v)
	}
	if v := r.Q.Get("role"); v != "" {
		where, args = append(where, "c.id IN (SELECT candidate_id FROM candidate_position WHERE position_id=?)"), append(args, v)
	}
	order := map[string]string{"name": "lower(c.name)", "score": "c.score DESC", "-score": "c.score ASC", "created": "c.created_at DESC", "state": "c.state, lower(c.name)", "source": "c.source, lower(c.name)", "": "c.id"}
	ord, ok := order[r.Q.Get("sort")]
	if !ok {
		bad(400, "sort must be name, score, -score, created, state or source")
	}
	rows := a.all("SELECT c.id,c.name,c.prof,c.state,c.source,c.score,c.score_reason,c.register_status,c.attempts,c.due_at,c.email_verified,c.created_at,c.title,c.specialty,c.employer,c.town,c.languages,c.own_practice,c.notes, EXISTS(SELECT 1 FROM dnc d WHERE d.candidate_id=c.id) AS dnc FROM candidate c WHERE "+strings.Join(where, " AND ")+" ORDER BY "+ord, args...)
	rows = a.profileFilters(r, rows)
	q := strings.TrimSpace(r.Q.Get("q"))
	if q == "" {
		return rows
	}
	a.recordSearch(r, q, 0)
	out := []Row{}
	for _, c := range rows {
		id := num(c, "id")
		prof := "arzt doctor"
		if str(c, "prof") == "mfa" {
			prof = "mfa medizinische fachangestellte"
		}
		fields := map[string]string{"name": str(c, "name"), "profession": prof, "source": str(c, "source"), "state": str(c, "state"), "reason": str(c, "score_reason"),
			"title": str(c, "title"), "specialty": str(c, "specialty"), "employer": str(c, "employer"), "town": str(c, "town"), "languages": str(c, "languages"), "profile_notes": str(c, "notes")}
		var b []string
		for _, m := range a.all("SELECT body FROM message WHERE candidate_id=?", id) {
			b = append(b, str(m, "body"))
		}
		fields["messages"] = strings.Join(b, " ")
		b = nil
		for _, m := range a.all("SELECT text FROM reply WHERE candidate_id=?", id) {
			b = append(b, str(m, "text"))
		}
		fields["replies"] = strings.Join(b, " ")
		b = nil
		for _, m := range a.all("SELECT notes FROM scorecard WHERE candidate_id=?", id) {
			b = append(b, str(m, "notes"))
		}
		fields["notes"] = strings.Join(b, " ")
		if m := matchFields(q, fields); len(m) > 0 {
			c["matched"] = m
			c["selectable"] = num(c, "dnc") == 0 // do-not-contact people are shown as such and cannot be picked for contact
			out = append(out, c)
		}
	}
	if r.User != nil { // a background run for a saved search must not touch a person's history
		a.run("UPDATE search_history SET hits=? WHERE id=(SELECT MAX(id) FROM search_history WHERE q=?)", int64(len(out)), q)
	}
	return out
}

func (a *App) recordSearch(r *Req, q string, hits int64) {
	if r.User != nil {
		a.run("INSERT INTO search_history(user_id,q,hits,created_at) VALUES (?,?,?,?)", uid(r), q, hits, a.clock.ISO())
	}
}

func (a *App) routesPool() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	ok := func() any { return Row{"ok": true} }

	// SRC-15: the user's own history; a query used 3 times or more and not saved yet is suggested as a saved search.
	add("GET", "/api/search/history", ANY, func(r *Req) any {
		hist := a.all("SELECT q, COUNT(*) n, MAX(created_at) last_at, MAX(hits) hits FROM search_history WHERE user_id=? GROUP BY q ORDER BY MAX(id) DESC LIMIT 50", uid(r))
		for _, h := range hist {
			h["suggest_save"] = num(h, "n") >= 3 && !a.exists("SELECT 1 x FROM saved_search WHERE lower(name)=lower(?) OR query LIKE ?", str(h, "q"), "%\"q\":"+jsonStr(str(h, "q"))+"%")
		}
		return hist
	})

	// SRC-28: saved searches belong to the practice. The query is stored as JSON (text, filters, sort, role).
	add("GET", "/api/saved-searches", ANY, func(r *Req) any {
		order := "uses DESC, id"
		if a.settingStr("saved_search_order", "uses") == "recent" {
			order = "last_used_at DESC, id"
		}
		return a.all("SELECT * FROM saved_search ORDER BY " + order)
	})
	add("POST", "/api/saved-searches", ANY, func(r *Req) any {
		q, _ := r.Body["query"].(map[string]any)
		if len(q) == 0 {
			bad(400, "query")
		}
		name := bs(r.Body, "name")
		if name == "" { // the default name comes from the text or the filters
			name = bs(q, "q")
			if name == "" {
				for _, k := range []string{"prof", "state", "source", "role"} {
					if v := bs(q, k); v != "" {
						name += k + ":" + v + " "
					}
				}
				name = strings.TrimSpace(name)
			}
		}
		if name == "" || len(name) > 80 {
			bad(400, "name must be 1..80 characters")
		}
		raw, _ := json.Marshal(q)
		id := a.run("INSERT INTO saved_search(name,query,created_by,created_at) VALUES (?,?,?,?)", name, string(raw), uid(r), a.clock.ISO())
		a.audit(actor(r), "saved_search_added", Row{"id": id, "name": name})
		return Row{"id": id, "name": name}
	})
	add("POST", "/api/saved-searches/:id/use", ANY, func(r *Req) any {
		s := a.one("SELECT * FROM saved_search WHERE id=?", r.P["id"])
		if s == nil {
			bad(404, "saved search")
		}
		a.run("UPDATE saved_search SET uses=uses+1, last_used_at=? WHERE id=?", a.clock.ISO(), num(s, "id"))
		var q any
		_ = json.Unmarshal([]byte(str(s, "query")), &q)
		return Row{"id": num(s, "id"), "name": str(s, "name"), "query": q}
	})
	// Alerts for new matches: switching it on remembers who matches now; every tick afterwards alerts once per batch of new people.
	add("POST", "/api/saved-searches/:id/notify", ANY, func(r *Req) any {
		s := a.one("SELECT * FROM saved_search WHERE id=?", r.P["id"])
		if s == nil {
			bad(404, "saved search")
		}
		on := bb(r.Body, "on")
		seen := "[]"
		if on {
			b, _ := json.Marshal(a.savedSearchIDs(s))
			seen = string(b)
		}
		a.run("UPDATE saved_search SET notify=?, seen_ids=? WHERE id=?", on, seen, num(s, "id"))
		a.audit(actor(r), "saved_search_notify", Row{"id": num(s, "id"), "on": on})
		return ok()
	})
	add("DELETE", "/api/saved-searches/:id", ANY, func(r *Req) any {
		if a.changes("DELETE FROM saved_search WHERE id=?", r.P["id"]) == 0 {
			bad(404, "saved search")
		}
		a.audit(actor(r), "saved_search_deleted", Row{"id": r.P["id"]})
		return ok()
	})
	// SRC-31: what the Search page puts into the empty box (not run): the most used, the most recent, or none (setting default_search).
	add("GET", "/api/saved-searches/default", ANY, func(r *Req) any {
		mode := a.settingStr("default_search", "most_used")
		var s Row
		switch mode {
		case "most_used":
			s = a.one("SELECT * FROM saved_search WHERE uses>0 ORDER BY uses DESC, id LIMIT 1")
		case "recent":
			s = a.one("SELECT * FROM saved_search WHERE last_used_at IS NOT NULL ORDER BY last_used_at DESC, id DESC LIMIT 1")
		}
		if s == nil {
			return Row{"mode": mode, "saved_search": nil}
		}
		return Row{"mode": mode, "saved_search": Row{"id": num(s, "id"), "name": str(s, "name"), "query": s["query"]}}
	})

	// SRC-9: bulk actions. Approve for contact prepares first-message drafts (a person still approves each one); park; reject (owner only).
	add("POST", "/api/candidates/bulk", ANY, func(r *Req) any {
		action := bs(r.Body, "action")
		ids, _ := r.Body["ids"].([]any)
		if len(ids) == 0 || len(ids) > 200 {
			bad(400, "ids: 1 to 200")
		}
		if action != "approve" && action != "park" && action != "reject" {
			bad(400, "action must be approve, park or reject")
		}
		if action == "reject" && r.User["role"] != "owner" {
			bad(403, "only the owner rejects")
		}
		res := Row{"done": 0, "skipped": []Row{}}
		skip := func(id int64, why string) {
			res["skipped"] = append(res["skipped"].([]Row), Row{"id": id, "reason": why})
		}
		for _, x := range ids {
			f, isNum := x.(float64)
			if !isNum {
				continue
			}
			c := a.one("SELECT * FROM candidate WHERE id=?", int64(f))
			if c == nil {
				skip(int64(f), "not_found")
				continue
			}
			id := num(c, "id")
			if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", id) {
				skip(id, "do_not_contact")
				continue
			}
			switch action {
			case "approve":
				if str(c, "state") != "matched" {
					skip(id, "not_matched")
					continue
				}
				if a.exists("SELECT 1 x FROM message WHERE candidate_id=? AND kind='first'", id) {
					skip(id, "already_has_first_message")
					continue
				}
				a.proposeFirst(id, nil)
			case "park":
				a.run("UPDATE candidate SET state='parked', due_at=NULL WHERE id=?", id)
			case "reject":
				a.run("UPDATE candidate SET state='rejected', state_at=?, due_at=NULL WHERE id=?", a.clock.ISO(), id)
				a.run("UPDATE task SET state='done' WHERE candidate_id=? AND state='open'", id)
				a.run("UPDATE message SET state='cancelled' WHERE candidate_id=? AND state='scheduled'", id)
			}
			a.recordDecision("bulk_"+action, c, "accepted", uid(r))
			res["done"] = res["done"].(int) + 1
		}
		a.audit(actor(r), "bulk_"+action, Row{"done": res["done"], "skipped": len(res["skipped"].([]Row))})
		return res
	})
	return rs
}

func jsonStr(s string) string { b, _ := json.Marshal(s); return string(b) }

func (a *App) settingStr(key, def string) string {
	if v, has := a.setting(key); has {
		if s, isStr := v.(string); isStr && s != "" {
			return s
		}
	}
	return def
}

// profileFilters: specialty (several, either matches), own practice, radius around a town; defaults of a role with defaults=1.
func (a *App) profileFilters(r *Req, rows []Row) []Row {
	specialty, near, radius, own := r.Q.Get("specialty"), r.Q.Get("near"), r.Q.Get("radius_km"), r.Q.Get("own_practice")
	if r.Q.Get("defaults") == "1" && r.Q.Get("role") != "" {
		if p := a.one("SELECT * FROM position WHERE id=?", r.Q.Get("role")); p != nil {
			if near == "" && str(p, "centre") != "" {
				near = str(p, "centre")
			}
			if radius == "" && num(p, "radius_km") > 0 {
				radius = fmt.Sprint(num(p, "radius_km"))
			}
			if own == "" && str(p, "own_practice") != "any" {
				own = str(p, "own_practice")
			}
			if specialty == "" && str(p, "specialty") != "" {
				specialty = str(p, "specialty")
			}
		}
	}
	if own != "" && own != "any" && own != "exclude" && own != "only" {
		bad(400, "own_practice must be any, exclude or only")
	}
	var centre place
	if near != "" {
		p, ok := findPlace(near)
		if !ok {
			bad(400, "near: unknown place")
		}
		centre = p
		if radius == "" {
			bad(400, "radius_km is required with near")
		}
	}
	rad, _ := strconv.ParseFloat(radius, 64)
	if near != "" && (rad < 1 || rad > 500) {
		bad(400, "radius_km must be 1..500")
	}
	wanted := splitSpecialties(specialty)
	out := make([]Row, 0, len(rows))
	for _, c := range rows {
		if len(wanted) > 0 && !contains(wanted, canonSpecialty(str(c, "specialty"))) {
			continue
		}
		switch own { // SRC-19: "unknown" is kept and tagged, never dropped silently
		case "exclude":
			if str(c, "own_practice") == "yes" {
				continue
			}
		case "only":
			if str(c, "own_practice") != "yes" {
				continue
			}
		}
		if near != "" {
			p, ok := findPlace(str(c, "town"))
			if !ok { // no town, or one we have no coordinates for: not counted inside the radius, because the data does not show it
				if r.Q.Get("include_unknown") != "1" {
					continue
				}
				c["location"] = "unknown"
			} else {
				d := km(centre, p)
				if d > rad {
					continue
				}
				c["distance_km"], c["distance_basis"] = math.Round(d*10)/10, "workplace" // a workplace distance unless a source gives a home address (SRC-18)
			}
		}
		out = append(out, c)
	}
	return out
}

// savedSearchIDs runs a saved search as the system (no user, so no history) and returns the ids of the people it finds.
func (a *App) savedSearchIDs(s Row) []int64 {
	var q map[string]any
	_ = json.Unmarshal([]byte(str(s, "query")), &q)
	v := url.Values{}
	for k, x := range q {
		switch t := x.(type) {
		case string:
			v.Set(k, t)
		case float64:
			v.Set(k, strconv.FormatFloat(t, 'f', -1, 64))
		case bool:
			if t {
				v.Set(k, "1")
			}
		}
	}
	ids := []int64{}
	if rows, ok := a.searchPool(&Req{Q: v, Body: map[string]any{}, P: map[string]string{}}).([]Row); ok {
		for _, row := range rows {
			if row["selectable"] == false {
				continue
			}
			ids = append(ids, num(row, "id"))
		}
	}
	return ids
}

func (a *App) savedSearchTimers() {
	for _, s := range a.all("SELECT * FROM saved_search WHERE notify=1") {
		var seen []int64
		_ = json.Unmarshal([]byte(str(s, "seen_ids")), &seen)
		known := map[int64]bool{}
		for _, id := range seen {
			known[id] = true
		}
		now, fresh := a.savedSearchIDs(s), 0
		for _, id := range now {
			if !known[id] {
				fresh++
			}
		}
		if fresh == 0 {
			continue
		}
		b, _ := json.Marshal(now)
		a.run("UPDATE saved_search SET seen_ids=? WHERE id=?", string(b), num(s, "id"))
		a.alert("saved_search_new", fmt.Sprintf("%d new match(es) for the saved search \"%s\"", fresh, str(s, "name")), 0)
	}
}
