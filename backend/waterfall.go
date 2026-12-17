package main

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"time"
)

// ---- Source waterfall for contact data (SET-9, CON-10): sources are tried in a set order (email finder, phone directory, places).
// A step counts only when its data reaches the minimum quality; the run stops at the first accepted hit or runs on to collect all (setting).
// Each step is metered like any source call (5.12). A hit updates the contact data; a miss leaves the person in the verification inbox.

var waterfallSteps = []string{"emailfinder", "phonedir", "places"}

func validWaterfall(s string) bool {
	seen := map[string]bool{}
	for _, p := range strings.Split(s, ",") {
		p = strings.TrimSpace(p)
		if !contains(waterfallSteps, p) || seen[p] {
			return false
		}
		seen[p] = true
	}
	return s != ""
}

type wfHit struct {
	Email, Phone, Address string
	Quality               int
	Valid                 bool
}

func (a *App) wfStep(ctx context.Context, step string, c Row) (*wfHit, error) {
	cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	name := str(c, "name")
	switch step {
	case "emailfinder":
		res, err := a.adapters.do(cctx, "emailfinder", fmt.Sprint(num(c, "id")), "GET", fmt.Sprintf("%s/emailfinder/find?name=%s&employer=%s", a.adapters.base["emailfinder"], url.QueryEscape(name), url.QueryEscape(str(c, "employer"))), nil)
		if err != nil {
			return nil, err
		}
		d, _ := res.JSON["data"].(map[string]any)
		email, _ := d["email"].(string)
		if email == "" {
			return nil, nil
		}
		q, _ := d["confidence"].(float64)
		st, _ := d["status"].(string)
		return &wfHit{Email: email, Quality: int(q), Valid: st == "valid"}, nil
	case "phonedir":
		res, err := a.adapters.do(cctx, "phonedir", fmt.Sprint(num(c, "id")), "GET", fmt.Sprintf("%s/phonedir/search?name=%s&town=%s", a.adapters.base["phonedir"], url.QueryEscape(name), url.QueryEscape(str(c, "town"))), nil)
		if err != nil {
			return nil, err
		}
		rs := list(res.JSON["results"])
		if len(rs) == 0 {
			return nil, nil
		}
		ph, _ := rs[0]["phone"].(string)
		q, _ := rs[0]["match"].(float64)
		if ph == "" {
			return nil, nil
		}
		return &wfHit{Phone: ph, Quality: int(q)}, nil
	case "places":
		q := name
		if e := str(c, "employer"); e != "" {
			q = e
		}
		res, err := a.adapters.do(cctx, "google", fmt.Sprint(num(c, "id")), "GET", fmt.Sprintf("%s/maps/api/place/findplacefromtext/json?input=%s&inputtype=textquery&fields=name,formatted_address,formatted_phone_number", a.adapters.base["google"], url.QueryEscape(q)), nil)
		if err != nil {
			return nil, err
		}
		cs := list(res.JSON["candidates"])
		if len(cs) == 0 {
			return nil, nil
		}
		ph, _ := cs[0]["formatted_phone_number"].(string)
		ad, _ := cs[0]["formatted_address"].(string)
		if ph == "" {
			return nil, nil
		}
		// a place found by the person's employer name is a weaker match than a directory entry for the person
		quality := 50
		if str(c, "employer") != "" {
			quality = 65
		}
		return &wfHit{Phone: ph, Address: ad, Quality: quality}, nil
	}
	return nil, nil
}

func (a *App) routesWaterfall() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("POST", "/api/candidates/:id/find-contact", ANY, func(r *Req) any {
		c := a.candOr404(r.P["id"])
		id := num(c, "id")
		if a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", id) {
			bad(409, "do_not_contact")
		}
		order := a.settingStr("waterfall_order", strings.Join(waterfallSteps, ","))
		minQ := a.settingInt("waterfall_min_quality", 60)
		stopFirst := a.settingStr("waterfall_stop", "first_hit") == "first_hit"
		trace := []Row{}
		var email, phone string
		emailOK := false
		for _, step := range strings.Split(order, ",") {
			step = strings.TrimSpace(step)
			row := Row{"step": step}
			func() {
				defer func() {
					if rec := recover(); rec != nil { // a blocked step (budget, daily limit) is skipped, the next one still runs
						msg := fmt.Sprint(rec)
						if b, ok := rec.(*Blocked); ok {
							msg = b.Reason
						}
						row["status"], row["error"] = "error", msg
					}
				}()
				h, err := a.wfStep(r.Ctx, step, c)
				switch {
				case err != nil:
					row["status"], row["error"] = "error", err.Error()
				case h == nil:
					row["status"] = "miss"
				case h.Quality < int(minQ):
					row["status"], row["quality"] = "below_minimum", h.Quality
				default:
					row["status"], row["quality"] = "hit", h.Quality
					if h.Email != "" && email == "" {
						email, emailOK = h.Email, h.Valid
						row["email"] = h.Email
					}
					if h.Phone != "" && phone == "" {
						phone = h.Phone
						row["phone"] = h.Phone
					}
					if h.Address != "" {
						row["address"] = h.Address
					}
				}
			}()
			trace = append(trace, row)
			if row["status"] == "hit" && stopFirst {
				break
			}
		}
		hit := email != "" || phone != ""
		if email != "" && (str(c, "email") == "" || str(c, "state") == "invalid_contact") { // a bounced address is replaced
			a.run("UPDATE candidate SET email=?, email_verified=? WHERE id=?", email, emailOK, id)
		}
		if phone != "" && str(c, "mobile") == "" && strings.HasPrefix(strings.ReplaceAll(phone, " ", ""), "+491") { // only a mobile number is a WhatsApp channel
			a.run("UPDATE candidate SET mobile=?, mobile_norm=? WHERE id=?", phone, mobileNorm(phone), id)
		} else if phone != "" {
			a.run("UPDATE candidate SET notes=COALESCE(notes||char(10),'')||? WHERE id=?", "Phone (landline, no channel): "+phone, id)
		}
		state := str(c, "state")
		if hit && state == "invalid_contact" && (email != "" || strings.HasPrefix(strings.ReplaceAll(phone, " ", ""), "+491")) {
			a.run("UPDATE candidate SET state='matched' WHERE id=?", id)
			a.run("UPDATE task SET state='done' WHERE candidate_id=? AND kind='verify_contact' AND state='open'", id)
			state = "matched"
		}
		a.audit(actor(r), "find_contact", Row{"candidate": id, "hit": hit, "steps": len(trace)})
		return Row{"hit": hit, "state": state, "steps": trace, "min_quality": minQ, "order": order, "email_verified": emailOK && email != ""}
	})
	return rs
}
