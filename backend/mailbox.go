package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log"
	"os"
	"sort"
	"strings"
	"time"
)

// ---- Reading the mailbox (INB-29). Every mail is found by its UID within UIDVALIDITY, so a mail someone opened in Outlook first is
// read too; on the first connection only unread mail of the last 14 days is taken, never years of old mail. A mail is stored first
// and marked as read afterwards; it is stored once (mail_in, and its Message-Id). One mail that cannot be read is listed as such and
// never stops the others. Without a password nobody logs in; after failures the worker waits longer each time, and the owner sees
// the state in Settings and one alert per failure, not one every 30 seconds.

const mailFirstDays = 14

// mailBackoff: how long the worker waits after the n-th failure in a row. A refused login waits longer: repeated wrong logins can
// lock the account at the provider.
func mailBackoff(kind string, n int) time.Duration {
	steps := []time.Duration{time.Minute, 2 * time.Minute, 5 * time.Minute, 15 * time.Minute, 30 * time.Minute}
	if kind == "login" {
		steps = []time.Duration{5 * time.Minute, 15 * time.Minute, 60 * time.Minute}
	}
	if n < 1 {
		n = 1
	}
	if n > len(steps) {
		return steps[len(steps)-1]
	}
	return steps[n-1]
}

// pollMail: a person's "check now" (and the tests): no waiting time, the result or the reason.
func (a *App) pollMail(ctx context.Context) (int, error) { return a.readMailbox(ctx) }

// pollMailAuto: the worker's call every 30 s; it keeps to the waiting time after failures and never tries without a password.
func (a *App) pollMailAuto(ctx context.Context) {
	if env("IMAP_HOST", "") == "" {
		return
	}
	if next := a.settingStr("mail_next_at", ""); next != "" && a.clock.ISO() < next {
		return
	}
	if _, err := a.readMailbox(ctx); err != nil {
		log.Printf("mailbox: %s", mailErrKind(err)) // the kind only: never the server's words, the user or the password
	}
}

func (a *App) readMailbox(ctx context.Context) (n int, err error) {
	if env("IMAP_HOST", "") == "" {
		return 0, nil
	}
	if !a.mailMu.TryLock() {
		return 0, nil // the other read is running
	}
	defer a.mailMu.Unlock()
	if a.adapters.imapPass() == "" { // INB-29: no password, no login attempt
		a.mailFailed("no_password")
		return 0, &MailErr{"no_password"}
	}
	m, validity, next, err := a.adapters.imapOpen()
	if err != nil {
		a.mailFailed(mailErrKind(err))
		return 0, err
	}
	defer m.close()
	n, err = a.readNew(ctx, m, validity, next)
	if err != nil {
		a.mailFailed(mailErrKind(err))
		return n, err
	}
	a.mailOK()
	return n, nil
}

func (a *App) readNew(ctx context.Context, m *imapConn, validity, next int64) (int, error) {
	if validity == 0 {
		return 0, &MailErr{"protocol"}
	}
	last := int64(a.settingInt("mail_last_uid", 0))
	if int64(a.settingInt("mail_uidvalidity", 0)) != validity { // first connection, or the server renumbered: start from now
		base := next - 1
		if next <= 0 {
			all, err := m.uidSearch("ALL")
			if err != nil {
				return 0, err
			}
			base = 0
			for _, u := range all {
				if u > base {
					base = u
				}
			}
		}
		last = base
		a.setSetting("mail_uidvalidity", validity)
		a.setSetting("mail_last_uid", last)
	}
	since := time.Now().AddDate(0, 0, -mailFirstDays).Format("02-Jan-2006") // the server's date of arrival: real time, not the app clock
	unseen, err := m.uidSearch("UNSEEN SINCE " + since)
	if err != nil {
		return 0, err
	}
	newer, err := m.uidSearch(fmt.Sprintf("UID %d:*", last+1))
	if err != nil {
		return 0, err
	}
	set := map[int64]bool{}
	for _, u := range append(unseen, newer...) {
		if u > 0 && (u > last || hasUID(unseen, u)) && !a.exists("SELECT 1 x FROM mail_in WHERE uidvalidity=? AND uid=?", validity, u) {
			set[u] = true
		}
	}
	uids := make([]int64, 0, len(set))
	for u := range set {
		uids = append(uids, u)
	}
	sort.Slice(uids, func(i, j int) bool { return uids[i] < uids[j] })
	n := 0
	for _, uid := range uids {
		stored, err := a.readOne(ctx, m, validity, uid)
		if err != nil {
			return n, err // the connection broke (or a test crash): stop here; this mail and the later ones come again next time
		}
		if stored {
			n++
		}
		if uid > last { // only over mail that is done, in order: nothing is skipped after a stop
			last = uid
			a.setSetting("mail_last_uid", last)
		}
	}
	return n, nil
}

func hasUID(l []int64, v int64) bool {
	for _, x := range l {
		if x == v {
			return true
		}
	}
	return false
}

// readOne fetches, stores, records and then marks one mail. An error is a broken session (nothing recorded for this mail).
func (a *App) readOne(ctx context.Context, m *imapConn, validity, uid int64) (stored bool, err error) {
	if sz := m.uidSize(uid); sz > mailMax {
		a.mailUnreadable(validity, uid, "", "too_large", inMail{})
		m.markSeen(uid)
		return false, nil
	}
	raw, err := m.uidFetch(uid, "BODY.PEEK[]")
	if err != nil {
		return false, err
	}
	if raw == nil { // deleted meanwhile
		return false, nil
	}
	if a.mailCrash { // test hook: as if the process died between fetching and storing
		a.mailCrash = false
		return false, &MailErr{"test_crash"}
	}
	im, perr := readInMail(raw)
	if perr != nil {
		a.mailUnreadable(validity, uid, "", "unreadable", im)
		m.markSeen(uid)
		return false, nil
	}
	im.uid, im.uidValidity = uid, validity
	func() {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("mailbox: mail %d could not be stored", uid)
				a.mailUnreadable(validity, uid, im.msgID, "unreadable", im)
				stored = false
			}
		}()
		if im.msgID != "" && a.exists("SELECT 1 x FROM mail_in WHERE msg_id=?", im.msgID) { // the same mail again (copied, moved)
			a.run("INSERT OR IGNORE INTO mail_in(uidvalidity,uid,msg_id,outcome,created_at) VALUES (?,?,?,?,?)", validity, uid, im.msgID, "duplicate", a.clock.ISO())
			return
		}
		outcome, inID, rpID := a.storeMail(ctx, im)
		var inArg, rpArg any
		if inID > 0 {
			inArg = inID
		}
		if rpID > 0 {
			rpArg = rpID
		}
		a.run("INSERT OR IGNORE INTO mail_in(uidvalidity,uid,msg_id,outcome,inbound_id,reply_id,created_at) VALUES (?,?,?,?,?,?,?)", validity, uid, nullStr(im.msgID), outcome, inArg, rpArg, a.clock.ISO())
		stored = outcome == "application" || outcome == "reply" || outcome == "bounce" || outcome == "auto"
	}()
	m.markSeen(uid) // afterwards: a failure before this point leaves the mail unread and it comes again
	return stored, nil
}

func nullStr(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// mailUnreadable lists a mail that cannot be read in "Automatic emails" (INB-28), with what is known of it, so it is never lost.
func (a *App) mailUnreadable(validity, uid int64, msgID, why string, im inMail) {
	text := "(Diese E-Mail konnte nicht gelesen werden. Bitte im Postfach öffnen. / This email could not be read. Please open it in the mailbox.)"
	if why == "too_large" {
		text = "(Diese E-Mail ist zu groß zum Lesen (über 40 MB). Bitte im Postfach öffnen. / This email is too large to read (over 40 MB). Please open it in the mailbox.)"
	}
	id := a.run(`INSERT INTO inbound(source,ext_id,channel,from_name,from_email,subject,text,kind,extracted,missing,state,auto,created_at) VALUES ('mailbox',?,'email',?,?,?,?,'unreadable','{}','[]','auto',1,?)`,
		fmt.Sprintf("uid-%d-%d", validity, uid), im.name, im.from, im.subject, text, a.clock.ISO())
	a.run("INSERT OR IGNORE INTO mail_in(uidvalidity,uid,msg_id,outcome,inbound_id,error,created_at) VALUES (?,?,?,?,?,?,?)", validity, uid, nullStr(msgID), "unreadable", id, why, a.clock.ISO())
	a.audit("system:mailbox", "mail_unreadable", Row{"application": id, "why": why})
}

// storeMail decides where one mail goes: a bounce, a reply of a known person, or the applications (open or automatic list).
func (a *App) storeMail(ctx context.Context, im inMail) (outcome string, inboundID, replyID int64) {
	if im.bounce && a.handleBounce(im.plain) {
		return "bounce", 0, 0
	}
	if !im.bounce {
		addr := im.from
		c := a.one("SELECT * FROM candidate WHERE lower(email)=?", addr)
		if c == nil && im.replyTo != "" {
			c = a.one("SELECT * FROM candidate WHERE lower(email)=?", im.replyTo)
		}
		if c != nil && addr != "" {
			_, rid, err := a.ingestReplyFull(ctx, c, im.plain, "email", im.msgID)
			if err != nil {
				panic(err)
			}
			if rid > 0 {
				a.saveFiles(im, 0, rid)
			}
			return "reply", 0, rid
		}
	}
	return a.mailboxApplication(ctx, im)
}

// saveFiles keeps the list of attachments and where they are in the mailbox (INB-30); never their content.
func (a *App) saveFiles(im inMail, inboundID, replyID int64) {
	var inArg, rpArg any
	if inboundID > 0 {
		inArg = inboundID
	}
	if replyID > 0 {
		rpArg = replyID
	}
	for _, f := range im.files {
		a.run("INSERT INTO mail_file(inbound_id,reply_id,name,type,size,part,enc,uid,uidvalidity,msg_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
			inArg, rpArg, cleanFileName(f.Name), f.Type, f.Size, f.Part, f.Enc, im.uid, im.uidValidity, nullStr(im.msgID), a.clock.ISO())
	}
}

// mailboxApplication hands a mail from an unknown sender to the applications (INB-8). Automatic mail that is not recognised as an
// application goes to the collapsed list "Automatic emails" (INB-28): never dropped. A mail is stored once (its Message-Id).
// Setting mailbox_applications=0 turns it off (the owner's choice: then nothing is kept).
func (a *App) mailboxApplication(ctx context.Context, m inMail) (outcome string, id, _ int64) {
	if a.settingInt("mailbox_applications", 1) == 0 {
		return "off", 0, 0
	}
	text := strings.TrimSpace(m.plain)
	if text == "" && len(m.files) == 0 {
		text = "(leere E-Mail / empty email)"
	}
	if text == "" {
		names := make([]string, len(m.files))
		for i, f := range m.files {
			names[i] = f.Name
		}
		text = "(kein Text; Anhang: " + strings.Join(names, ", ") + ")"
	}
	if len(text) > 20000 {
		text = text[:20000]
	}
	files := make([]any, len(m.files))
	for i, f := range m.files {
		files[i] = f.Name
	}
	ext := m.msgID
	if ext == "" {
		sum := sha256.Sum256([]byte(m.from + "\n" + m.subject + "\n" + text))
		ext = "h-" + hex.EncodeToString(sum[:8])
	}
	from := m.from
	if m.replyTo != "" && reNoReply.MatchString(m.from) { // a job portal sends from noreply and names the applicant in Reply-To
		from = m.replyTo
	}
	out := a.ingestInbound(&Req{Ctx: ctx, Body: map[string]any{}}, map[string]any{"text": text, "channel": "email", "subject": m.subject, "from_email": from,
		"from_name": m.name, "attachments": files, "mail_only": true, "auto": m.auto || m.bounce}, "mailbox", ext)
	if out["duplicate"] != nil {
		return "duplicate", num(out, "id"), 0
	}
	if out["id"] == nil {
		return "suppressed", 0, 0
	}
	id = num(out, "id")
	a.saveFiles(m, id, 0)
	if str(out, "state") == "auto" {
		return "auto", id, 0
	}
	return "application", id, 0
}

// ---- the state the owner sees (Settings, Connections). Kinds, never the server's words.
func (a *App) mailOK() {
	if a.settingStr("mail_err_kind", "") != "" {
		a.audit("system:mailbox", "mail_recovered", Row{"after": a.settingStr("mail_err_kind", "")})
	}
	a.setSetting("mail_ok_at", a.clock.ISO())
	for _, k := range []string{"mail_err_kind", "mail_err_since", "mail_next_at"} {
		a.setSetting(k, "")
	}
	a.setSetting("mail_fails", 0)
}

var mailErrText = map[string]string{
	"no_password": "Mailbox: no password is stored, so mail is not read",
	"login":       "Mailbox: the login was refused (user or password wrong; Gmail needs an app password)",
	"connect":     "Mailbox: the mail server cannot be reached",
	"timeout":     "Mailbox: the mail server did not answer in time",
	"tls":         "Mailbox: the secure connection to the mail server failed",
	"too_large":   "Mailbox: a mail was too large to read",
	"protocol":    "Mailbox: the mail server gave an unexpected answer",
}

func (a *App) mailFailed(kind string) {
	if kind == "test_crash" {
		return
	}
	if kind == "" {
		kind = "protocol"
	}
	prev := a.settingStr("mail_err_kind", "")
	n := a.settingInt("mail_fails", 0) + 1
	if prev != kind { // a new reason starts its own count
		n = 1
	}
	a.setSetting("mail_fails", n)
	a.setSetting("mail_err_kind", kind)
	a.setSetting("mail_err_at", a.clock.ISO())
	if prev == "" {
		a.setSetting("mail_err_since", a.clock.ISO())
	}
	if kind != "no_password" {
		a.setSetting("mail_next_at", iso(a.clock.Now().Add(mailBackoff(kind, n))))
	}
	// a server name without a password is a setup that is not finished (the live server until the owner decides): shown in
	// Settings, no login tried, but no alert, which nobody could act on
	if prev != kind && kind != "no_password" { // one alert when the state turns bad (or the reason changes), not one per try
		t := mailErrText[kind]
		if t == "" {
			t = "Mailbox: mail cannot be read"
		}
		a.alert("mail_error", t, 0)
		a.audit("system:mailbox", "mail_failed", Row{"kind": kind})
	}
}

// mailStatus for Settings, Connections: whether reading is on, the last successful read, the last error as a kind, the next try.
func (a *App) mailStatus() Row {
	st := Row{"on": env("IMAP_HOST", "") != "", "password": a.adapters.imapPass() != "", "last_ok_at": a.settingStr("mail_ok_at", ""),
		"error": a.settingStr("mail_err_kind", ""), "error_since": a.settingStr("mail_err_since", ""), "fails": a.settingInt("mail_fails", 0),
		"next_try_at": a.settingStr("mail_next_at", ""), "every_seconds": 30,
		"unreadable": a.count("SELECT COUNT(*) n FROM inbound WHERE kind='unreadable' AND state='auto'")}
	if !st["on"].(bool) {
		st["state"] = "off"
	} else if st["error"] != "" {
		st["state"] = "error"
	} else if st["last_ok_at"] == "" {
		st["state"] = "not_yet"
	} else {
		st["state"] = "ok"
	}
	return st
}

func (a *App) routesMailbox() []route {
	var rs []route
	add := func(m, p string, o opts, fn func(*Req) any) { rs = append(rs, mkRoute(m, p, o, fn)) }
	add("GET", "/api/mailbox", ANY, func(r *Req) any { return a.mailStatus() })
	add("POST", "/api/mail/poll", ANY, func(r *Req) any {
		n, err := a.pollMail(r.Ctx)
		if err != nil {
			panic(&HTTPError{Status: 502, Msg: "mail_" + mailErrKind(err)})
		}
		return Row{"processed": n}
	})
	// INB-28: an automatic email a person recognises as an application goes to the open list (audited, nothing is sent)
	add("POST", "/api/applications/:id/to-open", ANY, func(r *Req) any {
		in := a.inboundOr404(r.P["id"])
		if a.changes("UPDATE inbound SET state='new' WHERE id=? AND state='auto'", num(in, "id")) == 0 {
			bad(409, "not in the automatic list")
		}
		a.audit(actor(r), "inbound_to_open", Row{"application": num(in, "id")})
		return a.inboundView(a.inboundOr404(num(in, "id")))
	})
	if a.test || os.Getenv("TEST_MODE") == "1" {
		add("POST", "/test/mail-crash", PUBLIC, func(r *Req) any { a.mailCrash = true; return Row{"ok": true} })
	}
	return rs
}
