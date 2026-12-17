package main

import "strings"

// ---- Candidate profile (SRC-25) and the search defaults of a role (SRC-17 radius, SRC-19 own practice).

var profileFields = []string{"title", "specialty", "employer", "town", "languages", "own_practice", "notes"}

func checkProfile(b map[string]any) {
	if v, has := b["own_practice"]; has {
		if s, _ := v.(string); s != "yes" && s != "no" && s != "unknown" {
			bad(400, "own_practice must be yes, no or unknown")
		}
	}
	for _, k := range profileFields {
		if v, has := b[k]; has {
			s, isStr := v.(string)
			if !isStr {
				bad(400, k+" must be text")
			}
			if len(s) > 2000 || (k != "notes" && len(s) > 200) {
				bad(400, k+" is too long")
			}
		}
	}
}

func (a *App) setProfile(id int64, b map[string]any) {
	for _, k := range profileFields {
		if v, has := b[k]; has {
			s, _ := v.(string)
			a.run("UPDATE candidate SET "+k+"=? WHERE id=?", strings.TrimSpace(s), id)
		}
	}
	if _, has := b["name"]; has {
		a.setKeys(a.one("SELECT * FROM candidate WHERE id=?", id))
	}
	// the profile changes what a comparison sees: open pairs of this person are worked out again (decided ones stay)
	a.run("DELETE FROM dup_pair WHERE state='open' AND (a_id=? OR b_id=?)", id, id)
	a.dupCheck(id)
}

func checkPositionSearch(b map[string]any) {
	if v, has := b["radius_km"]; has && v != nil {
		f, isNum := v.(float64)
		if !isNum || f < 1 || f > 500 {
			bad(400, "radius_km must be 1..500")
		}
	}
	if v, has := b["centre"]; has && v != nil {
		if s, _ := v.(string); s != "" {
			if _, ok := findPlace(s); !ok {
				bad(400, "centre: unknown place")
			}
		}
	}
	if v, has := b["own_practice"]; has {
		if s, _ := v.(string); s != "any" && s != "exclude" && s != "only" {
			bad(400, "own_practice must be any, exclude or only")
		}
	}
}

func (a *App) setPositionSearch(id int64, b map[string]any) {
	if v, has := b["radius_km"]; has {
		a.run("UPDATE position SET radius_km=? WHERE id=?", v, id)
	}
	if v, has := b["centre"]; has {
		if s, _ := v.(string); s != "" {
			p, _ := findPlace(s)
			a.run("UPDATE position SET centre=? WHERE id=?", p.Name, id)
		} else {
			a.run("UPDATE position SET centre=NULL WHERE id=?", id)
		}
	}
	if v, has := b["own_practice"]; has {
		a.run("UPDATE position SET own_practice=? WHERE id=?", v, id)
	}
}

func (a *App) routesProfile() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	add("POST", "/api/candidates/:id/update", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		checkProfile(r.Body)
		a.setProfile(num(c, "id"), r.Body)
		a.audit(actor(r), "candidate_updated", Row{"id": num(c, "id")})
		return a.candOr404(r.P["id"])
	})
	// The text in the search box becomes filters that are shown as chips and can be edited (SRC-12, SRC-17, SRC-20).
	add("GET", "/api/search/parse", ANY, func(r *Req) any { return parseQuery(r.Q.Get("q")) })
	add("GET", "/api/places", ANY, func(r *Req) any {
		out := []Row{}
		for _, p := range places {
			out = append(out, Row{"name": p.Name, "lat": p.Lat, "lon": p.Lon})
		}
		return out
	})
	return rs
}
