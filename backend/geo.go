package main

import (
	"math"
	"regexp"
	"sort"
	"strings"
)

// ---- Places and distance (SRC-17, SRC-18): coordinates per town, distance from place name to place name. This is a WORKPLACE distance unless a source gives a
// home address; a search never claims more than the data shows, so people with an unknown or unlisted town are not counted inside a radius.

type place struct {
	Name     string
	Lat, Lon float64
}

var places = []place{
	{"Mönchengladbach", 51.1805, 6.4428}, {"Düsseldorf", 51.2277, 6.7735}, {"Neuss", 51.2042, 6.6879}, {"Köln", 50.9375, 6.9603}, {"Krefeld", 51.3388, 6.5853},
	{"Viersen", 51.2562, 6.3905}, {"Duisburg", 51.4344, 6.7623}, {"Essen", 51.4556, 7.0116}, {"Wuppertal", 51.2562, 7.1508}, {"Leverkusen", 51.0459, 6.9890},
	{"Solingen", 51.1652, 7.0671}, {"Ratingen", 51.2972, 6.8486}, {"Meerbusch", 51.2574, 6.6836}, {"Hilden", 51.1713, 6.9387}, {"Langenfeld", 51.1117, 6.9494},
	{"Dormagen", 51.0944, 6.8408}, {"Grevenbroich", 51.0883, 6.5886}, {"Erkelenz", 51.0777, 6.3147}, {"Willich", 51.2630, 6.5460}, {"Korschenbroich", 51.1930, 6.5130},
	{"Jüchen", 51.1006, 6.5009}, {"Bonn", 50.7374, 7.0982}, {"Aachen", 50.7753, 6.0839}, {"Dortmund", 51.5136, 7.4653}, {"Bochum", 51.4818, 7.2162},
	{"Münster", 51.9607, 7.6261}, {"Hamburg", 53.5511, 9.9937}, {"Berlin", 52.5200, 13.4050}, {"München", 48.1351, 11.5820}, {"Frankfurt", 50.1109, 8.6821}, {"Stuttgart", 48.7758, 9.1829},
}

func findPlace(name string) (place, bool) {
	f := fold(name)
	if f == "" {
		return place{}, false
	}
	for _, p := range places {
		if fold(p.Name) == f {
			return p, true
		}
	}
	return place{}, false
}

// leadingPlace finds the longest known town at the start of a text (for "um Mönchengladbach und ...").
func leadingPlace(text string) (place, bool) {
	f := fold(text)
	ps := append([]place{}, places...)
	sort.Slice(ps, func(i, j int) bool { return len(ps[i].Name) > len(ps[j].Name) })
	for _, p := range ps {
		if n := fold(p.Name); f == n || strings.HasPrefix(f, n+" ") {
			return p, true
		}
	}
	return place{}, false
}

func km(a, b place) float64 {
	const r = 6371.0
	rad := func(d float64) float64 { return d * math.Pi / 180 }
	dlat, dlon := rad(b.Lat-a.Lat), rad(b.Lon-a.Lon)
	h := math.Sin(dlat/2)*math.Sin(dlat/2) + math.Cos(rad(a.Lat))*math.Cos(rad(b.Lat))*math.Sin(dlon/2)*math.Sin(dlon/2)
	return 2 * r * math.Asin(math.Sqrt(h))
}

// ---- Specialties: "Innere Medizin" and "Internist" are one, "Allgemeinmedizin" and "Hausarzt" are one.
var specialtyCanon = map[string][]string{
	"innere":         {"innere medizin", "internist", "internal medicine"},
	"allgemein":      {"allgemeinmedizin", "allgemeinmediziner", "hausarzt", "hausaerztin", "general medicine", "general practice", "praktischer arzt"},
	"kardiologie":    {"kardiolog", "cardiolog"},
	"chirurgie":      {"chirurg", "surgery"},
	"paediatrie":     {"paediat", "kinderarzt", "kinderaerztin", "pediatric"},
	"orthopaedie":    {"orthopaed", "orthoped"},
	"gynaekologie":   {"gynaekolog", "frauenarzt", "frauenaerztin", "gynecolog"},
	"neurologie":     {"neurolog"},
	"psychiatrie":    {"psychiat"},
	"radiologie":     {"radiolog"},
	"anaesthesie":    {"anaesthes", "anesthes"},
	"dermatologie":   {"dermatolog", "hautarzt"},
	"urologie":       {"urolog"},
	"hno":            {"hno", "hals nasen ohren"},
	"augenheilkunde": {"augenheilkunde", "augenarzt", "ophthalmolog"},
}

func canonSpecialty(s string) string {
	f := fold(s)
	if f == "" {
		return ""
	}
	for k, vs := range specialtyCanon {
		for _, v := range vs {
			if strings.Contains(f, v) {
				return k
			}
		}
	}
	return f
}

func splitSpecialties(s string) []string {
	s = strings.NewReplacer(" oder ", ",", " or ", ",", ";", ",", "/", ",").Replace(s)
	var out []string
	for _, p := range strings.Split(s, ",") {
		if c := canonSpecialty(p); c != "" {
			out = append(out, c)
		}
	}
	return out
}

// ---- "in the box" parsing (SRC-17, SRC-19, SRC-20): free text becomes filters that are shown as chips and can be edited.
var (
	reRadius = regexp.MustCompile(`(?i)(?:im\s+umkreis\s+von|in\s+einem\s+umkreis\s+von|within)\s+(\d{1,3})\s*km\s+(?:um|von|of)\s+(.+)$`)
	reNoOwn  = regexp.MustCompile(`(?i)\b(ohne\s+eigene\s+praxis|keine\s+eigene\s+praxis|nicht\s+niedergelassen|no\s+own\s+practice|employed)\b`)
	reOwn    = regexp.MustCompile(`(?i)\b(mit\s+eigener\s+praxis|niedergelassen(?:e|er)?|with\s+own\s+practice)\b`)
	reMFA    = regexp.MustCompile(`(?i)\b(mfa|zfa|medizinische[rn]?\s+fachangestellte[rn]?)\b`)
	reDoc    = regexp.MustCompile(`(?i)\b(ärzte|aerzte|ärztin|aerztin|arzt|doctors?|fach(?:ärzte|arzt|ärztin)|specialists?)\b`)
)

func parseQuery(q string) Row {
	rest := q
	filters := Row{}
	chips := []string{}
	if m := reRadius.FindStringSubmatchIndex(rest); m != nil {
		km := rest[m[2]:m[3]]
		town := strings.TrimSpace(rest[m[4]:m[5]])
		if p, ok := leadingPlace(town); ok {
			filters["near"], filters["radius_km"] = p.Name, km
			chips = append(chips, "≤ "+km+" km "+p.Name)
			after := ""
			if f := fold(town); f != fold(p.Name) { // keep the words after the town for further parsing
				after = strings.TrimSpace(town[len(p.Name):])
			}
			rest = strings.TrimSpace(rest[:m[0]] + " " + after)
		} else {
			filters["near_unknown"] = town
			chips = append(chips, "place unknown: "+town)
			rest = strings.TrimSpace(rest[:m[0]])
		}
	}
	if reNoOwn.MatchString(rest) {
		filters["own_practice"] = "exclude"
		chips = append(chips, "no own practice")
		rest = reNoOwn.ReplaceAllString(rest, " ")
	} else if reOwn.MatchString(rest) {
		filters["own_practice"] = "only"
		chips = append(chips, "own practice")
		rest = reOwn.ReplaceAllString(rest, " ")
	}
	var specs []string
	for _, key := range sortedKeys(specialtyCanon) {
		for _, v := range specialtyCanon[key] {
			if i := strings.Index(fold(rest), v); i >= 0 && !contains(specs, key) {
				specs = append(specs, key)
			}
		}
	}
	if len(specs) > 0 {
		filters["specialty"] = strings.Join(specs, ",")
		for _, s := range specs {
			chips = append(chips, "specialty: "+s)
		}
		for _, key := range specs {
			for _, v := range specialtyCanon[key] {
				rest = regexp.MustCompile(`(?i)`+regexp.QuoteMeta(v)+`\w*`).ReplaceAllString(rest, " ")
			}
		}
		rest = regexp.MustCompile(`(?i)\b(oder|or)\b`).ReplaceAllString(rest, " ")
	}
	if reMFA.MatchString(rest) {
		filters["prof"] = "mfa"
		chips = append(chips, "MFA")
		rest = reMFA.ReplaceAllString(rest, " ")
	} else if reDoc.MatchString(rest) {
		filters["prof"] = "doctor"
		chips = append(chips, "doctor")
		rest = reDoc.ReplaceAllString(rest, " ")
	}
	return Row{"q": trimFiller(strings.Fields(rest)), "filters": filters, "chips": chips}
}

func sortedKeys(m map[string][]string) []string {
	ks := make([]string, 0, len(m))
	for k := range m {
		ks = append(ks, k)
	}
	sort.Strings(ks)
	return ks
}
func contains(l []string, s string) bool {
	for _, x := range l {
		if x == s {
			return true
		}
	}
	return false
}

// trimFiller drops connecting words left at either end once the filters are taken out ("... für" ).
func trimFiller(w []string) string {
	filler := map[string]bool{"für": true, "fuer": true, "for": true, "in": true, "im": true, "mit": true, "with": true, "und": true, "and": true, "von": true, "of": true, "um": true, "oder": true, "or": true, "der": true, "die": true, "das": true}
	for len(w) > 0 && filler[strings.ToLower(w[0])] {
		w = w[1:]
	}
	for len(w) > 0 && filler[strings.ToLower(w[len(w)-1])] {
		w = w[:len(w)-1]
	}
	return strings.Join(w, " ")
}
