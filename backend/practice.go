package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"log"
	"os"
	"strconv"
	"strings"
	"sync"
	"unicode"

	"golang.org/x/image/webp"
)

// ---- the practice's name and logos (spec SET-19). Shown in the header of every page and on the login page, so both are readable without
// signing in (GET /api/practice gives these two things and nothing else). The owner sets them in Settings. A server may give defaults
// in its own configuration, outside the repository: PRACTICE_NAME and PRACTICE_LOGO_FILE (a file mounted read-only). A saved value wins;
// removing it goes back to the default. Logos are rows of their own table (practice_logo): an upload adds a row and makes it the active
// one; exactly one is active while there are any. The server's default logo becomes the first row when the table is empty, once: a
// restart never adds it again (setting practice_logo_seeded). It passes the same checks as an upload; if it is missing or broken the app
// still starts and shows the name as text. The table is additive (DESIGN 3): older builds never read it and still open the file.
//
// Two slots (spec SET-21): light (column active, the one older builds show) and dark (column active_dark, additive). Each holds at most
// one logo, one logo may hold both. The light slot is filled while there are logos; the dark one may be empty, and then dark themes show
// the light logo. Slots change in one transaction.

const (
	logoMaxBytes = 2 << 20 // 2 MB, before decoding
	logoMinSide  = 16
	logoMaxSide  = 2048
)

type logoImg struct {
	Type string `json:"type"`
	Data string `json:"data"` // base64
	V    string `json:"v"`    // content hash: a new logo gets a new address, so it shows without a hard reload
	W    int    `json:"w"`
	H    int    `json:"h"`
}

// checkLogo looks at the content only (never the file name or the sent type): PNG, JPEG or WebP; size and pixel dimensions are checked
// before the image is decoded in full; a damaged image is refused. No SVG: it can carry script.
func checkLogo(b []byte) (*logoImg, error) {
	if len(b) == 0 {
		return nil, errors.New("empty file")
	}
	if len(b) > logoMaxBytes {
		return nil, errors.New("too large: at most 2 MB")
	}
	var typ string
	var cfg func([]byte) (image.Config, error)
	var dec func([]byte) error
	switch {
	case bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")):
		typ = "image/png"
		cfg = func(b []byte) (image.Config, error) { return png.DecodeConfig(bytes.NewReader(b)) }
		dec = func(b []byte) error { _, err := png.Decode(bytes.NewReader(b)); return err }
	case bytes.HasPrefix(b, []byte("\xff\xd8\xff")):
		typ = "image/jpeg"
		cfg = func(b []byte) (image.Config, error) { return jpeg.DecodeConfig(bytes.NewReader(b)) }
		dec = func(b []byte) error { _, err := jpeg.Decode(bytes.NewReader(b)); return err }
	case len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		typ = "image/webp"
		cfg = func(b []byte) (image.Config, error) { return webp.DecodeConfig(bytes.NewReader(b)) }
		dec = func(b []byte) error { _, err := webp.Decode(bytes.NewReader(b)); return err }
	default:
		return nil, errors.New("not a PNG, JPEG or WebP image")
	}
	c, err := cfg(b)
	if err != nil {
		return nil, errors.New("the image is damaged")
	}
	if c.Width < logoMinSide || c.Height < logoMinSide || c.Width > logoMaxSide || c.Height > logoMaxSide {
		return nil, errors.New("width and height must be 16 to 2048 pixels")
	}
	if dec(b) != nil {
		return nil, errors.New("the image is damaged")
	}
	h := sha256.Sum256(b)
	return &logoImg{Type: typ, Data: base64.StdEncoding.EncodeToString(b), V: hex.EncodeToString(h[:6]), W: c.Width, H: c.Height}, nil
}

// cleanName: one line, no control characters, at most 80 characters (shown escaped everywhere)
func cleanName(s string) (string, bool) {
	s = strings.TrimSpace(s)
	for _, r := range s {
		if unicode.IsControl(r) {
			return "", false
		}
	}
	return s, len([]rune(s)) <= 80
}

var defaultLogo struct {
	once sync.Once
	img  *logoImg
}

// the server's default logo, read and checked once; a problem is logged, never fatal
func practiceDefaultLogo() *logoImg {
	defaultLogo.once.Do(func() {
		f := strings.TrimSpace(os.Getenv("PRACTICE_LOGO_FILE"))
		if f == "" {
			return
		}
		b, err := os.ReadFile(f)
		if err == nil && len(b) > logoMaxBytes {
			err = errors.New("too large")
		}
		var img *logoImg
		if err == nil {
			img, err = checkLogo(b)
		}
		if err != nil {
			log.Printf("practice default logo not used: %v", err)
			return
		}
		defaultLogo.img = img
	})
	return defaultLogo.img
}

func practiceDefaultName() string {
	n, ok := cleanName(os.Getenv("PRACTICE_NAME"))
	if !ok {
		return ""
	}
	return n
}

func (a *App) savedName() string {
	v, _ := a.setting("practice_name")
	s, _ := v.(string)
	return strings.TrimSpace(s)
}

// practice: the name and logo in use (saved, else the default)
func (a *App) practice() (string, *logoImg) {
	n := a.savedName()
	if n == "" {
		n = practiceDefaultName()
	}
	return n, a.activeLogo(false)
}

// activeLogo: the light slot's row (with its bytes if data); the default is seeded first when it is due
func (a *App) activeLogo(data bool) *logoImg { return a.slotLogo("active", data) }

// slotLogo: the row in a slot ("active" = light, "active_dark" = dark), or nil when the slot is empty
func (a *App) slotLogo(col string, data bool) *logoImg {
	if col != "active" && col != "active_dark" {
		return nil
	}
	a.seedDefaultLogo()
	var l logoImg
	var b []byte
	if err := a.db.QueryRow("SELECT type, v, w, h, data FROM practice_logo WHERE "+col+"=1").Scan(&l.Type, &l.V, &l.W, &l.H, &b); err != nil {
		return nil
	}
	if data {
		l.Data = base64.StdEncoding.EncodeToString(b)
	}
	return &l
}

var seedMu sync.Mutex

// seedDefaultLogo puts the server's default logo in as the first, active row, once, and only into an empty table
func (a *App) seedDefaultLogo() {
	seedMu.Lock()
	defer seedMu.Unlock()
	if v, _ := a.setting("practice_logo_seeded"); v == true {
		return
	}
	d := practiceDefaultLogo()
	if d == nil {
		return // no default (yet): nothing to remember
	}
	if !a.exists("SELECT 1 x FROM practice_logo") {
		b, _ := base64.StdEncoding.DecodeString(d.Data)
		a.run("INSERT INTO practice_logo(type,data,v,w,h,bytes,origin,created_at,created_by,active) VALUES (?,?,?,?,?,?,'default',?,'system:config',1)", d.Type, b, d.V, d.W, d.H, len(b), a.clock.ISO())
		a.audit("system:config", "practice_logo_seeded", Row{"type": d.Type, "bytes": len(b)})
	}
	a.setSetting("practice_logo_seeded", true)
}

// setActive makes one logo the active one (id 0: the newest), in one transaction
func (a *App) setActiveLogo(id int64) error {
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if id == 0 {
		if err := tx.QueryRow("SELECT id FROM practice_logo ORDER BY id DESC LIMIT 1").Scan(&id); err != nil {
			return tx.Commit() // no logo left: none is active
		}
	}
	if _, err := tx.Exec("UPDATE practice_logo SET active=0 WHERE active=1"); err != nil {
		return err
	}
	res, err := tx.Exec("UPDATE practice_logo SET active=1 WHERE id=?", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return errors.New("no such logo")
	}
	return tx.Commit()
}

// setSlots puts logos into the light and dark slots in one transaction. light 0: keep the light slot as it is (or the newest when it is
// empty); dark 0: the dark slot is emptied, -1: kept. A dark logo never stays without a light one.
func (a *App) setSlots(light, dark int64) error {
	tx, err := a.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	exists := func(id int64) bool {
		var x int
		return tx.QueryRow("SELECT 1 FROM practice_logo WHERE id=?", id).Scan(&x) == nil
	}
	if light > 0 && !exists(light) || dark > 0 && !exists(dark) {
		return errors.New("no such logo")
	}
	if light == 0 {
		if tx.QueryRow("SELECT id FROM practice_logo WHERE active=1").Scan(&light) != nil && tx.QueryRow("SELECT id FROM practice_logo ORDER BY id DESC LIMIT 1").Scan(&light) != nil {
			return tx.Commit() // no logo at all
		}
	}
	if _, err := tx.Exec("UPDATE practice_logo SET active=0 WHERE active=1 AND id<>?", light); err != nil {
		return err
	}
	if _, err := tx.Exec("UPDATE practice_logo SET active=1 WHERE id=?", light); err != nil {
		return err
	}
	if dark >= 0 {
		if _, err := tx.Exec("UPDATE practice_logo SET active_dark=0 WHERE active_dark=1 AND id<>?", dark); err != nil {
			return err
		}
		if dark > 0 {
			if _, err := tx.Exec("UPDATE practice_logo SET active_dark=1 WHERE id=?", dark); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

// the slots an upload goes into: light, dark or both (the default, as before: a new logo is the one shown)
func uploadSlots(s string) (light, dark bool, ok bool) {
	switch s {
	case "", "both":
		return true, true, true
	case "light":
		return true, false, true
	case "dark":
		return false, true, true
	}
	return false, false, false
}

func (a *App) practiceRoutes(add func(string, string, opts, func(*Req) any)) {
	logoURL := func(l *logoImg) string {
		if l == nil {
			return ""
		}
		return "/api/practice/logo?v=" + l.V
	}
	darkURL := func(l *logoImg) string {
		if l == nil {
			return ""
		}
		return "/api/practice/logo?slot=dark&v=" + l.V
	}
	add("GET", "/api/practice", PUBLIC, func(r *Req) any { // only the name and the addresses of the two active logos: the sign-in page needs them
		n, l := a.practice()
		return Row{"name": n, "logo": logoURL(l), "logo_dark": darkURL(a.slotLogo("active_dark", false))}
	})
	add("GET", "/api/practice/logo", PUBLIC, func(r *Req) any { // the two active logos only; the others need a sign-in
		col := "active"
		switch r.Q.Get("slot") {
		case "", "light":
		case "dark":
			col = "active_dark"
		default:
			bad(404, "no logo")
		}
		l := a.slotLogo(col, true)
		if l == nil {
			bad(404, "no logo")
		}
		b, _ := base64.StdEncoding.DecodeString(l.Data)
		return &Raw{Type: l.Type, Body: string(b), Inline: true}
	})
	add("GET", "/api/practice/settings", ANY, func(r *Req) any { // what the Settings tab needs
		n, l := a.practice()
		return Row{"name": n, "logo": logoURL(l), "logo_dark": darkURL(a.slotLogo("active_dark", false)), "name_saved": a.savedName() != "", "name_default": practiceDefaultName(), "logo_default": practiceDefaultLogo() != nil,
			"logos": a.all("SELECT id, type, v, w, h, bytes, origin, created_at, created_by, active, active_dark FROM practice_logo ORDER BY id DESC")}
	})
	add("GET", "/api/practice/logos/:id", ANY, func(r *Req) any {
		var typ string
		var b []byte
		if a.db.QueryRow("SELECT type, data FROM practice_logo WHERE id=?", r.P["id"]).Scan(&typ, &b) != nil {
			bad(404, "no such logo")
		}
		return &Raw{Type: typ, Body: string(b), Inline: true, Private: true}
	})
	add("POST", "/api/practice/logos", OWNER, func(r *Req) any { // a new row in the slots asked for (light, dark or both, the default); earlier logos stay
		useL, useD, okS := uploadSlots(bs(r.Body, "slots"))
		if !okS {
			bad(400, "slots: light, dark or both")
		}
		s := bs(r.Body, "data")
		if i := strings.Index(s, ","); strings.HasPrefix(s, "data:") && i > 0 {
			s = s[i+1:] // a data URL: the declared type is ignored, the content decides
		}
		b, err := base64.StdEncoding.DecodeString(s)
		if err != nil {
			bad(400, "logo: not base64")
		}
		img, cerr := checkLogo(b)
		if cerr != nil {
			bad(400, "logo: "+cerr.Error())
		}
		a.seedDefaultLogo() // the default (when due) comes first, so it stays an earlier row
		hadLight := a.activeLogo(false) != nil
		id := a.run("INSERT INTO practice_logo(type,data,v,w,h,bytes,origin,created_at,created_by,active) VALUES (?,?,?,?,?,?,'upload',?,?,0)", img.Type, b, img.V, img.W, img.H, len(b), a.clock.ISO(), actor(r))
		if !hadLight {
			useL = true // the first logo always fills the light slot
		}
		light, dark := int64(0), int64(-1)
		if useL {
			light = id
		}
		if useD {
			dark = id
		}
		if err := a.setSlots(light, dark); err != nil {
			panic(err)
		}
		a.audit(actor(r), "practice_logo_added", Row{"id": id, "type": img.Type, "bytes": len(b), "w": img.W, "h": img.H, "light": useL, "dark": useD})
		return Row{"id": id, "logo": "/api/practice/logo?v=" + img.V}
	})
	add("POST", "/api/practice/logos/:id/activate", OWNER, func(r *Req) any { // into the light slot (the older call), or the slot named
		id := int64(numP(r, "id"))
		var err error
		switch bs(r.Body, "slot") {
		case "", "light":
			err = a.setSlots(id, -1)
		case "dark":
			err = a.setSlots(0, id)
		case "both":
			err = a.setSlots(id, id)
		default:
			bad(400, "slot: light, dark or both")
		}
		if err != nil {
			bad(404, "no such logo")
		}
		a.audit(actor(r), "practice_logo_activated", Row{"id": id, "slot": bs(r.Body, "slot")})
		return Row{"ok": true}
	})
	add("DELETE", "/api/practice/logo-slots/dark", OWNER, func(r *Req) any { // empty the dark slot: dark themes show the light logo
		if err := a.setSlots(0, 0); err != nil {
			panic(err)
		}
		a.audit(actor(r), "practice_logo_dark_cleared", Row{})
		return Row{"ok": true}
	})
	add("DELETE", "/api/practice/logos/:id", OWNER, func(r *Req) any { // the active one removed: the newest left becomes active
		id := int64(numP(r, "id"))
		var act, actD int
		if a.db.QueryRow("SELECT active, active_dark FROM practice_logo WHERE id=?", id).Scan(&act, &actD) != nil {
			bad(404, "no such logo")
		}
		a.seedDefaultLogo()
		a.run("DELETE FROM practice_logo WHERE id=?", id)
		if act == 1 {
			a.setSlots(0, -1) // the newest left takes the light slot; a removed dark logo leaves the dark slot empty
		}
		a.audit(actor(r), "practice_logo_removed", Row{"id": id, "was_active": act == 1, "was_dark": actD == 1})
		return Row{"ok": true}
	})
}

func numP(r *Req, k string) int {
	n, err := strconv.Atoi(r.P[k])
	if err != nil || n <= 0 {
		bad(404, "not found")
	}
	return n
}
