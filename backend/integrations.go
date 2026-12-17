package main

import "sort"

func (a *App) priceCents(integration string) float64 {
	p := prices[integration]
	if v, has := a.setting("price_cents_" + integration); has {
		if f, isNum := v.(float64); isNum {
			return f
		}
	}
	return p.cents
}

// Integrations overview (SET-8): per provider the price, daily limit, monthly budget, usage to date, last error and a health state derived from the
// last call. A health state is "unused" until a call was made; it is not a probe of the provider.
func (a *App) routesIntegrations() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	add("GET", "/api/integrations", ANY, func(r *Req) any {
		names := []string{}
		for n := range prices {
			names = append(names, n)
		}
		sort.Strings(names)
		out := []Row{}
		for _, n := range names {
			p := prices[n]
			row := Row{"integration": n, "unit": p.unit, "price_cents": a.priceCents(n), "spent_cents": a.spent(n), "calls_today": a.callsToday(n),
				"calls_month": a.count("SELECT COUNT(*) n FROM usage WHERE integration=? AND month=?", n, a.month())}
			if v, has := a.setting("daily_calls_" + n); has {
				row["daily_limit"] = v
			}
			if v, has := a.setting("budget_cents_" + n); has {
				row["budget_cents"] = v
			}
			health, lastErr, lastAt := "unused", "", ""
			if e := a.one("SELECT e.state, e.detail, e.created_at FROM usage_event e JOIN usage u ON u.id=e.usage_id WHERE u.integration=? AND e.state IN ('done','failed') ORDER BY e.id DESC LIMIT 1", n); e != nil {
				lastAt = str(e, "created_at")
				if str(e, "state") == "done" {
					health = "ok"
				} else {
					health, lastErr = "failing", str(e, "detail")
				}
			}
			row["health"], row["last_error"], row["last_call_at"] = health, lastErr, lastAt
			out = append(out, row)
		}
		return out
	})
	return rs
}
