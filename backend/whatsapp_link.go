package main

import (
	"regexp"
	"strings"
)

// WhatsApp link next to an applicant's mobile number (spec INB-11). The browser opens https://wa.me/<number>?text=...; the app sends
// nothing. waNumber is the one check of what counts as a mobile number in international digits:
//   - German: 0171…, +49 171…, 0049 171…, +49 (0)171…: a mobile number (015x, 016x, 017x) with 10 or 11 digits after the 0.
//     German landlines get no button.
//   - Other countries only with + or 00 and their country code, 8 to 15 digits in all (E.164), as landlines and mobiles cannot be
//     told apart there.
//   - Spaces, brackets, dashes, slashes and dots are allowed between digits; anything else (letters, a second +, an extension) is unclear.
var reWaAllowed = regexp.MustCompile(`^\+?[0-9 ()/.\-]+$`)

func waNumber(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" || !reWaAllowed.MatchString(s) {
		return ""
	}
	plus := strings.HasPrefix(s, "+")
	d := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, s)
	var intl string
	switch {
	case plus:
		intl = d
	case strings.HasPrefix(d, "00"):
		intl = d[2:]
	case strings.HasPrefix(d, "0"):
		intl = "49" + d[1:]
	default:
		return "" // no country and no trunk prefix: unclear
	}
	if intl == "" || intl[0] == '0' {
		return ""
	}
	if strings.HasPrefix(intl, "49") {
		nat := strings.TrimPrefix(intl[2:], "0") // "+49 (0)171 …"
		if len(nat) < 10 || len(nat) > 11 || !(strings.HasPrefix(nat, "15") || strings.HasPrefix(nat, "16") || strings.HasPrefix(nat, "17")) {
			return ""
		}
		return "49" + nat
	}
	if len(intl) < 8 || len(intl) > 15 {
		return ""
	}
	return intl
}
