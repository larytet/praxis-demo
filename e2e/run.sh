#!/usr/bin/env bash
# Usage: ./run.sh mock|backend [playwright args, e.g. --grep @smoke]
set -euo pipefail
cd "$(dirname "$0")"
phase="${1:-mock}"; shift || true
mkdir -p report
export PHASE="$phase"
dc="docker compose -f docker-compose.e2e.yml --profile $phase"
trap '$dc down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
$dc build
$dc run --rm e2e npx playwright test "$@"
echo "Report: $(pwd)/report/index.html"
