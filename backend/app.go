package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Row = map[string]any

type App struct {
	reserveMu sync.Mutex     // the budget and daily-limit checks and the reservation row are one step: concurrent calls must not all pass the check
	msgMu     sync.Mutex     // MSG-8: approving, discarding and undoing an accept decide about a draft one at a time
	msgBusy   map[int64]bool // drafts being sent right now (claimed by an approval): no discard, no undo meanwhile
	smartMu   sync.Mutex     // INB-22: one smart search per application at a time (a double click makes one request)
	smartBusy map[int64]bool
	tplBusy   bool            // SET-22: one "turn message into template" at a time
	mailMu    sync.Mutex      // INB-29: one mailbox read at a time (the worker and a person's "check now")
	busy      map[string]bool // MSG-9: a task or offer being sent right now (claimed by a click): a second click gets 409
	mailCrash bool            // test hook (INB-29): the next mail read stops after fetching, before storing, like a crash
	db        *sql.DB
	clock     *Clock
	adapters  *Adapters
	test      bool
}

// ---- errors
type HTTPError struct {
	Status int
	Msg    string
	Issues []string
}

func (e *HTTPError) Error() string { return e.Msg }
func bad(status int, msg string)   { panic(&HTTPError{Status: status, Msg: msg}) }

// Blocked: the provider call was NOT made (metering failure, budget). Maps to 503 / 402.
type Blocked struct{ Reason string }

func (b *Blocked) Error() string { return b.Reason }

// StatusErr: a provider answered 429 or 5xx (after retries).
type StatusErr struct {
	Status     int
	RetryAfter int
	Code       string // the provider's own error code from the body, when it sends one (Brave: RATE_LIMITED, QUOTA_LIMITED, ...)
}

func (e *StatusErr) Error() string { return "http " + strconv.Itoa(e.Status) }

func must(err error) {
	if err != nil {
		panic(err)
	}
}

// ---- database helpers (DB errors panic; the HTTP layer turns them into 500)
func (a *App) all(q string, args ...any) []Row {
	rows, err := a.db.Query(q, args...)
	must(err)
	defer rows.Close()
	cols, _ := rows.Columns()
	out := []Row{}
	for rows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		must(rows.Scan(ptrs...))
		r := Row{}
		for i, c := range cols {
			if b, ok := vals[i].([]byte); ok {
				r[c] = string(b)
			} else {
				r[c] = vals[i]
			}
		}
		out = append(out, r)
	}
	must(rows.Err())
	return out
}
func (a *App) one(q string, args ...any) Row {
	r := a.all(q, args...)
	if len(r) == 0 {
		return nil
	}
	return r[0]
}
func (a *App) exists(q string, args ...any) bool { return a.one(q, args...) != nil }
func (a *App) run(q string, args ...any) int64 { // returns last insert id
	res, err := a.db.Exec(q, args...)
	must(err)
	id, _ := res.LastInsertId()
	return id
}
func (a *App) changes(q string, args ...any) int64 {
	res, err := a.db.Exec(q, args...)
	must(err)
	n, _ := res.RowsAffected()
	return n
}
func (a *App) count(q string, args ...any) int64 {
	r := a.one(q, args...)
	for _, v := range r {
		return toInt(v)
	}
	return 0
}

func str(r Row, k string) string {
	switch v := r[k].(type) {
	case nil:
		return ""
	case string:
		return v
	default:
		return fmt.Sprint(v)
	}
}
func toInt(v any) int64 {
	switch x := v.(type) {
	case int64:
		return x
	case int:
		return int64(x)
	case float64:
		return int64(x)
	case string:
		n, _ := strconv.ParseInt(x, 10, 64)
		return n
	}
	return 0
}
func num(r Row, k string) int64 { return toInt(r[k]) }

// ---- settings: JSON values by key
func (a *App) setting(key string) (any, bool) {
	r := a.one("SELECT value FROM setting WHERE key=?", key)
	if r == nil {
		return nil, false
	}
	var v any
	json.Unmarshal([]byte(str(r, "value")), &v)
	return v, true
}
func (a *App) settingInt(key string, def int) int {
	if v, ok := a.setting(key); ok {
		if f, ok := v.(float64); ok {
			return int(f)
		}
	}
	return def
}
func (a *App) settingFloat(key string, def float64) float64 {
	if v, ok := a.setting(key); ok {
		if f, ok := v.(float64); ok {
			return f
		}
	}
	return def
}
func (a *App) setSetting(key string, v any) {
	b, _ := json.Marshal(v)
	a.run("INSERT INTO setting(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, string(b))
}

func (a *App) audit(actor, action string, detail any) {
	d, ok := detail.(string)
	if !ok {
		b, _ := json.Marshal(detail)
		d = string(b)
	}
	a.run("INSERT INTO audit_log(actor,action,detail,created_at) VALUES (?,?,?,?)", actor, action, d, a.clock.ISO())
}
func (a *App) alert(kind, text string, candID int64) {
	a.run("INSERT INTO alert(kind,text,candidate_id,created_at) VALUES (?,?,?,?)", kind, text, candID, a.clock.ISO())
}

// ---- metering wrapper (NFR-14, USE-1, USE-7): reserve a usage row BEFORE the call. If that fails, the call is not made.
// The row holds identifiers only (NFR-15). Results go to the append-only usage_event table.
type ctxKey string

const failMeteringKey ctxKey = "failMetering"

type price struct {
	unit  string
	cents float64
}

var prices = map[string]price{"google": {"query", 0.5}, "brave": {"query", 0.5}, "staan": {"query", 0.2}, "whatsapp": {"message", 6}, "meta": {"call", 0}, "linkedin": {"call", 0}, "jobboards": {"call", 0}, "llm": {"call", 0}, "email": {"message", 0}, "calendar": {"call", 0}, "vault": {"call", 0}, "registers": {"call", 0}, "publications": {"call", 0}, "emailfinder": {"call", 3}, "phonedir": {"call", 1}, "recruitingki": {"call", 0}}

func (a *App) month() string { return a.clock.ISO()[:7] }
func (a *App) spent(integration string) float64 {
	r := a.one("SELECT COALESCE(SUM("+usageCents+"),0) s FROM usage u WHERE u.integration=? AND u.month=?", integration, a.month())
	switch v := r["s"].(type) {
	case float64:
		return v
	case int64:
		return float64(v)
	}
	return 0
}

func (a *App) reserve(ctx context.Context, integration, ref string, qty float64) (id int64, err error) {
	p, ok := prices[integration]
	if !ok {
		p = price{"call", 0}
	}
	if v, has := a.setting("price_cents_" + integration); has { // the owner can overrule the built-in price (USE price table)
		if f, isNum := v.(float64); isNum {
			p.cents = f
		}
	}
	est := p.cents * qty
	a.reserveMu.Lock()
	defer a.reserveMu.Unlock()
	defer func() {
		if r := recover(); r != nil { // any failure to write the reservation blocks the call
			err = &Blocked{"metering_failed"}
		}
	}()
	if f, _ := ctx.Value(failMeteringKey).(bool); f {
		return 0, &Blocked{"metering_failed"}
	}
	if b, ok := a.setting("budget_cents_" + integration); ok {
		if bf, isNum := b.(float64); isNum && a.spent(integration)+est > bf {
			return 0, &Blocked{"budget_exceeded"}
		}
	}
	if l, ok := a.setting("daily_calls_" + integration); ok { // SET-8: a limit of calls per day for this provider
		if lf, isNum := l.(float64); isNum && float64(a.callsToday(integration)) >= lf {
			return 0, &Blocked{"daily_limit_exceeded"}
		}
	}
	id = a.run("INSERT INTO usage(integration,unit,qty,est_cents,ref,month,created_at) VALUES (?,?,?,?,?,?,?)", integration, p.unit, qty, est, ref, a.month(), a.clock.ISO())
	a.run("INSERT INTO usage_event(usage_id,state,created_at) VALUES (?,?,?)", id, "reserved", a.clock.ISO())
	if b, ok := a.setting("budget_cents_" + integration); ok { // one warning per provider and month at 80 % of the budget (USE-4)
		if bf, isNum := b.(float64); isNum && bf > 0 && a.spent(integration) >= 0.8*bf {
			text := fmt.Sprintf("Budget 80%% reached: %s (%s)", integration, a.month())
			if !a.exists("SELECT 1 x FROM alert WHERE kind='budget_80' AND text=?", text) {
				a.alert("budget_80", text, 0)
			}
		}
	}
	return id, nil
}

func (a *App) metered(ctx context.Context, integration, ref string, qty float64, fn func() (any, error)) (any, error) {
	id, err := a.reserve(ctx, integration, ref, qty)
	if err != nil {
		return nil, err // the call is NOT made
	}
	t0 := time.Now()
	res, ferr := fn()
	ms := time.Since(t0).Milliseconds()
	if ferr != nil {
		d := redactURLs(ferr.Error()) // a failed request's URL can hold a query or a key (SRC-34)
		if len(d) > 200 {
			d = d[:200]
		}
		a.db.Exec("INSERT INTO usage_event(usage_id,state,detail,created_at,ms) VALUES (?,?,?,?,?)", id, "failed", d, a.clock.ISO(), ms)
		return nil, ferr
	}
	a.run("INSERT INTO usage_event(usage_id,state,created_at,ms) VALUES (?,?,?,?)", id, "done", a.clock.ISO(), ms)
	return res, nil
}

// After a crash: reserved rows without a done/failed event are marked unknown (USE-6).
func (a *App) reconcile() int {
	rows := a.all("SELECT u.id FROM usage u WHERE NOT EXISTS (SELECT 1 FROM usage_event e WHERE e.usage_id=u.id AND e.state IN ('done','failed','unknown','paused'))")
	for _, r := range rows {
		a.run("INSERT INTO usage_event(usage_id,state,detail,created_at) VALUES (?,?,?,?)", num(r, "id"), "unknown", "reconciled after restart", a.clock.ISO())
	}
	return len(rows)
}

func llmQty(text string) float64 { return math.Max(1, math.Ceil(float64(len(text))/4000)) }
func lower(s string) string      { return strings.ToLower(s) }

func (a *App) callsToday(integration string) int {
	today, n := dayKey(a.clock.Now()), 0
	for _, r := range a.all("SELECT created_at FROM usage WHERE integration=? AND month=?", integration, a.month()) {
		if t, err := time.Parse(isoFmt, str(r, "created_at")); err == nil && dayKey(t) == today {
			n++
		}
	}
	return n
}
