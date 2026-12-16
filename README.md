# praxis-demo


## Outbound engine walkthrough

Interactive mock (EN/DE) of an AI outbound sales platform, with a guided tour and the data sources for each step: `outbound-engine/index.html`.
On GitHub Pages: https://larytet.github.io/praxis-demo/outbound-engine/

## Recruiting engine mock

Interactive mock (DE/EN, light and dark theme, light by default) of the hiring pipeline for a medical practice: roles, settings and integrations, search and match, contact and follow-up, replies, decisions and learned automation, usage and billing. Sample data only, state in the browser (localStorage). Spec: `SYSTEM-REQUIREMENTS.md`.
On GitHub Pages: https://larytet.github.io/praxis-demo/recruiting-engine/

## Backend (Go, SQLite) and tests

The mock above is static. The backend in `backend/` is the real engine: Go (standard library plus `modernc.org/sqlite`), one process for the API and the background worker, one SQLite file. Design: `docs/DESIGN.md`. Test plan: `docs/TEST-PLAN.md`.

### Run the tests

Needs Docker with the compose plugin. The same commands work on a laptop and on an EC2 host.

```bash
cd e2e
./run.sh mock                    # mock UI tests (Playwright), no backend needed
./run.sh backend                 # everything: mock UI, simulators, backend API, email
./run.sh backend --grep @smoke   # a subset
```

The report is written to `e2e/report/index.html`. External services are simulated (`e2e/sim`: Google, Meta, LinkedIn, job boards, WhatsApp) and email uses GreenMail. Nothing real is called.

Backend unit tests (Go 1.23 or newer): `cd backend && go test ./...`

On a fresh EC2 test host, `e2e/scripts/ec2-prep.sh` installs Docker and **deletes all kind clusters and prunes all unused Docker data on that host**. Use it only on a throwaway machine.

### Simulators and real services

The external APIs are simulated by `e2e/sim` (one Node image, no dependencies): Google search, Meta ads and lead webhook, WhatsApp, LinkedIn, job boards, the LLM (Anthropic Messages API shape), Google Calendar, a contract vault, a physician register and PubMed/OpenAlex. Two layouts:

- `./run.sh backend` runs one shared simulator container.
- `SIMS=split ./run.sh backend` runs **one container per service** (`e2e/docker-compose.sims.yml`), each with its own host name like a real API. `e2e/sims-pod.yaml` is the same set as one Kubernetes/podman pod (`podman play kube e2e/sims-pod.yaml`).

Every provider base URL is an environment variable (`LLM_BASE`, `GOOGLE_BASE`, `CALENDAR_BASE`, `VAULT_BASE`, `REGISTERS_BASE`, `PUBLICATIONS_BASE`, …), so the same backend talks to a simulator or to the real service. When you have API keys, copy `e2e/.env.real.example` to `e2e/.env.real`, fill in what you have and run:

```sh
cd e2e && set -a && . ./.env.real && set +a && ./run.sh real
```

Tests in `e2e/tests/real` skip themselves when their key is missing and cap spending with per-provider budgets. Mail always goes to GreenMail, never to real addresses. The model is switched on with the setting `use_llm=1` (a key or `LLM_BASE` must exist); if the model fails, classification falls back to the built-in rules.

### The backend-connected UI (`app/`)

`app/` is a clone of the mock, wired to the backend. `recruiting-engine/` (the GitHub Pages mock) is left untouched. In `app/`, **Contact, Replies, Decisions & rules and Usage** read and write through the API (`app/backend.js`). The other pages (overview, roles, search, ads, interview to start, contracts, metrics, settings) are still the simulated mock and say so on screen. Open it at `/app/` on the same host as the API and sign in with the owner or manager token. Behind Caddy `/` redirects there. On GitHub Pages `app/` has no backend, so use it only with a running backend.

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
