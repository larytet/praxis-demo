# praxis-demo


## Outbound engine walkthrough

Interactive mock (EN/DE) of an AI outbound sales platform, with a guided tour and the data sources for each step: `outbound-engine/index.html`.
On GitHub Pages: https://larytet.github.io/praxis-demo/outbound-engine/

## Recruiting engine mock

Interactive mock (DE/EN, light and dark theme, light by default) of the hiring pipeline for a medical practice: roles, settings and integrations, search and match, contact and follow-up, replies, decisions and learned automation, usage and billing. Sample data only, state in the browser (localStorage). Spec: `SYSTEM-REQUIREMENTS.md`.
On GitHub Pages: https://larytet.github.io/praxis-demo/recruiting-engine/
The mock also shows unsolicited applications (a simulated reader proposes, a person decides), a simulated recruiting.ki connection and the job ad channels (Indeed, StepStone, Google Jobs). See spec sections 1.1, 5.5.1, SET-16 and SET-17.

## Backend (Go, SQLite) and tests

The mock above is static. The backend in `backend/` is the real engine: Go (standard library plus `modernc.org/sqlite`), one process for the API and the background worker, one SQLite file. Design: `docs/DESIGN.md`. Test plan: `docs/TEST-PLAN.md`. Work order and open items: `docs/IMPLEMENTATION-PLAN.md`.

### Run the tests

Needs Docker with the compose plugin. The same commands work on a laptop and on an EC2 host.

```bash
cd e2e
./run.sh mock                    # mock UI tests (Playwright), no backend needed
./run.sh backend                 # everything: mock UI, simulators, backend API, email
./run.sh backend --grep @smoke   # a subset
```

The report is written to `e2e/report/index.html`. External services are simulated (`e2e/sim`: Google, Meta, LinkedIn, job boards, WhatsApp) and email uses GreenMail. Nothing real is called.

Backend unit tests (Go 1.27.5 or newer, as in `backend/go.mod`): `cd backend && go test ./...`

On a fresh EC2 test host, `e2e/scripts/ec2-prep.sh` installs Docker and **deletes all kind clusters and prunes all unused Docker data on that host**. Use it only on a throwaway machine.

### Simulators and real services

The external APIs are simulated by `e2e/sim` (one Node image, no dependencies): web search (Google, Brave, Staan), Meta ads and lead webhook, WhatsApp, LinkedIn, job boards, the LLM (Anthropic Messages API shape), Google Calendar, a contract vault, a physician register and PubMed/OpenAlex. Two layouts:

- `./run.sh backend` runs one shared simulator container.
- `SIMS=split ./run.sh backend` runs **one container per service** (`e2e/docker-compose.sims.yml`), each with its own host name like a real API. `e2e/sims-pod.yaml` is the same set as one Kubernetes/podman pod (`podman play kube e2e/sims-pod.yaml`).

Metrics: `GET /api/metrics` (response time per integration and per person, contact accuracy per source; funnel, response rate, reply timing, source quality, accept rate per kind of suggestion; edits are split into minor, up to 20 % of the words changed, and major).

Duplicate second opinion: `POST /api/duplicates/ai-review {id?}` asks the model about open "possible" pairs (one pair, or up to 20 not yet reviewed) and stores `ai_verdict` (same, different, unsure) and `ai_reason` next to the rule verdict. It needs `use_llm`, is metered, sends only profile fields (never email, phone number or id), drops answers that are not valid, and never merges or closes a pair: a person decides.

Contact waterfall (SET-9, CON-10): `POST /api/candidates/:id/find-contact` tries email finder, phone directory and places in the order of the setting `waterfall_order` (default `emailfinder,phonedir,places`), accepts a step only at `waterfall_min_quality` (default 60) and stops at the first hit unless `waterfall_stop` is `all`. A hit replaces a bounced address, sets the verified flag only when the finder says "valid", closes the verification task and returns the person to matched; a landline number is stored as a note because it is no channel. Each step is metered (`emailfinder` 3 cents, `phonedir` 1 cent per call, places counts as `google`). New services: `EMAILFINDER_BASE`, `PHONEDIR_BASE` (simulated in compose and in the pod; the real phase has no provider configured for them yet).

Web search provider (SRC-34): Settings → Web search. The owner picks Brave, Staan, Google or off, stores the key (encrypted, never shown again) and sets a daily limit and a monthly budget. `GET /api/websearch` shows the state without keys; `POST /api/websearch/test {provider}` (owner) runs one fixed query. Keys are kept as `BRAVE_API_KEY`, `STAAN_API_KEY` or `GOOGLE_KEY` + `GOOGLE_CX`. The source `google` in the outside search and in `POST /api/search` stands for the chosen provider. A fresh installation has web search off. Brave's terms forbid storing results, so with Brave or Staan, "Find candidates" shows people and saves nothing; a person adds the ones they choose.

Practice name and logos (SET-19): Settings → Praxis (owner); several logos, one active, up to 2 MB each. A server can set defaults outside git:
`PRACTICE_NAME=...` in `deploy/.env`, and `PRACTICE_LOGO_FILE=/branding/logo.png` with the file in
`deploy/branding/logo.png` (mounted read-only). A name saved in Settings wins over the default; the default logo becomes the first logo once, when there is none.

WhatsApp button (INB-11): an application carries `wa_number` (international digits of a mobile number from the corrected contact; empty for a landline, an unclear number or the do-not-contact list) and `lang`. The Replies page opens `wa.me` with a short suggested text; the app sends nothing. `POST /api/applications/:id/whatsapp-opened` records "WhatsApp opened" in the audit with the id only.

Search outside the pool: `POST /api/search/external {q, sources: [google|publications|linkedin|jobboards|registers] or "all", prof, preview, approved}` runs the sources in parallel and returns per-source status (ok, error, timeout, not_supported with the reason), merged results with badges, and the cost estimate; nothing is saved. `preview: true` only prices it. `POST /api/search/external/add {items, role_id}` adds results a person chose (the role selected in the search is assigned) and starts the information-duty clock (`info_duty_days`, default 30; `GET /api/information-duty`; the first message counts as the information given; `POST /api/candidates/:id/information-given`). `POST /api/saved-searches/:id/notify {on}` makes a saved search alert (kind `saved_search_new`) when new people match it. `GET /api/positions/:id/search-prefill` and `POST /api/search/to-role {q}` connect searches and roles. LinkedIn candidate search is reported as not supported (partner program only), as the real API does.

Profile and radius: candidates carry title, specialty, employer, workplace town, languages, own practice (yes, no, unknown) and notes (`POST /api/candidates`, `POST /api/candidates/:id/update`). `GET /api/candidates` also takes `specialty` (several, comma or "oder"), `own_practice` (any, exclude, only), `near` + `radius_km` (distance from town to town, labelled "workplace"; people with an unknown town are only returned, tagged, with `include_unknown=1`), and `defaults=1` with `role` to apply the radius, centre and own-practice rule of the role. `GET /api/search/parse?q=` turns text such as "Fachärzte für Innere Medizin oder Allgemeinmedizin im Umkreis von 20 km um Mönchengladbach ohne eigene Praxis" into filters and chips. `GET /api/places` lists the towns with coordinates.

Duplicates (SRC-5): every new candidate is compared with the pool (shared email or phone, the same name in any order, shared name parts, same sound). `GET /api/duplicates` is the review queue (both profiles, verdict likely or possible, a reason that names what agrees and what conflicts), `POST /api/duplicates/:id/decide {decision: merge|different, keep: a|b, take: {field: "other"}}`, `POST /api/duplicates/:id/unmerge`, `POST /api/duplicates/scan`. Nothing is merged without a person. The comparison is rule-based today; a language-model comparison can replace it (it would be metered).

Candidate pool: `GET /api/candidates` takes `prof`, `state`, `source` (prefix), `verified=1`, `min_score`, `role`, `sort` (name, score, -score, created, state, source) and `q` for free text (umlauts, ß, titles, one typo and synonyms folded; every word must match; the fields that matched are returned and do-not-contact people come back with `selectable: false`). Saved searches (`/api/saved-searches`, `/use`, `/default`, settings `default_search` most_used|recent|none and `saved_search_order`), `GET /api/search/history`, `POST /api/candidates/bulk {action: approve|park|reject, ids}`.

Search cost: `POST /api/search` takes `q` or `queries` (up to 100). More than one query whose estimated cost is above `search_approval_cents` (default 10) is refused with 409 `approval_required` until the request says `approved: true`. Per-provider `daily_calls_<provider>` and `budget_cents_<provider>` limits stop a call before it is made. `GET /api/integrations` shows price, limits, usage, last error and a health state derived from the last call (not a probe).

After the decision (5.9): `POST /api/candidates/:id/aftercare {stage, start_date, notice_until}` (needs an accepted offer; stages contract_signed, notice, preboarding, started), `GET /api/aftercare`, onboarding checklist (`/api/candidates/:id/onboarding`), talent pool (`POST /api/candidates/:id/talent-pool {consent: true, months}`, owner only, consent required, 12 months by default and at most 24). Reminders are tasks for a person (`notice_contact` every `notice_reminder_days`, default 14; `talent_recontact` every `talent_recontact_months`, default 6); nothing is sent automatically.

Data rules: `GET /api/candidates/:id/export` (everything about one person, owner, audited), `POST /api/candidates/:id/reject` (owner; the person is deleted after `retention_months`, default 6), `DELETE /api/candidates/:id` (erasure), `DELETE /api/decisions` (owner; decisions also expire after `decision_retention_months`, default 24). Retention runs with every tick; the audit row keeps only the id.

Bounces: a delivery-failure notice in the mailbox (sender mailer-daemon or postmaster, or a delivery-status report) is not treated as a reply. The failed address is found in the notice, the person moves to `invalid_contact` with a verify task and an alert, and it counts against the source.

Sources: a source whose contact data is poor (default: fewer than 60 % usable after at least 5 people reached; settings `source_min_sample`, `source_min_accuracy`) raises one alert. The owner can pause it (`POST /api/sources/pause {source, on}`); new people from a paused source are refused with 409 `source_paused`.

Rule statistics: `GET /api/rules/stats` (handled, overridden, errors, minutes saved per rule; autopilot totals).

Autonomy: rule levels 1 manual, 2 draft ready (one click), 3 pre-approved batch (`POST /api/tasks/approve-batch`), 4 automatic with undo window. The owner can switch on an **autopilot** (`POST /api/autopilot {on, limit, min_score}`, off by default): it sends first messages for matches at or above the minimum score (default 85) after the undo window, follows up and applies clear replies, up to a daily limit (default 20), never during quiet hours, never for do-not-contact, and the kill switch stops it. Offers, contracts, rejections and deletions are always manual.

Users: `OWNER_TOKEN` and `MANAGER_TOKEN` create the first two users; after that the owner adds named people (`POST /api/users`, token shown once, `disable`, `rotate`). Every action in the audit log and in decision memory carries the person. After `AUTH_FAIL_LIMIT` (default 30) failed logins per minute an address gets 429; behind Caddy `TRUST_PROXY=1` makes this use the real client address.

Mail uses TLS: `SMTP_TLS=starttls|implicit`, `IMAP_TLS=1`, with `SMTP_USER/PASS` and `IMAP_USER/PASS`; certificates are verified (`TLS_INSECURE=1` exists for the self-signed test server only). Message texts can be edited by the owner (`PUT /api/templates/first|follow/de|en`, placeholder `{{name}}`); the opt-out link is always added by the engine.

Webhooks from Meta and WhatsApp must carry a valid `X-Hub-Signature-256` when `APP_SECRET` is set. Provider keys can live in `.env` or be stored encrypted (AES-256-GCM under `MASTER_KEY`) with `PUT /api/secrets/NAME`; they are never returned by the API.

Every provider base URL is an environment variable (`LLM_BASE`, `GOOGLE_BASE`, `CALENDAR_BASE`, `VAULT_BASE`, `REGISTERS_BASE`, `PUBMED_BASE` (or the older `PUBLICATIONS_BASE`), `OPENALEX_BASE`, …), so the same backend talks to a simulator or to the real service. When you have API keys, copy `e2e/.env.real.example` to `e2e/.env.real`, fill in what you have and run:

```sh
cd e2e && set -a && . ./.env.real && set +a && ./run.sh real
```

Tests in `e2e/tests/real` skip themselves when their key is missing and cap spending with per-provider budgets. Mail always goes to GreenMail, never to real addresses. The model is switched on with the setting `use_llm=1` (a key or `LLM_BASE` must exist); if the model fails, classification falls back to the built-in rules.

### Backup and restore test

`cd e2e && ./run.sh backup` runs the app with Litestream against an S3-compatible bucket, deletes the app volume, restores the database from the bucket into a fresh volume and checks that candidates, the do-not-contact state, the stored secret and the audit log are back. It is a separate compose file (`docker-compose.backup.yml`) because it stops and removes volumes.

### The backend-connected UI (`app/`)

`app/` is a clone of the mock, wired to the backend. `recruiting-engine/` (the GitHub Pages mock) is left untouched. In `app/`, **Contact (people, register check, publications, appointments), Roles (details and candidate matching), Replies, Decisions & rules (including the AI-model switch), Contracts (owner only) and Usage** read and write through the API (`app/backend.js`). The Settings page has a real tab, recruiting.ki (key, test, webhook, read interval; `app/backend2.js`), and the data retention period in the Timers tab. The other pages (overview, search, ads, interview to start, metrics, the rest of settings) are still the simulated mock and say so on screen. Open it at `/app/` on the same host as the API and sign in with the owner or manager token. Behind Caddy `/` redirects there. On GitHub Pages `app/` has no backend, so use it only with a running backend.

### Run the backend locally

```bash
cd backend
TEST_MODE=1 DB_PATH=/tmp/app.db go run .     # API at http://localhost:8080, tokens: owner-token / manager-token
# the UI needs the same origin as the API; easiest is the compose stack in e2e/ or deploy/
```

`TEST_MODE=1` enables the test clock and reset endpoints (and the clock buttons in the UI). Never set it in production. Without it, `OWNER_TOKEN` and `MANAGER_TOKEN` are required; they are read from the environment on every start, so rotating a token means editing `.env` and restarting.

### Deploy on one VPS (Hetzner CX22 or similar)

Status: written, **not yet tested on a real VPS**. Details and reasoning: `docs/DESIGN.md`, section 5.

```bash
# on the server (Ubuntu, Docker installed, DNS A record pointing to it)
git clone git@github.com:larytet/praxis-demo.git && cd praxis-demo/deploy
cp .env.example .env            # set DOMAIN, TLS_ARG (ACME email), the three tokens, SMTP/IMAP, bucket keys
docker compose up -d --build    # Caddy (TLS), app, Litestream backup to an EU bucket
curl https://$DOMAIN/healthz
```

Note: `.dev` domains are on the browsers' HSTS preload list, so they only work over HTTPS. For a host without a public name (a trial), set `TLS_ARG=internal` in `.env`: Caddy then issues a self-signed certificate and the browser shows a warning you can click through.

Before real candidate data goes in: EU hosting and a processing agreement, a restore test of the Litestream backup, an SMTP/IMAP setup with TLS and login (the built-in mail client has none yet), the legal checks in the spec (section 7), and the firewall rules (only 22, 80 and 443).
