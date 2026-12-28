package main

import (
	"bytes"
	"net"
	"net/mail"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// INB-27: the shapes real mail comes in. Made-up names only.
func parse(t *testing.T, raw string) inMail {
	t.Helper()
	m, err := readInMail([]byte(strings.ReplaceAll(raw, "\n", "\r\n")))
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func TestMailCharsets(t *testing.T) {
	// windows-1252 body and an 8-bit From name (net/mail alone refuses it and the mail was lost)
	m := parse(t, "From: J\xfcrgen M\xfcller <jm@mail.example>\nSubject: =?windows-1252?Q?Bewerbung_f=FCr_MFA_=96_Neuss?=\nContent-Type: text/plain; charset=windows-1252\nContent-Transfer-Encoding: 8bit\n\nIch bewerbe mich f\xfcr die Stelle \x93MFA\x94 \x96 Gr\xfc\xdfe\n")
	if m.from != "jm@mail.example" || m.name != "Jürgen Müller" {
		t.Fatalf("from %q name %q", m.from, m.name)
	}
	if m.subject != "Bewerbung für MFA – Neuss" || !strings.Contains(m.plain, "für die Stelle “MFA” – Grüße") {
		t.Fatalf("subject %q text %q", m.subject, m.plain)
	}
	// ISO-8859-1, quoted-printable
	m = parse(t, "From: =?iso-8859-1?Q?B=E4rbel_K=F6hler?= <bk@mail.example>\nSubject: Anfrage\nContent-Type: text/plain; charset=ISO-8859-1\nContent-Transfer-Encoding: quoted-printable\n\nSch=F6ne Gr=FC=DFe aus D=FCsseldorf\n")
	if m.name != "Bärbel Köhler" || m.plain != "Schöne Grüße aus Düsseldorf" {
		t.Fatalf("latin1: %q %q", m.name, m.plain)
	}
	// ISO-8859-15: the euro sign
	if s := decodeCharset([]byte{'5', '0', ' ', 0xA4}, "iso-8859-15"); s != "50 €" {
		t.Fatalf("latin9: %q", s)
	}
	// charset says UTF-8 but the bytes are not: read as windows-1252, never lost
	if s := decodeCharset([]byte("Gr\xfc\xdfe"), "utf-8"); s != "Grüße" {
		t.Fatalf("fallback: %q", s)
	}
}

func TestMailShapes(t *testing.T) {
	// Gmail: wrapped profession, quoted reply with a wrapped "On … wrote:" line
	m := parse(t, `From: Lea Beispiel <lea@mail.example>
Subject: Bewerbung
Content-Type: text/plain; charset=UTF-8

Guten Tag, ich bin Medizinische
Fachangestellte und suche eine Stelle.

On Mon, 14 Dec 2026 at 09:12, Praxis Team <recruiting@praxis.example>
wrote:
> Wir suchen eine Ärztin. Bewerbung bitte mit Lebenslauf.
`)
	own, quoted := splitQuoted(m.plain)
	if strings.Contains(own, "Ärztin") || !strings.Contains(quoted, "Ärztin") {
		t.Fatalf("own %q quoted %q", own, quoted)
	}
	f := rulesFacts(m.plain)
	if f.Prof != "mfa" {
		t.Fatalf("wrapped profession not found: %+v", f) // the quote names a doctor: it must not count
	}
	// Outlook: HTML only, a header block of the old message, a nested multipart with a PDF whose name has an umlaut (RFC 2231)
	m = parse(t, `From: Tom Muster <tom@mail.example>
Subject: AW: Ihre Nachricht
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="OUT"

--OUT
Content-Type: multipart/related; boundary="REL"

--REL
Content-Type: text/html; charset="iso-8859-1"
Content-Transfer-Encoding: quoted-printable

<html><head><style>p{color:red}</style></head><body><p>Hallo,</p><p>ich habe Interesse &amp; Zeit.</p><div>
<b>Von:</b> Praxis &lt;recruiting@praxis.example&gt;<br><b>Gesendet:</b> Montag, 14. Dezember 2026 09:00<br>
<b>Betreff:</b> Stelle</div><p>Wir suchen eine MFA in Neuss.</p></body></html>
--REL
Content-Type: image/png
Content-ID: <logo>

iVBORw0KGgo=
--REL--
--OUT
Content-Type: application/pdf
Content-Disposition: attachment; filename*=UTF-8''Lebenslauf%20M%C3%BCller.pdf
Content-Transfer-Encoding: base64

JVBERi0xLjQKJcOkw7zDtsOfCg==
--OUT--
`)
	own, _ = splitQuoted(m.plain)
	if !strings.Contains(own, "Interesse & Zeit") || strings.Contains(own, "Neuss") || strings.Contains(m.plain, "color:red") {
		t.Fatalf("outlook html: own %q all %q", own, m.plain)
	}
	if len(m.files) != 2 || m.files[1].Name != "Lebenslauf Müller.pdf" || m.files[1].Part != "2" || m.files[1].Type != "application/pdf" || m.files[0].Part != "1.2" {
		t.Fatalf("files %+v", m.files)
	}
	// German "Am … schrieb …:" and ">" lines
	own, quoted = splitQuoted("Ja, gerne.\n\nAm 14.12.2026 um 09:00 schrieb Praxis <a@b.example>:\n> Hätten Sie Interesse?")
	if own != "Ja, gerne." || !strings.HasPrefix(quoted, "Am 14.12.2026") {
		t.Fatalf("german quote: %q / %q", own, quoted)
	}
}

func TestMailMissingCV(t *testing.T) { // INB-27: for mail, only a real attachment counts
	f := inboundFacts{Prof: "mfa"}
	if m := missingItems(f, "Meinen Lebenslauf und Zeugnisse schicke ich nach.", "a@b.example", "", nil, true); !hasItem(m, "Lebenslauf") || !hasItem(m, "Zeugnisse") {
		t.Fatalf("text only must leave them missing: %v", m)
	}
	if m := missingItems(f, "Lebenslauf und Zeugnisse anbei.", "a@b.example", "", []string{"Scan_001.pdf"}, true); hasItem(m, "Lebenslauf") || hasItem(m, "Zeugnisse") {
		t.Fatalf("text plus an attached document: %v", m)
	}
	if m := missingItems(f, "Hallo", "a@b.example", "", []string{"Lebenslauf_Muster.pdf"}, true); hasItem(m, "Lebenslauf") || !hasItem(m, "Zeugnisse") {
		t.Fatalf("named file: %v", m)
	}
	if m := missingItems(f, "Lebenslauf und Zeugnisse anbei.", "a@b.example", "", nil, false); hasItem(m, "Lebenslauf") { // pasted text: as before
		t.Fatalf("pasted: %v", m)
	}
}

func hasItem(l []string, s string) bool {
	for _, x := range l {
		if x == s {
			return true
		}
	}
	return false
}

func TestMailAuto(t *testing.T) { // INB-28
	h := func(s string) mail.Header {
		m, _ := mail.ReadMessage(bytes.NewReader([]byte(s + "\r\n\r\nx")))
		return m.Header
	}
	if !isAutoMail("noreply@portal.example", h("From: x")) || !isAutoMail("a@b.example", h("List-Unsubscribe: <mailto:u@b.example>")) || isAutoMail("lea@mail.example", h("From: x")) {
		t.Fatal("auto detection")
	}
}

func TestClassifyNotInterested(t *testing.T) { // review k
	for _, s := range []string{"Danke, ich bin nicht interessiert.", "Kein Interesse.", "I am not interested"} {
		if c := classify(s, time.Now()); c.Intent == "interested" {
			t.Fatalf("%q → %s", s, c.Intent)
		}
	}
	if c := classify("Ja, ich bin interessiert.", time.Now()); c.Intent != "interested" {
		t.Fatal(c.Intent)
	}
}

// INB-29: without a password nobody logs in; failures give one alert and a growing wait
func TestMailNoPasswordNoLogin(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	var dials int32
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			atomic.AddInt32(&dials, 1)
			c.Write([]byte("* OK ready\r\n"))
			buf := make([]byte, 512)
			n, _ := c.Read(buf)
			tag := strings.Fields(string(buf[:n]))[0]
			c.Write([]byte(tag + " NO [AUTHENTICATIONFAILED] Invalid credentials\r\n"))
			c.Close()
		}
	}()
	host, port, _ := net.SplitHostPort(ln.Addr().String())
	os.Setenv("IMAP_HOST", host)
	os.Setenv("IMAP_PORT", port)
	defer os.Unsetenv("IMAP_HOST")
	defer os.Unsetenv("IMAP_PORT")
	a := testApp(t) // not the test mode: no default password
	for i := 0; i < 3; i++ {
		a.pollMailAuto(t.Context())
	}
	if atomic.LoadInt32(&dials) != 0 {
		t.Fatal("logged in without a password")
	}
	if st := a.mailStatus(); st["state"] != "error" || st["error"] != "no_password" || a.count("SELECT COUNT(*) n FROM alert WHERE kind='mail_error'") != 0 { // shown, no alert
		t.Fatalf("status %v", st)
	}
	os.Setenv("IMAP_PASS", "wrong-for-test")
	defer os.Unsetenv("IMAP_PASS")
	a.pollMailAuto(t.Context())
	a.pollMailAuto(t.Context()) // waits: no second try within the backoff
	if d := atomic.LoadInt32(&dials); d != 1 {
		t.Fatalf("dials %d", d)
	}
	st := a.mailStatus()
	if st["error"] != "login" || a.count("SELECT COUNT(*) n FROM alert WHERE kind='mail_error'") != 1 || st["next_try_at"] == "" {
		t.Fatalf("status %v", st)
	}
	now := a.clock.Now().Add(6 * time.Minute)
	a.clock.Set(&now)
	a.pollMailAuto(t.Context())
	if d := atomic.LoadInt32(&dials); d != 2 || a.count("SELECT COUNT(*) n FROM alert WHERE kind='mail_error'") != 1 { // one alert per state, not per try
		t.Fatalf("dials %d", d)
	}
	if mailBackoff("login", 2) != 15*time.Minute || mailBackoff("connect", 9) != 30*time.Minute {
		t.Fatal("backoff")
	}
}

func TestCVClean(t *testing.T) { // INB-31: never kept, whatever the model answers
	s := cvClean("Fachärztin für Allgemeinmedizin\nGeboren 1990 in X\nVerheiratet, zwei Kinder\nEvangelisches Krankenhaus, 2015-2020\nKinder- und Jugendmedizin\nKonfession: keine\n<b>Deutsch C2</b>\nE-Mail: a@b.example", 2000)
	for _, bad := range []string{"Geboren", "Verheiratet", "Konfession", "<b>", "a@b.example"} {
		if strings.Contains(s, bad) {
			t.Fatalf("%q kept: %q", bad, s)
		}
	}
	for _, good := range []string{"Fachärztin", "Evangelisches Krankenhaus", "Kinder- und Jugendmedizin", "Deutsch C2"} {
		if !strings.Contains(s, good) {
			t.Fatalf("%q lost: %q", good, s)
		}
	}
	if cleanFileName(`..\..\evil"name;.pdf`) != "evil_name_.pdf" {
		t.Fatal(cleanFileName(`..\..\evil"name;.pdf`))
	}
}

func TestReviewSendFixes(t *testing.T) {
	a := testApp(t)
	// k: the suppression list covers a second record of the same person
	a.run("INSERT INTO candidate(id,name,prof,email,source,state) VALUES (1,'Ana Probe','mfa','ana@mail.example','manual','matched'),(2,'Ana Probe','mfa','ana@mail.example','import','matched')")
	a.markDNC(1, "opt_out", "test")
	if g := a.canSend(a.one("SELECT * FROM candidate WHERE id=2"), "first", false, nil); g.OK || g.Reason != "do_not_contact" {
		t.Fatalf("second record: %+v", g)
	}
	// k: the timers never stop the worker when a reminder task is open already
	a.run("INSERT INTO candidate(id,name,prof,source,state) VALUES (3,'Ben Probe','mfa','manual','accepted')")
	a.run("INSERT INTO aftercare(candidate_id,stage,next_contact) VALUES (3,'notice','2000-01-01T00:00:00Z')")
	a.run("INSERT INTO task(candidate_id,kind,state,created_at) VALUES (3,'notice_contact','open','x')")
	a.afterTimers() // panicked before (plain INSERT against the one-open-task index)
	if n := a.count("SELECT COUNT(*) n FROM task WHERE candidate_id=3 AND state='open'"); n != 1 {
		t.Fatalf("tasks %d", n)
	}
}
