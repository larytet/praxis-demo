package main

import (
	"database/sql"
	"fmt"

	_ "modernc.org/sqlite" // pure Go SQLite, no CGO
)

// SQLite (WAL, one writer). Numbered migrations. Append-only tables are protected by triggers (USE-7, NFR-6).
var migrations = []string{`
CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT, role TEXT NOT NULL CHECK(role IN ('owner','manager')), token_hash TEXT NOT NULL);
CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE position (id INTEGER PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','open','on_hold','filled','closed')), requirements TEXT, created_at TEXT);
CREATE TABLE candidate (id INTEGER PRIMARY KEY, name TEXT NOT NULL, prof TEXT NOT NULL CHECK(prof IN ('doctor','mfa')), email TEXT, email_verified INTEGER DEFAULT 0, mobile TEXT, lang TEXT DEFAULT 'de',
  source TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'matched', score INTEGER, attempts INTEGER DEFAULT 0, due_at TEXT, remind_at TEXT, optout_token TEXT UNIQUE, created_at TEXT);
CREATE TABLE candidate_position (candidate_id INTEGER, position_id INTEGER, PRIMARY KEY(candidate_id, position_id));
CREATE TABLE dnc (candidate_id INTEGER PRIMARY KEY, reason TEXT, created_at TEXT);
CREATE TABLE message (id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL, position_id INTEGER, kind TEXT NOT NULL, channel TEXT, body TEXT, state TEXT NOT NULL, send_after TEXT, sent_at TEXT, block_reason TEXT, auto INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE task (id INTEGER PRIMARY KEY, candidate_id INTEGER, kind TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open', draft TEXT, created_at TEXT, UNIQUE(candidate_id, kind, state));
CREATE TABLE reply (id INTEGER PRIMARY KEY, candidate_id INTEGER, channel TEXT, text TEXT, intent TEXT, confidence REAL, created_at TEXT);
CREATE TABLE decision (id INTEGER PRIMARY KEY, kind TEXT, prof TEXT, channel TEXT, stage TEXT, outcome TEXT NOT NULL CHECK(outcome IN ('accepted','edited','rejected','postponed')), user_id INTEGER, created_at TEXT);
CREATE TABLE suggestion (id INTEGER PRIMARY KEY, kind TEXT, prof TEXT, evidence INTEGER, state TEXT DEFAULT 'open', created_at TEXT, UNIQUE(kind, prof));
CREATE TABLE rule (id INTEGER PRIMARY KEY, kind TEXT, prof TEXT, level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 4), owner_id INTEGER, paused INTEGER DEFAULT 0, review_date TEXT, created_at TEXT, UNIQUE(kind, prof));
CREATE TABLE usage (id INTEGER PRIMARY KEY, integration TEXT NOT NULL, unit TEXT NOT NULL, qty REAL NOT NULL, est_cents REAL NOT NULL, ref TEXT, month TEXT NOT NULL, created_at TEXT);
CREATE TABLE usage_event (id INTEGER PRIMARY KEY, usage_id INTEGER NOT NULL REFERENCES usage(id), state TEXT NOT NULL, detail TEXT, created_at TEXT);
CREATE TABLE audit_log (id INTEGER PRIMARY KEY, actor TEXT, action TEXT NOT NULL, detail TEXT, created_at TEXT);
CREATE TABLE alert (id INTEGER PRIMARY KEY, kind TEXT, text TEXT, candidate_id INTEGER, read INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE campaign (id INTEGER PRIMARY KEY, name TEXT, position_id INTEGER, meta_id TEXT, state TEXT, created_at TEXT);
CREATE TRIGGER usage_no_update BEFORE UPDATE ON usage BEGIN SELECT RAISE(ABORT,'usage is append only'); END;
CREATE TRIGGER usage_no_delete BEFORE DELETE ON usage BEGIN SELECT RAISE(ABORT,'usage is append only'); END;
CREATE TRIGGER usage_event_no_update BEFORE UPDATE ON usage_event BEGIN SELECT RAISE(ABORT,'usage_event is append only'); END;
CREATE TRIGGER usage_event_no_delete BEFORE DELETE ON usage_event BEGIN SELECT RAISE(ABORT,'usage_event is append only'); END;
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append only'); END;`, `
-- 2: role details, matching, register check, publications, suppression list, appointments, contracts
ALTER TABLE position ADD COLUMN specialty TEXT;
ALTER TABLE position ADD COLUMN hours TEXT;
ALTER TABLE position ADD COLUMN salary TEXT;
ALTER TABLE position ADD COLUMN must_have TEXT;
ALTER TABLE position ADD COLUMN nice_have TEXT;
ALTER TABLE position ADD COLUMN description TEXT;
ALTER TABLE candidate ADD COLUMN score_reason TEXT;
ALTER TABLE candidate ADD COLUMN register_status TEXT;
ALTER TABLE candidate ADD COLUMN register_json TEXT;
ALTER TABLE candidate ADD COLUMN pubs_json TEXT;
CREATE TABLE suppression (hash TEXT PRIMARY KEY, reason TEXT, created_at TEXT);
CREATE TABLE appointment (id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL, kind TEXT, start_at TEXT NOT NULL, end_at TEXT NOT NULL, event_id TEXT, state TEXT NOT NULL DEFAULT 'booked', r24 INTEGER DEFAULT 0, r1 INTEGER DEFAULT 0, noshow_alerted INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE contract (id INTEGER PRIMARY KEY, candidate_id INTEGER, title TEXT, kind TEXT, remote_id TEXT, state TEXT NOT NULL DEFAULT 'draft', hash TEXT, signed_at TEXT, created_at TEXT);
`, `
-- 3: encrypted secrets, scorecards, eligibility checklist, offers
CREATE TABLE secret (name TEXT PRIMARY KEY, nonce BLOB NOT NULL, ct BLOB NOT NULL, last4 TEXT, updated_at TEXT);
CREATE TABLE scorecard (id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL, user_id INTEGER, scores TEXT NOT NULL, avg REAL NOT NULL, notes TEXT, created_at TEXT);
CREATE TABLE eligibility (candidate_id INTEGER NOT NULL, item TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, done_at TEXT, PRIMARY KEY(candidate_id, item));
CREATE TABLE offer (id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL, position_id INTEGER, salary TEXT, start_date TEXT, valid_days INTEGER DEFAULT 7, state TEXT NOT NULL DEFAULT 'draft', sent_at TEXT, expires_at TEXT, warned INTEGER DEFAULT 0, created_at TEXT);
`, `
-- 4: invoices for validating the usage estimate
CREATE TABLE invoice (id INTEGER PRIMARY KEY, integration TEXT NOT NULL, month TEXT NOT NULL, cents REAL NOT NULL, est_cents REAL NOT NULL, diff_pct REAL, state TEXT NOT NULL, created_at TEXT, UNIQUE(integration, month));
-- 5: editable message templates
CREATE TABLE template (kind TEXT NOT NULL, lang TEXT NOT NULL, body TEXT NOT NULL, updated_by INTEGER, updated_at TEXT, PRIMARY KEY(kind, lang));
-- 6: named users (several per role, can be disabled); the two users from the environment are marked seeded
ALTER TABLE user ADD COLUMN disabled INTEGER DEFAULT 0;
ALTER TABLE user ADD COLUMN seeded INTEGER DEFAULT 0;
ALTER TABLE user ADD COLUMN created_at TEXT;
UPDATE user SET seeded=1;
`, `
-- 7: size of a human edit (share of changed words), for the accuracy metric
ALTER TABLE decision ADD COLUMN edit_pct REAL;
`, `
-- 8: response time of each metered call (ms)
ALTER TABLE usage_event ADD COLUMN ms INTEGER;
`, `
-- 9: when a candidate was rejected or declined (retention)
ALTER TABLE candidate ADD COLUMN state_at TEXT;
`, `
-- 10: after the decision (AFT-1..4)
CREATE TABLE aftercare (candidate_id INTEGER PRIMARY KEY, stage TEXT NOT NULL, start_date TEXT, notice_until TEXT, next_contact TEXT, updated_at TEXT);
CREATE TABLE onboarding (candidate_id INTEGER NOT NULL, item TEXT NOT NULL, done INTEGER DEFAULT 0, done_at TEXT, PRIMARY KEY(candidate_id, item));
CREATE TABLE talent_pool (candidate_id INTEGER PRIMARY KEY, consent_at TEXT NOT NULL, until TEXT NOT NULL, recontact_at TEXT, added_by INTEGER);
`, `
-- 11: a person may have many finished tasks of one kind over time; only one OPEN task of a kind at a time
CREATE TABLE task_new (id INTEGER PRIMARY KEY, candidate_id INTEGER, kind TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open', draft TEXT, created_at TEXT);
INSERT INTO task_new SELECT id, candidate_id, kind, state, draft, created_at FROM task;
DROP TABLE task;
ALTER TABLE task_new RENAME TO task;
CREATE UNIQUE INDEX task_one_open ON task(candidate_id, kind) WHERE state='open';
`, `
-- 12: saved searches (SRC-28) and search history (SRC-15)
CREATE TABLE saved_search (id INTEGER PRIMARY KEY, name TEXT NOT NULL, query TEXT NOT NULL, uses INTEGER DEFAULT 0, last_used_at TEXT, created_by INTEGER, created_at TEXT);
CREATE TABLE search_history (id INTEGER PRIMARY KEY, user_id INTEGER, q TEXT NOT NULL, hits INTEGER, created_at TEXT);
`, `
-- 13: duplicate detection (SRC-5): keys for cheap pairing, review queue, merge log (so a merge can be undone)
ALTER TABLE candidate ADD COLUMN name_key TEXT;
ALTER TABLE candidate ADD COLUMN phon_key TEXT;
ALTER TABLE candidate ADD COLUMN mobile_norm TEXT;
CREATE INDEX candidate_name_key ON candidate(name_key);
CREATE INDEX candidate_phon_key ON candidate(phon_key);
CREATE INDEX candidate_mobile_norm ON candidate(mobile_norm);
CREATE INDEX candidate_email ON candidate(lower(email));
CREATE TABLE name_token (candidate_id INTEGER NOT NULL, token TEXT NOT NULL, PRIMARY KEY(candidate_id, token));
CREATE INDEX name_token_token ON name_token(token);
CREATE TABLE dup_pair (id INTEGER PRIMARY KEY, a_id INTEGER NOT NULL, b_id INTEGER NOT NULL, verdict TEXT NOT NULL, reason TEXT, pairing TEXT, state TEXT NOT NULL DEFAULT 'open', merge_id INTEGER, decided_by INTEGER, decided_at TEXT, created_at TEXT, UNIQUE(a_id, b_id));
CREATE TABLE merge_log (id INTEGER PRIMARY KEY, keep_id INTEGER NOT NULL, dropped_id INTEGER NOT NULL, dropped TEXT NOT NULL, before_keep TEXT NOT NULL, taken TEXT, moved TEXT NOT NULL, keyed TEXT NOT NULL, by_user INTEGER, created_at TEXT, undone INTEGER DEFAULT 0);
`, `
-- 14: the candidate profile (SRC-25) and the search defaults of a role (SRC-17, SRC-19)
ALTER TABLE candidate ADD COLUMN title TEXT;
ALTER TABLE candidate ADD COLUMN specialty TEXT;
ALTER TABLE candidate ADD COLUMN employer TEXT;
ALTER TABLE candidate ADD COLUMN town TEXT;
ALTER TABLE candidate ADD COLUMN languages TEXT;
ALTER TABLE candidate ADD COLUMN own_practice TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE candidate ADD COLUMN notes TEXT;
ALTER TABLE position ADD COLUMN radius_km INTEGER;
ALTER TABLE position ADD COLUMN centre TEXT;
ALTER TABLE position ADD COLUMN own_practice TEXT NOT NULL DEFAULT 'any';
`, `
-- 15: results from outside are saved only when a person adds them; saving starts the information-duty clock (spec 7)
ALTER TABLE candidate ADD COLUMN info_due_at TEXT;
ALTER TABLE candidate ADD COLUMN info_sent_at TEXT;
ALTER TABLE candidate ADD COLUMN legal_basis TEXT;
ALTER TABLE candidate ADD COLUMN badges TEXT;
`, `
-- 16: alerts for new matches of a saved search
ALTER TABLE saved_search ADD COLUMN notify INTEGER NOT NULL DEFAULT 0;
ALTER TABLE saved_search ADD COLUMN seen_ids TEXT NOT NULL DEFAULT '[]';
`, `
-- 17: a model's second opinion on a duplicate pair (never decides, never merges)
ALTER TABLE dup_pair ADD COLUMN ai_verdict TEXT;
ALTER TABLE dup_pair ADD COLUMN ai_reason TEXT;
ALTER TABLE dup_pair ADD COLUMN ai_at TEXT;
`, `
-- 18: unsolicited applications (inbound): a model reads them and proposes, a person decides
CREATE TABLE inbound (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, from_name TEXT, from_email TEXT, from_mobile TEXT, subject TEXT, text TEXT,
  kind TEXT, prof TEXT, extracted TEXT NOT NULL DEFAULT '{}', summary TEXT, missing TEXT NOT NULL DEFAULT '[]', suggested_role_id INTEGER, role_reason TEXT,
  ai INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'new', candidate_id INTEGER, dismiss_reason TEXT, decided_by INTEGER, decided_at TEXT, alerted INTEGER NOT NULL DEFAULT 0, created_at TEXT);
`, `
-- 19: messages from other systems (recruiting.ki): the source and the id there; the same pair is stored once
ALTER TABLE inbound ADD COLUMN source TEXT;
ALTER TABLE inbound ADD COLUMN ext_id TEXT;
CREATE UNIQUE INDEX inbound_ext ON inbound(source, ext_id) WHERE ext_id IS NOT NULL;
`, `
-- 20: corrections a person makes to an unsolicited application; the original columns of inbound are never changed by an edit
CREATE TABLE inbound_fix (inbound_id INTEGER NOT NULL REFERENCES inbound(id) ON DELETE CASCADE, field TEXT NOT NULL, value TEXT NOT NULL,
  fixed_by TEXT, fixed_at TEXT, PRIMARY KEY (inbound_id, field));
`, `
-- 21: what an AI request cost as the provider counts it (AI-3): one settlement per usage row, written after the answer; usage stays append-only
CREATE TABLE usage_settle (usage_id INTEGER PRIMARY KEY REFERENCES usage(id), qty REAL NOT NULL, cents REAL NOT NULL, created_at TEXT);
CREATE TRIGGER usage_settle_no_update BEFORE UPDATE ON usage_settle BEGIN SELECT RAISE(ABORT,'usage_settle is append only'); END;
CREATE TRIGGER usage_settle_no_delete BEFORE DELETE ON usage_settle BEGIN SELECT RAISE(ABORT,'usage_settle is append only'); END;
`}

// usageCents: a usage row's cost: the settled amount where there is one (AI), else the reservation's estimate.
const usageCents = "COALESCE((SELECT s.cents FROM usage_settle s WHERE s.usage_id=u.id), u.est_cents)"

const schemaVersion = 1

func openDB(path string) (*sql.DB, error) {
	dsn := "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=synchronous(NORMAL)"
	if path == ":memory:" {
		dsn = "file::memory:?_pragma=foreign_keys(1)"
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // one writer, serialised access (design D2)
	if err := migrate(db); err != nil {
		return nil, err
	}
	return db, nil
}

func migrate(db *sql.DB) error {
	if _, err := db.Exec("CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)"); err != nil {
		return err
	}
	var cur sql.NullInt64
	if err := db.QueryRow("SELECT MAX(v) FROM schema_version").Scan(&cur); err != nil {
		return err
	}
	if int(cur.Int64) > len(migrations) {
		return fmt.Errorf("database schema %d is newer than this code (%d)", cur.Int64, len(migrations))
	}
	for i := int(cur.Int64); i < len(migrations); i++ {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(migrations[i]); err != nil {
			tx.Rollback()
			return err
		}
		if _, err := tx.Exec("INSERT INTO schema_version(v) VALUES (?)", i+1); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return addColumns(db)
}

// Additive columns (OPS-2a): nullable columns that older code never reads. They are added when missing, WITHOUT a new schema version,
// so the previous build still opens the file and going back stays possible. Anything else (a new table, a changed column, data
// rewritten) is a numbered migration above, which older code refuses on purpose (OPS-2).
var additive = []struct{ table, column, decl string }{
	{"inbound", "rki_status", "TEXT"},      // INB-13: the last pipeline_status read from recruiting.ki; our own state stays in inbound.state
	{"inbound", "rki_status_at", "TEXT"},   // INB-13: when that status was read
	{"inbound", "rki_status_type", "TEXT"}, // INB-13: the stage type there (default, hired, rejected), when known
	{"message", "sender_id", "INTEGER"},    // SET-20: the entry a message goes out as, and the copy of its name and signature
	{"message", "sender_name", "TEXT"},
	{"message", "sender_signature", "TEXT"},
	{"task", "sender_id", "INTEGER"}, // SET-20: picked for a follow-up draft before it becomes a message
	{"task", "sender_name", "TEXT"},
	{"task", "sender_signature", "TEXT"},
	{"practice_logo", "active_dark", "INTEGER NOT NULL DEFAULT 0"}, // SET-21: the dark slot; "active" stays the light slot older builds show
	{"message", "discarded_by", "INTEGER"},                         // MSG-8: who discarded a draft, and when; older builds see the state 'discarded' and list nothing for it
	{"message", "discarded_at", "TEXT"},
	{"inbound", "mail_opened_at", "TEXT"}, // INB-20: when a person last opened Gmail (or the mail program) for this applicant; nothing was sent
	{"inbound", "mail_opened_how", "TEXT"},
	{"inbound", "comment", "TEXT"}, // INB-22: a comment a person wrote or saved from the smart search; kept with the application through accept and undo
	{"inbound", "comment_by", "TEXT"},
	{"inbound", "comment_at", "TEXT"},
	{"inbound", "rki_back_by", "TEXT"}, // INB-25: a person put this applicant back into the open list although recruiting.ki shows a decision; who and when
	{"inbound", "rki_back_at", "TEXT"},
	{"alert", "inbound_id", "INTEGER"}, // INB-25: the application a "waiting for a decision" alert is about
	{"reply", "ext_id", "TEXT"},        // INB-29: the Message-Id of a reply read from the mailbox, so it is stored once
	{"reply", "quoted", "TEXT"},        // INB-27: the quoted old message under a reply, kept apart from the person's own words
	{"inbound", "auto", "INTEGER"},     // INB-28: automatic mail (noreply, bulk, list, auto-submitted); 1 = recognised as automatic
}

// indexes on additive columns, made after the columns exist
var additiveIndexes = []string{
	`CREATE UNIQUE INDEX IF NOT EXISTS practice_logo_dark ON practice_logo(active_dark) WHERE active_dark=1`,
	`CREATE UNIQUE INDEX IF NOT EXISTS reply_ext ON reply(ext_id) WHERE ext_id IS NOT NULL`,
}

// Additive tables (OPS-2a): new tables that older code never reads, created when missing, also without a new schema version.
var additiveTables = []string{
	// SET-19: the practice's logos; one row each, exactly one active while there are any
	`CREATE TABLE IF NOT EXISTS practice_logo (id INTEGER PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, v TEXT NOT NULL, w INTEGER, h INTEGER,
	  bytes INTEGER NOT NULL, origin TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT, active INTEGER NOT NULL DEFAULT 0)`,
	`CREATE UNIQUE INDEX IF NOT EXISTS practice_logo_active ON practice_logo(active) WHERE active=1`,
	// SET-20: clinic names and signatures to send as; exactly one default while there are any
	`CREATE TABLE IF NOT EXISTS sender (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '', signature TEXT NOT NULL DEFAULT '',
	  is_default INTEGER NOT NULL DEFAULT 0, created_at TEXT, created_by TEXT, updated_at TEXT)`,
	`CREATE UNIQUE INDEX IF NOT EXISTS sender_default ON sender(is_default) WHERE is_default=1`,
	// SET-22: the owner's own message templates (one or both languages); never used for automatic messages
	// INB-29: every mail read from the mailbox, once (its UID within UIDVALIDITY, and its Message-Id): what became of it. No content.
	`CREATE TABLE IF NOT EXISTS mail_in (id INTEGER PRIMARY KEY, uidvalidity INTEGER NOT NULL, uid INTEGER NOT NULL, msg_id TEXT,
	  outcome TEXT NOT NULL, inbound_id INTEGER, reply_id INTEGER, error TEXT, created_at TEXT, UNIQUE(uidvalidity, uid))`,
	`CREATE INDEX IF NOT EXISTS mail_in_msg ON mail_in(msg_id)`,
	// INB-30/31: an attachment as it is listed (never its content) and where it is in the mailbox; ai_text: what Claude read from a
	// CV on a person's click, marked as not checked. Goes with the application (retention, erasure).
	`CREATE TABLE IF NOT EXISTS mail_file (id INTEGER PRIMARY KEY, inbound_id INTEGER, reply_id INTEGER, name TEXT NOT NULL, type TEXT,
	  size INTEGER, part TEXT NOT NULL, enc TEXT, uid INTEGER, uidvalidity INTEGER, msg_id TEXT, created_at TEXT,
	  ai_text TEXT, ai_hints TEXT, ai_by TEXT, ai_at TEXT, ai_cents REAL)`,
	`CREATE TABLE IF NOT EXISTS own_template (id INTEGER PRIMARY KEY, name TEXT NOT NULL, body_de TEXT NOT NULL DEFAULT '', body_en TEXT NOT NULL DEFAULT '',
	  created_by TEXT, created_at TEXT, updated_by TEXT, updated_at TEXT)`,
}

func addColumns(db *sql.DB) error {
	for _, q := range additiveTables {
		if _, err := db.Exec(q); err != nil {
			return err
		}
	}
	for _, c := range additive {
		var n int
		if err := db.QueryRow("SELECT COUNT(*) FROM pragma_table_info(?) WHERE name=?", c.table, c.column).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			if _, err := db.Exec("ALTER TABLE " + c.table + " ADD COLUMN " + c.column + " " + c.decl); err != nil {
				return err
			}
		}
	}
	for _, q := range additiveIndexes {
		if _, err := db.Exec(q); err != nil {
			return err
		}
	}
	return nil
}

// wipe is for tests only: drop everything (triggers first), then migrate again.
func wipe(db *sql.DB) error {
	rows, err := db.Query("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
	if err != nil {
		return err
	}
	var trig, tabs []string
	for rows.Next() {
		var t, n string
		rows.Scan(&t, &n)
		if t == "trigger" {
			trig = append(trig, n)
		} else if t == "table" {
			tabs = append(tabs, n)
		}
	}
	rows.Close()
	db.Exec("PRAGMA foreign_keys=OFF")
	for _, n := range trig {
		db.Exec("DROP TRIGGER " + n)
	}
	for _, n := range tabs {
		db.Exec("DROP TABLE " + n)
	}
	db.Exec("PRAGMA foreign_keys=ON")
	return migrate(db)
}
