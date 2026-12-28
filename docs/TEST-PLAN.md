# Test plan: recruiting engine

Status: 24 Dec 2026. Covers the mock, the backend (`docs/DESIGN.md`, built), the backend-connected UI (`app/`), operations and the real-service phase.
Spec: `SYSTEM-REQUIREMENTS.md`. Work order: `docs/IMPLEMENTATION-PLAN.md`. Tests live in `e2e/`.

## 1. Goals

1. Prove the spec requirements with automated tests, traceable by requirement ID.
2. Run **the same suite** locally and on an EC2 machine with one command (Docker Compose).
3. Never touch the real world: no real email, WhatsApp, LLM, register or Meta calls. External services are stubs.
4. Keep the suite fast enough to run on every change (smoke under 2 minutes, full under 15).

## 2. Scope by phase

| Phase | Target | Run with | Status |
|---|---|---|---|
| **A. Mock** | the static site `recruiting-engine/` served by nginx | `./run.sh mock` | done: 90 tests in the desktop project, 1 expected failure there (NAV-7, contrast); NAV-9 and the phone menu test are known defects too (section 10) |
| **B. Backend API** | `app` container, SQLite, simulators, GreenMail | `./run.sh backend` | done: about 160 tests (`tests/backend`), plus Go unit tests |
| **C. UI against backend** | `app/` clone of the mock wired to the API | `./run.sh backend` (`tests/app`) | done: 34 tests (run locally; not passing on the rootless Podman test host, see the implementation plan 4a) |
| **D. Operations** | backup and restore, upgrade, load, VPS sizing, TLS | `./run.sh backup`, `load.spec.ts` | backup and restore done; load done (threshold depends on the host, section 9); real VPS (OPS-5) open |
| **E. Real services** | model, Google search, PubMed, WhatsApp to your own number | `./run.sh real` (keys in `e2e/.env.real`) | 5 tests, skip without keys; not run yet (no keys) |
| **F. Planned** | channel rule in the send guard, attachments, recruiting.ki against the real API | `./run.sh backend` | not written; see `docs/IMPLEMENTATION-PLAN.md` |

## 3. Test levels

| Level | What | Tool | Runs in |
|---|---|---|---|
| L0 Static checks | HTML loads, no console errors, i18n key parity, no secrets in repo | Playwright, small scripts | compose, profile `mock` |
| L1 UI end to end | user flows in a real browser (Chromium, plus WebKit for iPhone, NFR-10) | Playwright | compose |
| L2 API | contract and rules against the backend, without the browser | Playwright `request` | compose, profile `backend` |
| L3 Integration with simulators | mail out and in, model, registers, publications, Meta, WhatsApp, calendar, vault, email finder, phone directory | Node simulators (`e2e/sim`, one container or one per service with `SIMS=split`, or a pod), GreenMail | compose, profile `backend` |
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
| `s3` | adobe/s3mock | own file `docker-compose.backup.yml` | S3 bucket for Litestream in the backup test (MinIO no longer publishes public images) |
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
E2E_INSTANCES=2 ./run.sh backend   # the full backend run on 2 instead of 3 instances; E2E_INSTANCES=1: one instance, as before
```

Report: `e2e/report/index.html`. Failure traces: `npx playwright show-trace e2e/report/data/<trace>.zip`.

**The full backend run on several instances** (`./run.sh backend` without arguments calls `scripts/parallel.sh`; default 3 instances,
setting `E2E_INSTANCES`). Each instance is its own compose project (`praxis-e2e-<run>-<n>`) with its own app, database, simulators and
mail servers and no host port; inside an instance the tests still run one after another (`workers: 1`, they share its database).
Every instance serves a copy of `app/`, `recruiting-engine/` and the tests taken at the start, so edits during a run do not reach it.
Instance 1 and 2: the click crawl (UIU-6, half the pages each) and the contrast test by theme (UIA-5, 10 parts); with 3 instances the
second also takes UIA-1 in English; the last instance: everything else. Then, with nothing else running, UIU-7 (combines the crawl
records of all instances) and the speed test (`@load`) alone. Before the instances start, the script checks that the parts hold every
test of the single run exactly once. One combined summary names every failing, flaky and expected-to-fail test; one failure anywhere
fails the run. It removes only its own compose projects and the copy; results stay in `e2e/.runs/<run>/`.
Measured on the 12-core laptop (28 Dec 2026, 441 tests): one instance 57 min; 2 instances 39 min (14,800 CPU s);
3 instances 35 min (17,200 CPU s).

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
| 1.1, 5.5.1 INB, SET-16, SET-17, ADS-13 | INB-1..7, FIX-1..5, DIS-1..3, RKI-1..11, MBX-1..3 (backend), APP-32, APP-33, APP-34, APP-35, APP-36, APP-37, APP-38, APP-39, APP-40, APP-41, APP-42, APP-43, APP-44, APP-45, UI-APP-1..3, UI-SET-POST, UI-SET-RKI (mock) |
| NFR-1..17 | NAV, SET, HIL, USE, VLT, OPS |
| 8.2, 8.3, DEMO, UI | NAV, DEMO |

**Not tested automatically:** legal notes (section 7 of the spec) and open questions (section 10). They need a lawyer or the practice owner.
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
| SQLite single writer under load | OPS-7 on CX22 limits. WAL, short transactions, `busy_timeout`. The p95 limit (1.5 s) is host dependent: it passes on the EC2 reference host and fails on a busy 12-core laptop (write p95 1.9 to 2.0 s, the same before and after the latest changes). Run OPS-7 on the reference host only, or set the limit per host. Since 27 Dec 2026 the full run (`./run.sh backend`) runs the @load tests alone at the end, and the 1.5 s limit applies to the server's own time from its `Server-Timing` header (the runner's wall time is only printed). On the laptop, alone, the server's own write p95 was still 1.56 s (p50 79 ms): the long tail is in the server, queueing at the one database writer, not in the test runner |
| EC2 differs from the VPS (CPU, disk) | Compose resource limits copy the CX22. Final restore and load tests run once on a real Hetzner machine |

## 10. Findings from the first run of phase A (mock)

| ID | Finding | Spec |
|---|---|---|
| E2E-NAV-7 | Colour contrast 4.03:1 for accent text (#1f6feb on #e6f0ff) in the default light theme; AA needs 4.5:1 | SET-14 |
| E2E-NAV-9 | iPhone 13 viewport: the page is 77 px wider than the screen, so it scrolls sideways | NFR-10 |

Both tests fail today on purpose. They are real defects of the mock, not test errors. A third known failure is the phone menu test (UI-MOB). Fixing the three is work package WP12 in the implementation plan.

## 10a. Test gaps (known, 24 Dec 2026)

| Gap | Why | Plan |
|---|---|---|
| recruiting.ki against the real API | The simulator now follows the vendor's reference (26 Dec 2026); the timestamp header and the event body are still assumed; no real key | `./run.sh real` with a read-only key; the vendor's test event (`POST /webhooks/{id}/test`) on the real host |
| Channel rule in the send guard (spec section 7) | The rule is not decided with a lawyer yet | WP4 |
| Reading attachments (CV text) | Not built | WP5 |
| Real services: model, Google, WhatsApp, email finder, phone directory, recruiting.ki | No keys; no provider chosen for the finder and the directory | WP6 |
| Real VPS (OPS-5), real restore on Hetzner | No server or domain | WP7 |
| Model quality (accept, edit, reject rates of a real model on classification, scoring, application reading) | The stub model is deterministic | A small eval set outside this suite, once a key exists (WP6) |
| Legal notes and open questions | Need a lawyer and the practice owner | Not automated (section 7) |

## 11. Status (24 Dec 2026)

| Area | State |
|---|---|
| Phase A, mock UI | 86 tests (every page and tab, main actions, language, theme, a11y, phone). 3 are expected failures for known defects (section 10) |
| Backend (`backend/`, Go) | implemented: SQLite + migrations, guards, timers, follow-ups, decision memory, suggestions, rules with undo window, reply classification, metering, adapters, webhooks, opt-out, deletion |
| Phase B, backend e2e | 41 tests pass against the simulators and GreenMail (`e2e/tests/backend`); Go unit tests in `backend/unit_test.go` (`go test ./...`) |
| Phase C, UI against backend (`app/`) | 20 Playwright tests (`e2e/tests/app`): sign-in, contact flow with real mail, blocked sends, follow-ups, replies, decisions and rules, usage, German UI, role details and matching, register check and publications, appointments, contracts, AI switch. 6 pages wired, the rest labelled as simulated |
| Phase B+, gap closing (`tests/backend/extended.spec.ts`) | 19 tests: model classification and fallback (LLM-1..4), role details, matching with score and must-have filter (SRC-1..3), register check, publications, calendar booking, conflicts, reminders, no-show, cancel (SCH-1..5), contract vault (VLT-1), suppression list after deletion (ELG-1..2), role-open alert (ALR-1). Also run with one simulator container per service (`SIMS=split`) |
| Phase B++ (`tests/backend/extended2.spec.ts`) | 11 tests: webhook HMAC signatures (SEC-1), encrypted key storage used by the adapters and never shown (SEC-2), scorecards (SCR-1), eligibility checklist (ELG-3/4), offers: owner only, blocked until the checklist is complete, guards apply, answer, expiry warning and expiry, never automatic (OFR-1..5) |
| Phase B+++ (`tests/backend/extended3.spec.ts`) | 4 tests: owner-set prices (USE-1), 80 % budget warning once and hard stop (USE-2), CSV export with month filter (USE-3), invoice check with dispute alert (USE-4) |
| Phase B++++ (`tests/backend/extended4.spec.ts`) | 9 tests: message templates (TPL-1..4: owner only, validation, opt-out link cannot be removed, English text, audit), mail over implicit TLS in and out (SEC-3), certificate verification refuses a self-signed server (SEC-4), upgrade of a schema-1 database made by the first Go version (UPG-1..3) |
| Phase B+++++ (`tests/backend/extended5.spec.ts`) | 5 tests: named users (USR-1..4: owner creates, token shown once and never listed, actions attributed to the person, disable/enable/rotate at once, last active owner protected) and login throttle (SEC-5) |
| Load (`tests/backend/load.spec.ts`, OPS-7..9) | App at CX22 limits (2 CPU, 4 GB), SQLite one writer: 500 concurrent writes and 1000 reads together finish in about 2.5 s on the EC2 with write p95 about 75 ms and read p95 about 72 ms, no errors, no lost rows; 40 concurrent metered calls give exactly 40 usage rows; a budget under concurrent calls is never exceeded; 30 signed webhook replies in a burst are all processed. Numbers are from one EC2 run, not from a real CX22 |
| Autonomy (`tests/backend/extended6.spec.ts`, AUT-1..7) | Level 2 and 3 (tasks show their level, batch approval only where the rule has level 3, ids narrow it, guards still block); autopilot (HIL-11): off by default, owner only, first messages for good matches with undo window, tagged, counted, not a human decision, daily limit, quiet hours, kill switch, clear replies applied, unclear ones and offers stay manual, three undos suggest switching it off, undone people are not picked up again |
| Phase C+ (`tests/app/app.spec.ts`, APP-21..31) | Screens for the later features (APP-30: search page with parsed filters, pool results, outside search, duplicates, information duty; APP-31: find contact data from the verification inbox, saved searches with alerts): autopilot switch and limits, level-3 batch button with the level shown, templates editor, interview/offer (checklist, scorecard, offers incl. blocked send), team (token shown once, disable), prices, invoice check with dispute, CSV download, rule statistics |
| SMTP login (`extended4`, SEC-6) | A second GreenMail that enforces login (user `sender`): right password sends over SMTPS, wrong password is refused, nothing goes out, password never in the usage log |
| Metrics (`extended6` MET-1, MET-2 minor/major edits, MET-3 response time per person and per integration, MET-4 poor source alert, pause and refusal, MET-5 bounce notice via IMAP (invalid address, alert, not a reply, counts against the source), `app` APP-28, APP-29) | `GET /api/metrics` (also shown live on the Metrics page of `app/`): funnel per profession, response rate, reply weekday and length, source quality, accept rate per kind of suggestion |
| Data rules (`tests/backend/extended7.spec.ts`, DAT-1..4) | Export of one person (owner, audited, no opt-out token), rejection as an owner decision (stops open work, remembered), retention (rejected people deleted after 6 months, not before, audit keeps only the id, setting `retention_months`), decision memory delete (owner only) and expiry after 24 months |
| After the decision (`extended7`, AFT-1..5, spec 5.9) | Status needs an accepted offer, notice period needs an end date; reminder task every 14 days in the notice period (no message, no pile-up, stops when started); onboarding checklist; talent pool needs consent, has a time limit, re-contact task every 6 months, protects from retention while in the pool; erasure removes it all |
| Integrations (`extended8`, INT-1..4) | Search with many queries above the cost threshold needs approval first and costs nothing until then (SET-15, default 10 cents, setting `search_approval_cents`); duplicates across queries listed once; daily call limit per provider (SET-8, `daily_calls_<provider>`, 429, no usage row for the refused call); `GET /api/integrations`: price, limits, usage, last error, health from the last call |
| Traceability (`extended6`, AUT-9, NFR-11) | An automatically applied reply class names its rule, level, who approved the rule and the evidence; autopilot actions are named "autopilot" (no more "rule:0") |
| Candidate pool (`extended9`, POOL-1..6) | Filters and sort (SRC-6/7); free-text search with umlauts, ß, titles, one typo and synonyms, over name, profession, source, messages, replies and notes (SRC-12), do-not-contact shown but not selectable; saved searches with default name, use counter, order and default search on opening (SRC-28/31); history per user with a suggestion after 3 repeats (SRC-15); bulk approve (drafts only), park, reject (owner) (SRC-9) |
| Duplicates (`extended10`, DUP-1..8, SRC-5) | Pairs by email, phone (any format), normalised name in any order, shared name parts (hyphenated surnames) and sound (Kölner Phonetik); "likely" only with a shared email or phone and no conflict, a name alone is at most "possible"; different professions are different people; review queue with both profiles; "different" is remembered; merge per field with history kept, undo restores the dropped record and its rows, do-not-contact inheritance, duplicate rate per source, erasure removes pairs and merge log |
| Profile and radius (`extended11`, PRO-1..7, SRC-17..21, SRC-25) | Candidate profile (title, specialty, employer, workplace town, languages, own practice yes/no/unknown, notes) validated and audited; radius from town to town labelled as workplace distance, unknown or unlisted towns never counted inside (tagged only with `include_unknown=1`); own-practice filter keeps "unknown"; several specialties with synonyms (Internist = Innere Medizin, Hausarzt = Allgemeinmedizin); the box is parsed into editable filters (`/api/search/parse`), incl. the example request of the spec; role defaults for radius, centre and own practice; free text over the new fields |
| Search outside the pool (`extended12`, EXT-1..9, SRC-13/16/22/23/24, spec 7) | Cost preview and approval; all sources in parallel with per-source status, "not supported" shown, one failing source does not block, publications for doctors only; merge with badges, common names stay two people; results are NOT saved until a person adds them, the role chosen in the search is assigned, saving starts the information-duty clock (list, alert 7 days before and when overdue, cleared by the first message or by hand); result already in the pool is marked and makes a duplicate pair; search from a role pre-fills the filters, a search becomes a draft role; a saved search can alert on new matches (once per batch, not for people already there, no history entries) |
| Source waterfall (`extended13`, WF-1..5, SET-9, CON-10) | Email finder, phone directory and places tried in a set order; a hit below the minimum quality does not count; stop at the first hit or run on (setting); a hit replaces a bounced address, sets the verified flag only for a "valid" finding, closes the verify_contact task and returns the person to matched; a landline is kept as a note, not a channel; misses leave the person in the inbox; every step metered; a failing or blocked step does not stop the next; do-not-contact refused; DUP-AI-1..3: a model's second opinion on "possible" duplicate pairs (off unless the model is on, metered, only profile fields sent, a nonsense answer dropped, never merges or closes a pair) |
| Unsolicited applications (`extended14`, INB-1..7; UI: APP-32) | A message is read by rules or by the model and proposed, not acted on: kind, profession, specialty, town, languages, fitting open role, missing documents; the model gets no name, address, number or link and a nonsense answer falls back to rules; accept creates the candidate (lawful basis "application", state applied), assigns the role and only DRAFTS the thank-you, which is sent on approval without starting a follow-up clock; a known person joins their history; a do-not-contact person leaves nothing; spam, like every reason, only marks the row and keeps the data; dismissed rows (spam too) are purged after the retention period, deleting a candidate removes the text; one alert for a message that waits too long; input checks |
| Correcting an application (`extended17`, FIX-1..5; UI: APP-42; spec INB-10) | The original is kept, the correction stored apart with who and when; the audit names fields only; reset to the original; checks on email, phone and profession; the do-not-contact list (+49 or 0 notation) and the known-person check apply to a corrected contact; Accept, the thank-you, the role and the missing items use the corrected values; export, deletion and retention cover the corrections, spam keeps them; a later recruiting.ki read never touches a correction. UI: pencil, form, edited mark, Corrected/Both switch remembered, reset, a refused save keeps the form. |
| Esc closes the correction form (UI: APP-48; spec INB-10) | Esc in a field after typing closes the form and saves nothing: the stored name is unchanged, there is no correction, and reopening shows the original. Esc works right after opening, and with the focus outside the form. A tooltip opened by the keyboard closes first and the next Esc closes the form; the same with the alerts box. An Esc with `isComposing` (IME) keeps the form. Cancel and Esc both put the focus on the applicant's pencil. The Cancel tooltip names Esc, in German and English. While a save is held back (routed), Esc keeps the form with the typed value; once the save finishes, the form closes and the value is saved. Esc with no form open changes nothing. |
| WhatsApp button on an application (`extended21`, WA-1..4; unit `TestWaNumber`; UI: APP-47; spec INB-11) | German mobile numbers in every usual notation (0171, +49, 0049, (0), brackets, dashes, slashes, dots) give the same international digits; foreign numbers count only with + or 00. Landlines, short numbers, numbers without a prefix, two numbers in one field and letters give no button. The corrected number counts. A person put on the do-not-contact list after a correction loses the button, whether the match is on the number in another notation or on the corrected email. The language follows the message (en or de). "WhatsApp opened" is audited with the application id only; the application and messages are unchanged; an unknown id gives 404. UI: the button shows only next to a mobile number, with an inline icon and a German or English accessible name. Nothing goes to wa.me before the click (requests watched, wa.me blocked). The click opens the exact wa.me URL with `noopener,noreferrer` (`window.open` is replaced in the test, so the real site is never opened), with the German and the English text. Both clicks are audited; the state stays "new". |
| recruiting.ki logo link (UI: APP-49; spec INB-12) | Two applicants are fed through the recruiting.ki simulator: one with a UUID id, one with a non-UUID id that contains markup. The UUID gives the link `https://app.recruiting.ki/bewerber/<uuid>`; the other gives the plain list URL, with nothing of the id. Checked: target `_blank`, rel `noopener noreferrer`, accessible name "recruiting.ki", the German and English tooltip, the image as a `data:` PNG, no "recruiting.ki" text label left, and a tap area of at least 40 px. A pasted application has no logo. No request goes to recruiting.ki while the page loads: every recruiting.ki request is routed to a stand-in page. Enter on the focused link opens the applicant's page in a new tab with no opener and an empty referrer. The applications and the audit are unchanged. The dismissed list shows the same link. |
| recruiting.ki status apart from ours (backend: E2E-RKS-1..7 in `tests/backend/extended22.spec.ts`; UI: APP-50; unit: TestAdditiveColumns, TestRkiStatusOf; spec INB-13) | Through the recruiting.ki simulator. RKS-1: a changed status reaches undecided, dismissed and accepted rows; our state, the decision fields and the corrections stay as they were; only GET requests go to recruiting.ki. RKS-2: the vendor down, an applicant missing from the answer, or no status in it: the last status and its time stay. RKS-3: an unknown value with markup is stored as it is; the purge clears the status and a later read gives nothing back to the purged row; the person's export holds the status. RKS-4: the webhook `candidate.stage_changed` updates only the status and creates nothing for an unknown id; with 250 applicants all three pages are read. RKS-5: a stage id becomes the stage's name and type, looked up once with GET requests only; without the permission the id is kept and the read still works; an id in no pipeline stays as it is; the webhook uses the stored stages without a call. APP-50 (also a custom rejected stage "Absage", shown by name, muted buttons, hidden by the filter): the label by the logo with its tooltip (DE/EN), an unknown value escaped, the filter with the hidden count kept across a reload, "Passt nicht"/"Spam" muted but working, Accept asking in the page (Cancel changes nothing, Yes accepts), no question for others, the dismissed list. Unit: the columns are added without a new schema version, and opening twice is harmless. |
| Replies: the line under the name without the channel, no dangling separator, wrapping at 360 px (UI: APP-61; spec INB-19) | Test system |
| Replies: the Google G beside the pencil, query with corrected values and both phone forms, no referrer, the G for every theme, no request before the click (UI: APP-62 with Google stubbed; spec INB-21) | Test system |
| Replies: the address opens Gmail with a draft (backend: E2E-MAIL-1..2 in `tests/backend/mailopen.spec.ts`: the setting checked strictly and owner only, the note and audit without address, refused for do-not-contact; UI: APP-63 with Gmail stubbed: parameters, umlauts, line breaks, length limit, sender panel, authuser, mailto, do-not-contact; spec INB-20) | Test system |
| Replies: Source and Status columns, sort and filters (UI: APP-54; APP-60: a click on a status filters, INB-18; since INB-25 the Status column and filter are our own state; spec INB-14, INB-15, INB-18) INB-15: recruiting.ki rows show only the logo (empty cell text, in the dismissed list too), its name and tooltip say "recruiting.ki – öffnet …"; Source sorts both ways by the source's name; the Source header stays on one line at desktop and 390 px | Made-up applicants from the simulator and pasted ones. Six column headers with scope; the default order as received; Source and Status in their own cells (none for pasted); Status sorts in process order, then unknown, then no status, a second click reverses; by keyboard with aria-sort and the focus kept; Name, Source (equal rows in the order received), Received; kept after a reload. Filters list the values with counts, escaped, "ohne Status" included; both work together; the focus stays on the box clicked; "N ausgeblendet" with "Alle zeigen". A new applicant with a status not picked is hidden and counted. An open correction form (typed text kept) and an Accept question stay despite the filter, marked; closed, the filter applies again. A stored value that is gone hides nobody without a hint. The old switch is carried over once. English. Dismissed list: the same columns. Phone (390 px): no sideways scroll, the columns under the name. |
| Dismissing and putting back (`extended18`, DIS-1..3; UI: APP-43; spec INB-5) | Spam and Not suitable only mark the row (state, reason, who, when) and keep every detail and correction; the dismissed list; Put back is audited, re-checks the do-not-contact list, is refused after the purge; a later recruiting.ki read neither brings a dismissed applicant back nor stores it twice. UI: icon buttons with words as tooltip and accessible name, at least 40 px, by keyboard; Dismissed list and Put back; a reset in the pencil form keeps typing in other fields. |
| Settings and retention (`extended19`, SET-R1..R3; unit `TestRetentionBadStoredValue`; UI: APP-44; spec SET-18) | Retention keys are owner-only (403 for a manager, a mixed request saves nothing); whole numbers in range, text, null, 0, negative and fractions refused; every other key range-checked while zero limits and off switches still work; each change audited with key, old and new; a bad stored value falls back to the default and purges nothing early; the preview counts what a shorter period deletes (not the talent pool) and the next clean-up does it. UI: field with current value, a longer period saves at once, a shorter one asks in the page (no browser dialog) with the counts, cancel keeps it, managers read-only, DE and EN. |
| Practice name and logos (backend: E2E-PRAC-1..5 in `tests/backend/extended23.spec.ts`; UI: APP-51, APP-52; unit: TestCheckLogo, TestPracticeDefaultLogo, TestSeedDefaultLogoOnce, TestAdditiveColumns (the table); spec SET-19) | Made-up name, generated pictures (`tests/backend/logos.ts`). PRAC-1: no configuration, no name and no logo; the public answer holds only these two. PRAC-2: the owner saves name and logo; the logo is served without a token, inline, with its type, nosniff and a CSP; replacing gives a new address; removing goes back; audit entries. PRAC-3: a manager gets 403 for every change, no token gets 401. PRAC-4: SVG, an HTML file sent as PNG, more than 2 MB, a damaged PNG, bad base64, a name with a line break or over 80 characters are refused, and nothing is stored. PRAC-5: a second upload adds a row and becomes active while the first stays; switching back; a failed switch changes nothing; a PNG of exactly 2 MB passes and one byte more fails; another route still refuses 1.2 MB; removing a passive logo keeps the active one; removing the active one makes the newest left active; removing the last leaves none. Unit: the default logo is seeded once into an empty table; a restart neither adds it again nor changes the active logo, also not after it was removed. APP-51: before anything is set, the app's own name links home. After the name is set it is shown escaped, with tooltip and accessible name. After the upload: the preview; the logo in the same place on three pages, at most 44 px high; a click from another page goes home; a click at home reloads; Enter works; no chip behind the logo in dark mode (a transparent logo stays transparent); the sign-in page without a token shows logo and tooltip. A second logo is added and active without a reload, the first stays with its preview (fetched with the token), and switching back works. A renamed HTML file gets a message. "Remove" asks in the page and says what comes next; Cancel keeps it; removing the active one makes the other active; removing the last brings the name back as text. English labels. APP-52: a manager sees the tab, cannot change it. Unit: the content check for PNG, JPEG and WebP and the refusals; the default logo from the server configuration is used only when it passes, and a broken one is ignored. |
| Logos for light and dark (backend: E2E-PRAC-6, E2E-PRAC-1..5 now with `logo_dark`; UI: APP-59, APP-51 with the slots; unit: TestLogoSlots; spec SET-21) | Generated pictures only. Upload into both slots by default, dark only keeps light; the public answer has exactly name, logo and logo_dark; `?slot=dark` serves the dark one, an unknown slot 404; a passive logo needs a sign-in; a refused upload changes no slot; moving and emptying slots (owner only), removing the light one gives it to the newest left; two dark rows refused by the database. In the UI: labelled checkboxes, the light one in use disabled with a hint, previews on a light and a dark background; the header shows the right logo in all 8 themes without a reload and never the light-only logo in a dark theme from the first paint on (watched from page start), also on the sign-in page; unticking dark by keyboard puts the light logo on a chip; the removal question names what each slot shows next; a manager cannot change slots. Migration: a backup copy opened by the new build, the live build and the new build again | — |
| Senders: clinic names and signatures (backend: E2E-SND-1..4 in `tests/backend/extended24.spec.ts`; UI: APP-53, APP-47 still one click with one entry; unit: TestFillSender; spec SET-20) | Made-up names; the test mail server only. SND-1: the first entry follows the practice name; adding with several lines (\r removed); a manager gets 403 for every change; a name with a line break, nine signature lines or an empty new name are refused; one default; removing the default makes the first left the default; not seeded again. SND-2: a draft without the new placeholders goes out with exactly the built-in text, and the default is recorded; with placeholders the picked entry fills them on sending, from the copy taken at the pick (a later edit of the entry does not reach it); the mail holds no open placeholder; removing the entry leaves the sent message as it was; no pick after sending. SND-3: unknown placeholders are refused in templates; {{signature}} with an empty signature holds the message back (blocked, nothing in the mailbox); after the default gets a signature, a new draft goes out with it. SND-4: the thank-you after Accept has a template and takes the pick; the WhatsApp click records the entry in the audit; the name is not in the subject or the From header; a follow-up task carries its pick into the message. APP-53: entries in Settings with escaped values; the picker on a draft with the preview following the typing; switching keeps the typed text and is escaped; the sent text; WhatsApp with two entries opens a panel, focus in the text, a switch swaps name and signature but keeps an edit; the audit; English. |
| Web search provider (`extended20`, WS-1..9; unit `TestSearchProviderDefault`, `TestRedactURLs`; UI: APP-46; `E2E-SEC-2` now with a stored Brave key; spec SRC-34) | Simulators for Brave and Staan shaped like their documentation (`e2e/sim`, faults `badkey`, `quota`, `empty`, plus `429`, `500`, `timeout`); no real provider is called. Brave: documented address, `X-Subscription-Token` header only, `country=DE`, `search_lang=de`, results mapped, metered as brave. Staan: Bearer key, `market=de-de`, snippet mapped. Google unchanged when its key is set up and nothing chosen; a fresh installation is off. Each failure has its own code and HTTP status, with no query in errors or the integrations overview. A timeout is answered in under 15 s. Off or no key: no call and nothing metered. The daily limit and the budget stop the search before the call. Provider, key, budget and test are owner-only; the daily limit is open to managers; the state never shows a key. The settings test uses a fixed query without a name. In "Search outside too", a failing web search is one source's status and the others still answer. With Brave, role matching saves nothing and a person adds a chosen result to the pool; with Google, results are saved as before. UI: provider choice, key saved and not shown again, test passed and wrong-key messages in German, budget with a decimal comma, the role search message shown in the page, and manager read-only. |
| Live help: side panel, Guide me, What's new (UI: APP-56, APP-57, APP-58, APP-13 now per part; unit: TestMailHostReal; spec UI-8, UI-9) | The panel has What's new, Show me and Inner works and no sample-data scenario or reset; × (named, ≥ 24 px) and Esc close it with the focus back on the opener; it stays closed over page changes and reloads; at 390 px it starts closed and covers at most 60 %. Every Show me link marks one spot; Inner works shows 9 states read from the server and no key; `/api/connections` holds only six booleans or states, no host or key. Every What's new entry has an id, a date, German and English of at most 3 sentences, newest first; each link opens its page with the feature visible, in both languages; the dot and its screen-reader text go away once the tab was seen and stay away after a reload. Every tour step's page and card exist and one spot is marked, on an empty database and with three applications (then the pencil, Accept and WhatsApp buttons are the spots); × and Esc end the tour; applications, messages and candidates are the same before and after. "Simulated" stands on overview, pipeline and ads, below the real cards of Search and Metrics, and on the simulated Settings cards only | Made-up applicants from the simulator; no real service |
| The AI (Claude) (backend: E2E-AI-1..6 in `tests/backend/ai.spec.ts`; UI: AIU-1, AIU-2 in `tests/app/ai-ui.spec.ts`; Go: TestAICostAndErrors; spec AI-1..AI-6) | Simulator only, no real request: it answers like the current models (a thinking block first; text in one or two blocks) and has modes for every error answer (key wrong, no permission, no credit as 400 and 402, model not found, Console spend limit, overloaded with one retry, 500, no answer) and stop reason (refusal, max_tokens, empty, pause_turn), a slow mode and an injected action. E2E-AI-1: the test request as documented (x-api-key only, version header, adaptive thinking, low effort, 1,024 tokens, the fixed word), cost from usage per model, works while off, a key alone switches nothing on, model only from the list, audit. E2E-AI-2: each reason; error answers cost nothing, answered ones are billed; no key, no request. E2E-AI-3: thinking first and split text read whole; refusal, cut-off, empty, not JSON, wrong key, no credit fall back to the rules. E2E-AI-4: applicant text inside data markers that it cannot close; an answer with an action only makes a proposal (task, no send, no offer). E2E-AI-5: 8 parallel tests against a 3-cent limit: at most 2 requests, used ≤ limit; at the limit the tasks use the rules; a new month starts at zero. E2E-AI-6: manager refused on every change; the key in no answer, audit, usage or alert; removing the key. AIU-1: the card in German: real (no Simulated tag), eye, saved and never shown, off after saving, test result, model, limit, switch on, a no-credit reason, Inner works, remove. AIU-2: English, 390 px without sideways scrolling, manager sees the state with every control disabled. The full backend run (`./run.sh backend`) runs the @load tests alone at the end (E2E-OPS-7) | — |
| Replies: one warning mark beside the name for missing documents, contact and name, translated for English, tooltip on keyboard focus, 3:1 in every theme, 24 px (UI: APP-67; spec INB-23) | Test system |
| Replies: the Details column 16em, not wider than before at 1366 px (235 px), much narrower at 1920 px; the message in full on several lines (the last words of a 300-character text visible, a long link and address wrap); a text over 600 characters opens and closes with "Show more" by mouse and keyboard (aria-expanded), also in "Decided in recruiting.ki"; nothing sticks out, no sideways scrolling (UI: APP-68; spec INB-24) | Test system |
| Decided in recruiting.ki (spec INB-25; INB-13, 14, 18 changed): rejected, hired (by name and by a stage's type), in review, new, no status and an unknown custom stage; the stage changing both ways at the next read; our state, decisions and messages unchanged; "Back to the open list" with who, when and audit, surviving later reads, Undo; only for undecided ones from recruiting.ki; the waiting alert and the bell follow the open list, also old alerts without an id; the menu badge and the heading equal the open list; our own status with the stage there in the tooltip (keyboard, screen reader); the old filter and stored stage filters dropped; DE/EN; only GET to recruiting.ki (UI: APP-50, APP-54, APP-60, APP-69; API: E2E-RKS-6, E2E-RKS-7; Go: TestRkiDecidedRule, TestAlertsShownRkiDecided) | Test system, recruiting.ki simulator with made-up applicants |
| Message templates (spec SET-22; INB-11, INB-20 changed): the own tab and the old address; six ready-made kinds, three automatic; texts saved earlier taken over and used by automatic messages; the rules per kind (placeholders, links, HTML, length, "{{ name }}"); own templates (one language, edit, duplicate, delete asking first, restore a ready-made one); managers view and use only; own ones never sent automatically; DE and EN side by side with a live preview and marked placeholders; placeholder buttons at the cursor; empty values; Replies: preselected template, sender, subject, edit only this message, the opened text equals the panel's, the rejection changes no status, a too long email announced with Copy; Turn message into template: what our code removes is in no request, the answer checked (a hidden instruction adds no link, HTML or placeholder), the pasted text in no table, audit, storage or address, AI off, no key, limit, broken answer, a double click makes one request, English (UI: APP-47, APP-53, APP-63, APP-70; API: E2E-TPL-1..4 in `tests/backend/templates.spec.ts`; Go: TestTemplateRules, TestTemplateRedact) | Test system, AI simulator only |
| Mail as it really arrives (spec INB-27..29; `mailreal.spec.ts` E2E-MBX-4..7; `extended16` E2E-MBX-2 changed; unit: TestMailCharsets, TestMailShapes, TestMailMissingCV, TestMailAuto, TestMailNoPasswordNoLogin) | Through the real test mail server: a profession wrapped over two lines, a Gmail quoted reply with a wrapped "On … wrote:", windows-1252 and ISO-8859-1 names, subjects and bodies, Outlook HTML only with a "Von: … Gesendet:" block inside nested multipart, a PDF named with an umlaut (RFC 2231); "Lebenslauf folgt" without a file stays missing; a job portal's noreply application stays open with the applicant from Reply-To, a newsletter goes to "Automatic emails" and can be moved; a mail opened elsewhere first is read; a stop between fetch and store loses nothing and stores nothing twice; a refused login gives a clear state and one alert, never the password; without a password no login is tried and the worker waits longer after failures | Test system |
| Sending and replies, review fixes (spec MSG-9, MSG-10, INB-4; `mailreal.spec.ts` E2E-MSG-9/10; `backend` E2E-CON-5 changed; unit: TestReviewSendFixes, TestClassifyNotInterested) | A draft held by quiet hours stays a draft and is sent later; two clicks on a follow-up task send one message; no reminder after a reply; the opt-out link shows a page and only its button or a one-click unsubscribe opts out; the suppression list covers a second record; "nicht interessiert" is no interest; an open reminder task no longer stops the worker | Test system |
| Attachments and "Read CV" (spec INB-30, INB-31; `attachments.spec.ts` E2E-ATT-1..3; unit: TestCVClean) | Listed by name, type and size, never stored (a marker in the PDF is in no table); "Open" passes the same bytes as a download (attachment, nosniff, no-store, UTF-8 name), signed-in only, "gone" when the mail left the mailbox; "Read CV" only with the AI on and for a PDF, cost estimated before and counted after, the PDF sent unparsed as a document block, a hidden instruction in the CV changes nothing kept (no HTML, no birth date, family or email), suggestions are not applied by themselves, audit without content, deletable, gone with the application after the retention period; never read by a rule, the autopilot or a timer | Test system |
| Replies: the review block only when a reply waits (spec INB-26): hidden with no open reply, one visually hidden h1 first on the page; a logged reply that waits shows it at once; confirming the last one hides it again; "All replies" and "Log a reply" always there; English (UI: APP-71, APP-7) | Test system |
| Smart Google search and the comment (backend: E2E-SMART-1..7 in `tests/backend/smart.spec.ts` against the simulator's fake Anthropic server only: the request body holds only name, profession and town, the tool as documented, pause_turn sent back unchanged and at most three rounds, a search error inside a 200, an empty result, refusal, cut-off, an invented link dropped, a point about family dropped, script text kept as data, only a name gives no request, AI off, no key, limit reached, do-not-contact refused, a double click makes one request, the comment through accept, undo accept, export, deletion and retention; Go: TestSmartFilters; UI: APP-64..65: label, tooltip with cost, inert while the AI is off, escaped points, links without referrer, the name-sharing note, remove a point, Esc and focus, nothing saved without Save; APP-66 fails when an action name is registered twice; spec INB-22) | Test system |
| Discard a draft and undo an accept (backend: E2E-UND-1..4 in `tests/backend/undo.spec.ts`: discarded kept with who and when, never sent or drafted again, approve and discard at the same moment, undo with corrections kept and accept again, refusals for a sent thank-you, an edit, an appointment; Go: TestUndoAcceptSchema, every table with a candidate column is named; UI: UIU-10; spec HIL-12, INB-17) | Test system |
| Real UI use (UI: UIU-1..5 in `tests/app/ui-use.spec.ts`; crawl UIU-6, coverage UIU-7 in `tests/app/ui-crawl.spec.ts`, run together; spec UI-10, UI-11) | Made-up data from the test setup (`seed` in `tests/app/uihelp.ts`); any address outside the test stack gets a stand-in page. UIU-1: Esc closes the side panel after a real mouse click on plain text in it, on empty space in it, on the main page, with no click, with the focus on a nav button (its tooltip first), each also after a refresh; focus to the opener, or kept where the person works. UIU-2: the order filter box → correction form → panel, tour → panel, bell → panel (after a refresh), a question with Cancel → panel; typing in the correction form cancels it, typing elsewhere keeps the panel and the text. UIU-3: typed text, cursor and focus survive a refresh, a language change and a theme change; umlauts, long text, pasted line breaks (kept in a text area, dropped in a one-line field); Tab, Enter (new line in a text area, submit in a one-field form, search in the pool); a submitted form is empty again. UIU-4: Enter signs in; Space/Enter on the Show me icon (name, aria-expanded, 32 px, frame, tooltip); the theme icon's name in all 8 themes and both languages, Enter and Space switch it; Tab order; Enter on a sort header, Space on a filter checkbox. UIU-5: field and eye keep position and size on both clicks (sign-in and Settings, 1280 and 390 px, light and dark), SVG not emoji, cursor kept. UIU-6: every page and tab; one control per action, each on a fresh load; a visible change, a popup, dialog or file chooser counts; no page or console error; no failed API request unless listed. UIU-7: every action seen is clicked, named in a spec or listed; it reads the crawl record each page left for this run (also from the other instances of a parallel run) and fails if a page's record is missing, from another run or cut short. UIU-8: senders by mouse (default, removal cancelled with focus back, then confirmed). UIU-9: "Bewerbung von Hand eintragen" and "KI verwenden": the short name, the sentence as tooltip (hover and keyboard focus) and aria-description in both languages, the old words gone, a disabled switch names why (no key, owner only) | — |

| Accessibility of the live app (UIA-1.. in `tests/app/a11y.spec.ts`; spec UI-12, UI-13, UI-14) | Made-up data from the test setup. UIA-1 (one test per language; the sign-in page in the German one): the sign-in page and every page, sub tab, open section, expanded menu or popup and the row forms (correction, comment, Smart, WhatsApp) in German and English; every visible input, select and text area has a name from a label, aria-label or aria-labelledby (a placeholder or tooltip does not count) and axe finds no violation of its name rules (label, select-name, button-name, link-name, image and SVG names, document title). UIA-2: every visible button, link or tab whose text has no word or number has aria-label, aria-labelledby or screen-reader text, on every page with menus and forms open. UIA-3: skip link first and to the main content; page titles; overview tiles by Enter; page and side tabs with arrows, Home, End and one Tab stop; Search tabs have role tab; example chips, a person in Search (drawer gets the focus, Esc back to the name) and on the Pipeline board by Enter; a filter menu takes the focus and gives it back on Esc; the filter × and a message's × at least 24 px; alerts by keyboard with focus inside and back to the bell; messages in a live region, errors as alerts, still there after 6 s, a click beside them or on their text reaches the page below, closed by Enter on ×. UIA-4: by keyboard only (Tab, Enter, Space, arrows, Esc): sign in, Replies, the status filter, correct a name, accept, undo the accept, discard a draft, switch the AI off. UIA-5: axe colour-contrast on every page and page tab in all 8 themes and in high contrast light and dark, one test per theme (10 parts); each part checks that the list of themes still matches the app's. UIA-6: with nothing stored the sign-in page follows a dark browser before the page's scripts draw (no flash) and changes live; an old stored "light" is Automatic, a stored "paper" kept; the setting in German; Automatic with the chosen dark theme; picking the dark theme on screen keeps Automatic; the header button is an own choice that survives browser changes and a reload; high contrast Automatic follows forced colours, On and Off kept over a reload; the warning mark and the G visible in high contrast. UIA-7: 640 and 320 CSS px wide, every page and tab: no sideways scroll of the page or the main area, nothing beyond the window except inside a table's own scroll area | — |

#### Features of the live app and their tests (UI-10)

| Feature | Tests |
|---|---|
| Sign-in, eye on secret fields | APP-1, APP-35, UIU-4, UIU-5 |
| Header: logo link, Show me icon, theme icon, language, bell, Guide me | APP-51, APP-59, UIU-4, APP-56, APP-14, APP-58 |
| Side panel: What's new, Show me, Inner works, ×, Esc | APP-56, APP-57, UIU-1, UIU-2 |
| Guide me tour | APP-58, UIU-2 |
| Replies: applications, Source/Status columns, filters, pencil form, accept / not suitable / spam, WhatsApp, recruiting.ki, undo accept, Smart Google search, comment | APP-50, APP-54, APP-60, APP-64, APP-65, UIU-10, INB-10 test, APP-58, UIU-2, UIU-4, UIU-6 |
| Contact: people, approval (discard: UIU-10), follow-ups, templates, senders | APP-2, APP-47, APP-53, UIU-6, UIU-10 |
| Roles, matching | APP tests for roles, UIU-6 |
| Decisions, rules, autopilot, team | APP tests, UIU-6 |
| Usage, prices, invoice, log | APP tests, UIU-6 |
| Settings: AI (Claude): key, test, model, on/off, monthly limit | E2E-AI-1..6, AIU-1, AIU-2, UIU-6 |
| Settings: practice, logos, senders, mail links (Gmail or mail program), recruiting.ki, web search, publications, retention | APP-63, APP-45, APP-46, APP-51, APP-53, APP-55, APP-59, UIU-3, UIU-5, UIU-6 |
| Simulated pages and parts (overview, pipeline, ads, lower Search and Metrics, simulated Settings cards) | mock tests in `tests/mock`, APP-13, UIU-6 (every control does something, no error) |
| Every redraw keeps typing, cursor, focus and open sections | UIU-1, UIU-3 |

Not covered: arrow keys (no tab list or menu of the live app handles them yet: for fix 19 to 21); the content of external pages opened by links (Google, recruiting.ki, WhatsApp, calendar: only that they open); file choosers beyond the logo upload (APP-51, APP-59); screen-reader output itself (names and roles are checked, not speech).
| Publication sources (`extended25`, E2E-PUB-1..4; UI: APP-55, APP-17 still; unit: TestStripTitles, TestOpenAlexInst; spec SRC-35; E2E-PUB-1 also SRC-36: a removed hit stays stored as rejected and a new search does not bring it back) | The simulator answers like the services: OpenAlex at its own address (`/oa/authors`, today's fields, no old field), an HTML 404 for any other path, PubMed finds nobody with a title in the name, "zzlimit" answers 429. PUB-1: titles removed (the term sent), `tool` and user-agent generic, no Authorization, no email; hits "name_only" until confirmed; a new search keeps the confirmation; "not this person" removes it; audit; no name in the usage log; the state. PUB-2: OpenAlex employers from the list field; hits uncertain; 429 → "limit_reached", no results, the state says so; PubMed 429 → 502 with the reason. PUB-3: switches owner only, 0/1 only; off → not called, "off" (409 for a person's publications); not built sources cannot be switched; the test (owner) with "Robert Koch". PUB-4: the key owner only, sent only to OpenAlex, never in an answer, the state, the audit, the usage log or an error (429 and 500). APP-55: Settings without "live im Mock", state, test, switch on the server, key saved and cleared, "noch nicht verfügbar", limit note in outside search, "nur gleicher Name", confirm a person's publication, English, a manager cannot switch or test. |
| Settings tabs (UI: APP-45, APP-37) | recruiting.ki is its own tab next to Ads & Meta with its own address; a reload and a direct link open it; keyboard works; nothing shows above the tab row; the retention card shows only in Timers; while server data is still loading the tab is missing without errors and appears with the data; every button in the server-only tabs has a tooltip. |
| recruiting.ki connector (`extended15`, RKI-1..11; UI: APP-33, APP-34 settings card) | Key owner-only and never shown; applicants from `GET /candidates` become proposals with the source, not candidates; stored once across repeat reads, pages (250, 100 a page, `has_next`) and webhook; webhook answers the challenge and fails closed (no secret, wrong secret, unsigned, forged signature); owner registers the webhook through the API, secret stored and never shown, a key without `webhooks:manage` or `candidates:read` is told what it lacks; do-not-contact and known people respected; failing or refusing API does not block the inbox, error shown once, recovery on the next read; scheduled read (15 minutes, setting `rki_sync_minutes`) |
| Mailbox applications (`extended16`, MBX-1..3) | Unknown sender becomes a proposal with subject, sender, MIME text and attachment names (content not read); known candidates' mail stays a reply; bounces and automatic or bulk mail are skipped; agency pitch told apart; setting `mailbox_applications` turns it off |
| Unsolicited applications in the mock (`ui.spec`, UI-APP-1..3) | Five fictional messages on the Replies page as proposals (kind, profession, fitting role, missing documents); the model's view has no name or address; accept creates the candidate (state applied) and only drafts the thank-you, a person sends it; spam keeps no text; a known person goes to duplicate review; a pasted or example message is read, added and metered |
| Job ad channels and recruiting.ki in the mock (`ui.spec`, UI-SET-POST, UI-SET-RKI) | Indeed, StepStone and Google Jobs (free, not Google Ads) can be switched and tested, other boards are examples and not a confirmed list; recruiting.ki connects without keeping the key, applicants arrive by fetch and by a simulated webhook as proposals on the Replies page, none twice, nothing created until a person accepts |
| Phase D, real services (`tests/real`) | 5 tests, skip without keys: real model classify and score, real Google search, PubMed, one WhatsApp template to your own number. Run with `./run.sh real` |
| Backup and restore (`./run.sh backup`, `scripts/backup-restore.sh`) | BKP-1/2 done: data written, Litestream replicates to an S3 bucket, the app volume is deleted, the database is restored into a fresh volume, the app starts on it and holds all candidates, the do-not-contact state, the stored secret and the audit log, and accepts new data. Passed on the EC2 |
| Not yet | recruiting.ki against the real API (check assumed field names, then a real key), reading a CV with the real model (the simulator stands in), the channel rule in the send guard (spec section 7: no first cold call to a private number), E2E-OPS-5 (Caddy on a real host), E2E-OPS-7/8 (load), real vault, SMTP login against a server that enforces it |

Run on the EC2 test host (8 CPU, 30 GB): all phases, 290 tests, 1.7 minutes.
