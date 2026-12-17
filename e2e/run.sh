#!/usr/bin/env bash
# Usage: [SIMS=split] ./run.sh mock|backend|real|backup [playwright args, e.g. --grep @smoke]
set -euo pipefail
cd "$(dirname "$0")"
phase="${1:-mock}"; shift || true
if [ "$phase" = backup ]; then exec ./scripts/backup-restore.sh; fi   # backup/restore test: its own compose file
mkdir -p report
export PHASE="$phase"
files="-f docker-compose.e2e.yml"
# SIMS=split: one simulator container per external service instead of one shared container
[ "${SIMS:-}" = split ] && files="$files -f docker-compose.sims.yml"
profile="$phase"
# real: final integration tests against real providers (keys from the environment, see .env.real.example)
if [ "$phase" = real ]; then files="$files -f docker-compose.real.yml"; profile=backend; fi
dc="docker compose $files --profile $profile"
trap '$dc down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
$dc build
$dc run --rm e2e npx playwright test "$@"
echo "Report: $(pwd)/report/index.html"
