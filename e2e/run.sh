#!/usr/bin/env bash
# Usage: [SIMS=split] [E2E_INSTANCES=1|2|3] ./run.sh mock|backend|real|backup [playwright args, e.g. --grep @smoke]
# The full backend run (no args) uses E2E_INSTANCES test instances side by side (scripts/parallel.sh); with args it is one instance.
set -euo pipefail
cd "$(dirname "$0")"
phase="${1:-mock}"; shift || true
if [ "$phase" = backup ]; then exec ./scripts/backup-restore.sh; fi   # backup/restore test: its own compose file
# the full backend run on several instances side by side (task 34); E2E_INSTANCES=1 keeps the single run
if [ "$phase" = backend ] && [ $# -eq 0 ] && [ "${E2E_INSTANCES:-3}" != 1 ]; then exec ./scripts/parallel.sh; fi
mkdir -p report
export PHASE="$phase"
export RUN_ID="${RUN_ID:-$(date -u +%Y%m%dT%H%M%S)-$$}"   # marks the crawl records of this run (UIU-7)
rm -rf report/crawl 2>/dev/null || true
files="-f docker-compose.e2e.yml"
# SIMS=split: one simulator container per external service instead of one shared container
[ "${SIMS:-}" = split ] && files="$files -f docker-compose.sims.yml"
profile="$phase"
# real: final integration tests against real providers (keys from the environment, see .env.real.example)
if [ "$phase" = real ]; then files="$files -f docker-compose.real.yml"; profile=backend; fi
dc="docker compose $files --profile $profile"
trap '$dc down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
$dc build
if [ "$phase" = backend ] && [ $# -eq 0 ]; then
  # the full backend run: the load tests (@load) run alone at the end, so other suites' CPU load does not decide their timing (E2E-OPS-7)
  rc=0
  $dc run --rm e2e npx playwright test --grep-invert @load || rc=$?
  echo "== load tests, alone =="
  $dc run --rm e2e npx playwright test --grep @load --reporter=list || rc=$?
  echo "Report (all but the load tests): $(pwd)/report/index.html"
  exit $rc
fi
$dc run --rm e2e npx playwright test "$@"
echo "Report: $(pwd)/report/index.html"
