#!/usr/bin/env bash
# The full backend run on several test instances at once (task 34). Usage: [E2E_INSTANCES=2|3] scripts/parallel.sh
#   Each instance is its own compose project (praxis-e2e-<run>-<n>): own app, own database (tmpfs), own simulators and mail
#   servers, no host ports. Inside an instance the tests still run one after another (workers: 1, they share its database).
#   The instances serve a snapshot of app/, recruiting-engine/ and the tests taken at the start, so edits during the run do not
#   reach them. Then, with nothing else running: UIU-7 (combines the crawl records of all instances) and the @load test alone.
#   Checks: every test of the single run is in exactly one part (nothing dropped, nothing twice); one failure anywhere fails the run.
#   Cleans up only the compose projects and the snapshot of this run.
set -uo pipefail
cd "$(dirname "$0")/.."
N="${E2E_INSTANCES:-3}"
case "$N" in 2|3) ;; *) echo "E2E_INSTANCES must be 2 or 3 (1: ./run.sh backend with E2E_INSTANCES=1)"; exit 2;; esac

# which tests go where, balanced by the measured times of a single run (crawl 1199 s, UIA-5 924 s in 10 parts, UIA-1 264 s in 2, the rest 959 s)
CRAWL1='overview|search|roles|contact|replies|pipeline'; CRAWL2='decisions|metrics|usage|contracts|ads|settings'
UIA5='UIA-5 text contrast'; UIA1='UIA-1 every text field'
if [ "$N" = 3 ]; then
  GREP=("UIU-6 crawl ($CRAWL1):|$UIA5 .*\[(light|paper|mint|sky|dark|midnight)\]"
        "UIU-6 crawl ($CRAWL2):|$UIA5 .*\[(graphite|forest|hc-light|hc-dark)\]|$UIA1 .*\[en\]"
        "")
  INV=("" "" "UIU-6 crawl|UIU-7|@load|$UIA5|$UIA1 .*\[en\]")
else
  GREP=("UIU-6 crawl|$UIA5 .*\[(light|paper|mint|sky|dark)\]" "")
  INV=("" "UIU-6 crawl|UIU-7|@load|$UIA5 .*\[(light|paper|mint|sky|dark)\]")
fi

RUN_ID="$(date -u +%Y%m%dT%H%M%S)"
RUNDIR="$PWD/.runs/$RUN_ID"; mkdir -p "$RUNDIR/crawl"
cp -r ../app "$RUNDIR/app"; cp -r ../recruiting-engine "$RUNDIR/mock"; cp -r tests "$RUNDIR/tests"; cp playwright.config.ts "$RUNDIR/"
export RUN_ID PHASE=backend MOCK_DIR="$RUNDIR/mock" APP_DIR="$RUNDIR/app" TESTS_DIR="$RUNDIR/tests" CONFIG_FILE="$RUNDIR/playwright.config.ts" CRAWL_DIR="$RUNDIR/crawl"
FILES=(-f docker-compose.e2e.yml -f docker-compose.parallel.yml)
proj() { echo "praxis-e2e-$(echo "$RUN_ID" | tr 'A-Z' 'a-z')-$1"; }
dc() { local p="$1"; shift; REPORT_DIR="$RUNDIR/report-$p" docker compose -p "$(proj "$p")" "${FILES[@]}" --profile backend "$@"; }
cleanup() {
  for i in $(seq 1 "$N"); do dc "$i" down -v --remove-orphans >/dev/null 2>&1 || true; done
  rm -rf "$RUNDIR/app" "$RUNDIR/mock" "$RUNDIR/tests"   # the snapshot; the reports and the crawl records stay for reading
}
trap cleanup EXIT
cpu() { awk '/^cpu /{print $2+$3+$4+$7+$8}' /proc/stat; }   # busy jiffies of the whole machine (user nice system irq softirq)
T0=$(date +%s); C0=$(cpu)

echo "== run $RUN_ID: $N instances =="
dc 1 build -q || exit 1

# the test lists: the single run's, and each part's; every test exactly once
args() { local g="$1" v="$2" a=(); [ -n "$g" ] && a+=(--grep "$g"); [ -n "$v" ] && a+=(--grep-invert "$v"); printf '%s\0' "${a[@]}"; }
list() { dc 1 run --rm --no-deps -T e2e npx playwright test --list "$@" 2>/dev/null | grep -E '^\s+\[' | sed 's/^ *//' | sort; }
list > "$RUNDIR/list-all.txt" &   # the lists side by side
for i in $(seq 1 "$N"); do mapfile -d '' A < <(args "${GREP[$((i-1))]}" "${INV[$((i-1))]}"); list "${A[@]}" > "$RUNDIR/list-$i.txt" & done
list --grep "UIU-7" > "$RUNDIR/list-uiu7.txt" & list --grep "@load" > "$RUNDIR/list-load.txt" &
wait
cat $(for i in $(seq 1 "$N"); do echo "$RUNDIR/list-$i.txt"; done) "$RUNDIR/list-uiu7.txt" "$RUNDIR/list-load.txt" > "$RUNDIR/list-parts.txt"
sort "$RUNDIR/list-parts.txt" > "$RUNDIR/list-parts.sorted"
TWICE=$(uniq -d "$RUNDIR/list-parts.sorted" | wc -l); DROPPED=$(comm -23 "$RUNDIR/list-all.txt" <(sort -u "$RUNDIR/list-parts.sorted") | wc -l)
echo "tests: single run $(wc -l < "$RUNDIR/list-all.txt"), parts $(for i in $(seq 1 "$N"); do printf '%s ' "$(wc -l < "$RUNDIR/list-$i.txt")"; done)+ UIU-7 $(wc -l < "$RUNDIR/list-uiu7.txt") + load $(wc -l < "$RUNDIR/list-load.txt"); twice $TWICE, dropped $DROPPED"
if [ "$TWICE" != 0 ] || [ "$DROPPED" != 0 ] || [ "$(wc -l < "$RUNDIR/list-all.txt")" -lt 100 ]; then
  echo "the parts do not cover the single run exactly once:"; uniq -d "$RUNDIR/list-parts.sorted"; comm -23 "$RUNDIR/list-all.txt" <(sort -u "$RUNDIR/list-parts.sorted"); exit 1
fi

# the instances, side by side
declare -A PID
for i in $(seq 1 "$N"); do
  mkdir -p "$RUNDIR/report-$i"
  mapfile -d '' A < <(args "${GREP[$((i-1))]}" "${INV[$((i-1))]}")
  ( PLAYWRIGHT_HTML_REPORT=/e2e/report/html dc "$i" run --rm -T -e PLAYWRIGHT_HTML_REPORT=/e2e/report/html -e PW_TEST_HTML_REPORT_OPEN=never e2e npx playwright test --reporter=list,json,html "${A[@]}" > "$RUNDIR/instance-$i.log" 2>&1; echo $? > "$RUNDIR/rc-$i" ) &
  PID[$i]=$!
done
for i in $(seq 1 "$N"); do wait "${PID[$i]}"; echo "instance $i done: exit $(cat "$RUNDIR/rc-$i"), $(tr -d '\033' < "$RUNDIR/instance-$i.log" | grep -E '^\s+[0-9]+ (passed|failed|flaky|skipped|did not run)' | tr -s ' ' | tr '\n' ',')"; done
T1=$(date +%s); C1=$(cpu)
for i in $(seq 2 "$N"); do dc "$i" down -v --remove-orphans >/dev/null 2>&1; done   # nothing else runs during the last steps

# the coverage check over all instances' crawl records, then the speed test alone
mkdir -p "$RUNDIR/report-uiu7" "$RUNDIR/report-load"
REPORT_DIR="$RUNDIR/report-uiu7" docker compose -p "$(proj 1)" "${FILES[@]}" --profile backend run --rm --no-deps -T e2e npx playwright test --reporter=list,json --grep "UIU-7" > "$RUNDIR/uiu7.log" 2>&1; echo $? > "$RUNDIR/rc-uiu7"
REPORT_DIR="$RUNDIR/report-load" docker compose -p "$(proj 1)" "${FILES[@]}" --profile backend run --rm -T e2e npx playwright test --reporter=list,json --grep "@load" > "$RUNDIR/load.log" 2>&1; echo $? > "$RUNDIR/rc-load"
T2=$(date +%s); C2=$(cpu); HZ=$(getconf CLK_TCK)

echo "== timing =="
echo "instances: wall $(( (T1-T0)/60 )) min $(( (T1-T0)%60 )) s, CPU $(( (C1-C0)/HZ )) s (avg $(awk -v c=$((C1-C0)) -v h=$HZ -v t=$((T1-T0)) 'BEGIN{printf "%.1f", c/h/t}') cores busy on the machine)"
echo "total incl. UIU-7 and load: wall $(( (T2-T0)/60 )) min $(( (T2-T0)%60 )) s, CPU $(( (C2-C0)/HZ )) s"
python3 scripts/summary.py "$RUNDIR" "$N"
rc=$?
for f in "$RUNDIR"/rc-*; do [ "$(cat "$f")" = 0 ] || rc=1; done
echo "results: $RUNDIR (logs, JSON and HTML reports per instance)"
exit $rc
