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

### Run the backend locally

```bash
cd backend
TEST_MODE=1 DB_PATH=/tmp/app.db go run .     # http://localhost:8080, tokens: owner-token / manager-token
```

`TEST_MODE=1` enables the test clock and reset endpoints. Never set it in production. Without it, `OWNER_TOKEN` and `MANAGER_TOKEN` are required.

### Deploy on one VPS (Hetzner CX22 or similar)

Status: written, **not yet tested on a real VPS**. Details and reasoning: `docs/DESIGN.md`, section 5.

```bash
# on the server (Ubuntu, Docker installed, DNS A record pointing to it)
git clone git@github.com:larytet/praxis-demo.git && cd praxis-demo/deploy
cp .env.example .env            # set DOMAIN, the three tokens, SMTP/IMAP, bucket keys
docker compose up -d --build    # Caddy (TLS), app, Litestream backup to an EU bucket
curl https://$DOMAIN/healthz
```

Before real candidate data goes in: EU hosting and a processing agreement, a restore test of the Litestream backup, an SMTP/IMAP setup with TLS and login (the built-in mail client has none yet), the legal checks in the spec (section 7), and the firewall rules (only 22, 80 and 443).
