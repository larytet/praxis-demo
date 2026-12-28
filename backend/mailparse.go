package main

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"html"
	"io"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net/mail"
	"regexp"
	"strings"
	"unicode/utf8"
)

// ---- Reading a mail (INB-27). Text parts are decoded with their charset (UTF-8, ISO-8859-1/-15, windows-1252; anything else is read
// as UTF-8 and, where that fails, as windows-1252). Attachments are NOT read: only their name, type, size and where they are in the
// mail (the IMAP part number), so a person can open them later straight from the mailbox (INB-30). HTML-only mail is reduced to text.

// mailFile: an attachment as it is listed; its content is never stored.
type mailFile struct {
	Name string `json:"name"`
	Type string `json:"type"`
	Size int64  `json:"size"`
	Part string `json:"part"` // IMAP BODY section, e.g. "2" or "1.2"
	Enc  string `json:"enc"`  // Content-Transfer-Encoding, to decode the part when it is opened
}

var (
	reTags      = regexp.MustCompile(`<[^>]*>`)
	reHTMLDrop  = regexp.MustCompile(`(?is)<(style|script|head|title)\b.*?</(style|script|head|title)\s*>`)
	reHTMLBreak = regexp.MustCompile(`(?i)<br\s*/?>|</p\s*>|</div\s*>|</tr\s*>|</li\s*>|</h[1-6]\s*>|<blockquote[^>]*>|</blockquote\s*>`)
	reHTMLQuote = regexp.MustCompile(`(?is)<blockquote[^>]*>(.*?)</blockquote\s*>`)
	reBlankRuns = regexp.MustCompile(`\n[ \t]*\n(?:[ \t]*\n)+`)
)

// windows-1252 bytes 0x80..0x9F; 0 means undefined (read as the C1 control of ISO-8859-1)
var cp1252 = [32]rune{0x20AC, 0, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017D, 0,
	0, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0, 0x017E, 0x0178}

// ISO-8859-15 differs from -1 in eight places
var latin9 = map[byte]rune{0xA4: 0x20AC, 0xA6: 0x0160, 0xA8: 0x0161, 0xB4: 0x017D, 0xB8: 0x017E, 0xBC: 0x0152, 0xBD: 0x0153, 0xBE: 0x0178}

func charsetKind(cs string) string {
	cs = strings.ToLower(strings.Trim(strings.TrimSpace(cs), `"`))
	switch cs {
	case "iso-8859-1", "iso8859-1", "latin1", "latin-1", "l1", "iso_8859-1", "us-ascii", "ascii":
		if strings.Contains(cs, "ascii") {
			return "utf-8" // ASCII is valid UTF-8; 8-bit bytes in "ASCII" mail are usually windows-1252, handled by the fallback
		}
		return "latin1"
	case "iso-8859-15", "iso8859-15", "latin9", "latin-9", "iso_8859-15":
		return "latin9"
	case "windows-1252", "cp1252", "x-cp1252", "windows1252":
		return "cp1252"
	}
	return "utf-8"
}

// decodeCharset turns bytes in the named charset into a UTF-8 string. Unknown charsets and invalid UTF-8 fall back to windows-1252,
// which every byte sequence can be read as: a wrong guess shows a wrong letter, never loses the mail.
func decodeCharset(b []byte, cs string) string {
	k := charsetKind(cs)
	if k == "utf-8" {
		if utf8.Valid(b) {
			return string(b)
		}
		k = "cp1252"
	}
	var sb strings.Builder
	sb.Grow(len(b) + len(b)/8)
	for _, c := range b {
		switch {
		case c < 0x80:
			sb.WriteByte(c)
		case k == "cp1252" && c < 0xA0 && cp1252[c-0x80] != 0:
			sb.WriteRune(cp1252[c-0x80])
		case k == "latin9" && latin9[c] != 0:
			sb.WriteRune(latin9[c])
		default:
			sb.WriteRune(rune(c))
		}
	}
	return sb.String()
}

var wordDecoder = &mime.WordDecoder{CharsetReader: func(cs string, in io.Reader) (io.Reader, error) {
	b, err := io.ReadAll(io.LimitReader(in, 1<<16))
	if err != nil {
		return nil, err
	}
	return strings.NewReader(decodeCharset(b, cs)), nil
}}

// decodeHeader: RFC 2047 words in any of the charsets above, and raw 8-bit header bytes (often windows-1252) read as text.
func decodeHeader(s string) string {
	if !utf8.ValidString(s) {
		s = decodeCharset([]byte(s), "windows-1252")
	}
	if d, err := wordDecoder.DecodeHeader(s); err == nil {
		return d
	}
	return s
}

var reAddrIn = regexp.MustCompile(`<?([A-Za-z0-9._%+\-=']+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})>?`)

// parseFrom reads a From (or Reply-To) header. A header net/mail refuses (8-bit name, odd quoting) still gives the address and,
// where it can, the name: the mail is never lost because of its sender line.
func parseFrom(raw string) (addr, name string) {
	p := mail.AddressParser{WordDecoder: wordDecoder}
	if a, err := p.Parse(raw); err == nil {
		return strings.ToLower(a.Address), strings.TrimSpace(a.Name)
	}
	dec := decodeHeader(raw)
	if a, err := p.Parse(dec); err == nil {
		return strings.ToLower(a.Address), strings.TrimSpace(a.Name)
	}
	m := reAddrIn.FindStringSubmatchIndex(dec)
	if m == nil {
		return "", ""
	}
	addr = strings.ToLower(dec[m[2]:m[3]])
	name = strings.TrimSpace(strings.Trim(strings.TrimSpace(dec[:m[0]]), `"'`))
	return addr, name
}

// htmlToText: drops style/script, keeps line breaks, decodes entities. Quoted blocks (<blockquote>) are marked with "> " so the
// quote splitter treats them as the old message.
func htmlToText(s string) string {
	s = reHTMLDrop.ReplaceAllString(s, "")
	s = reHTMLQuote.ReplaceAllStringFunc(s, func(q string) string {
		inner := reHTMLQuote.FindStringSubmatch(q)[1]
		t := htmlToText(inner)
		lines := strings.Split(t, "\n")
		for i, l := range lines {
			lines[i] = "> " + l
		}
		return "\n" + strings.Join(lines, "\n") + "\n"
	})
	s = reHTMLBreak.ReplaceAllString(s, "\n")
	s = reTags.ReplaceAllString(s, "")
	s = html.UnescapeString(s)
	s = strings.ReplaceAll(s, "\u00a0", " ")
	lines := strings.Split(s, "\n")
	for i, l := range lines {
		lines[i] = strings.TrimRight(l, " \t\r")
	}
	return strings.TrimSpace(reBlankRuns.ReplaceAllString(strings.Join(lines, "\n"), "\n\n"))
}

func decodeCTE(data []byte, cte string) []byte {
	switch strings.ToLower(strings.TrimSpace(cte)) {
	case "base64":
		if b, err := base64.StdEncoding.DecodeString(strings.Join(strings.Fields(string(data)), "")); err == nil {
			return b
		}
		// a broken tail: decode what is whole
		clean := strings.Join(strings.Fields(string(data)), "")
		clean = clean[:len(clean)/4*4]
		if b, err := base64.StdEncoding.DecodeString(clean); err == nil {
			return b
		}
	case "quoted-printable":
		if b, err := io.ReadAll(quotedprintable.NewReader(bytes.NewReader(data))); err == nil {
			return b
		}
	}
	return data
}

// decodedSize: the size of a part after its transfer encoding, without keeping it.
func decodedSize(n int64, cte string) int64 {
	if strings.EqualFold(strings.TrimSpace(cte), "base64") {
		return n * 3 / 4 * 76 / 78 // line breaks every 76 characters
	}
	return n
}

type countWriter struct{ n int64 }

func (c *countWriter) Write(p []byte) (int, error) { c.n += int64(len(p)); return len(p), nil }

// parseMailBody returns the readable text of a message and its attachments (name, type, size, part). Depth is limited.
func parseMailBody(h mail.Header, body []byte) (text string, files []mailFile) {
	var plain, htmlText []string
	var walk func(hdr func(string) string, r io.Reader, part string, depth int)
	walk = func(hdr func(string) string, r io.Reader, part string, depth int) {
		ct := hdr("Content-Type")
		mt, params, err := mime.ParseMediaType(ct)
		if err != nil {
			mt, params = "text/plain", map[string]string{}
			if ct != "" { // a broken type line: guess from its start, keep the charset when it can be found
				if l := strings.ToLower(ct); strings.HasPrefix(l, "text/html") {
					mt = "text/html"
				}
				if i := strings.Index(strings.ToLower(ct), "charset="); i >= 0 {
					params["charset"] = strings.Trim(strings.Fields(ct[i+8:] + " ")[0], `";`)
				}
			}
		}
		if strings.HasPrefix(mt, "multipart/") && params["boundary"] != "" && depth < 6 {
			mr := multipart.NewReader(r, params["boundary"])
			for i := 1; ; i++ {
				p, err := mr.NextRawPart()
				if err != nil {
					return
				}
				sub := fmt.Sprint(i)
				if part != "" {
					sub = part + "." + sub
				}
				walk(p.Header.Get, p, sub, depth+1)
			}
		}
		if part == "" {
			part = "1" // a message that is not multipart has its body as part 1
		}
		cte := hdr("Content-Transfer-Encoding")
		d, dp, _ := mime.ParseMediaType(hdr("Content-Disposition"))
		name := dp["filename"]
		if name == "" {
			name = params["name"]
		}
		name = decodeHeader(name)
		isText := mt == "text/plain" || mt == "text/html"
		if d == "attachment" || (name != "" && !isText) || (!isText && !strings.HasPrefix(mt, "multipart/")) {
			if mt == "message/rfc822" && name == "" {
				name = "message.eml"
			}
			if name == "" && !strings.HasPrefix(mt, "image/") && mt != "application/pdf" { // nameless signatures, calendar parts: not listed
				return
			}
			cw := &countWriter{}
			io.Copy(cw, io.LimitReader(r, 64<<20))
			if name == "" {
				name = "datei"
			}
			files = append(files, mailFile{Name: name, Type: mt, Size: decodedSize(cw.n, cte), Part: part, Enc: strings.ToLower(strings.TrimSpace(cte))})
			return
		}
		data, _ := io.ReadAll(io.LimitReader(r, 5<<20))
		t := decodeCharset(decodeCTE(data, cte), params["charset"])
		t = strings.ReplaceAll(t, "\r\n", "\n")
		if mt == "text/html" {
			htmlText = append(htmlText, htmlToText(t))
		} else if s := strings.TrimSpace(t); s != "" {
			plain = append(plain, s)
		}
	}
	walk(h.Get, bytes.NewReader(body), "", 0)
	text = strings.Join(plain, "\n")
	if strings.TrimSpace(text) == "" {
		text = strings.Join(htmlText, "\n") // the plain part wins when there is one
	}
	return strings.TrimSpace(text), files
}

// ---- The quoted old message (INB-27): "On … wrote:", "Am … schrieb …:", an Outlook header block, "-----Original Message-----"
// and lines starting with ">". splitQuoted returns the person's own words and the rest; the stored text stays as it came.
var (
	reQuoteOn      = regexp.MustCompile(`(?i)^(on|am|le|el|il|op)\s.{4,300}?(wrote|schrieb|a écrit|escribió|ha scritto|schreef)[^:\n]{0,120}:\s*$`)
	reQuoteHead    = regexp.MustCompile(`(?i)^\*?(von|from|de|da)\s*:\s*\*?\s*\S`)
	reQuoteSent    = regexp.MustCompile(`(?i)^\*?(gesendet|sent|date|datum|envoyé|enviado)\s*:`)
	reQuoteOrig    = regexp.MustCompile(`(?i)^-{2,}\s*(original message|ursprüngliche nachricht|original-nachricht|weitergeleitete nachricht|forwarded message|message d'origine)\s*-{2,}`)
	reQuoteOnStart = regexp.MustCompile(`(?i)^(on|am)\s.{4,200}$`)
)

func splitQuoted(text string) (own, quoted string) {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	cut := -1
	for i, l := range lines {
		t := strings.TrimSpace(l)
		if t == "" {
			continue
		}
		if reQuoteOrig.MatchString(t) || reQuoteOn.MatchString(t) {
			cut = i
			break
		}
		// Gmail wraps a long "On …, Name <address>" line: the "wrote:" comes on the next line
		if reQuoteOnStart.MatchString(t) && i+1 < len(lines) {
			if reQuoteOn.MatchString(t + " " + strings.TrimSpace(lines[i+1])) {
				cut = i
				break
			}
		}
		if reQuoteHead.MatchString(t) {
			for j := i + 1; j < len(lines) && j <= i+4; j++ {
				if reQuoteSent.MatchString(strings.TrimSpace(lines[j])) {
					cut = i
					break
				}
			}
			if cut >= 0 {
				break
			}
		}
		if strings.HasPrefix(t, ">") { // a block of ">" lines that runs to the end (blank lines may sit between)
			rest := true
			for _, m := range lines[i:] {
				if s := strings.TrimSpace(m); s != "" && !strings.HasPrefix(s, ">") {
					rest = false
					break
				}
			}
			if rest {
				cut = i
				break
			}
		}
	}
	keep := lines
	if cut >= 0 {
		keep, quoted = lines[:cut], strings.TrimSpace(strings.Join(lines[cut:], "\n"))
	}
	var out []string
	for _, l := range keep { // single quoted lines between own words (an answer written into the old message) are left out too
		if !strings.HasPrefix(strings.TrimSpace(l), ">") {
			out = append(out, l)
		} else {
			quoted = strings.TrimSpace(quoted + "\n" + l)
		}
	}
	own = strings.TrimSpace(strings.Join(out, "\n"))
	if own == "" { // nothing but a quote: the rules read all of it rather than nothing
		return strings.TrimSpace(text), ""
	}
	return own, quoted
}

// ruleText: what the rules read (INB-27): the own words, white space made one space (a wrapped "Medizinische\r\nFachangestellte"
// is one phrase again; soft hyphens removed).
func ruleText(text string) string {
	own, _ := splitQuoted(text)
	return normSpace(own)
}

func normSpace(s string) string {
	return strings.Join(strings.Fields(strings.ReplaceAll(s, "\u00ad", "")), " ")
}
