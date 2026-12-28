package main

import (
	"encoding/json"
	"regexp"
	"sort"
	"strings"
)

// Corrections to an unsolicited application (spec INB-10). The original stays in inbound as it arrived; a person's corrections are kept
// apart in inbound_fix, one row per field, with who and when. Everything that uses the application (the list, Accept, the thank-you,
// the missing items, the role suggestion) sees the corrected values; the original is shown next to them when asked for.

// fixField: the name in the API, and where the original lives (a column of inbound, or a key of extracted).
var fixFields = map[string]string{"name": "from_name", "email": "from_email", "mobile": "from_mobile", "prof": "prof", "specialty": "x:specialty", "town": "x:town", "languages": "x:languages"}

var (
	reEmailOK  = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
	reNonDigit = regexp.MustCompile(`\D`)
)

func (a *App) inboundFixes(id int64) map[string]Row {
	out := map[string]Row{}
	for _, f := range a.all("SELECT field, value, fixed_by, fixed_at FROM inbound_fix WHERE inbound_id=?", id) {
		out[str(f, "field")] = f
	}
	return out
}

func origOf(r Row, ex map[string]any, field string) string {
	col := fixFields[field]
	if strings.HasPrefix(col, "x:") {
		return bs(ex, col[2:])
	}
	return str(r, col)
}

// inboundApply returns the row with the corrections applied (same shape as the stored row) and, when there are any, "original" (the
// stored values of the corrected fields) and "fixed" (who and when). Missing items and the role suggestion follow the corrected values.
func (a *App) inboundApply(r Row) Row {
	out := Row{}
	for k, v := range r {
		out[k] = v
	}
	fx := a.inboundFixes(num(r, "id"))
	if len(fx) == 0 {
		return out
	}
	var ex map[string]any
	json.Unmarshal([]byte(str(r, "extracted")), &ex)
	if ex == nil {
		ex = map[string]any{}
	}
	orig, fixed := Row{}, Row{}
	for field, f := range fx {
		col := fixFields[field]
		if col == "" {
			continue
		}
		orig[field] = origOf(r, ex, field)
		fixed[field] = Row{"by": f["fixed_by"], "at": f["fixed_at"]}
		v := str(f, "value")
		if strings.HasPrefix(col, "x:") {
			ex[col[2:]] = v
		} else {
			out[col] = v
		}
	}
	if _, ok := fx["prof"]; ok {
		ex["prof"] = out["prof"]
		delete(ex, "prof_from")
		delete(ex, "prof_why")
	}
	// missing items: the contact and the profession papers follow the corrected values; the rest (CV) stays as it was read
	var ms []string
	json.Unmarshal([]byte(str(r, "missing")), &ms)
	var f inboundFacts
	b, _ := json.Marshal(ex)
	json.Unmarshal(b, &f)
	var files []string
	mailOnly := str(r, "source") == "mailbox"
	if mailOnly {
		for _, x := range a.all("SELECT name FROM mail_file WHERE inbound_id=?", num(r, "id")) {
			files = append(files, str(x, "name"))
		}
	}
	need := missingItems(f, str(r, "text"), str(out, "from_email"), str(out, "from_mobile"), files, mailOnly)
	keep := []string{}
	for _, m := range ms {
		if m == "Lebenslauf" {
			keep = append(keep, m)
		}
	}
	for _, m := range need {
		if m != "Lebenslauf" {
			keep = append(keep, m)
		}
	}
	mj, _ := json.Marshal(keep)
	out["missing"] = string(mj)
	ej, _ := json.Marshal(ex)
	out["extracted"] = string(ej)
	_, p := fx["prof"]
	_, s := fx["specialty"]
	_, t := fx["town"]
	if (p || s || t) && (str(r, "kind") == "application" || str(r, "kind") == "inquiry") {
		role, why := a.suggestRole(f)
		out["suggested_role_id"], out["role_reason"] = nil, why
		if role > 0 {
			out["suggested_role_id"] = role
		}
	}
	out["original"], out["fixed"] = orig, fixed
	return out
}

func (a *App) routesInboundFix() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	// A person corrects an undecided application. Body: the fields to set ({"email": "..."}), and "reset": [fields] to go back to the
	// original. A value equal to the original removes the correction. The original is never changed.
	add("PUT", "/api/applications/:id/fix", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		if str(in, "state") != "new" {
			bad(409, "already decided")
		}
		id := num(in, "id")
		var ex map[string]any
		json.Unmarshal([]byte(str(in, "extracted")), &ex)
		set := map[string]string{}
		for k, v := range r.Body {
			if k == "reset" {
				continue
			}
			if fixFields[k] == "" {
				bad(400, "unknown field: "+k)
			}
			s, ok := v.(string)
			if !ok {
				bad(400, k+" must be text")
			}
			s = strings.TrimSpace(s)
			if len(s) > 200 {
				bad(400, k+": at most 200 characters")
			}
			switch k {
			case "email":
				s = strings.ToLower(s)
				if s != "" && !reEmailOK.MatchString(s) {
					bad(400, "email is not a valid address")
				}
			case "mobile":
				if d := reNonDigit.ReplaceAllString(s, ""); s != "" && (len(d) < 9 || len(d) > 15) {
					bad(400, "mobile: 9 to 15 digits")
				}
			case "prof":
				if s != "" && s != "doctor" && s != "mfa" {
					bad(400, "prof must be doctor or mfa")
				}
			}
			set[k] = s
		}
		var reset []string
		if l, ok := r.Body["reset"].([]any); ok {
			for _, x := range l {
				if s, _ := x.(string); fixFields[s] != "" {
					reset = append(reset, s)
				} else {
					bad(400, "reset: unknown field")
				}
			}
		}
		if len(set) == 0 && len(reset) == 0 {
			bad(400, "nothing to change")
		}
		// an edit cannot get around the do-not-contact list
		eff := a.inboundApply(in)
		email, mobile := str(eff, "from_email"), str(eff, "from_mobile")
		if v, ok := set["email"]; ok {
			email = v
		}
		if v, ok := set["mobile"]; ok {
			mobile = v
		}
		if (set["email"] != "" || set["mobile"] != "") && a.suppressed(set["email"], set["mobile"]) {
			bad(409, "on the do-not-contact list")
		}
		var fields []string
		for k, v := range set {
			if v == origOf(in, ex, k) {
				a.run("DELETE FROM inbound_fix WHERE inbound_id=? AND field=?", id, k)
			} else {
				a.run("INSERT INTO inbound_fix(inbound_id,field,value,fixed_by,fixed_at) VALUES (?,?,?,?,?) ON CONFLICT(inbound_id,field) DO UPDATE SET value=excluded.value, fixed_by=excluded.fixed_by, fixed_at=excluded.fixed_at",
					id, k, v, actor(r), a.clock.ISO())
			}
			fields = append(fields, k)
		}
		for _, k := range reset {
			a.run("DELETE FROM inbound_fix WHERE inbound_id=? AND field=?", id, k)
			fields = append(fields, k)
		}
		sort.Strings(fields)
		a.audit(actor(r), "inbound_corrected", Row{"id": id, "fields": fields, "reset": len(reset) > 0}) // the fields, never the values
		// a corrected contact may belong to someone we know: the message joins that person, as on arrival
		_, ce := set["email"]
		_, cm := set["mobile"]
		if ce || cm {
			if known := a.knownByContact(email, mobile); known != nil {
				cid := num(known, "id")
				a.run("INSERT INTO reply(candidate_id,channel,text,intent,confidence,created_at) VALUES (?,?,?,?,?,?)", cid, str(in, "channel"), str(in, "text"), "unknown", 0.0, a.clock.ISO())
				a.run("UPDATE inbound SET state='linked', candidate_id=? WHERE id=?", cid, id)
				a.alert("inbound_known", "Message from a known person: "+str(known, "name"), cid)
			}
		}
		return a.inboundView(a.inboundOr404(id))
	})
	return rs
}

// knownByContact finds a candidate with this email (case ignored) or this mobile (digits compared).
func (a *App) knownByContact(email, mobile string) Row {
	if email != "" {
		if k := a.one("SELECT * FROM candidate WHERE lower(email)=?", strings.ToLower(email)); k != nil {
			return k
		}
	}
	if mobile != "" {
		for _, c := range a.all("SELECT * FROM candidate WHERE mobile IS NOT NULL") {
			if mobileNorm(str(c, "mobile")) == mobileNorm(mobile) {
				return c
			}
		}
	}
	return nil
}
