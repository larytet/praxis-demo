package main

import (
	"regexp"
	"strings"
	"time"
)

// Reply intent classifier (RSP-1..3). Deterministic German rules behind an LlmClient-shaped function.
// In production this is replaced by the configured model (SET-5). Never uses protected traits (NFR-9).
type Classification struct {
	Intent     string
	Confidence float64
	RemindAt   string
}

var months = map[string]time.Month{"januar": 1, "februar": 2, "märz": 3, "maerz": 3, "april": 4, "mai": 5, "juni": 6, "juli": 7, "august": 8, "september": 9, "oktober": 10, "november": 11, "dezember": 12}

func nextMonthStart(name string, now time.Time) time.Time {
	m := months[name]
	y := now.UTC().Year()
	if m <= now.UTC().Month() {
		y++
	}
	return time.Date(y, m, 1, 8, 0, 0, 0, time.UTC)
}

var (
	reOOO         = regexp.MustCompile(`abwesenheit|automatische antwort|out of office|außer haus|bin nicht erreichbar|urlaub bis`)
	reInvalid     = regexp.MustCompile(`existiert nicht|ist ungültig|zustellung fehlgeschlagen|undeliverable`)
	reNoSuch      = regexp.MustCompile(`gibt es (?:\w+ ){0,3}(?:nicht|keine)|keine solche person|kenne (?:ich )?(?:keine|niemanden)|falsche(?:r)? (?:adresse|nummer)`)
	reLeft        = regexp.MustCompile(`arbeitet (?:nicht mehr|hier nicht mehr)|nicht mehr (?:bei uns|in der praxis)|hat (?:die praxis|uns) verlassen`)
	reLater       = regexp.MustCompile(`(?:im |ab |in )(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)|später melden|melde mich später|nächsten monat|rufen sie (?:mich )?später`)
	reNotLook     = regexp.MustCompile(`nicht (?:auf der suche|auf jobsuche)|suche (?:gerade )?nichts|bin zufrieden|möchte nicht wechseln|nicht wechseln`)
	reNotRel      = regexp.MustCompile(`nicht relevant|passt (?:leider )?nicht|kein interesse an (?:dieser|der) stelle|für mich nicht interessant`)
	reNotInterest = regexp.MustCompile(`(?:nicht|kein|keinerlei)\s+(?:mehr\s+)?(?:interessiert|interesse)|not interested|no interest|no longer interested`)
	reInterest    = regexp.MustCompile(`interessiert|gerne|gern |klingt gut|erzählen sie mehr|mehr informationen|rufen sie mich an|telefonieren|\bja\b`)
)

func classify(text string, now time.Time) Classification {
	t := strings.ToLower(ruleText(text)) // INB-27: own words, one space

	switch {
	case reOOO.MatchString(t):
		return Classification{"out_of_office", 0.95, ""}
	case reInvalid.MatchString(t):
		return Classification{"email_invalid", 0.95, ""}
	case reNoSuch.MatchString(t):
		return Classification{"no_such_person", 0.9, ""}
	case reLeft.MatchString(t):
		return Classification{"left_practice", 0.9, ""}
	}
	if m := reLater.FindStringSubmatch(t); m != nil {
		r := now.Add(30 * 24 * time.Hour)
		if m[1] != "" {
			r = nextMonthStart(m[1], now)
		}
		return Classification{"call_later", 0.9, iso(r)}
	}
	switch {
	case reNotLook.MatchString(t):
		return Classification{"not_looking", 0.9, ""}
	case reNotRel.MatchString(t):
		return Classification{"not_relevant", 0.9, ""}
	case reNotInterest.MatchString(t): // review: "nicht interessiert" is no interest, not "interessiert"
		return Classification{"not_relevant", 0.85, ""}
	case reInterest.MatchString(t):
		return Classification{"interested", 0.85, ""}
	}
	return Classification{"unknown", 0.35, ""}
}
