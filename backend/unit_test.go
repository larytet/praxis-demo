package main

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"
)

func tm(s string) time.Time { t, _ := time.Parse(time.RFC3339, s); return t }

func TestBusinessDays(t *testing.T) {
	cases := []struct {
		from, want string
		n          int
	}{
		{"2026-12-18T09:00:00Z", "2026-12-22", 2}, // Fri +2 = Tue
		{"2026-12-23T09:00:00Z", "2026-12-28", 2}, // skips 25, 26 (holidays) and Sunday
		{"2027-03-24T09:00:00Z", "2027-03-30", 2}, // Good Friday 26 Mar, Easter Monday 29 Mar
	}
	for _, c := range cases {
		if got := dayKey(addBusinessDays(tm(c.from), c.n)); got != c.want {
			t.Errorf("%s +%d = %s, want %s", c.from, c.n, got, c.want)
		}
	}
	if !holidays(2026)["2026-04-03"] || !holidays(2026)["2026-06-04"] {
		t.Error("Good Friday / Corpus Christi (NRW) missing")
	}
}

func TestClassifier(t *testing.T) {
	now := tm("2026-12-16T09:00:00Z")
	for text, want := range map[string]string{
		"Ja, das klingt gut. Rufen Sie mich an.": "interested", "Ich bin gerade nicht auf der Suche.": "not_looking", "Die Stelle passt leider nicht.": "not_relevant",
		"Melden Sie sich bitte im März wieder.": "call_later", "Diese Person gibt es hier nicht.": "no_such_person", "Diese Person gibt es bei uns nicht.": "no_such_person",
		"Frau Beispiel arbeitet nicht mehr hier.": "left_practice", "Diese E-Mail-Adresse existiert nicht.": "email_invalid",
		"Automatische Antwort: Abwesenheit bis 4. Januar": "out_of_office", "Hmm, schwer zu sagen.": "unknown"} {
		if got := classify(text, now).Intent; got != want {
			t.Errorf("%q = %s, want %s", text, got, want)
		}
	}
	if r := classify("im März bitte", now).RemindAt; !strings.HasPrefix(r, "2027-03-01") {
		t.Errorf("remind_at = %s", r)
	}
	if classify("Hmm", now).Confidence >= 0.6 {
		t.Error("unknown must have low confidence")
	}
}

func testApp(t *testing.T) *App {
	db, err := openDB(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	a := &App{db: db, clock: &Clock{}}
	a.adapters = newAdapters(a)
	return a
}

func TestAppendOnly(t *testing.T) { // USE-7
	a := testApp(t)
	a.run("INSERT INTO usage(integration,unit,qty,est_cents,ref,month,created_at) VALUES ('google','query',1,0.5,'x','2026-12','t')")
	if _, err := a.db.Exec("UPDATE usage SET qty=2"); err == nil || !strings.Contains(err.Error(), "append only") {
		t.Errorf("update must fail, got %v", err)
	}
	if _, err := a.db.Exec("DELETE FROM usage"); err == nil {
		t.Error("delete must fail")
	}
	a.run("INSERT INTO audit_log(actor,action,created_at) VALUES ('a','b','t')")
	if _, err := a.db.Exec("DELETE FROM audit_log"); err == nil {
		t.Error("audit delete must fail")
	}
}

func TestMetering(t *testing.T) { // NFR-14
	a := testApp(t)
	called := 0
	fn := func() (any, error) { called++; return nil, nil }
	fail := context.WithValue(context.Background(), failMeteringKey, true)
	if _, err := a.metered(fail, "google", "r", 1, fn); err == nil || err.(*Blocked).Reason != "metering_failed" || called != 0 {
		t.Fatalf("a failing reservation must block the call: err=%v called=%d", err, called)
	}
	a.setSetting("budget_cents_google", 1)
	ctx := context.Background()
	a.metered(ctx, "google", "r", 1, fn)
	a.metered(ctx, "google", "r", 1, fn)
	if _, err := a.metered(ctx, "google", "r", 1, fn); err == nil || err.(*Blocked).Reason != "budget_exceeded" || called != 2 {
		t.Fatalf("budget must block: err=%v called=%d", err, called)
	}
	a.run("INSERT INTO usage(integration,unit,qty,est_cents,ref,month,created_at) VALUES ('llm','k',1,0,'orphan','2026-12','t')")
	if n := a.reconcile(); n != 1 {
		t.Errorf("reconcile = %d, want 1", n)
	}
}

func TestSchemaNewerThanCode(t *testing.T) { // OPS-2
	f := t.TempDir() + "/x.db"
	db, err := openDB(f)
	if err != nil {
		t.Fatal(err)
	}
	db.Exec("INSERT INTO schema_version(v) VALUES (99)")
	db.Close()
	if _, err := openDB(f); err == nil || !strings.Contains(err.Error(), "newer than this code") {
		t.Errorf("must refuse, got %v", err)
	}
	_ = os.Remove(f)
}
