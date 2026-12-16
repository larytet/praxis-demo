package main

import (
	"fmt"
	"time"
	_ "time/tzdata" // the container has no tz database
)

// Business days for Germany, state NRW (spec 4.3, SET-10). Weekends and public holidays are skipped. Times in Europe/Berlin.
var berlin = func() *time.Location {
	l, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		panic(err)
	}
	return l
}()

func dayKey(t time.Time) string  { return t.In(berlin).Format("2006-01-02") }
func hourBerlin(t time.Time) int { return t.In(berlin).Hour() }

func easter(y int) time.Time { // anonymous Gregorian algorithm
	a, b, c := y%19, y/100, y%100
	d, e := b/4, b%4
	f := (b + 8) / 25
	g := (b - f + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i, k := c/4, c%4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	mo := (h + l - 7*m + 114) / 31
	da := (h+l-7*m+114)%31 + 1
	return time.Date(y, time.Month(mo), da, 0, 0, 0, 0, time.UTC)
}

var holidayCache = map[int]map[string]bool{}

func holidays(y int) map[string]bool { // NRW
	if h, ok := holidayCache[y]; ok {
		return h
	}
	e := easter(y)
	add := func(n int) string { return e.AddDate(0, 0, n).Format("2006-01-02") }
	fix := func(m, d int) string { return fmt.Sprintf("%04d-%02d-%02d", y, m, d) }
	h := map[string]bool{}
	for _, s := range []string{fix(1, 1), add(-2), add(1), fix(5, 1), add(39), add(50), add(60), fix(10, 3), fix(11, 1), fix(12, 25), fix(12, 26)} {
		h[s] = true
	}
	holidayCache[y] = h
	return h
}

func isBusinessDay(t time.Time) bool {
	b := t.In(berlin)
	if b.Weekday() == time.Saturday || b.Weekday() == time.Sunday {
		return false
	}
	return !holidays(b.Year())[b.Format("2006-01-02")]
}

func addBusinessDays(t time.Time, n int) time.Time {
	x := t
	for left := n; left > 0; {
		x = x.Add(24 * time.Hour)
		if isBusinessDay(x) {
			left--
		}
	}
	return x
}
