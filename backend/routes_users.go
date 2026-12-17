package main

// Named users (NFR-7): the owner creates a person with a role and gets a token once. Tokens are stored as hashes only.
func (a *App) routesUsers() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	ok := func() any { return Row{"ok": true} }
	newToken := func() string { return rid() + rid() } // 48 hex characters

	add("GET", "/api/users", OWNER, func(r *Req) any {
		return a.all("SELECT id, name, role, disabled, seeded, created_at FROM user ORDER BY id")
	})
	add("POST", "/api/users", OWNER, func(r *Req) any {
		name, role := bs(r.Body, "name"), bs(r.Body, "role")
		if name == "" || len(name) > 80 {
			bad(400, "name")
		}
		if role != "owner" && role != "manager" {
			bad(400, "role must be owner or manager")
		}
		tok := newToken()
		id := a.run("INSERT INTO user(name,role,token_hash,seeded,created_at) VALUES (?,?,?,0,?)", name, role, a.sha(tok), a.clock.ISO())
		a.audit(actor(r), "user_created", Row{"id": id, "role": role})
		return Row{"id": id, "token": tok} // shown once
	})
	add("POST", "/api/users/:id/rotate", OWNER, func(r *Req) any {
		tok := newToken()
		if a.changes("UPDATE user SET token_hash=? WHERE id=? AND seeded=0", a.sha(tok), r.P["id"]) == 0 {
			bad(404, "no such named user (the two users from the environment are rotated in .env)")
		}
		a.audit(actor(r), "user_token_rotated", Row{"id": r.P["id"]})
		return Row{"token": tok}
	})
	setDisabled := func(v int) func(*Req) any {
		return func(r *Req) any {
			u := a.one("SELECT * FROM user WHERE id=?", r.P["id"])
			if u == nil {
				bad(404, "user")
			}
			if v == 1 && str(u, "role") == "owner" && a.count("SELECT COUNT(*) n FROM user WHERE role='owner' AND disabled=0 AND id<>?", num(u, "id")) == 0 {
				bad(409, "the last active owner cannot be disabled")
			}
			a.run("UPDATE user SET disabled=? WHERE id=?", v, num(u, "id"))
			a.audit(actor(r), map[int]string{0: "user_enabled", 1: "user_disabled"}[v], Row{"id": num(u, "id")})
			return ok()
		}
	}
	add("POST", "/api/users/:id/disable", OWNER, setDisabled(1))
	add("POST", "/api/users/:id/enable", OWNER, setDisabled(0))
	return rs
}
