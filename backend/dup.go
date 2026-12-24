package main

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"unicode"
)

// ---- Duplicate detection across sources (SRC-5).
// Step 1 finds possible pairs cheaply: shared email or mobile, the same normalised name (any order, titles and umlauts folded), two or more shared name parts
// (hyphenated or changed surnames), or the same sound (Kölner Phonetik) for the whole name. Step 2 compares the profile fields we hold and gives a verdict with a reason that
// names what agrees and what conflicts. A pair is "likely" only with a shared identifier and no conflict; a name alone is never more than "possible".
// A person decides: nothing is merged automatically. A merge works per field, keeps the dropped record in the merge log and can be undone.
// The comparison is rule-based; a language-model comparison can replace step 2 later (it would be metered, USE-3).

// koelner returns the Kölner Phonetik code of one word.
func koelner(w string) string {
	rs := []rune(fold(w))
	var out []byte
	at := func(i int) rune {
		if i < 0 || i >= len(rs) {
			return 0
		}
		return rs[i]
	}
	in := func(r rune, set string) bool { return r != 0 && strings.ContainsRune(set, r) }
	for i, c := range rs {
		var code string
		switch {
		case in(c, "aeijouy"):
			code = "0"
		case c == 'h':
			code = ""
		case c == 'b':
			code = "1"
		case c == 'p':
			if at(i+1) == 'h' {
				code = "3"
			} else {
				code = "1"
			}
		case c == 'd' || c == 't':
			if in(at(i+1), "csz") {
				code = "8"
			} else {
				code = "2"
			}
		case in(c, "fvw"):
			code = "3"
		case in(c, "gkq"):
			code = "4"
		case c == 'c':
			if i == 0 {
				if in(at(i+1), "ahkloqrux") {
					code = "4"
				} else {
					code = "8"
				}
			} else if in(at(i-1), "sz") || !in(at(i+1), "ahkoqux") {
				code = "8"
			} else {
				code = "4"
			}
		case c == 'x':
			if in(at(i-1), "ckq") {
				code = "8"
			} else {
				code = "48"
			}
		case c == 'l':
			code = "5"
		case c == 'm' || c == 'n':
			code = "6"
		case c == 'r':
			code = "7"
		case c == 's' || c == 'z':
			code = "8"
		}
		for _, d := range []byte(code) {
			if len(out) == 0 || out[len(out)-1] != d {
				out = append(out, d)
			}
		}
	}
	res := []byte{}
	for i, d := range out {
		if d != '0' || i == 0 {
			res = append(res, d)
		}
	}
	return string(res)
}

func digitsOnly(s string) bool {
	for _, c := range s {
		if unicode.IsDigit(c) {
			return true
		}
	}
	return false
}

func mobileNorm(m string) string {
	var b strings.Builder
	for _, c := range m {
		if unicode.IsDigit(c) {
			b.WriteRune(c)
		}
	}
	d := b.String()
	switch {
	case strings.HasPrefix(d, "0049"):
		d = d[2:]
	case strings.HasPrefix(d, "0"):
		d = "49" + d[1:]
	}
	if len(d) < 7 {
		return ""
	}
	return d
}

// nameKeys: sorted folded name parts, the phonetic key of the whole name (empty if a part holds digits) and the parts.
func nameKeys(name string) (key, phon string, parts []string) {
	parts = strings.Fields(fold(name))
	sort.Strings(parts)
	key = strings.Join(parts, " ")
	var codes []string
	for _, p := range parts {
		if digitsOnly(p) {
			return key, "", parts
		}
		codes = append(codes, koelner(p))
	}
	sort.Strings(codes)
	return key, strings.Join(codes, " "), parts
}

// setKeys stores the keys of one candidate (also for rows made before this feature).
func (a *App) setKeys(c Row) {
	id := num(c, "id")
	key, phon, parts := nameKeys(str(c, "name"))
	a.run("UPDATE candidate SET name_key=?, phon_key=?, mobile_norm=? WHERE id=?", key, phon, mobileNorm(str(c, "mobile")), id)
	a.run("DELETE FROM name_token WHERE candidate_id=?", id)
	for _, p := range parts {
		a.run("INSERT OR IGNORE INTO name_token(candidate_id,token) VALUES (?,?)", id, p)
	}
}

type dupVerdict struct{ verdict, reason, pairing string }

// compare is step 2: the fields we hold. Returns "" as verdict when the two are different people.
func compare(x, y Row) dupVerdict {
	var agree, conflict, how []string
	ex, ey := strings.ToLower(str(x, "email")), strings.ToLower(str(y, "email"))
	mx, my := mobileNorm(str(x, "mobile")), mobileNorm(str(y, "mobile"))
	sharedID := false
	if ex != "" && ex == ey {
		agree, how, sharedID = append(agree, "email"), append(how, "email"), true
	} else if ex != "" && ey != "" {
		conflict = append(conflict, "email")
	}
	if mx != "" && mx == my {
		agree, how, sharedID = append(agree, "mobile"), append(how, "mobile"), true
	} else if mx != "" && my != "" {
		conflict = append(conflict, "mobile")
	}
	kx, ky := str(x, "name_key"), str(y, "name_key")
	nameEq := kx != "" && kx == ky
	_, _, px := nameKeys(str(x, "name"))
	_, _, py := nameKeys(str(y, "name"))
	shared := 0
	for _, a := range px {
		for _, b := range py {
			if a == b {
				shared++
			}
		}
	}
	switch {
	case nameEq:
		agree, how = append(agree, "name"), append(how, "name")
	case shared >= 2:
		agree, how = append(agree, "name parts ("+fmt.Sprint(shared)+" shared)"), append(how, "name_parts")
	case str(x, "phon_key") != "" && str(x, "phon_key") == str(y, "phon_key"):
		agree, how = append(agree, "name sounds alike"), append(how, "phonetic")
	}
	if str(x, "prof") == str(y, "prof") {
		agree = append(agree, "profession")
	} else {
		conflict = append(conflict, "profession")
	}
	// the rest of the profile: agreement and conflict go into the reason (they do not change the verdict rules above)
	for _, f := range []string{"specialty", "employer", "town"} {
		vx, vy := str(x, f), str(y, f)
		if vx == "" || vy == "" {
			continue
		}
		same := fold(vx) == fold(vy)
		if f == "specialty" {
			same = canonSpecialty(vx) == canonSpecialty(vy)
		}
		if same {
			agree = append(agree, f)
		} else {
			conflict = append(conflict, f)
		}
	}
	if len(how) == 0 {
		return dupVerdict{}
	}
	pairing := strings.Join(how, "+")
	reason := "Agree: " + strings.Join(agree, ", ") + "."
	if len(conflict) > 0 {
		reason += " Conflict: " + strings.Join(conflict, ", ") + "."
	}
	profConflict := str(x, "prof") != str(y, "prof")
	switch {
	case sharedID && !profConflict:
		return dupVerdict{"likely", reason, pairing}
	case sharedID:
		return dupVerdict{"possible", reason, pairing}
	case profConflict:
		return dupVerdict{} // a name alone, and a different profession: different people
	default:
		return dupVerdict{"possible", reason + " No shared email or phone number: a name alone is never enough for \"likely\".", pairing}
	}
}

// dupCheck looks for pairs for one candidate (step 1, by indexed lookups) and records the ones step 2 does not reject.
func (a *App) dupCheck(id int64) int {
	c := a.one("SELECT * FROM candidate WHERE id=?", id)
	if c == nil {
		return 0
	}
	if str(c, "name_key") == "" || a.one("SELECT 1 x FROM name_token WHERE candidate_id=? LIMIT 1", id) == nil {
		a.setKeys(c)
		c = a.one("SELECT * FROM candidate WHERE id=?", id)
	}
	cands := map[int64]bool{}
	add := func(rows []Row) {
		for _, r := range rows {
			if o := num(r, "id"); o != id {
				cands[o] = true
			}
		}
	}
	if e := strings.ToLower(str(c, "email")); e != "" {
		add(a.all("SELECT id FROM candidate WHERE lower(email)=?", e))
	}
	if m := str(c, "mobile_norm"); m != "" {
		add(a.all("SELECT id FROM candidate WHERE mobile_norm=?", m))
	}
	if k := str(c, "name_key"); k != "" {
		add(a.all("SELECT id FROM candidate WHERE name_key=?", k))
	}
	if p := str(c, "phon_key"); p != "" {
		add(a.all("SELECT id FROM candidate WHERE phon_key=?", p))
	}
	if _, _, parts := nameKeys(str(c, "name")); len(parts) >= 2 {
		ph := strings.TrimSuffix(strings.Repeat("?,", len(parts)), ",")
		args := []any{id}
		for _, p := range parts {
			args = append(args, p)
		}
		add(a.all("SELECT candidate_id AS id FROM name_token WHERE candidate_id!=? AND token IN ("+ph+") GROUP BY candidate_id HAVING COUNT(*)>=2", args...))
	}
	n := 0
	for o := range cands {
		other := a.one("SELECT * FROM candidate WHERE id=?", o)
		if other == nil {
			continue
		}
		if str(other, "name_key") == "" {
			a.setKeys(other)
			other = a.one("SELECT * FROM candidate WHERE id=?", o)
		}
		lo, hi := id, o
		x, y := c, other
		if o < id {
			lo, hi, x, y = o, id, other, c
		}
		v := compare(x, y)
		if v.verdict == "" {
			continue
		}
		if a.changes("INSERT OR IGNORE INTO dup_pair(a_id,b_id,verdict,reason,pairing,created_at) VALUES (?,?,?,?,?,?)", lo, hi, v.verdict, v.reason, v.pairing, a.clock.ISO()) > 0 {
			n++
			a.alert("duplicate", fmt.Sprintf("Possible duplicate: %s and %s (%s)", str(x, "name"), str(y, "name"), v.verdict), hi)
		}
	}
	return n
}

var mergeFields = map[string]bool{"name": true, "email": true, "mobile": true, "lang": true, "score": true}

// Tables whose rows have their own id (moved as they are) and tables keyed by candidate (moved when the keeper has no row with the same key).
var movedTables = []string{"message", "reply", "task", "scorecard", "offer", "appointment", "alert"}
var keyedTables = map[string][]string{"eligibility": {"item"}, "onboarding": {"item"}, "candidate_position": {"position_id"}, "aftercare": {}, "talent_pool": {}, "dnc": {}}

func keyWhere(cols []string) string {
	w := "candidate_id=?"
	for _, c := range cols {
		w += " AND " + c + "=?"
	}
	return w
}
func keyArgs(cand int64, cols []string, row Row) []any {
	args := []any{cand}
	for _, c := range cols {
		args = append(args, row[c])
	}
	return args
}

func (a *App) insertRow(table string, row Row) {
	cols, ph, args := []string{}, []string{}, []any{}
	for k, v := range row {
		cols, ph, args = append(cols, k), append(ph, "?"), append(args, v)
	}
	a.run("INSERT OR REPLACE INTO "+table+"("+strings.Join(cols, ",")+") VALUES ("+strings.Join(ph, ",")+")", args...)
}

func (a *App) mergeCandidates(p Row, keepID int64, take map[string]any, by int64) int64 {
	dropID := num(p, "a_id")
	if dropID == keepID {
		dropID = num(p, "b_id")
	}
	keep, drop := a.one("SELECT * FROM candidate WHERE id=?", keepID), a.one("SELECT * FROM candidate WHERE id=?", dropID)
	before := Row{}
	for f := range mergeFields {
		before[f] = keep[f]
	}
	taken := Row{}
	for f, w := range take {
		if mergeFields[f] && w == "other" && drop[f] != nil {
			a.run("UPDATE candidate SET "+f+"=? WHERE id=?", drop[f], keepID)
			taken[f] = drop[f]
		}
	}
	moved := map[string][]int64{}
	for _, t := range movedTables {
		if t == "task" { // only one open task of a kind per person: the keeper's wins, the other is closed
			for _, tk := range a.all("SELECT * FROM task WHERE candidate_id=? AND state='open'", dropID) {
				if a.exists("SELECT 1 x FROM task WHERE candidate_id=? AND kind=? AND state='open'", keepID, str(tk, "kind")) {
					a.run("UPDATE task SET state='done' WHERE id=?", num(tk, "id"))
				}
			}
		}
		for _, r := range a.all("SELECT id FROM "+t+" WHERE candidate_id=?", dropID) {
			moved[t] = append(moved[t], num(r, "id"))
		}
		a.run("UPDATE "+t+" SET candidate_id=? WHERE candidate_id=?", keepID, dropID)
	}
	keyed := map[string][]Row{}
	for t, cols := range keyedTables {
		for _, r := range a.all("SELECT * FROM "+t+" WHERE candidate_id=?", dropID) {
			r["_moved"] = false
			if t == "dnc" || !a.exists("SELECT 1 x FROM "+t+" WHERE "+keyWhere(cols), keyArgs(keepID, cols, r)...) {
				if t != "dnc" {
					a.run("UPDATE "+t+" SET candidate_id=? WHERE "+keyWhere(cols), append([]any{keepID}, keyArgs(dropID, cols, r)...)...)
					r["_moved"] = true
				}
			}
			keyed[t] = append(keyed[t], r)
		}
		if t != "dnc" {
			a.run("DELETE FROM "+t+" WHERE candidate_id=?", dropID)
		}
	}
	// A duplicate of a do-not-contact person inherits that status (and both contacts stay blocked).
	if len(keyed["dnc"]) > 0 || a.exists("SELECT 1 x FROM dnc WHERE candidate_id=?", keepID) {
		a.suppress(str(drop, "email"), str(drop, "mobile"), "merged_duplicate")
		a.markDNC(keepID, "dnc_inherited_from_duplicate", "system")
	}
	a.run("DELETE FROM dnc WHERE candidate_id=?", dropID)
	jd, _ := json.Marshal(drop)
	jb, _ := json.Marshal(before)
	jt, _ := json.Marshal(taken)
	jm, _ := json.Marshal(moved)
	jk, _ := json.Marshal(keyed)
	mid := a.run("INSERT INTO merge_log(keep_id,dropped_id,dropped,before_keep,taken,moved,keyed,by_user,created_at) VALUES (?,?,?,?,?,?,?,?,?)", keepID, dropID, string(jd), string(jb), string(jt), string(jm), string(jk), by, a.clock.ISO())
	a.run("DELETE FROM candidate WHERE id=?", dropID)
	a.run("DELETE FROM name_token WHERE candidate_id=?", dropID)
	a.run("DELETE FROM dup_pair WHERE state='open' AND id!=? AND (a_id=? OR b_id=?)", num(p, "id"), dropID, dropID)
	a.setKeys(a.one("SELECT * FROM candidate WHERE id=?", keepID))
	return mid
}

func (a *App) unmerge(m Row, by int64) {
	keepID, dropID := num(m, "keep_id"), num(m, "dropped_id")
	var drop, before Row
	var moved map[string][]int64
	var keyed map[string][]Row
	_ = json.Unmarshal([]byte(str(m, "dropped")), &drop)
	_ = json.Unmarshal([]byte(str(m, "before_keep")), &before)
	_ = json.Unmarshal([]byte(str(m, "moved")), &moved)
	_ = json.Unmarshal([]byte(str(m, "keyed")), &keyed)
	fix := func(r Row) { // JSON numbers come back as float64
		for k, v := range r {
			if f, ok := v.(float64); ok && f == float64(int64(f)) {
				r[k] = int64(f)
			}
		}
	}
	fix(drop)
	fix(before)
	a.insertRow("candidate", drop)
	for f, v := range before {
		if mergeFields[f] {
			a.run("UPDATE candidate SET "+f+"=? WHERE id=?", v, keepID)
		}
	}
	for t, ids := range moved {
		for _, id := range ids {
			a.run("UPDATE "+t+" SET candidate_id=? WHERE id=? AND candidate_id=?", dropID, id, keepID)
		}
	}
	for t, rows := range keyed {
		for _, r := range rows {
			fix(r)
			if mv, _ := r["_moved"].(bool); mv {
				a.run("DELETE FROM "+t+" WHERE "+keyWhere(keyedTables[t]), keyArgs(keepID, keyedTables[t], r)...)
			}
			delete(r, "_moved")
			a.insertRow(t, r)
		}
	}
	a.setKeys(a.one("SELECT * FROM candidate WHERE id=?", dropID))
	a.setKeys(a.one("SELECT * FROM candidate WHERE id=?", keepID))
	a.run("UPDATE merge_log SET undone=1 WHERE id=?", num(m, "id"))
	a.run("UPDATE dup_pair SET state='open', merge_id=NULL, decided_by=NULL, decided_at=NULL WHERE merge_id=?", num(m, "id"))
}

func (a *App) dupSide(id int64) Row {
	c := a.one("SELECT id,name,prof,email,mobile,source,state,score,lang,created_at, EXISTS(SELECT 1 FROM dnc d WHERE d.candidate_id=candidate.id) dnc FROM candidate WHERE id=?", id)
	return c
}

func (a *App) routesDup() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("POST", "/api/duplicates/scan", ANY, func(r *Req) any {
		n := 0
		for _, c := range a.all("SELECT id FROM candidate ORDER BY id") {
			n += a.dupCheck(num(c, "id"))
		}
		return Row{"new_pairs": n}
	})
	// The review queue: both profiles side by side, the verdict and the reason.
	add("GET", "/api/duplicates", ANY, func(r *Req) any {
		state := r.Q.Get("state")
		if state == "" {
			state = "open"
		}
		out := []Row{}
		for _, p := range a.all("SELECT * FROM dup_pair WHERE state=? ORDER BY CASE verdict WHEN 'likely' THEN 0 ELSE 1 END, id", state) {
			p["a"], p["b"] = a.dupSide(num(p, "a_id")), a.dupSide(num(p, "b_id"))
			out = append(out, p)
		}
		return out
	})
	// A model's second opinion on a pair the rules could not settle. It is shown next to the rule verdict and decides nothing:
	// a person still merges or keeps apart. Only profile fields go to the model, never an email, phone number or id.
	add("POST", "/api/duplicates/ai-review", ANY, func(r *Req) any {
		if !a.llmOn() {
			bad(409, "llm_off")
		}
		var pairs []Row
		if id := bs(r.Body, "id"); id != "" {
			p := a.one("SELECT * FROM dup_pair WHERE id=? AND state='open'", id)
			if p == nil {
				bad(404, "open pair")
			}
			pairs = []Row{p}
		} else {
			pairs = a.all("SELECT * FROM dup_pair WHERE state='open' AND verdict='possible' AND ai_verdict IS NULL ORDER BY id LIMIT 20")
		}
		done, failed := []Row{}, 0
		for _, p := range pairs {
			v, why, err := a.aiComparePair(r.Ctx, p)
			if err != nil {
				failed++
				continue
			}
			a.run("UPDATE dup_pair SET ai_verdict=?, ai_reason=?, ai_at=? WHERE id=?", v, why, a.clock.ISO(), num(p, "id"))
			done = append(done, Row{"id": num(p, "id"), "ai_verdict": v, "ai_reason": why})
		}
		a.audit(actor(r), "duplicate_ai_review", Row{"pairs": len(done), "failed": failed})
		return Row{"reviewed": done, "failed": failed}
	})
	add("POST", "/api/duplicates/:id/decide", ANY, func(r *Req) any {
		p := a.one("SELECT * FROM dup_pair WHERE id=?", r.P["id"])
		if p == nil {
			bad(404, "pair")
		}
		if str(p, "state") != "open" {
			bad(409, "pair is already decided")
		}
		switch bs(r.Body, "decision") {
		case "different":
			a.run("UPDATE dup_pair SET state='different', decided_by=?, decided_at=? WHERE id=?", uid(r), a.clock.ISO(), num(p, "id"))
			a.recordDecision("duplicate", a.candOr404(num(p, "a_id")), "rejected", uid(r)) // "not the same person" is remembered; the pair is not shown again
			a.audit(actor(r), "duplicate_different", Row{"pair": num(p, "id")})
			return Row{"ok": true}
		case "merge":
			keep := num(p, "a_id")
			switch bs(r.Body, "keep") {
			case "a":
			case "b":
				keep = num(p, "b_id")
			default:
				bad(400, "keep must be a or b")
			}
			take, _ := r.Body["take"].(map[string]any)
			for f := range take {
				if !mergeFields[f] {
					bad(400, "take: unknown field "+f)
				}
			}
			mid := a.mergeCandidates(p, keep, take, uid(r))
			a.run("UPDATE dup_pair SET state='merged', merge_id=?, decided_by=?, decided_at=? WHERE id=?", mid, uid(r), a.clock.ISO(), num(p, "id"))
			a.recordDecision("duplicate", a.candOr404(keep), "accepted", uid(r))
			a.audit(actor(r), "duplicate_merged", Row{"pair": num(p, "id"), "keep": keep, "merge": mid})
			return Row{"ok": true, "merge_id": mid, "keep": keep}
		}
		bad(400, "decision must be merge or different")
		return nil
	})
	add("POST", "/api/duplicates/:id/unmerge", ANY, func(r *Req) any {
		p := a.one("SELECT * FROM dup_pair WHERE id=? AND state='merged'", r.P["id"])
		if p == nil {
			bad(404, "merged pair")
		}
		m := a.one("SELECT * FROM merge_log WHERE id=? AND undone=0", num(p, "merge_id"))
		if m == nil {
			bad(409, "already undone")
		}
		a.unmerge(m, uid(r))
		a.audit(actor(r), "duplicate_unmerged", Row{"pair": num(p, "id"), "restored": num(m, "dropped_id")})
		return Row{"ok": true, "restored": num(m, "dropped_id")}
	})
	return rs
}

func (a *App) aiComparePair(ctx context.Context, p Row) (string, string, error) {
	side := func(id int64) string {
		c := a.one("SELECT name,prof,title,specialty,employer,town,languages,own_practice FROM candidate WHERE id=?", id)
		return fmt.Sprintf("name=%s; profession=%s; title=%s; specialty=%s; employer=%s; town=%s; languages=%s; own_practice=%s", str(c, "name"), str(c, "prof"), str(c, "title"), str(c, "specialty"), str(c, "employer"), str(c, "town"), str(c, "languages"), str(c, "own_practice"))
	}
	out, err := a.adapters.llmComplete(ctx, "duplicates", `Do these two records describe the same person? Answer with JSON only: {"verdict": "same"|"different"|"unsure", "reason": short text}. Say "unsure" when the data does not settle it.`, "A: "+side(num(p, "a_id"))+"\nB: "+side(num(p, "b_id")), "dup")
	if err != nil {
		return "", "", err
	}
	var o struct {
		Verdict string `json:"verdict"`
		Reason  string `json:"reason"`
	}
	if err := jsonObject(out, &o); err != nil || (o.Verdict != "same" && o.Verdict != "different" && o.Verdict != "unsure") {
		return "", "", fmt.Errorf("bad answer")
	}
	if len(o.Reason) > 300 {
		o.Reason = o.Reason[:300]
	}
	return o.Verdict, o.Reason, nil
}
