package main

import (
	"fmt"
	"strings"
)

// INB-25: "recruiting.ki collects, we decide here." An undecided application whose stage in recruiting.ki is rejected or hired is
// only SHOWN apart (a list of its own on Replies) and left out of every count of open applications. It is a view: our state stays
// 'new', nothing is decided, dismissed, audited as a decision or sent because of it, and nothing is written to recruiting.ki. When
// the stage there goes back to an open one, the person is in the open list again by itself. A person can put someone back into the
// open list by hand (rki_back_by / rki_back_at); later reads do not move them out again until that click is undone.

// rkiDecidedType says whether a stage in recruiting.ki is a decision: "rejected", "hired" or "" (open, unknown or none). The stage
// type when known; otherwise the documented names, German and English.
func rkiDecidedType(status, typ string) string {
	switch typ {
	case "rejected", "hired":
		return typ
	}
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "abgelehnt", "rejected":
		return "rejected"
	case "eingestellt", "hired":
		return "hired"
	}
	return ""
}

// rkiDecided: the same rule as rkiDecidedSQL, for one row.
func rkiDecided(r Row) bool {
	return str(r, "source") == rkiSource && str(r, "state") == "new" && str(r, "rki_back_at") == "" &&
		rkiDecidedType(str(r, "rki_status"), str(r, "rki_status_type")) != ""
}

// rkiDecidedSQL: the rule as an SQL condition on the inbound table under alias t.
func rkiDecidedSQL(t string) string {
	return fmt.Sprintf(`(COALESCE(%[1]s.source,'')='recruiting.ki' AND %[1]s.state='new' AND %[1]s.rki_back_at IS NULL AND
	  (COALESCE(%[1]s.rki_status_type,'') IN ('rejected','hired') OR lower(trim(COALESCE(%[1]s.rki_status,''))) IN ('abgelehnt','rejected','eingestellt','hired')))`, t)
}

func (a *App) routesRkiDecided() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	// "Back to the open list": who and when; the status there stays as it is, and so does our state
	add("POST", "/api/applications/:id/rki-back", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		if str(in, "state") != "new" || str(in, "source") != rkiSource {
			bad(409, "only an undecided application from recruiting.ki can be put back into the open list")
		}
		if str(in, "rki_back_at") == "" {
			a.run("UPDATE inbound SET rki_back_by=?, rki_back_at=? WHERE id=? AND state='new' AND rki_back_at IS NULL", actor(r), a.clock.ISO(), num(in, "id"))
			a.audit(actor(r), "inbound_back_to_open", Row{"id": num(in, "id"), "rki_status": str(in, "rki_status")})
		}
		return a.inboundView(a.inboundOr404(num(in, "id")))
	})
	// undo that click: the stage there decides again where the person is shown
	add("POST", "/api/applications/:id/rki-back/undo", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		if str(in, "rki_back_at") != "" {
			a.run("UPDATE inbound SET rki_back_by=NULL, rki_back_at=NULL WHERE id=?", num(in, "id"))
			a.audit(actor(r), "inbound_back_to_open_undone", Row{"id": num(in, "id")})
		}
		return a.inboundView(a.inboundOr404(num(in, "id")))
	})
	return rs
}

// alertsShown: the alerts as the bell lists them. A "waiting for a decision" alert of someone decided in recruiting.ki is left out
// (not marked read: it shows again when the person is back in the open list). Older alerts carry no application id; for them the
// name in the text decides, unless an open application has the same name.
func (a *App) alertsShown() []Row {
	return a.all(`SELECT * FROM alert al WHERE NOT (al.kind='inbound_waiting' AND (
	    EXISTS (SELECT 1 FROM inbound t WHERE t.id=al.inbound_id AND ` + rkiDecidedSQL("t") + `)
	 OR (al.inbound_id IS NULL
	     AND EXISTS (SELECT 1 FROM inbound t WHERE al.text='Application waiting for a decision: '||t.from_name AND ` + rkiDecidedSQL("t") + `)
	     AND NOT EXISTS (SELECT 1 FROM inbound o WHERE al.text='Application waiting for a decision: '||o.from_name AND o.state='new' AND NOT ` + rkiDecidedSQL("o") + `))))
	  ORDER BY id DESC`)
}
