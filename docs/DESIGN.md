# Design: recruiting engine backend (SQLite, single VPS)

Status: draft. Companion to `SYSTEM-REQUIREMENTS.md` (the "spec") and `docs/TEST-PLAN.md`.
The spec section 8.3 lists when a backend becomes necessary. This document is that backend.

## 1. Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | **One VPS**, Hetzner CX22 or similar (2 vCPU, 4 GB RAM, 40 GB disk, Falkenstein or Nuremberg). | NFR-2 (EU data). Load is one to three practices and a few users. |
| D2 | **SQLite** (WAL mode), one file, one writer process. | No database server to run. Fits the load. Backup is a file copy. |
| D3 | **One application process** (API + background worker in one binary/container). | Single writer, no queue broker, no distributed locks. |
| D4 | **Caddy** in front: automatic TLS, HTTP to HTTPS, static files for the UI. | One small config file. |
| D5 | **Docker Compose** for deployment and for tests. The same images run on the VPS, locally and on EC2. | One way to run everywhere. |
| D6 | **Litestream** replicates the SQLite file continuously to an S3-compatible bucket in the EU (Hetzner Object Storage). Daily full snapshot is kept 30 days. | Recovery point of seconds, no extra server. |
| D7 | The UI stays the **static mock code**, extended to talk to the API. The mock mode (localStorage) stays available for demos. | Reuses the work already done (spec 8.3). |
| D8 | **Language: Go** (standard library `net/http`, `modernc.org/sqlite`, pure Go, no CGO). One static binary, small container (about 20 MB image), low memory, no runtime to patch on the VPS. | Decided 16 Dec 2026. Replaces an earlier Node prototype, which was removed. |

Out of scope for the first backend: high availability, horizontal scaling, multi-region.
If a second VPS is ever needed, SQLite is replaced by Postgres. The data access layer
is therefore one module with plain SQL, no ORM magic.

## 2. Architecture

```
Internet
  |  443
[Caddy] --- static UI (recruiting-engine/)
  |  /api
[app: API + worker]  -- SQLite file (/data/app.db, WAL)  --> Litestream --> EU bucket
  |         |
  |         +-- outbound: SMTP/Gmail API, IMAP (replies), LLM provider, PubMed, OpenAlex,
  |             registers, Meta Marketing API, vault service, calendar
  +-- inbound webhooks: WhatsApp Business, Meta lead ads, calendar callbacks
```

### 2.1 Components in the app process

- **API:** JSON over HTTPS. Session cookie (HttpOnly, SameSite=Lax). NFR-7: named users only (owner, practice manager).
- **Worker loop:** ticks every 30 s. Reads the `timers` table, creates tasks with prepared drafts (spec 4.3). A timer never sends by itself.
- **Outbox sender:** takes approved messages from the `outbox`, checks the guards, sends, records the result.
- **Inbox poller:** IMAP polling (and webhooks where available) feeds replies to the classifier (RSP-1).
- **Clock:** one `Clock` interface. Production uses system time. Tests use a controllable clock (section 7).
- **Integrations:** one adapter per external service behind an interface (`Mailer`, `LlmClient`, `Registry`, `PubSource`, `Vault`, `MetaAds`, `Calendar`). Each adapter calls the **metering wrapper** (2.3). Base URLs come from configuration so tests can point them at stubs.
- **Web search (SRC-34):** one function `webSearch` (backend/websearch.go) with a provider chosen in the settings (`search_provider`: brave, staan, google, off; without a choice, Google when its key is set up, else off). Each provider is metered under its own name, so the existing price list, daily limit and budget apply. Failures become a `SearchErr` with a stable code (the UI maps the code to German and English text); the HTTP layer answers it without logging. A provider's `Store` flag says whether its terms allow keeping results; role matching saves candidates only when it is set.

### 2.1a Lead sources (spec 5.5.1 INB-8, SET-16)

Every way a person can arrive without being searched for ends in one entry point,
`POST /api/applications/inbound`, which reads the message and stores a proposal.
Nothing becomes a `candidate` and nothing is sent before a person accepts.

| Source | State |
|---|---|
| Pasted by staff (UI) | built |
| `recruitingki` adapter: pull applicants (Bearer key, 100 requests a minute) and receive webhooks (`backend/recruitingki.go`) | matches the vendor's API reference (26 Dec 2026): `GET /candidates` with `pagination.has_next`, webhook registration with challenge, HMAC-SHA256 signature over timestamp and body; the webhook route checks its own signature (`SELFSIG`), not `APP_SECRET` or `WEBHOOK_SECRET`. Assumed: timestamp header name and event body. Needs a real key and the vendor's terms |
| Mailbox polling (IMAP) of the application address (`pollMail`, `mailparse.go`) | built: unknown senders become proposals, known candidates stay replies |
| Web form | planned |

The model reads only redacted text (no name, address, number or link, NFR-15) when it reads a message; two exceptions only after a person's click: the smart Google search (INB-22) and "Read CV" (INB-31, the whole PDF). Attachments are never stored; they are fetched from the mailbox on a click (INB-30). Applicant
data from another system keeps its source on the proposal. Campaign and ad management
stay with the vendor (spec ADS-13). Meta direct (Marketing, Pages, Lead webhook) would be a
separate adapter behind `MetaAds` and is not planned before the approvals exist.

### 2.2 Guards in code (spec 4.5 "Safeguards")

Every send (manual or automatic) passes one function, `canSend(candidate, channel, now)`:
1. do-not-contact list (CON-8, NFR-4)
2. opt-out received (NFR-3)
3. quiet hours and business-day calendar (SET-10)
4. daily limit per channel and sender (CON-7)
5. first-contact-per-person lock across roles (ROL-7)
6. role state is Open (ROL-6)
7. global kill switch and rule autonomy level (HIL-9, HIL-11)

The function returns allow or a reason code. The reason is stored. There is no second path to send.

### 2.3 Metering wrapper (NFR-14, USE-1, USE-7)

```
BEGIN IMMEDIATE;
  INSERT usage(id, integration, unit, qty, est_cost, ref_ids, state='reserved');   -- identifiers only (NFR-15)
COMMIT;                       -- if this fails: the call is NOT made
call provider
INSERT usage_event(usage_id, state='done'|'failed', provider_units, ...)           -- append only
```
Rows are never updated or deleted (SQL triggers `RAISE(ABORT)` on UPDATE and DELETE). A correction is a new row.
A crash between reserve and done leaves a `reserved` row. A startup job reconciles it as `unknown` and flags it (USE-6).
Budget check and approval threshold (SET-15, USE-5) run inside the same transaction.

## 3. Data model (SQLite)

All tables have `practice_id`, `created_at`, `updated_at` (UTC, ISO 8601), integer primary keys or ULIDs.
Foreign keys are on (`PRAGMA foreign_keys=ON`). Money in integer cents. Free text from candidates stays out of usage and decision tables (NFR-12, NFR-15).

| Area | Tables |
|---|---|
| Tenancy and access | `practice`, `user`, `session`, `role_assignment` |
| Roles (5.1) | `position` (state, requirements as JSON, why_join), `position_requirement` |
| Candidates (5.3) | `candidate` (type doctor or MFA, record per SRC-25), `candidate_source` (NFR-5), `candidate_position` (stage, state, score, reason), `duplicate_link` (SRC-5) |
| Search (5.3) | `search`, `search_result`, `saved_search`, `search_history` |
| Contact (5.4, 5.5) | `template`, `message` (draft, approved, sent, state), `outbox`, `reply` (raw text, intent, confidence), `task`, `timer`, `dnc` (do-not-contact), `opt_out` |
| Calls and interviews (5.6 to 5.9) | `slot`, `booking`, `scorecard`, `offer`, `eligibility_item`, `after_decision` |
| Decision memory (5.11, 4.5) | `proposal`, `decision` (accepted, edited, rejected, postponed + context fields only), `suggestion`, `rule` (level, scope, owner, review_date, paused), `auto_action` (with undo window) |
| Usage (5.12) | `price_table`, `usage`, `usage_event`, `budget`, `invoice_import`, `period_close` |
| Contract vault (5.13) | `vault_ref` (reference only, no document content, NFR-16), `export_audit` |
| Ads (5.14) | `campaign`, `campaign_step`, `ad_lead` |
| Unsolicited applications (5.5.1) | `inbound` (channel, sender, text, kind, extracted JSON, suggested role, state new, linked, accepted, dismissed or purged, `candidate_id`); implemented (migration 18). Corrections (INB-10) in `inbound_fix` (one row per field: value, who, when; migration 20); the original columns are never changed by an edit; `PUT /api/applications/:id/fix` |
| Config | `setting` (key, JSON value, per practice or per user), `integration` (status, limits), `secret` (encrypted) |
| Audit | `audit_log` (append only; who, what, when, rule and evidence for automatic actions, NFR-6, NFR-11) |

Secrets (NFR-8): encrypted with XChaCha20-Poly1305. The master key comes from a Docker secret file,
not from the database or the image. The API never returns a full key.

Migrations: numbered SQL files applied at start inside one transaction. The app refuses to start when
the schema is newer than the code. Additive columns (nullable, never read by older code, list `additive`
in db.go) are added at start when missing, without a new schema version: the previous build still opens
the file, so going back stays possible. The recruiting.ki status (INB-13: status, type, time) is the first such set.

Additive tables follow the same rule: a new table that older code never reads (list `additiveTables`,
CREATE ... IF NOT EXISTS) is created at start without a new schema version.

The practice's name (SET-19) lives in the settings table (practice_name); a later list of names will move it
to a table of its own. The logos are rows of the additive table practice_logo (bytes as BLOB, type, content
hash, pixels, origin, who and when, active), with a unique partial index so at most one row is active. SET-21
adds the additive column active_dark (the dark slot, its own unique partial index made after the column);
active stays the light slot that older builds read. The
setting practice_logo_seeded remembers that the server's default logo was put in once.

Senders (SET-20): the additive table sender (name, signature, is_default with a unique partial index). Messages
get additive columns sender_id, sender_name, sender_signature (tasks the same), a copy taken when a person picks
the entry, or when the message is sent for drafts nobody picked for. {{clinic}} and {{signature}} stay in the
stored draft and are filled in deliver() (prepareSend); a placeholder still open blocks the message. Several
WhatsApp businesses (CON-13) are requirements only. Server defaults come from PRACTICE_NAME and
PRACTICE_LOGO_FILE (deploy/branding/, mounted read-only, ignored by git), never from the repository.
GET /api/practice and GET /api/practice/logo are public: the sign-in page shows both. WebP is decoded with
golang.org/x/image.

## 4. Mapping the mock to the backend

| Mock (localStorage) | Backend |
|---|---|
| Simulated clock, "advance" button | Real clock; in test mode the same button calls the test clock |
| Simulated sending | `Mailer` adapter (SMTP/Gmail). `mailto:` and `wa.me` links stay as a fallback |
| Simulated AI | `LlmClient` with provider and model per task (SET-5) |
| Fictional registers | Real adapters only after terms are checked (spec section 7). Until then, fictional adapter stays |
| Reset demo data | Exists only in a demo practice (`practice.is_demo=1`); not in `app/` |
| Show me scenarios, "A day in 60 seconds", Guide me "do it for me" | Not in `app/`: its side panel has What's new, Show me (links to real pages) and Inner works read from `GET /api/connections` (UI-8, UI-9). Every feature for users adds an entry to `RM.NEWS` in the same commit |
| Recruiting.ki connection, job ad channels (Settings, simulated) | `recruitingki` adapter (planned), job ad channels as settings; Google Jobs needs JobPosting data on the career page |
| Unsolicited applications on the Replies page (simulated by rules) | `inbound` table and `/api/applications/*` (built); `app/` shows the same card wired to it |
| JSON export and import | Export and deletion of rules and decisions (NFR-13). Full candidate export on request |

## 5. Deployment on one VPS

### 5.1 Files on the server

```
/opt/praxis/docker-compose.yml     # caddy, app, litestream
/opt/praxis/.env                   # domain, bucket, non-secret settings
/opt/praxis/secrets/               # master key, bucket keys, SMTP password (chmod 600)
/var/lib/praxis/                   # volume: app.db, uploads (none planned)
```

### 5.2 Sizing check (CX22: 4 GB RAM, 40 GB disk)

- App process: about 150 to 300 MB. Caddy: about 30 MB. Litestream: about 50 MB.
- Database: candidate rows are small. A few hundred MB per year at most. Local disk is ample.
- Pruning: usage log and audit log are append only, so they are exported yearly (USE-12) and not deleted.

### 5.3 Hardening

- Hetzner firewall: only 22 (key only, own IP if possible), 80, 443.
- Unattended security updates. Fail2ban or SSH key only.
- Daily restore test (section 8 of the test plan) on a second small machine or in CI.
- Monitoring: Caddy and app health endpoint `/healthz`, an external uptime check, disk usage alert at 80 %.

### 5.4 Backup and restore

- Litestream replicates WAL frames every second to the EU bucket.
- Restore: `litestream restore -o /var/lib/praxis/app.db <bucket-url>`, then start the app. Target: recovery point under 1 minute, recovery time under 15 minutes (tested in test plan E2E-BKP-1).
- Deletion on request (NFR-4) must also reach backups: the retention of snapshots is 30 days, which is stated in the privacy notice. To be checked with a lawyer.

### 5.5 Update procedure

1. `docker compose pull`
2. Take a snapshot (`sqlite3 .backup`) to the bucket.
3. `docker compose up -d` (the app runs migrations at start; Caddy shows a short maintenance page while it restarts, about 5 s).
4. Check `/healthz` and run the smoke test against production (read-only).
5. Roll back: previous image tag plus restore from the snapshot if a migration changed the schema.

## 6. Security and privacy summary

- All access over HTTPS. Sessions expire. Login by email magic link or passkey. Optional Google SSO (SET-5 note).
- Role based access: owner can approve automatic rules and loosen the never-automatic list (spec 4.5). Practice manager cannot.
- Rate limits on login and on the API.
- Logs hold identifiers, not candidate text (NFR-15). Application logs are rotated.
- AI scoring input excludes age, gender, origin (NFR-9). A test checks the prompt that is built.
- Data location: the VPS and the bucket are in the EU. A call to an LLM outside the EU is blocked unless the setting allows it and the warning was accepted (SET-5).

## 7. Testability built into the design

- **Clock interface** and a test-only endpoint `POST /test/clock` (enabled only when `TEST_MODE=1`, refused otherwise, checked by a test).
- **Base URLs per adapter** are configuration. In tests they point to the Node simulators (`e2e/sim`) and GreenMail.
- **Deterministic LLM:** in tests `LlmClient` points to a stub that returns canned answers by prompt fingerprint.
- **Seed command:** `app seed --fixture <name>` loads fictional data. Never real data.
- **Fault injection:** a header or setting makes an adapter fail or time out, for NFR-14 and retry tests.
- **Health and readiness:** `/healthz` (process), `/readyz` (database writable, migrations applied).

## 8. Open points

1. ~~Language choice (D8)~~ decided: Go.
2. Which mail path: Gmail API (OAuth, clinic Google account) or SMTP/IMAP. Affects reply reading.
3. WhatsApp Business API needs a provider and approved templates. Start with the `wa.me` link.
4. Vault provider (VLT-1 to VLT-10), still open question in the spec.
5. Retention periods (spec 4.3) need a lawyer.

### Keyboard, focus and redraws in the live app (UI-10, UI-11)

The page is redrawn as a whole (innerHTML) on every change and every background refresh. One wrapper around `RM.render` (app/backend2.js) keeps what a person is doing across a redraw: typed text where the redraw draws the same value as before, the cursor, the focus (by id or by data-* attributes), and opened or closed `<details id>`. A successful write from a box (BE.api records the box) lets that box's fields start from what is drawn. Esc has one handler (`BE.escape`, capture phase) that closes the topmost thing only. Header and eye icons are inline SVG in currentColor (`RM.ICON`). The click crawl (UIU-6) and the action coverage check (UIU-7) keep every live control tested or listed with a reason in `e2e/tests/app/features.ts`.

### The AI (Claude) (AI-1..AI-6)

`backend/llm.go` is the only place that talks to the Messages API. One request: reserve the highest possible cost under `reserveMu` (the same lock as the limit check), send with the key in `x-api-key` only, read every text block, map every stop reason and error answer to a code, then settle the cost from the answer's usage in `usage_settle` (insert-only; `usage` itself stays append-only, so the reservation row is never changed). Sums of spending read the settled cost where there is one (`usageCents`). Tasks call `llmComplete`, which wraps applicant text in `<data>` markers apart from the instructions; any error makes the caller use the rules. Prices live in one dated table (`aiModels`).

### Discard and undo (HIL-12, INB-17)

Approve, discard and undo decide about a draft under one mutex in the process; an approval claims its draft for the time of the send,
so a discard or an undo meanwhile is refused (409) and a second approval too. The discard itself is one conditional UPDATE
(`WHERE state='draft'`). The undo of an accept checks what blocks it, then runs its deletes and updates in one transaction and
finally counts every row that still points at the candidate in any table with a candidate column (read from `sqlite_master`): a
table nobody named rolls it back. Message rows of an undone accept stay as a record with `candidate_id=0` and no text, because
candidate ids can be given again. New columns `message.discarded_by` and `discarded_at` are additive (OPS-2a): no new schema
version, and older builds still open the file.

### Smart Google search (INB-22)
- `backend/smart.go`: `POST /api/applications/:id/smart-search` and `PUT /api/applications/:id/comment`. The search builds its own
  request (the web search tool, `allowed_callers: ["direct"]` so the answer holds plain result blocks) and sends it through `aiOnce`,
  so each request is reserved against the monthly limit first and settled with the provider's usage, searches included. `aiOnce` now
  returns the raw content blocks and the search count; a `pause_turn` leg is settled as "paused" and the caller sends the blocks back
  unchanged (at most three requests). A per-application flag under `smartMu` refuses a second search while one runs.
- Checks on our side, after the answer: the JSON is taken from the final text; a point stays only when its address is among the
  `web_search_result` addresses or `web_search_result_location` citations of this search, is http(s), not a blocked site, and names
  none of the topics that are never shown (whole words, so compounds like "Kinderärztin" stay). `town_seen` and `prof_seen` are
  computed here, not taken from the model, for the name-sharing note.
- The comment is three additive columns on `inbound` (`comment`, `comment_by`, `comment_at`): the application row survives accept and
  undo accept, `SELECT *` puts it in the export, erasing a person deletes the row, and the retention purge clears it. Its audit
  detail uses the key "application", so it never counts as work on the person that would block an undo.
- The simulator answers `TASK:smartsearch` in the documented block shapes with fault modes for each test case.

