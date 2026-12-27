package main

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

var rePlaceholder = regexp.MustCompile(`\{\{([^}]*)\}\}`)

func csvCell(s string) string {
	if strings.ContainsAny(s, ",\"\n") {
		s = `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
	}
	if len(s) > 0 && strings.ContainsRune("=+-@", rune(s[0])) { // spreadsheet formula injection
		s = "'" + s
	}
	return s
}

// Usage and billing: price table, CSV export, invoice validation (USE).
func (a *App) routesExt3() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	ok := func() any { return Row{"ok": true} }

	// ---- message templates: the owner edits the text, the engine still appends the opt-out link (that is not part of the template)
	add("GET", "/api/templates", ANY, func(r *Req) any {
		var out []Row
		for _, kind := range []string{"first", "follow", "ack"} {
			for _, lang := range []string{"de", "en"} {
				def := draftFor(Row{"name": "{{name}}", "lang": lang}, kind)
				body, over := def, false
				if t := a.one("SELECT body FROM template WHERE kind=? AND lang=?", kind, lang); t != nil {
					body, over = str(t, "body"), true
				}
				out = append(out, Row{"kind": kind, "lang": lang, "body": body, "default": def, "overridden": over})
			}
		}
		return out
	})
	add("PUT", "/api/templates/:kind/:lang", OWNER, func(r *Req) any {
		kind, lang, body := r.P["kind"], r.P["lang"], strings.TrimSpace(bs(r.Body, "body"))
		if (kind != "first" && kind != "follow" && kind != "ack") || (lang != "de" && lang != "en") {
			bad(404, "unknown template")
		}
		if len(body) < 20 || len(body) > 2000 {
			bad(400, "the text must have 20 to 2000 characters")
		}
		for _, m := range rePlaceholder.FindAllStringSubmatch(body, -1) {
			if m[1] != "name" && m[1] != "clinic" && m[1] != "signature" {
				bad(400, "unknown placeholder {{"+m[1]+"}}; allowed are {{name}}, {{clinic}} and {{signature}}")
			}
		}
		if lower := strings.ToLower(body); strings.Contains(lower, "http://") || strings.Contains(lower, "https://") {
			bad(400, "no links in a template; the engine adds the opt-out link itself")
		}
		a.run("INSERT INTO template(kind,lang,body,updated_by,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(kind,lang) DO UPDATE SET body=excluded.body, updated_by=excluded.updated_by, updated_at=excluded.updated_at", kind, lang, body, uid(r), a.clock.ISO())
		a.audit(actor(r), "template_set", Row{"kind": kind, "lang": lang})
		return ok()
	})
	add("DELETE", "/api/templates/:kind/:lang", OWNER, func(r *Req) any {
		if a.changes("DELETE FROM template WHERE kind=? AND lang=?", r.P["kind"], r.P["lang"]) == 0 {
			bad(404, "no custom text; the built-in one is in use")
		}
		a.audit(actor(r), "template_reset", Row{"kind": r.P["kind"], "lang": r.P["lang"]})
		return ok()
	})

	add("GET", "/api/prices", ANY, func(r *Req) any {
		var out []Row
		for name, p := range prices {
			cents := p.cents
			over := false
			if v, has := a.setting("price_cents_" + name); has {
				if f, isNum := v.(float64); isNum {
					cents, over = f, true
				}
			}
			out = append(out, Row{"integration": name, "unit": p.unit, "cents": cents, "overridden": over})
		}
		return out
	})
	add("POST", "/api/prices", OWNER, func(r *Req) any {
		name := bs(r.Body, "integration")
		if _, known := prices[name]; !known {
			bad(400, "unknown integration")
		}
		c, isNum := r.Body["cents"].(float64)
		if !isNum || c < 0 {
			bad(400, "cents must be a number >= 0")
		}
		a.setSetting("price_cents_"+name, c)
		a.audit(actor(r), "price_set", Row{"integration": name, "cents": c})
		return ok()
	})

	add("GET", "/api/usage.csv", ANY, func(r *Req) any {
		month := r.Q.Get("month")
		q := `SELECT u.id, u.integration, u.unit, u.qty, u.est_cents, ` + usageCents + ` AS cents, u.ref, u.month, u.created_at,
			COALESCE((SELECT e.state FROM usage_event e WHERE e.usage_id=u.id ORDER BY e.id DESC LIMIT 1),'') AS state FROM usage u`
		var rows []Row
		if month != "" {
			rows = a.all(q+" WHERE u.month=? ORDER BY u.id", month)
		} else {
			rows = a.all(q + " ORDER BY u.id")
		}
		var b strings.Builder
		b.WriteString("id,integration,unit,qty,est_cents,cents,ref,month,created_at,state\n")
		for _, x := range rows {
			fmt.Fprintf(&b, "%d,%s,%s,%v,%v,%v,%s,%s,%s,%s\n", num(x, "id"), csvCell(str(x, "integration")), csvCell(str(x, "unit")), x["qty"], x["est_cents"], x["cents"], csvCell(str(x, "ref")), csvCell(str(x, "month")), csvCell(str(x, "created_at")), csvCell(str(x, "state")))
		}
		return &Raw{Type: "text/csv; charset=utf-8", Name: "usage.csv", Body: b.String()}
	})

	// The invoice of a provider for a month is compared with the estimate. More than 10 % apart is a dispute (alert).
	add("POST", "/api/usage/invoice", OWNER, func(r *Req) any {
		integ, month := bs(r.Body, "integration"), bs(r.Body, "month")
		c, isNum := r.Body["cents"].(float64)
		if integ == "" || len(month) != 7 || !isNum || c < 0 {
			bad(400, "integration, month (YYYY-MM) and cents are required")
		}
		est := 0.0
		if x := a.one("SELECT COALESCE(SUM("+usageCents+"),0) s FROM usage u WHERE u.integration=? AND u.month=?", integ, month); x != nil {
			switch v := x["s"].(type) {
			case float64:
				est = v
			case int64:
				est = float64(v)
			}
		}
		diff := 0.0
		if est > 0 {
			diff = (c - est) / est * 100
		} else if c > 0 {
			diff = 100
		}
		state := "ok"
		if math.Abs(diff) > 10 {
			state = "dispute"
			a.alert("invoice_mismatch", fmt.Sprintf("Invoice differs from usage: %s %s (%.0f%%)", integ, month, diff), 0)
		}
		a.run("INSERT INTO invoice(integration,month,cents,est_cents,diff_pct,state,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(integration,month) DO UPDATE SET cents=excluded.cents, est_cents=excluded.est_cents, diff_pct=excluded.diff_pct, state=excluded.state, created_at=excluded.created_at",
			integ, month, c, est, diff, state, a.clock.ISO())
		a.audit(actor(r), "invoice_checked", Row{"integration": integ, "month": month, "state": state})
		return Row{"state": state, "estimate_cents": est, "invoice_cents": c, "diff_pct": diff}
	})
	add("GET", "/api/usage/invoices", ANY, func(r *Req) any { return a.all("SELECT * FROM invoice ORDER BY month DESC, integration") })
	return rs
}
