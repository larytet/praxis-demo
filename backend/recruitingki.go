package main

import (
	"context"
	"crypto/subtle"
	"fmt"
	"strings"
	"time"
)

// ---- recruiting.ki connector (spec SET-16, INB-8). The practice's existing recruiting software hands over applicants; here they arrive as
// PROPOSALS in the applications inbox, with the source shown, and follow the same rules as a pasted message (INB-1..6). Nothing becomes a
// candidate before a person accepts. Ads, campaigns and funnels stay in the vendor's product.
//
// ASSUMPTION: the field names below (applicants list shape, webhook envelope, the secret header) are the ones the simulator uses. The public API
// reference was not readable without the vendor's page scripts, so they MUST be checked against the real documentation before a real key is
// used. Only rkiApplicantBody and the two routes below depend on them.
//
// Key: the secret RECRUITINGKI_TOKEN (Bearer, 100 requests a minute at the vendor). Webhook: the secret RECRUITINGKI_WEBHOOK_SECRET, sent in
// the header x-rki-secret; without a configured secret every webhook is refused.
const rkiSource = "recruiting.ki"

// rkiApplicantBody turns one applicant of the vendor into the body of an inbound message.
func rkiApplicantBody(m map[string]any) map[string]any {
	text := strings.TrimSpace(bs(m, "message"))
	pos := ""
	if p, ok := m["position"].(map[string]any); ok {
		pos = strings.TrimSpace(bs(p, "title"))
	}
	if pos != "" {
		text = "Bewerbung als " + pos + ".\n" + text
	}
	var files []any
	for _, f := range list(m["files"]) {
		if n := bs(f, "name"); n != "" {
			files = append(files, n)
		}
	}
	return map[string]any{"text": text, "channel": "web", "from_name": bs(m, "name"), "from_email": bs(m, "email"), "from_mobile": bs(m, "phone"), "attachments": files}
}

func (a *App) rkiKeyOn() bool { return a.cred("RECRUITINGKI_TOKEN", "") != "" }

// rkiSync pulls applicants page by page and hands every new one to the inbox. A failing vendor API returns an error and changes nothing else.
func (a *App) rkiSync(r *Req) (imported, seen int, err error) {
	for page := 1; page <= 10; page++ {
		res, e := a.adapters.do(r.Ctx, "recruitingki", fmt.Sprintf("page%d", page), "GET", fmt.Sprintf("%s/applicants?page=%d&per_page=50", a.adapters.base["recruitingki"], page), nil)
		if e != nil {
			return imported, seen, e
		}
		if res.Status == 401 || res.Status == 403 {
			return imported, seen, fmt.Errorf("the key was refused (%d)", res.Status)
		}
		if res.Status >= 300 {
			return imported, seen, fmt.Errorf("unexpected answer (%d)", res.Status)
		}
		items := list(res.JSON["data"])
		for _, m := range items {
			id := bs(m, "id")
			if id == "" {
				continue
			}
			seen++
			if a.exists("SELECT 1 FROM inbound WHERE source=? AND ext_id=?", rkiSource, id) {
				continue
			}
			if out := a.ingestInbound(r, rkiApplicantBody(m), rkiSource, id); out["duplicate"] == nil && out["id"] != nil {
				imported++
			}
		}
		if len(items) == 0 || res.JSON["has_more"] != true {
			break
		}
	}
	return imported, seen, nil
}

func (a *App) rkiRun(r *Req) Row {
	imported, seen, err := a.rkiSync(r)
	a.setSetting("rki_last_sync", a.clock.ISO())
	out := Row{"imported": imported, "seen": seen, "ok": err == nil}
	if err != nil {
		msg := err.Error()
		a.setSetting("rki_last_error", msg)
		if was, _ := a.setting("rki_error_alerted"); was != true {
			a.setSetting("rki_error_alerted", true)
			a.alert("rki_failed", "recruiting.ki could not be read: "+msg, 0)
		}
		out["error"] = msg
		return out
	}
	a.setSetting("rki_last_error", "")
	a.setSetting("rki_error_alerted", false)
	return out
}

// rkiTick reads the vendor on a schedule when a key is stored (setting rki_sync_minutes, default 15, 0 = off). A failure is recorded, not raised.
func (a *App) rkiTick() {
	if !a.rkiKeyOn() {
		return
	}
	mins := a.settingInt("rki_sync_minutes", 15)
	if mins <= 0 {
		return
	}
	if v, ok := a.setting("rki_last_sync"); ok {
		if t, err := time.Parse(isoFmt, fmt.Sprint(v)); err == nil && a.clock.Now().Sub(t) < time.Duration(mins)*time.Minute {
			return
		}
	}
	defer func() { recover() }()
	a.rkiRun(&Req{Ctx: context.Background(), Body: map[string]any{}})
}

func (a *App) routesRecruitingKi() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }

	add("GET", "/api/recruitingki", ANY, func(r *Req) any {
		out := Row{"connected": a.rkiKeyOn(), "base": a.adapters.base["recruitingki"], "webhook_secret_set": a.cred("RECRUITINGKI_WEBHOOK_SECRET", "") != "",
			"imported": a.count("SELECT COUNT(*) n FROM inbound WHERE source=?", rkiSource)}
		if sc := a.one("SELECT last4 FROM secret WHERE name='RECRUITINGKI_TOKEN'"); sc != nil {
			out["key_hint"] = "…" + str(sc, "last4") // the key itself is never returned (NFR-8)
		}
		for k, n := range map[string]string{"last_sync": "rki_last_sync", "last_error": "rki_last_error"} {
			if v, ok := a.setting(n); ok {
				out[k] = v
			}
		}
		return out
	})
	// Read the vendor now. Staff may do this; it only creates proposals.
	add("POST", "/api/recruitingki/sync", ANY, func(r *Req) any {
		if !a.rkiKeyOn() {
			bad(409, "no recruiting.ki key stored (PUT /api/secrets/RECRUITINGKI_TOKEN, owner)")
		}
		out := a.rkiRun(r)
		a.audit(actor(r), "rki_sync", Row{"imported": out["imported"], "ok": out["ok"]})
		return out
	})
	// The vendor pushes an applicant. Fail closed: no configured secret, no webhook.
	add("POST", "/webhooks/recruitingki", WEBHOOK, func(r *Req) any {
		want := a.cred("RECRUITINGKI_WEBHOOK_SECRET", "")
		if want == "" {
			bad(503, "webhook secret is not configured")
		}
		if subtle.ConstantTimeCompare([]byte(want), []byte(r.Hdr("x-rki-secret"))) != 1 {
			bad(401, "bad webhook secret")
		}
		if bs(r.Body, "event") != "applicant.created" {
			return Row{"ignored": true}
		}
		data, _ := r.Body["data"].(map[string]any)
		id := bs(data, "id")
		if id == "" {
			bad(400, "data.id is missing")
		}
		out := a.ingestInbound(r, rkiApplicantBody(data), rkiSource, id)
		return Row{"id": out["id"], "state": out["state"], "duplicate": out["duplicate"] == true}
	})
	return rs
}
