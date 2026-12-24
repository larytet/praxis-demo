package main

import (
	"bytes"
	"encoding/base64"
	"io"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net/mail"
	"regexp"
	"strings"
)

var reTags = regexp.MustCompile(`<[^>]*>`)

// parseMailBody returns the readable text of a message and the file names of its attachments. Attachment content is NOT read (it is not
// stored or sent anywhere; reading CVs is a separate decision). HTML-only mail is reduced to its text. Depth is limited.
func parseMailBody(h mail.Header, body []byte) (text string, files []string) {
	var htmlText string
	var walk func(ct, cte, disp string, data []byte, depth int)
	walk = func(ct, cte, disp string, data []byte, depth int) {
		mt, params, err := mime.ParseMediaType(ct)
		if err != nil {
			mt = "text/plain"
		}
		if strings.HasPrefix(mt, "multipart/") && params["boundary"] != "" && depth < 4 {
			mr := multipart.NewReader(bytes.NewReader(data), params["boundary"])
			for {
				p, err := mr.NextPart()
				if err != nil {
					return
				}
				pd, _ := io.ReadAll(io.LimitReader(p, 5<<20))
				walk(p.Header.Get("Content-Type"), p.Header.Get("Content-Transfer-Encoding"), p.Header.Get("Content-Disposition"), pd, depth+1)
			}
		}
		d, dp, _ := mime.ParseMediaType(disp)
		name := dp["filename"]
		if name == "" {
			name = params["name"]
		}
		if d == "attachment" || (name != "" && !strings.HasPrefix(mt, "text/")) {
			if name != "" {
				if dec, err := new(mime.WordDecoder).DecodeHeader(name); err == nil {
					name = dec
				}
				files = append(files, name)
			}
			return
		}
		if mt != "text/plain" && mt != "text/html" {
			return
		}
		switch strings.ToLower(strings.TrimSpace(cte)) {
		case "base64":
			if b, err := base64.StdEncoding.DecodeString(strings.Join(strings.Fields(string(data)), "")); err == nil {
				data = b
			}
		case "quoted-printable":
			if b, err := io.ReadAll(quotedprintable.NewReader(bytes.NewReader(data))); err == nil {
				data = b
			}
		}
		t := strings.TrimSpace(string(data))
		if mt == "text/html" {
			htmlText += "\n" + strings.TrimSpace(reTags.ReplaceAllString(strings.NewReplacer("<br>", "\n", "<br/>", "\n", "</p>", "\n").Replace(t), ""))
		} else if text == "" {
			text = t
		} else {
			text += "\n" + t
		}
	}
	walk(h.Get("Content-Type"), h.Get("Content-Transfer-Encoding"), "", body, 0)
	if strings.TrimSpace(text) == "" {
		text = htmlText // the plain part wins when there is one
	}
	return strings.TrimSpace(text), files
}
