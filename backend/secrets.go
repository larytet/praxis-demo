package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"regexp"
)

// Provider keys can be stored in the database, encrypted with AES-256-GCM under MASTER_KEY (NFR-8). The master key lives only in the
// environment, never in the database or the backup. The environment still wins, so a key in .env overrides a stored one.
var reSecretName = regexp.MustCompile(`^[A-Z][A-Z0-9_]{2,40}$`)

func (a *App) masterKey() []byte {
	k := env("MASTER_KEY", "")
	if k == "" && a.test {
		k = "test-master-key"
	}
	if k == "" {
		return nil
	}
	h := sha256.Sum256([]byte(k))
	return h[:]
}

func (a *App) cred(name, def string) string {
	if v := env(name, ""); v != "" {
		return v
	}
	if mk := a.masterKey(); mk != nil {
		if r := a.one("SELECT nonce, ct FROM secret WHERE name=?", name); r != nil {
			if blk, err := aes.NewCipher(mk); err == nil {
				if g, err := cipher.NewGCM(blk); err == nil {
					ns, _ := r["nonce"].(string) // the row helper returns blobs as strings
					cs, _ := r["ct"].(string)
					if len(ns) == g.NonceSize() {
						if pt, err := g.Open(nil, []byte(ns), []byte(cs), []byte(name)); err == nil {
							return string(pt)
						}
					}
				}
			}
		}
	}
	return def
}

func (a *App) putSecret(name, value string) {
	mk := a.masterKey()
	if mk == nil {
		bad(503, "MASTER_KEY is not set")
	}
	if !reSecretName.MatchString(name) || value == "" {
		bad(400, "name must look like ANTHROPIC_API_KEY and value must not be empty")
	}
	blk, err := aes.NewCipher(mk)
	must(err)
	g, err := cipher.NewGCM(blk)
	must(err)
	nonce := make([]byte, g.NonceSize())
	rand.Read(nonce)
	ct := g.Seal(nil, nonce, []byte(value), []byte(name)) // the name is authenticated: a value cannot be moved to another name
	l4 := value
	if len(l4) > 4 {
		l4 = l4[len(l4)-4:]
	}
	a.run("INSERT INTO secret(name,nonce,ct,last4,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET nonce=excluded.nonce, ct=excluded.ct, last4=excluded.last4, updated_at=excluded.updated_at", name, nonce, ct, l4, a.clock.ISO())
}
