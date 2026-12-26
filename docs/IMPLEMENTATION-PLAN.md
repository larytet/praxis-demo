# Implementation plan: recruiting engine

Status: 24 Dec 2026. Spec: `SYSTEM-REQUIREMENTS.md`. Design: `docs/DESIGN.md`. Tests: `docs/TEST-PLAN.md`.
This plan says what is built, what comes next, in which order, and what waits for other people.
Update it when a work package (WP) is finished: move it to section 1 with the test that proves it.

## 1. Where we are

| Area | What exists | Proof |
|---|---|---|
| Mock (GitHub Pages) | Every page of the hiring flow, DE/EN, themes, fictional data, simulated clock; unsolicited applications (simulated reader), simulated recruiting.ki connection, job ad channels (Indeed, StepStone, Google Jobs) | Phase A, 90 tests |
| Backend core | Go + SQLite (18 migrations), named users and tokens, send guard, timers and follow-ups, decision memory, suggestions, rules with undo window and levels 1 to 4, autopilot, kill switch, audit log, metering with budgets and invoice check, opt-out and do-not-contact, deletion and retention, aftercare, offers, scorecards, eligibility | Phase B, about 160 tests, Go unit tests |
| Replies | Classification by rules or model, a person confirms every class by default, an owner rule can apply a confident class | `extended`, `extended6` |
| Pool | Free-text search, filters, profile, radius from a town, saved searches with alerts, duplicate detection and review, model second opinion on a pair | `extended9` to `extended11`, DUP-AI |
| Outside search | Google, publications, LinkedIn, job boards, registers in parallel; per-source status, cost preview and approval, results saved only when a person adds them, information-duty timers | `extended12` |
| Contact data | Waterfall: email finder, phone directory, places; quality threshold; a bounced address is replaced | `extended13` |
| recruiting.ki connector | Matches the vendor's API reference (26 Dec 2026): `GET /candidates` with `has_next`, webhook registered through the API with challenge and HMAC signature, secret stored encrypted; key as an encrypted secret, read on a schedule (15 min), source on every proposal, stored once, errors name the missing permission; Postman collection in `docs/vendor/recruitingki/`. **Assumed:** timestamp header and event body | `extended15` (RKI-1..8), APP-33 |
| Mailbox applications | Mail from unknown senders becomes a proposal (subject, MIME text, attachment names), automatic mail and bounces skipped, stored once | `extended16` |
| Unsolicited applications | `POST /api/applications/inbound`: read by model or rules, proposal only, accept drafts the thank-you, retention, known people, do-not-contact, waiting alert | `extended14`, APP-32 |
| UI on the backend (`app/`) | Clone of the mock wired to the API: contact, replies, decisions, usage, search page, saved searches, applications | Phase C, 33 tests |
| Simulators | One Node image for 12 services (google, meta, whatsapp, linkedin, job boards, model, calendar, vault, registers, publications, email finder, phone directory), fault modes, one container per service or a pod | compose files in `e2e/` |
| Deployment | Caddy (TLS), app, Litestream; trial EC2 redeployed earlier (commit before the latest) | smoke checks |
| Operations | Backup and restore with Litestream; load test | `./run.sh backup`, OPS-7..9 |

## 2. Work packages (next), in order

Size: S = under a day, M = a few days, L = a week or more. "Blocked" means someone else must act first.

| WP | Goal | Depends on | Size | Test | State |
|---|---|---|---|---|---|
| WP1 | Redeploy the trial host with the latest commit and run the smoke checks | The trial EC2 is up | S | smoke curl checks, `tests/app` against the node | open (host was unreachable at the last check) |
| WP2 | **recruiting.ki connector** (spec SET-16, INB-8): simulator, adapter, webhook, key as a secret, source on the proposal, nothing created before accept | Done and checked against the vendor's reference (26 Dec 2026). **Still needed:** a real key (read-only `candidates:read` for polling; `webhooks:manage` only to register the webhook), the vendor's terms, and one real test event to confirm the timestamp header and the event body | M | RKI-1..8, APP-33 | **done; real key open** |
| WP3 | **Mailbox polling** for the practice's application address (IMAP), same entry point as a pasted message | None | M | MBX-1..3 | **done** (attachments: names only, WP5) |
| WP4 | **Channel rule in the send guard**: which channels a first cold contact may use (spec section 7) | A decision with a lawyer (open question 21) | S to M | guard tests: blocked reason per channel | blocked |
| WP5 | **Reading attachments**: text from a CV or certificate, only what the proposal needs, then deleted with the application | A privacy decision (what may be read and kept) | M | INB tests with sample files | open, decision first |
| WP6 | **Real-service phase**: keys for the model, Google search, WhatsApp number; choose and wire a provider for the email finder and the phone directory; add a small model eval set | Keys in `e2e/.env.real` (never in chat), provider choice | S per service | `./run.sh real` | blocked on keys |
| WP7 | **Real VPS**: Caddy on a real domain, real backup and restore on Hetzner, OPS-5 | A server and a domain | S to M | OPS-5, `./run.sh backup` on the host | blocked |
| WP8 | **Legal review**: cold-contact channels, legal basis and information duty, retention of applications (default 6 months), data processing agreement, AI Act duties, who is controller | A lawyer; the practice owner | external | not automated | open |
| WP9 | **Manual LinkedIn and XING route**: paste a profile into the outside search, save it to the pool with the right source badge and the information duty | None | S | EXT tests | open |
| WP10 | **Wire the remaining pages of `app/`** (overview, ads, pipeline, settings) to the backend | None | M | APP tests | open |
| WP11 | **A shorter path for daily use** (hypothesis: three screens, "who needs an answer today") | Validate with the practice first (spec section 10, questions 17 and 18) | M | UI tests | on hold, validate first |
| WP12 | **Fix the known mock defects**: contrast (NAV-7), page width on a phone (NAV-9), phone menu (UI-MOB) | None | S | the three tests turn green | open |
| WP13 | **Test hygiene**: OPS-7 limit per host, retry policy review | None | S | OPS-7 on the reference host | open |
| WP14 | **Meta direct, optional**: lead webhook and comment centre first, campaigns later | Verified business, practice-owned ad account, app review; a decision that the existing system is replaced or complemented (ADS-13) | L | simulator first, then a test account | on hold |

## 3. Suggested order

1. **Now, without anyone:** WP1 (when the host is up), WP12, WP13, WP9, WP10. (WP2 and WP3 are done against simulators.)
2. **Next:** check WP2's assumptions against the real API reference when the key arrives.
3. **In parallel, outside the code:** WP8 (lawyer) and the questions to the practice (spec section 10). The answers set WP4, WP5, WP11 and the defaults of the guard.
4. **When keys or a server arrive:** WP6, then WP7.
5. **Only if wanted:** WP14.

Critical path to a pilot with real data: WP8 (legal basis and retention) → WP2 or WP3 (people arrive) → WP6 (real model) → WP7 (real host).

## 4. Waiting on people

| What | From whom | Needed for |
|---|---|---|
| API key and terms of the existing recruiting software | the practice's media officer | WP2 |
| Model key, Google search key, WhatsApp test number | the project owner | WP6 |
| Provider for email finder and phone directory | the project owner | WP6 |
| A server and a domain | the project owner | WP7 |
| Legal answers on channels, retention, processor role | a lawyer | WP4, WP5, WP8 |
| Which roles first, which sources, application volume, who answers replies | the practice owner | WP11, defaults |
| Decision: complement or replace the existing ad system | the practice owner | WP14 |

## 4a. Where tests run

- Local Docker (`cd e2e && ./run.sh backend ...`): everything, including `tests/app`.
- Shared test host `agents-01-ny5` (rootless Podman, no Go): `tests/backend` run there (copy the repo to a private directory, replace the tmpfs option `uid=10001` by `mode=1777`, keep the fixtures). The `tests/app` UI suite does not pass on that host (sign-in error not shown; not analysed yet), so run it locally. Do not prune images or volumes on shared hosts.

## 5. Rules for every work package

- Work in steps: one step, its tests, one commit, one push. A work package ends with tests that pass in `./run.sh backend` (and `./run.sh mock` when the mock changes) and a line in the test-plan status table.
- Every new requirement gets a spec ID before code. The spec, the design and the test plan change in the same commit as the code.
- Nothing is sent, created as a candidate, deleted or paid for without a person, unless an owner rule says so (spec 4.5). A new feature starts as a proposal.
- No real service is called by the suite. Real calls only in `./run.sh real`, with keys from `e2e/.env.real`.
- The mock in `recruiting-engine/` changes only when the owner of the project asks for it.
- No names of real people or their company in the repository.

## 6. Risks

| Risk | Handling |
|---|---|
| A competing product ships proactive search ("AI Headhunter" is announced) | Keep the differences that matter: register checks, German specifics, duplicate review, information duty, a person approves every first message. Watch the vendor's announcements |
| The vendor's terms forbid using its API next to a competing tool | Read the terms before WP2; ask the practice |
| Cold contact is judged unlawful in some channels | WP4 and WP8 before any real outreach; start with the safest channels |
| Meta approval takes weeks or fails | WP14 stays optional; the existing system keeps running the ads |
| Real model answers differ from the stub | Eval set in WP6; the person-confirms-every-class default stays |
| SQLite single writer under real load | Load test on the reference host (WP13); move to Postgres only if needed (design D2) |
