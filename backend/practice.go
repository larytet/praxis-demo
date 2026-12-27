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
	"strings"
	"sync"
	"unicode"

	"golang.org/x/image/webp"
)

// ---- the practice's name and logo (spec SET-19). Shown in the header of every page and on the login page, so both are readable without
// signing in (GET /api/practice gives these two things and nothing else). The owner sets them in Settings. A server may give defaults
// in its own configuration, outside the repository: PRACTICE_NAME and PRACTICE_LOGO_FILE (a file mounted read-only). A saved value wins;
// removing it goes back to the default. The default logo passes the same checks as an upload; if it is missing or broken the app still
// starts and shows the name as text. Stored in the settings table, so the backup covers it and older builds still open the file.

const (
	logoMaxBytes = 512 << 10 // before decoding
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
		return nil, errors.New("too large: at most 512 KB")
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

func (a *App) savedLogo() *logoImg {
	v, ok := a.setting("practice_logo")
	if !ok {
		return nil
	}
	m, _ := v.(map[string]any)
	if m == nil || bs(m, "data") == "" {
		return nil
	}
	return &logoImg{Type: bs(m, "type"), Data: bs(m, "data"), V: bs(m, "v")}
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
	l := a.savedLogo()
	if l == nil {
		l = practiceDefaultLogo()
	}
	return n, l
}

func (a *App) practiceRoutes(add func(string, string, opts, func(*Req) any)) {
	add("GET", "/api/practice", PUBLIC, func(r *Req) any { // only the name and the logo's address: the login page needs both
		n, l := a.practice()
		url := ""
		if l != nil {
			url = "/api/practice/logo?v=" + l.V
		}
		return Row{"name": n, "logo": url}
	})
	add("GET", "/api/practice/logo", PUBLIC, func(r *Req) any {
		_, l := a.practice()
		if l == nil {
			bad(404, "no logo")
		}
		b, _ := base64.StdEncoding.DecodeString(l.Data)
		return &Raw{Type: l.Type, Body: string(b), Inline: true}
	})
	add("GET", "/api/practice/settings", ANY, func(r *Req) any { // what the Settings tab needs: saved or default
		n, l := a.practice()
		url := ""
		if l != nil {
			url = "/api/practice/logo?v=" + l.V
		}
		return Row{"name": n, "logo": url, "name_saved": a.savedName() != "", "logo_saved": a.savedLogo() != nil,
			"name_default": practiceDefaultName(), "logo_default": practiceDefaultLogo() != nil}
	})
	add("POST", "/api/practice/logo", OWNER, func(r *Req) any {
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
		a.setSetting("practice_logo", img)
		a.audit(actor(r), "practice_logo_set", Row{"type": img.Type, "bytes": len(b), "w": img.W, "h": img.H, "v": img.V})
		return Row{"logo": "/api/practice/logo?v=" + img.V}
	})
	add("DELETE", "/api/practice/logo", OWNER, func(r *Req) any {
		a.run("DELETE FROM setting WHERE key='practice_logo'")
		a.audit(actor(r), "practice_logo_removed", Row{})
		return Row{"ok": true}
	})
}
