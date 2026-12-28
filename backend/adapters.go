package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Adapters to external services. Base URLs come from the environment so tests can point them to the simulators.
// Every call goes through the metering wrapper; each retry attempt is metered on its own.
type Adapters struct {
	app  *App
	base map[string]string
	hc   *http.Client
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func newAdapters(app *App) *Adapters {
	return &Adapters{app: app, hc: &http.Client{}, base: map[string]string{
		"google": env("GOOGLE_BASE", "https://www.googleapis.com"), "meta": env("META_BASE", "https://graph.facebook.com"),
		"whatsapp": env("WHATSAPP_BASE", "https://graph.facebook.com"), "linkedin": env("LINKEDIN_BASE", "https://api.linkedin.com"),
		"jobboards": env("JOBBOARDS_BASE", "https://jobboards.invalid"), "emailfinder": env("EMAILFINDER_BASE", "https://emailfinder.invalid"), "phonedir": env("PHONEDIR_BASE", "https://phonedir.invalid"), "recruitingki": env("RECRUITINGKI_BASE", "https://connect.recruiting.ki/v1"),
		"llm": env("LLM_BASE", "https://api.anthropic.com"), "calendar": env("CALENDAR_BASE", "https://www.googleapis.com"), "vault": env("VAULT_BASE", "https://vault.invalid"),
		"brave": env("BRAVE_BASE", "https://api.search.brave.com"), "staan": env("STAAN_BASE", "https://api.staan.ai"),
		"registers": env("REGISTERS_BASE", "https://registers.invalid"), "pubmed": env("PUBMED_BASE", env("PUBLICATIONS_BASE", "https://eutils.ncbi.nlm.nih.gov")),
		"openalex": env("OPENALEX_BASE", "https://api.openalex.org")}} // SRC-35: OpenAlex has its own address, not under PubMed's
}

type HTTPResult struct {
	Status int
	JSON   map[string]any
}

func (ad *Adapters) do(ctx context.Context, integration, ref, method, u string, body any) (*HTTPResult, error) {
	return ad.doH(ctx, integration, ref, method, u, body, nil)
}

// doH is do with request headers of its own: a provider that authenticates with a header of its own (Brave, Staan) gets exactly these,
// and no Authorization header made from another name.
func (ad *Adapters) doH(ctx context.Context, integration, ref, method, u string, body any, hdr map[string]string) (*HTTPResult, error) {
	var last error
	for attempt := 1; attempt <= 3; attempt++ {
		res, err := ad.app.metered(ctx, integration, ref, 1, func() (any, error) {
			var rd io.Reader
			if body != nil {
				b, _ := json.Marshal(body)
				rd = bytes.NewReader(b)
			}
			rctx, cancel := context.WithTimeout(ctx, 8*time.Second)
			defer cancel()
			req, _ := http.NewRequestWithContext(rctx, method, u, rd)
			req.Header.Set("content-type", "application/json")
			if hdr != nil {
				for k, v := range hdr {
					req.Header.Set(k, v)
				}
			} else {
				req.Header.Set("authorization", "Bearer "+ad.app.cred(strings.ToUpper(integration)+"_TOKEN", "none"))
			}
			r, err := ad.hc.Do(req)
			if err != nil {
				return nil, err
			}
			defer r.Body.Close()
			raw, _ := io.ReadAll(r.Body)
			if r.StatusCode == 429 || r.StatusCode >= 500 {
				ra, _ := strconv.Atoi(r.Header.Get("retry-after"))
				if ra == 0 {
					ra = 1
				}
				return nil, &StatusErr{Status: r.StatusCode, RetryAfter: ra, Code: providerCode(raw)}
			}
			j := map[string]any{}
			if len(raw) > 0 && json.Unmarshal(raw, &j) != nil {
				j = map[string]any{"raw": string(raw)}
			}
			return &HTTPResult{r.StatusCode, j}, nil
		})
		if err == nil {
			return res.(*HTTPResult), nil
		}
		last = err
		se, retryable := err.(*StatusErr)
		if retryable && quotaCodes[se.Code] { // the plan's own quota or credit is used up: trying again does not help
			retryable = false
		}
		if !retryable || attempt == 3 { // blocked, network error, or out of attempts
			return nil, err
		}
		d := se.RetryAfter
		if d > 2 {
			d = 2
		}
		time.Sleep(time.Duration(d) * time.Second)
	}
	return nil, last
}

func (ad *Adapters) waSend(ctx context.Context, to string, payload map[string]any, ref string) (*HTTPResult, error) {
	payload["messaging_product"] = "whatsapp"
	payload["to"] = to
	return ad.do(ctx, "whatsapp", ref, "POST", fmt.Sprintf("%s/v21.0/%s/messages", ad.base["whatsapp"], ad.app.cred("WHATSAPP_PHONE_ID", "111")), payload)
}
func (ad *Adapters) metaCreateCampaign(ctx context.Context, name, ref string) (*HTTPResult, error) {
	return ad.do(ctx, "meta", ref, "POST", fmt.Sprintf("%s/v21.0/act_%s/campaigns", ad.base["meta"], env("META_ACCOUNT", "1")),
		map[string]any{"name": name, "objective": "OUTCOME_LEADS", "status": "PAUSED", "special_ad_categories": []string{"EMPLOYMENT"}})
}
func (ad *Adapters) metaLead(ctx context.Context, id string) (*HTTPResult, error) {
	return ad.do(ctx, "meta", id, "GET", fmt.Sprintf("%s/v21.0/%s", ad.base["meta"], id), nil)
}
func (ad *Adapters) linkedinSearch(ctx context.Context, q string) (*HTTPResult, error) {
	return ad.do(ctx, "linkedin", q, "GET", fmt.Sprintf("%s/linkedin/search?q=%s", ad.base["linkedin"], url.QueryEscape(q)), nil)
}
func (ad *Adapters) boardPublish(ctx context.Context, board string, job map[string]any) (*HTTPResult, error) {
	return ad.do(ctx, "jobboards", board, "POST", fmt.Sprintf("%s/jobboards/%s/jobs", ad.base["jobboards"], board), job)
}
func (ad *Adapters) boardApplicants(ctx context.Context, board string) (*HTTPResult, error) {
	return ad.do(ctx, "jobboards", board, "GET", fmt.Sprintf("%s/jobboards/%s/applicants", ad.base["jobboards"], board), nil)
}

// ---- email out: SMTP without auth or TLS (enough for GreenMail and an internal relay; production adds TLS and auth)
func (ad *Adapters) smtpSend(ctx context.Context, ref, from, to, subject, text string, headers map[string]string) error {
	_, err := ad.app.metered(ctx, "email", ref, 1, func() (any, error) {
		host := env("SMTP_HOST", "localhost")
		conn, err := dialMail(host, env("SMTP_PORT", "25"), env("SMTP_TLS", "") == "implicit")
		if err != nil {
			return nil, err
		}
		conn.SetDeadline(time.Now().Add(15 * time.Second))
		c, err := smtp.NewClient(conn, host)
		if err != nil {
			return nil, err
		}
		defer c.Close()
		if env("SMTP_TLS", "") == "starttls" {
			if err := c.StartTLS(tlsConfig(host)); err != nil {
				return nil, err
			}
		}
		if user := ad.app.cred("SMTP_USER", ""); user != "" { // the password is only ever sent over TLS (PlainAuth refuses otherwise, except on localhost)
			if err := c.Auth(smtp.PlainAuth("", user, ad.app.cred("SMTP_PASS", ""), host)); err != nil {
				return nil, err
			}
		}
		if err := c.Mail(from); err != nil {
			return nil, err
		}
		if err := c.Rcpt(to); err != nil {
			return nil, err
		}
		w, err := c.Data()
		if err != nil {
			return nil, err
		}
		var b strings.Builder
		hs := map[string]string{"From": from, "To": to, "Subject": subject, "Content-Type": "text/plain; charset=utf-8", "Content-Transfer-Encoding": "8bit", "MIME-Version": "1.0", "Date": time.Now().UTC().Format(time.RFC1123Z)}
		for k, v := range headers {
			hs[k] = v
		}
		for k, v := range hs {
			b.WriteString(k + ": " + v + "\r\n")
		}
		b.WriteString("\r\n" + strings.ReplaceAll(text, "\n", "\r\n") + "\r\n")
		if _, err := w.Write([]byte(b.String())); err != nil {
			return nil, err
		}
		if err := w.Close(); err != nil {
			return nil, err
		}
		return nil, c.Quit()
	})
	return err
}

// ---- email in: minimal IMAP (LOGIN, SELECT, UID SEARCH, UID FETCH, UID STORE), spec INB-29. The caller stores a mail first and only
// then marks it as read; a mail is found again by its UID (within UIDVALIDITY) and its Message-Id.
type inMail struct {
	from, text           string
	bounce               bool // a delivery-failure notice (mailer-daemon, postmaster, multipart/report), not a person's reply
	name, subject, msgID string
	plain                string     // the readable text, MIME and charset decoded
	files                []mailFile // attachments as listed; the content is not read
	auto                 bool       // automatic mail (auto-reply, bulk, list, noreply sender): INB-28
	replyTo              string     // Reply-To address, when it differs from From (job portals send from noreply)
	uid, uidValidity     int64
}
type imapConn struct {
	c   net.Conn
	buf []byte
	tag int
}

func (m *imapConn) readLine() (string, error) {
	for {
		if i := bytes.Index(m.buf, []byte("\r\n")); i >= 0 {
			l := string(m.buf[:i])
			m.buf = m.buf[i+2:]
			return l, nil
		}
		tmp := make([]byte, 4096)
		n, err := m.c.Read(tmp)
		if n > 0 {
			m.buf = append(m.buf, tmp[:n]...)
		}
		if err != nil {
			return "", err
		}
	}
}
func (m *imapConn) readN(n int) ([]byte, error) {
	for len(m.buf) < n {
		tmp := make([]byte, 4096)
		k, err := m.c.Read(tmp)
		if k > 0 {
			m.buf = append(m.buf, tmp[:k]...)
		}
		if err != nil {
			return nil, err
		}
	}
	out := m.buf[:n]
	m.buf = m.buf[n:]
	return out, nil
}

// cmd sends a tagged command and returns the untagged lines and literals up to the tagged status line.
func (m *imapConn) cmd(c string) (lines []string, literals [][]byte, err error) {
	m.tag++
	tag := "a" + strconv.Itoa(m.tag)
	if _, err = m.c.Write([]byte(tag + " " + c + "\r\n")); err != nil {
		return
	}
	for {
		var l string
		if l, err = m.readLine(); err != nil {
			return
		}
		if strings.HasPrefix(l, tag+" ") {
			if !strings.HasPrefix(l, tag+" OK") {
				err = fmt.Errorf("imap: %s", l)
			}
			return
		}
		if strings.HasSuffix(l, "}") {
			if i := strings.LastIndex(l, "{"); i >= 0 {
				if n, e := strconv.Atoi(l[i+1 : len(l)-1]); e == nil {
					if n > mailMax+(8<<20) { // never read an unbounded literal into memory; the session is given up
						err = &MailErr{"too_large"}
						return
					}
					lit, e2 := m.readN(n)
					if e2 != nil {
						err = e2
						return
					}
					literals = append(literals, lit)
				}
			}
		}
		lines = append(lines, l)
	}
}

// MailErr: why the mailbox could not be read, as a kind a person can act on. Never the server's words with the password in them.
type MailErr struct{ Kind string }

func (e *MailErr) Error() string { return "mail: " + e.Kind }

func mailErrKind(err error) string {
	if err == nil {
		return ""
	}
	if me, ok := err.(*MailErr); ok {
		return me.Kind
	}
	var ne net.Error
	msg := strings.ToLower(err.Error())
	switch {
	case errors.As(err, &ne) && ne.Timeout():
		return "timeout"
	case strings.Contains(msg, "certificate") || strings.Contains(msg, "tls") || strings.Contains(msg, "x509"):
		return "tls"
	case strings.Contains(msg, "no such host") || strings.Contains(msg, "connection refused") || strings.Contains(msg, "network is unreachable") || strings.Contains(msg, "dial"):
		return "connect"
	}
	return "protocol"
}

// imapPass: the stored or configured password. No default outside the test mode: without one nobody tries to log in (INB-29).
func (ad *Adapters) imapPass() string {
	def := ""
	if ad.app.test {
		def = "secret" // the test mail server takes any password
	}
	return ad.app.cred("IMAP_PASS", def)
}

// imapOpen connects, logs in and selects INBOX: the session, UIDVALIDITY and UIDNEXT.
func (ad *Adapters) imapOpen() (*imapConn, int64, int64, error) {
	pass := ad.imapPass()
	if pass == "" {
		return nil, 0, 0, &MailErr{"no_password"}
	}
	host := os.Getenv("IMAP_HOST")
	conn, err := dialMail(host, env("IMAP_PORT", "143"), env("IMAP_TLS", "") == "1")
	if err != nil {
		return nil, 0, 0, err
	}
	conn.SetDeadline(time.Now().Add(60 * time.Second))
	m := &imapConn{c: conn}
	if _, err := m.readLine(); err != nil { // greeting
		conn.Close()
		return nil, 0, 0, err
	}
	if _, _, err := m.cmd("LOGIN " + quoteIMAP(env("IMAP_USER", "recruiting@praxis.test")) + " " + quoteIMAP(pass)); err != nil {
		conn.Close()
		if strings.HasPrefix(err.Error(), "imap:") { // the server answered NO or BAD: the login was refused
			return nil, 0, 0, &MailErr{"login"}
		}
		return nil, 0, 0, err
	}
	lines, _, err := m.cmd("SELECT INBOX")
	if err != nil {
		m.close()
		return nil, 0, 0, &MailErr{"protocol"}
	}
	var validity, next int64
	for _, l := range lines {
		if v := imapCode(l, "UIDVALIDITY"); v > 0 {
			validity = v
		}
		if v := imapCode(l, "UIDNEXT"); v > 0 {
			next = v
		}
	}
	return m, validity, next, nil
}

func imapCode(line, code string) int64 {
	i := strings.Index(strings.ToUpper(line), "["+code+" ")
	if i < 0 {
		return 0
	}
	f := strings.Fields(line[i+len(code)+2:])
	if len(f) == 0 {
		return 0
	}
	n, _ := strconv.ParseInt(strings.TrimRight(f[0], "]"), 10, 64)
	return n
}

func (m *imapConn) close() {
	m.cmd("LOGOUT")
	m.c.Close()
}

// uidSearch runs UID SEARCH with the criteria and returns the UIDs.
func (m *imapConn) uidSearch(criteria string) ([]int64, error) {
	lines, _, err := m.cmd("UID SEARCH " + criteria)
	if err != nil {
		return nil, err
	}
	var out []int64
	for _, l := range lines {
		if strings.HasPrefix(l, "* SEARCH") {
			for _, f := range strings.Fields(strings.TrimPrefix(l, "* SEARCH")) {
				if n, err := strconv.ParseInt(f, 10, 64); err == nil {
					out = append(out, n)
				}
			}
		}
	}
	return out, nil
}

// uidFetch returns the first literal of UID FETCH uid (item), or nil when there is no such message.
func (m *imapConn) uidFetch(uid int64, item string) ([]byte, error) {
	_, lits, err := m.cmd(fmt.Sprintf("UID FETCH %d (%s)", uid, item))
	if err != nil {
		return nil, err
	}
	if len(lits) == 0 {
		return nil, nil
	}
	return lits[0], nil
}

func (m *imapConn) uidSize(uid int64) int64 {
	lines, _, err := m.cmd(fmt.Sprintf("UID FETCH %d (RFC822.SIZE)", uid))
	if err != nil {
		return -1
	}
	for _, l := range lines {
		u := strings.ToUpper(l)
		if i := strings.Index(u, "RFC822.SIZE "); i >= 0 {
			f := strings.Fields(strings.TrimRight(u[i+12:], ")"))
			if len(f) > 0 {
				n, _ := strconv.ParseInt(strings.TrimRight(f[0], ")"), 10, 64)
				return n
			}
		}
	}
	return -1
}

func (m *imapConn) markSeen(uid int64) error {
	_, _, err := m.cmd(fmt.Sprintf("UID STORE %d +FLAGS.SILENT (\\Seen)", uid))
	return err
}

// mailMax: a mail larger than this is listed as not readable (open it in the mail program); Gmail's own limit is 25 MB.
const mailMax = 40 << 20

// readInMail turns a fetched mail into an inMail. An error means the mail cannot be read; the caller shows it as such.
func readInMail(raw []byte) (inMail, error) {
	msg, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		return inMail{}, err
	}
	from, fromName := parseFrom(msg.Header.Get("From"))
	body, _ := io.ReadAll(io.LimitReader(msg.Body, mailMax))
	plain, files := parseMailBody(msg.Header, body)
	subj := decodeHeader(msg.Header.Get("Subject"))
	rt, _ := parseFrom(msg.Header.Get("Reply-To"))
	if rt == from {
		rt = ""
	}
	return inMail{from: from, text: plain, bounce: isBounce(from, msg.Header), name: fromName, subject: subj, replyTo: rt,
		msgID: strings.Trim(strings.TrimSpace(msg.Header.Get("Message-Id")), "<>"), plain: plain, files: files, auto: isAutoMail(from, msg.Header)}, nil
}

var reNoReply = regexp.MustCompile(`(?i)^(no-?reply|do-?not-?reply|donotreply|noreply-[^@]*|mailer|newsletter|news|notifications?|notify|info-?mail|automailer|bounce[^@]*)@`)

// isAutoMail: auto-submitted, bulk or list mail, or a no-reply sender (INB-28). Such mail is never dropped: it is listed apart.
func isAutoMail(from string, h mail.Header) bool {
	as := strings.ToLower(strings.TrimSpace(h.Get("Auto-Submitted")))
	pr := strings.ToLower(strings.TrimSpace(h.Get("Precedence")))
	return (as != "" && as != "no") || pr == "bulk" || pr == "list" || pr == "junk" || h.Get("List-Unsubscribe") != "" || h.Get("List-Id") != "" ||
		h.Get("X-Autoreply") != "" || h.Get("X-Autorespond") != "" || reNoReply.MatchString(from)
}

// ---- mail over TLS. Certificates are verified unless TLS_INSECURE=1, which is for the self-signed test server only.
func tlsConfig(host string) *tls.Config {
	return &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12, InsecureSkipVerify: env("TLS_INSECURE", "") == "1"}
}

func dialMail(host, port string, implicitTLS bool) (net.Conn, error) {
	d := &net.Dialer{Timeout: 10 * time.Second}
	if implicitTLS {
		return tls.DialWithDialer(d, "tcp", net.JoinHostPort(host, port), tlsConfig(host))
	}
	return d.Dial("tcp", net.JoinHostPort(host, port))
}

func quoteIMAP(s string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(s) + `"`
}

// isBounce recognises a delivery-failure notice by its sender or its report type.
func isBounce(from string, h mail.Header) bool {
	local := from
	if i := strings.IndexByte(from, '@'); i >= 0 {
		local = from[:i]
	}
	ct := strings.ToLower(h.Get("Content-Type"))
	return local == "mailer-daemon" || local == "postmaster" || strings.Contains(ct, "report-type=delivery-status") || strings.HasPrefix(strings.ToLower(h.Get("Auto-Submitted")), "auto-replied") && strings.Contains(strings.ToLower(h.Get("Subject")), "undeliver")
}
