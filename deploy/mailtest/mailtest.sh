#!/usr/bin/env bash
# The local test copy for a real mailbox (task 41). Usage: ./mailtest.sh start | stop | delete | status | poll | logs
#   start   builds and starts it; the first time it makes .env (git-ignored) with random tokens and mail switched off
#   stop    stops it; the database stays
#   delete  stops it and deletes its database (volume praxis-mailtest_data); .env stays
#   status  is it running, is mail on
#   poll    reads the mailbox once now and shows the answer and the last log lines (a login error shows here)
#   logs    the app's log
# Nothing here touches the live server. The sign-in token is in .env (OWNER_TOKEN); it is never printed.
set -euo pipefail
cd "$(dirname "$0")"
dc() { docker compose --env-file .env "$@"; }
rnd() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40; }
port() { grep -E '^MAILTEST_PORT=' .env 2>/dev/null | cut -d= -f2 || true; }
mkenv() {
  [ -f .env ] && return
  umask 077
  cat > .env <<EOF
# Test copy for a real mailbox. Git-ignored: never commit this file. Tokens are random and only for this copy.
MAILTEST_PORT=8090
OWNER_TOKEN=$(rnd)
MANAGER_TOKEN=$(rnd)
MASTER_KEY=$(rnd)
WEBHOOK_SECRET=$(rnd)

# Mail. Switched OFF while IMAP_HOST and SMTP_HOST are empty: no login is tried and nothing is sent.
# To switch it on: type the app password in both *_PASS lines, set IMAP_HOST=imap.gmail.com and SMTP_HOST=smtp.gmail.com,
# then ./mailtest.sh start (it restarts the app with the new values).
IMAP_HOST=
IMAP_PORT=993
IMAP_TLS=1
IMAP_USER=
IMAP_PASS=
SMTP_HOST=
SMTP_PORT=587
SMTP_TLS=starttls
SMTP_USER=
SMTP_PASS=
MAIL_FROM=
EOF
  echo "Made .env with new tokens. Mail is off until IMAP_HOST and SMTP_HOST are set in it."
}
mailon() { [ -n "$(grep -E '^IMAP_HOST=.+' .env || true)" ] && echo on || echo off; }
case "${1:-}" in
  start)
    mkenv
    if [ "$(mailon)" = on ] && [ -z "$(grep -E '^IMAP_PASS=.+' .env || true)" ]; then
      echo "IMAP_HOST is set but IMAP_PASS is empty: the app would try to log in with a wrong password every 30 s. Not started."; exit 1
    fi
    dc up -d --build 2>&1 | tail -3
    echo "Open http://127.0.0.1:$(port)/app/  (sign in with OWNER_TOKEN from $(pwd)/.env). Mail: $(mailon)."
    ;;
  stop) dc stop ;;
  delete) dc down -v; echo "Stopped and deleted the test database. .env is kept (delete it by hand for new tokens)." ;;
  status) dc ps; [ -f .env ] && echo "Mail: $(mailon). Page: http://127.0.0.1:$(port)/app/" ;;
  poll)
    t=$(grep -E '^OWNER_TOKEN=' .env | cut -d= -f2)
    curl -s -X POST -H "Authorization: Bearer $t" "http://127.0.0.1:$(port)/api/mail/poll"; echo
    dc logs --since 2m app | tail -5
    ;;
  logs) dc logs --tail 100 app ;;
  *) echo "Usage: $0 start | stop | delete | status | poll | logs"; exit 2 ;;
esac
