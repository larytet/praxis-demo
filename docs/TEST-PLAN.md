# Test plan: recruiting engine

Status: draft. Covers the mock (exists today) and the backend (`docs/DESIGN.md`, not built yet).
Spec: `SYSTEM-REQUIREMENTS.md`. Tests live in `e2e/`.

## 1. Goals

1. Prove the spec requirements with automated tests, traceable by requirement ID.
2. Run **the same suite** locally and on an EC2 machine with one command (Docker Compose).
3. Never touch the real world: no real email, WhatsApp, LLM, register or Meta calls. External services are stubs.
4. Keep the suite fast enough to run on every change (smoke under 2 minutes, full under 15).

## 2. Scope by phase

| Phase | Target | Status |
|---|---|---|
| **A. Mock** | the static site `recruiting-engine/` served by nginx | tests exist now (`e2e/tests/mock/`) |
| **B. Backend API** | `app` container, SQLite | tests written as `test.fixme` placeholders, enabled when the backend exists |
| **C. UI against backend** | same Playwright flows, API mode | after B |
| **D. Operations** | backup, restore, upgrade, VPS sizing | after B |

## 3. Test levels

| Level | What | Tool | Runs in |
|---|---|---|---|
| L0 Static checks | HTML loads, no console errors, i18n key parity, no secrets in repo | Playwright, small scripts | compose, profile `mock` |
| L1 UI end to end | user flows in a real browser (Chromium, plus WebKit for iPhone, NFR-10) | Playwright | compose |
| L2 API | contract and rules against the backend, without the browser | Playwright `request` | compose, profile `backend` |
| L3 Integration with stubs | mail out and in, LLM, PubMed, OpenAlex, Meta, vault | WireMock, GreenMail | compose, profile `backend` |
| L4 Non-functional | accessibility, contrast, phone viewport, backup and restore, crash during metering, load | axe-core, scripts | compose |

Unit tests of pure logic (scoring, business days, rule detection, guards) belong next to the code and are not in this plan.

## 4. Environment

### 4.1 Compose services (`e2e/docker-compose.e2e.yml`)

| Service | Image | Profile | Purpose |
|---|---|---|---|
| `web` | nginx | `mock` (default) | serves `recruiting-engine/` at `/recruiting-engine/` |
| `app` | built from backend (later) | `backend` | API, worker, SQLite on a tmpfs or named volume |
| `sim` | `e2e/sim` (Node, no dependencies) | `mock`, `backend` | **simulators** of Google (Programmable Search, Places), Meta Marketing API and lead webhook, LinkedIn, free job boards, WhatsApp Cloud API. Stateful, records every request, fault injection (500, 429, timeout), can push webhooks to the app. See 4.1a |
| `greenmail` | greenmail | `backend` | **email simulator:** real SMTP and IMAP server. The app sends by SMTP; the test candidate "replies" through IMAP; tests read mail through its REST API |
| `minio` | minio | `backend` | S3 bucket for Litestream in backup tests |
| `e2e` | Playwright image | all | runs the tests, writes the HTML report and traces to `e2e/report/` |

### 4.1a Simulator behaviour (`e2e/sim/server.js`)

| Service | Simulated rules that the tests rely on |
|---|---|
| Google | `/customsearch/v1` returns fixed practice and clinic hits; `/maps/api/place/...` returns a fixed address and phone |
| Meta | Campaign without `special_ad_categories=EMPLOYMENT` is rejected (400); `/insights` returns fixed spend and leads; `POST /__sim/meta/lead` stores a lead and calls the app webhook |
| LinkedIn | Posting works. Candidate search answers 403 "partner program required" (matches spec 7: no open access) |
| Free job boards | `POST /jobboards/<board>/jobs` publishes; `GET .../applicants` lists applicants |
| WhatsApp | Free text outside the 24 h window is rejected with code 131047; templates pass; `POST /__sim/whatsapp/inbound` opens the window and calls the app webhook |
| All | `GET /__sim/requests?service=x` (what the app sent), `POST /__sim/reset`, `POST /__sim/fault {service, mode}` |

The simulators have their own contract tests (`SIM-*`, `e2e/tests/mock/sim.spec.ts`) so that a change to them is noticed.
Real API recordings should replace the invented answers before the adapters are trusted (risk table, section 9).

### 4.2 How to run

Local or EC2, the same commands:

```bash
cd e2e
./run.sh mock        # phase A, no backend needed. Exit code 0 = pass
./run.sh backend     # phases B to D, after the backend exists
./run.sh mock --grep @smoke
```

Report: `e2e/report/index.html`. Failure traces: `npx playwright show-trace e2e/report/data/<trace>.zip`.

### 4.3 EC2 preparation

Machine: Ubuntu 24.04, **8 GB RAM or more** (for example t3.large) (2 vCPU, 8 GB; a t3.medium works for phase A only), 30 GB disk.
`e2e/scripts/ec2-prep.sh` does, in this order:

1. Deletes the **kind clusters** (`kind delete clusters --all`) and stops their containers.
2. `docker system prune -af --volumes` to free storage.
3. Installs Docker and the compose plugin if missing.
4. Prints free disk space before and after.

The script is **destructive on purpose** (it removes every unused image, container and volume on that host).
Run it only on the throwaway EC2 for these tests. It asks for `yes` unless `-y` is given.

```bash
scp -r e2e ubuntu@<ec2>:~/ && ssh ubuntu@<ec2> 'cd e2e && ./scripts/ec2-prep.sh && ./run.sh mock'
scp -r ubuntu@<ec2>:~/e2e/report ./report-ec2     # fetch the report
```

### 4.4 Test data

- Only fictional data. The mock seed is the fixture for phase A.
- Backend fixtures: `app seed --fixture base` (1 practice, 2 users, 3 roles, 40 candidates, mix of doctors and MFAs, invalid contacts, duplicates).
- Each test starts from a known state: phase A resets localStorage (`Reset demo data` or a fresh browser context), phase B reseeds a clean database file.
- Time: phase A uses the mock's own simulated clock. Phase B uses `POST /test/clock` (only with `TEST_MODE=1`).

## 5. Entry and exit criteria

- Entry: the compose file starts, `web` answers 200 on `/recruiting-engine/`.
- Exit for a release: all `@smoke` and `@p1` tests pass, no open defect on a never-automatic safeguard (section 6.3), accessibility has no serious violation, restore test passes.

## 6. Test cases

IDs: `E2E-<area>-<n>`. Tag `@smoke`, `@p1`, `@p2`. "A" = phase A (mock) exists. "B" = needs the backend.

### 6.1 Navigation, language, theme, URL (NFR-1, NFR-10, NFR-17, SET-14, UI-1..7, OVW)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-NAV-1 | App loads in German, no console error, no failed request except allowed external APIs | NFR-1, 8.3 | A |
| E2E-NAV-2 | Every menu item opens its view; the URL becomes `#/<page>` | NFR-17 | A |
| E2E-NAV-3 | Deep link `#/settings/set-theme` opens that tab; changing a tab adds no history entry, changing the page does (Back works) | NFR-17 | A |
| E2E-NAV-4 | Language switch DE to EN changes menu, page text and `<html lang>`; choice survives reload | NFR-1, UI-3 | A |
| E2E-NAV-5 | i18n parity: no visible text without a translation (script scans every view in both languages for empty or identical-key text) | NFR-1 | A |
| E2E-NAV-6 | Theme toggle switches light and dark; stored per user; reload keeps it | SET-14 | A |
| E2E-NAV-7 | Contrast of text and status colours is at least WCAG AA in all 8 themes (axe) | SET-14 | A |
| E2E-NAV-8 | Theme colour picker applies live, "reset" restores the original | SET-14 | A |
| E2E-NAV-9 | iPhone 13 viewport: no horizontal page scroll, menu usable, filter chip row scrolls sideways | NFR-10, SRC-29 | A |
| E2E-NAV-10 | Overview counts link to their views; menu badges match the real counts | OVW-1, OVW-2 | A |
| E2E-NAV-11 | Simulated items are labelled as simulated | UI-6 | A |

### 6.2 Roles (ROL)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-ROL-1 | Create a role with must-haves and nice-to-haves; it appears in the list | ROL-1, ROL-2 | A |
| E2E-ROL-2 | Several open roles in several practices at once | ROL-5 | A |
| E2E-ROL-3 | Close a role: outreach stops, a polite note is drafted for open conversations | ROL-6 | A |
| E2E-ROL-4 | A candidate that matches two roles gets one first message only | ROL-7 | A, B |
| E2E-ROL-5 | Role state changes persist in the database and survive a restart | 4.1 | B |

### 6.3 Human in the loop and safeguards (4.5, HIL, CON-4, CON-8) , the most important group

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-HIL-1 | With default settings, nothing is sent and no candidate changes state without a click (compare the outbox before and after advancing the clock 10 business days) | 4.5, CON-4 | A, B |
| E2E-HIL-2 | Timer creates a follow-up task with a draft after 2 business days; draft is not sent | 4.3, CON-5 | A, B |
| E2E-HIL-3 | Weekend and NRW public holiday are skipped when counting business days | 4.3, SET-10 | A, B |
| E2E-HIL-4 | Approve, edit and reject each write a decision record with the right outcome and context | HIL-1 | A, B |
| E2E-HIL-5 | After 8 of 8 identical approvals a suggestion appears with evidence and scope | 4.5, HIL-3, HIL-4 | A, B |
| E2E-HIL-6 | Accepting a suggestion needs the owner; practice manager is refused | HIL-6 | B |
| E2E-HIL-7 | Never-automatic list: first message, offer, rejection, data deletion cannot be set to level 4 by any user except the owner loosening it | 4.5 | A, B |
| E2E-HIL-8 | Automatic action shows a notification and an undo window; undo within the window restores the state | 4.5 level 4 | A, B |
| E2E-HIL-9 | Kill switch returns every rule to manual, also for actions already queued | HIL-9 | A, B |
| E2E-HIL-10 | Staff overriding an automatic action often triggers a "switch this rule off" suggestion | 4.5 | A, B |
| E2E-HIL-11 | Each automatic action is traceable to rule, evidence and approver in the audit log | NFR-11 | B |
| E2E-HIL-12 | Do-not-contact, opt-out, quiet hours and daily limit each block a send, also when the action is automatic; the reason is shown | CON-7, CON-8, NFR-3, NFR-4 | A, B |
| E2E-HIL-13 | Autopilot switch (opt-in) works as specified and is off by default | HIL-11 | A |
| E2E-HIL-14 | Decisions view lists records; delete and export work; export holds no free-text candidate data | HIL-2, NFR-12, NFR-13 | A, B |

### 6.4 Search and match (SRC)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-SRC-1 | Search opens with one box and example queries; default search on empty box | SRC-26, SRC-30, SRC-31 | A |
| E2E-SRC-2 | Free-text query "Internist Düsseldorf" returns a scored list with reasons; must-haves filter, nice-to-haves only score | SRC-1, SRC-2, SRC-12 | A |
| E2E-SRC-3 | Filter chips add and remove; the clear cross empties the box | SRC-27, SRC-32 | A |
| E2E-SRC-4 | Several specialties in one query ("Innere Medizin oder Kardiologie") | SRC-20 | A |
| E2E-SRC-5 | Radius filter and place of residence unknown case | SRC-17, SRC-18 | A |
| E2E-SRC-6 | Duplicate suggestion across sources; merge and "not the same" both work | SRC-5 | A |
| E2E-SRC-7 | Sort and view modes (one line, compact, full, contact) | SRC-6, SRC-8 | A |
| E2E-SRC-8 | Bulk approve, park, reject | SRC-9 | A |
| E2E-SRC-9 | Cost counter per search; above the threshold (SET-15) approval is required | SRC-10, SET-15 | A |
| E2E-SRC-10 | Saved search and history | SRC-15, SRC-28 | A |
| E2E-SRC-11 | Name lookup against PubMed and OpenAlex shows the same-name risk. In the browser tests the two hosts are intercepted by Playwright, results are deterministic | SRC-4, 8.3 | A (stub), B |
| E2E-SRC-12 | Verification marks each field verified, corrected or unverified | SRC-3 | A, B |
| E2E-SRC-13 | AI score input contains no age, gender or origin (inspect the built prompt) | NFR-9 | B |
| E2E-SRC-14 | Candidate record keeps the source of every contact | NFR-5 | A, B |
| E2E-SRC-15 | Search from a role pre-fills the query; search to role creates a draft role | SRC-16, SRC-24 | A |

### 6.5 Contact, replies, follow-up (CON, RSP)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-CON-1 | Channel choice: verified email first, WhatsApp only with mobile and no email, otherwise blocked with a reason | CON-1, CON-9, CON-12 | A, B |
| E2E-CON-2 | Template per role and language; edit by hand | CON-2, CON-3 | A |
| E2E-CON-3 | Recommendation threshold: score 80 or more is pre-selected, others are not | CON-11 | A |
| E2E-CON-4 | Approved message reaches GreenMail (SMTP) with the right recipient, language and opt-out link | CON-4, NFR-3 | B |
| E2E-CON-5 | Clicking the opt-out link adds the person to the do-not-contact list at once; a later send is blocked | NFR-3, NFR-4 | B |
| E2E-CON-6 | After 2 business days without reply a follow-up draft exists; after 2 more the candidate goes to "second attempt or verify" | 4.3, CON-6 | A, B |
| E2E-RSP-1 | Replies injected through IMAP are classified: interested, not relevant, not looking, call later, wrong contact (table of 15 German phrases, each with expected intent) | RSP-1..3 | B (A has canned replies) |
| E2E-RSP-2 | "Try again in March" sets a reminder date in March | RSP-4 | A, B |
| E2E-RSP-3 | Invalid-contact replies ("no such person", "email does not exist", "left the practice") go to the verification inbox | RSP-2 | A, B |
| E2E-RSP-4 | Positive reply raises a bell alert and a toast and proposes screening call | RSP-5, 4.4 | A, B |
| E2E-RSP-5 | Low-confidence classification is shown with confidence and never acted on automatically | UI-4 | A, B |
| E2E-RSP-6 | Out-of-office reply is handled by an approved rule without a person | 4.5 | B |

### 6.6 Screening, scheduling, decision, after the decision (SCR, SCH, OFR, ELG, AFT)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-PIP-1 | A candidate walks the whole path: call, interview, trial day, scorecard, shortlist, offer, accepted, contract, notice period, started. Each state change is a button, never automatic | 4.2 | A |
| E2E-PIP-2 | Slots from the owner's calendar (stub); candidate picks one; confirmation and reminders at 24 h and 1 h | SCH-2, SCH-3 | A, B |
| E2E-PIP-3 | No-show raises an alert; reschedule and cancel | SCH-4, 4.2 | A |
| E2E-PIP-4 | Alert when no scorecard 2 business days after the interview | 4.2 | A, B |
| E2E-PIP-5 | Offer expiry default 5 business days, nudge before it | 4.3, OFR-3 | A, B |
| E2E-PIP-6 | Eligibility checklist per candidate, lead times, practice type change updates the items | ELG-1..4, ELG-12 | A |
| E2E-PIP-7 | Union membership cannot be entered anywhere | ELG-9 | A |
| E2E-PIP-8 | Notice-period monthly contact reminder; start date countdown | AFT-2, 4.2 | A, B |
| E2E-PIP-9 | Closing a filled role (ROL-6) with a rejection template is only offered, never sent | OFR-5, OFR-6 | A |

### 6.7 Settings and integrations (SET)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-SET-1 | Registers list: several checked at once, coverage and status shown, custom "Add register" works | SET-1 | A |
| E2E-SET-2 | Job forums on/off and test button | SET-2 | A |
| E2E-SET-3 | API key is never shown in full after saving; the API response holds no full key; the database holds it encrypted | SET-3, NFR-8 | A (UI), B |
| E2E-SET-4 | AI provider groups; choosing a non-EU provider shows the data-location warning; model per task | SET-5 | A, B |
| E2E-SET-5 | Model comparison uses accept, edit and reject rates; a switch needs the owner | SET-5a | A, B |
| E2E-SET-6 | Timer defaults and business-day calendar changes take effect in the next timer calculation | SET-10, SET-11 | A, B |
| E2E-SET-7 | Per-integration price table, limit, budget and last error are shown | SET-8 | A |

### 6.8 Usage and billing (USE, NFR-14, NFR-15)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-USE-1 | Every billable call writes a usage record **before** the call; the record has identifiers only, no candidate text | USE-1, NFR-15 | B |
| E2E-USE-2 | **Metering failure blocks the call:** make the usage insert fail (fault injection); the provider stub receives zero requests | NFR-14 | B |
| E2E-USE-3 | Crash (kill -9) between reserve and done; after restart the record is reconciled as `unknown` and flagged | USE-6 | B |
| E2E-USE-4 | Usage rows cannot be updated or deleted (direct SQL attempt fails); a correction is a new row | USE-7 | B |
| E2E-USE-5 | Budget warning at the threshold, hard stop at 100 percent; calls after a source was paused raise an alert | USE-5, USE-11 | A, B |
| E2E-USE-6 | Cost views by integration, role, practice, candidate, day; the totals agree with each other | USE-4 | A, B |
| E2E-USE-7 | Invoice import: matching totals pass, a difference is flagged and a dispute draft is created | USE-8..10 | A, B |
| E2E-USE-8 | CSV export for the accountant; period close locks the period | USE-12 | A, B |
| E2E-USE-9 | AI calls record input and output tokens per model | USE-3 | B |

### 6.9 Contract vault (VLT, NFR-16)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-VLT-1 | Create a contract from a template with role and offer data; only a vault reference is stored locally | VLT-2, VLT-4, NFR-16 | A, B |
| E2E-VLT-2 | Export writes the audit entry **before** the file is delivered; the file is watermarked | VLT-5, VLT-6 | B |
| E2E-VLT-3 | Access per kind: a user without the right cannot open or export | VLT-8 | B |
| E2E-VLT-4 | A database dump contains no contract text | NFR-16 | B |

### 6.10 Metrics and ads (5.10, 5.14)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-MET-1 | Funnel counts equal the counts in the pipeline views | 5.10 | A, B |
| E2E-MET-2 | AI accuracy per model matches the recorded decisions | 5.10, SET-5a | A, B |
| E2E-ADS-1 | Parallel campaigns, schedule timeline with budget cap, cost per hire | ADS-3..5 | A |
| E2E-ADS-2 | Starting a campaign or raising a budget needs a person; the compliance check ("m/w/d", no age) blocks approval when it fails | ADS-7, ADS-9 | A, B |
| E2E-ADS-3 | Meta lead webhook (stub) creates a candidate with source "ad" in the pool | ADS-8 | B |
| E2E-ADS-4 | Old deep links (`#/ads/ad-eff` etc.) redirect to the new tabs | ADS-12 | A |

### 6.11 Demo and persistence (8.2, 8.3, DEMO, UI-5)

| ID | Test | Spec | Phase |
|---|---|---|---|
| E2E-DEMO-1 | `?demo=day` starts the scripted demo; control bar caption, pause and exit work; the demo ends without errors | DEMO-1..3 | A |
| E2E-DEMO-2 | State survives reload; "Reset demo data" restores the seed; JSON export then import in a new context gives the same state | 8.3 | A |
| E2E-DEMO-3 | Old saved state (previous schema version) is migrated, nothing breaks | UI-5 | A |
| E2E-DEMO-4 | Show me and Guide me open on every page and point at existing elements | 8.2 | A |

### 6.12 Operations (backend, deployment on one VPS)

| ID | Test | Phase |
|---|---|---|
| E2E-OPS-1 | `/healthz` and `/readyz` behave; readiness fails when the database is read-only | B |
| E2E-OPS-2 | Migrations: a fresh database and an older database both reach the current schema; the app refuses to start on a newer schema | B |
| E2E-OPS-3 | `POST /test/clock` returns 404 when `TEST_MODE` is not set | B |
| E2E-OPS-4 | Auth: no cookie gives 401 on every API route (route list is generated and checked); roles are enforced | B |
| E2E-OPS-5 | Caddy: HTTP redirects to HTTPS, security headers are present (run against a staging hostname, not in compose) | D |
| E2E-BKP-1 | **Backup and restore:** write data, wait for Litestream to ship to MinIO, delete the database, restore, start the app, compare a checksum of all tables; time it (target under 15 minutes, data loss under 1 minute) | D |
| E2E-BKP-2 | Upgrade: start the previous image with data, start the new image, data intact, rollback works | D |
| E2E-OPS-6 | Right to deletion: delete a candidate; no trace in tables, search index, decision context, exports. Snapshot retention is stated | B |
| E2E-OPS-7 | Load: 5 users, 200 requests per second read, 10 per second write for 5 minutes, p95 below 300 ms, no `SQLITE_BUSY` errors on the CX22 profile (compose limits `cpus: 2`, `mem_limit: 4g`) | D |
| E2E-OPS-8 | Disk: after 100 000 usage rows and 10 000 candidates the database stays below 500 MB and the queries stay fast | D |

### 6.13 Static and repository checks (L0)

| ID | Test | Phase |
|---|---|---|
| E2E-REP-1 | No keys, tokens or real personal data are committed (pattern scan over the repository) | A |
| E2E-REP-2 | Every requirement ID in the spec appears in the traceability table below or in the "not tested" list | A |
| E2E-REP-3 | Spec statements about the mock (8.3) match the code: storage is localStorage, themes count is 8 | A |

## 7. Traceability (spec area to test group)

| Spec | Tests |
|---|---|
| 4.2 to 4.5 pipeline, timers, alerts, human in the loop | HIL, CON, RSP, PIP |
| 5.1 ROL | ROL |
| 5.2 SET | SET, NAV (SET-14) |
| 5.3 SRC | SRC |
| 5.4 CON, 5.5 RSP | CON, RSP |
| 5.6 to 5.9, 5.8.1 | PIP |
| 5.10 | MET |
| 5.11 HIL | HIL |
| 5.12 USE | USE |
| 5.13 VLT | VLT |
| 5.14 ADS | ADS |
| NFR-1..17 | NAV, SET, HIL, USE, VLT, OPS |
| 8.2, 8.3, DEMO, UI | NAV, DEMO |

**Not tested automatically:** legal notes (section 7 of the spec) and open questions (section 10). They need a lawyer or Vladimir.
Real external services (LinkedIn, XING, registers, WhatsApp Business, Meta, vault vendor) get a separate manual test with real
accounts after the terms are checked. They are not part of this suite.

## 8. Defect handling

- A failed `@smoke` or section 6.3 test blocks a release.
- Every failure keeps a Playwright trace, screenshot and the compose logs (`e2e/report/`).
- A flaky test is fixed or removed within a week. No automatic retries hide real failures: retries are 0 locally, 1 in CI, and a retried pass is reported as flaky.

## 9. Risks

| Risk | Handling |
|---|---|
| Simulators drift from the real APIs | Record real responses once (manual), copy them into the simulator, re-check every quarter |
| LLM answers are not deterministic | Tests use the stub. A small separate "eval" set measures real model quality (accept, edit, reject rates), outside this suite |
| SQLite single writer under load | OPS-7 on CX22 limits. WAL, short transactions, `busy_timeout` |
| EC2 differs from the VPS (CPU, disk) | Compose resource limits copy the CX22. Final restore and load tests run once on a real Hetzner machine |

## 10. Findings from the first run of phase A (mock)

| ID | Finding | Spec |
|---|---|---|
| E2E-NAV-7 | Colour contrast 4.03:1 for accent text (#1f6feb on #e6f0ff) in the default light theme; AA needs 4.5:1 | SET-14 |
| E2E-NAV-9 | iPhone 13 viewport: the page is 77 px wider than the screen, so it scrolls sideways | NFR-10 |

Both tests fail today on purpose. They are real defects of the mock, not test errors.

## 11. Status (16 Dec 2026)

| Area | State |
|---|---|
| Phase A, mock UI | 86 tests (every page and tab, main actions, language, theme, a11y, phone). 3 are expected failures for known defects (section 10) |
| Backend (`backend/`, Go) | implemented: SQLite + migrations, guards, timers, follow-ups, decision memory, suggestions, rules with undo window, reply classification, metering, adapters, webhooks, opt-out, deletion |
| Phase B, backend e2e | 41 tests pass against the simulators and GreenMail (`e2e/tests/backend`); Go unit tests in `backend/unit_test.go` (`go test ./...`) |
| Phase C, UI against backend (`app/`) | 15 Playwright tests (`e2e/tests/app`): sign-in, contact flow with real mail, blocked sends, follow-ups, replies, decisions and rules, usage, German UI. 4 pages wired, the rest labelled as simulated |
| Phase B+, gap closing (`tests/backend/extended.spec.ts`) | 19 tests: model classification and fallback (LLM-1..4), role details, matching with score and must-have filter (SRC-1..3), register check, publications, calendar booking, conflicts, reminders, no-show, cancel (SCH-1..5), contract vault (VLT-1), suppression list after deletion (ELG-1..2), role-open alert (ALR-1). Also run with one simulator container per service (`SIMS=split`) |
| Phase D, real services (`tests/real`) | 5 tests, skip without keys: real model classify and score, real Google search, PubMed, one WhatsApp template to your own number. Run with `./run.sh real` |
| Not yet | E2E-BKP-1/2 (Litestream restore, upgrade), E2E-OPS-5 (Caddy on a real host), E2E-OPS-7/8 (load), UI against backend (phase C), real LLM, real vault, IMAP over TLS |

Run on the EC2 test host (8 CPU, 30 GB): all phases, 162 tests, 1.7 minutes.
