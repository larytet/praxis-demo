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
`}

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
