package main

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

// What POST /api/settings accepts: each key with its type and range. Values outside it are refused (400), so a typo or a crafted
// request cannot switch a rule off (a negative limit) or delete data early (a negative retention period). Retention keys are the
// owner's (spec SET-18).
type settingSpec struct {
	kind     string // int, num, oneof, text
	min, max float64
	words    []string
	owner    bool
}

var settingRules = map[string]settingSpec{
	"follow_days": {kind: "int", min: 1, max: 30}, "daily_limit_email": {kind: "int", min: 0, max: 1000}, "daily_limit_whatsapp": {kind: "int", min: 0, max: 1000},
	"quiet_from": {kind: "int", min: 0, max: 23}, "quiet_to": {kind: "int", min: 0, max: 23}, "undo_minutes": {kind: "int", min: 0, max: 120},
	"suggest_after": {kind: "int", min: 1, max: 100}, "min_confidence": {kind: "num", min: 0, max: 1}, "use_llm": {kind: "int", min: 0, max: 1, owner: true},
	"llm_model":        {kind: "oneof", words: []string{"claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-6"}, owner: true}, // AI-2: no free text "min_score": {kind: "int", min: 0, max: 100}, "role_open_days": {kind: "int", min: 1, max: 365},
	"retention_months": {kind: "int", min: 1, max: 24, owner: true}, "decision_retention_months": {kind: "int", min: 1, max: 60, owner: true},
	"waterfall_min_quality": {kind: "int", min: 0, max: 100}, "info_duty_days": {kind: "int", min: 1, max: 30}, "inbound_sla_days": {kind: "int", min: 1, max: 30},
	"rki_sync_minutes": {kind: "int", min: 0, max: 1440}, "mailbox_applications": {kind: "int", min: 0, max: 1}, "notice_reminder_days": {kind: "int", min: 0, max: 365},
	"talent_recontact_months": {kind: "int", min: 1, max: 60}, "source_min_sample": {kind: "int", min: 1, max: 1000}, "source_min_accuracy": {kind: "num", min: 0, max: 1},
	"search_approval_cents": {kind: "num", min: 0, max: 1000000},
	"practice_name":         {kind: "line", max: 80, owner: true},                                                                   // SET-19: shown in every header and on the login page; empty = the default
	"pub_pubmed":            {kind: "int", min: 0, max: 1, owner: true}, "pub_openalex": {kind: "int", min: 0, max: 1, owner: true}, // SRC-35: publication sources on/off
	"search_provider": {kind: "oneof", words: []string{"brave", "staan", "google", "off"}, owner: true}, // SRC-34: which provider, the owner's choice
	"default_search":  {kind: "oneof", words: []string{"most_used", "recent", "none"}}, "saved_search_order": {kind: "oneof", words: []string{"uses", "recent"}},
	"waterfall_stop": {kind: "oneof", words: []string{"first_hit", "all"}}, "waterfall_order": {kind: "waterfall"},
	"mail_open":     {kind: "oneof", words: []string{"gmail", "mailto"}, owner: true}, // INB-20: how a click on an address opens the mail
	"gmail_account": {kind: "email", max: 254, owner: true},                           // INB-20: the Gmail account to use (authuser); empty = the browser's default
}

var reSettingEmail = regexp.MustCompile(`^[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$`)
var reSettingSuffix = regexp.MustCompile(`^[a-z][a-z0-9_]{0,30}$`)

func settingRule(k string) (settingSpec, bool) {
	if r, ok := settingRules[k]; ok {
		return r, true
	}
	for _, p := range []struct {
		prefix string
		max    float64
	}{{"budget_cents_", 10000000}, {"daily_calls_", 100000}} {
		if len(k) > len(p.prefix) && k[:len(p.prefix)] == p.prefix && reSettingSuffix.MatchString(k[len(p.prefix):]) {
			_, isSearch := searchProvByID(k[len(p.prefix):])
			isAI := k[len(p.prefix):] == "llm"
			return settingSpec{kind: "int", min: 0, max: p.max, owner: (isSearch || isAI) && p.prefix == "budget_cents_"}, true // a web search or AI budget is the owner's (SRC-34, AI-3)
		}
	}
	return settingSpec{}, false
}

// check returns "" when v is allowed, else what is wrong.
func (s settingSpec) check(v any) string {
	switch s.kind {
	case "int", "num":
		f, ok := v.(float64)
		if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
			return "must be a number"
		}
		if s.kind == "int" && f != math.Trunc(f) {
			return "must be a whole number"
		}
		if f < s.min || f > s.max {
			return "must be between " + fmtNum(s.min) + " and " + fmtNum(s.max)
		}
	case "line":
		t, ok := v.(string)
		if !ok {
			return "must be text"
		}
		if _, fine := cleanName(t); !fine {
			return "one line, at most " + fmtNum(s.max) + " characters"
		}
	case "text":
		t, ok := v.(string)
		if !ok || float64(len(t)) > s.max {
			return "must be text, at most " + fmtNum(s.max) + " characters"
		}
	case "oneof":
		t, _ := v.(string)
		for _, w := range s.words {
			if t == w {
				return ""
			}
		}
		return "invalid value"
	case "email": // strict: one address, no spaces, no quotes or angle brackets, a dot in the domain; empty clears it
		t, ok := v.(string)
		if !ok || float64(len(t)) > s.max || (t != "" && !reSettingEmail.MatchString(t)) || strings.Contains(t, "..") {
			return "must be one email address"
		}
	case "waterfall":
		t, _ := v.(string)
		if !validWaterfall(t) {
			return "invalid value"
		}
	}
	return ""
}

func fmtNum(f float64) string {
	if f == math.Trunc(f) {
		return strconv.Itoa(int(f))
	}
	return strconv.FormatFloat(f, 'f', -1, 64)
}

// retentionMonths and decisionRetentionMonths: a stored value outside the allowed range (written before the checks existed, or by
// hand) falls back to the default, so the clean-up never deletes earlier than intended.
func (a *App) retentionMonths() int {
	if n := a.settingInt("retention_months", 6); n >= 1 && n <= 24 {
		return n
	}
	return 6
}
func (a *App) decisionRetentionMonths() int {
	if n := a.settingInt("decision_retention_months", 24); n >= 1 && n <= 60 {
		return n
	}
	return 24
}

// retentionPreview counts what the clean-up would delete with a retention period of months (the same rules as retention and
// inboundRetention), so a person sees it before shortening the period.
func (a *App) retentionPreview(months int) Row {
	cut := iso(a.clock.Now().AddDate(0, -months, 0))
	return Row{"months": months,
		"applications": a.count("SELECT COUNT(*) n FROM inbound WHERE state='dismissed' AND decided_at<=?", cut),
		"candidates":   a.count("SELECT COUNT(*) n FROM candidate WHERE state IN ('rejected','declined') AND state_at IS NOT NULL AND state_at<=? AND id NOT IN (SELECT candidate_id FROM talent_pool)", cut)}
}
