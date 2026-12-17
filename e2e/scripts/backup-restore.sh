#!/usr/bin/env bash
# E2E-BKP-1/2: continuous backup to S3 and restore into a fresh volume after losing the disk.
set -euo pipefail
cd "$(dirname "$0")/.."
dc="docker compose -f docker-compose.backup.yml"
fail() { echo "FAIL: $*"; $dc logs --tail 30 litestream app 2>&1 | cut -c1-200; curl -s "http://localhost:19090/bk?list-type=2" | head -c 600; exit 1; }
ok() { echo "PASS: $*"; }
trap '$dc --profile restore down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
api() { local port=$1 method=$2 path=$3 data=${4:-}; curl -s -X "$method" "http://localhost:$port$path" -H 'authorization: Bearer owner-token' -H 'content-type: application/json' ${data:+-d "$data"}; }
count() { api "$1" GET "$2" | python3 -c 'import sys,json; print(len(json.load(sys.stdin)))'; }

$dc up -d --build
for i in $(seq 1 40); do curl -sf localhost:18080/readyz >/dev/null && break; sleep 2; done
curl -sf localhost:18080/readyz >/dev/null || fail "app not ready"

# ---- write data through the API
api 18080 POST /test/clock '{"now":"2026-12-14T09:00:00Z"}' >/dev/null
for n in "Backup Eins" "Backup Zwei" "Backup Drei"; do api 18080 POST /api/candidates "{\"name\":\"$n\",\"prof\":\"mfa\",\"email\":\"$(echo $n | tr 'A-Z ' 'a-z.')@example.test\",\"source\":\"manual\"}" >/dev/null; done
api 18080 POST /api/positions '{"title":"MFA (m/w/d)","state":"open"}' >/dev/null
api 18080 PUT /api/secrets/GOOGLE_KEY '{"value":"backup-secret-key-4711"}' >/dev/null
api 18080 POST /api/dnc '{"candidate_id":2}' >/dev/null
before_c=$(count 18080 /api/candidates); before_a=$(count 18080 /api/audit)
[ "$before_c" = 3 ] || fail "expected 3 candidates before, got $before_c"
ok "data written (3 candidates, $before_a audit rows, 1 secret, 1 do-not-contact)"

# ---- replication reached the bucket
sleep 6
objs=$( (curl -s "http://localhost:19090/bk?list-type=2" | grep -o "<Key>" | wc -l) || true )
[ "${objs:-0}" -gt 0 ] || fail "nothing in the bucket (litestream not replicating)"
ok "BKP-1 replication: $objs objects in the bucket"

# ---- lose the disk: stop everything, delete the app volume
$dc stop app litestream >/dev/null
$dc rm -sf app litestream >/dev/null
docker volume rm praxis-bk_data >/dev/null
docker volume ls -q | grep -q '^praxis-bk_data$' && fail "volume still exists"
ok "disk lost (volume deleted)"

# ---- restore into a fresh volume and start the app on it
$dc --profile restore run --rm --no-deps restore
$dc --profile restore up -d --no-deps app-restored
for i in $(seq 1 40); do curl -sf localhost:18081/readyz >/dev/null && break; sleep 2; done
curl -sf localhost:18081/readyz >/dev/null || fail "restored app not ready"

after_c=$(count 18081 /api/candidates)
[ "$after_c" = "$before_c" ] || fail "candidates: before $before_c, after $after_c"
api 18081 GET /api/candidates | grep -q "Backup Zwei" || fail "a candidate is missing after restore"
dnc=$(api 18081 GET /api/candidates/2 | python3 -c 'import sys,json; print(json.load(sys.stdin)["state"])')
[ "$dnc" = dnc ] || fail "do-not-contact state lost (state=$dnc)"
api 18081 GET /api/secrets | grep -q 4711 || fail "stored secret missing after restore"
after_a=$(count 18081 /api/audit)
[ "$after_a" -ge "$before_a" ] || fail "audit rows lost: before $before_a, after $after_a"
ok "BKP-2 restore: candidates, do-not-contact, secret and audit log are back"

# ---- the restored database is still protected and still works
api 18081 POST /test/clock '{"now":"2026-12-14T09:00:00Z"}' >/dev/null
r=$(api 18081 POST /api/candidates '{"name":"Nach Restore","prof":"mfa","email":"nach@example.test","source":"manual"}')
echo "$r" | grep -q '"id"' || fail "cannot write after restore: $r"
ok "BKP-2b the restored app accepts new data"
echo "ALL BACKUP TESTS PASSED"
