#!/usr/bin/env bash
# One-step start on a fresh VPS (Ubuntu or Debian with Docker).
#   git clone <repo> && cd praxis-demo/deploy && ./install.sh [domain]
# Without a domain the site runs on the server's IP with a self-signed certificate (the browser warns once).
# Run it again later to update: git pull, then ./install.sh. An existing .env is never overwritten.
set -euo pipefail
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo "Docker is missing. Install it: curl -fsSL https://get.docker.com | sh"; exit 1; }
rnd() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40; }
if [ ! -f .env ]; then
  domain="${1:-}"
  if [ -z "$domain" ]; then
    domain="$(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')"; tls=internal
  else
    tls="admin@$domain"
  fi
  sed -e "s|^DOMAIN=.*|DOMAIN=$domain|" -e "s|^TLS_ARG=.*|TLS_ARG=$tls|" \
      -e "s|^OWNER_TOKEN=.*|OWNER_TOKEN=$(rnd)|" -e "s|^MANAGER_TOKEN=.*|MANAGER_TOKEN=$(rnd)|" \
      -e "s|^WEBHOOK_SECRET=.*|WEBHOOK_SECRET=$(rnd)|" -e "s|^MASTER_KEY=.*|MASTER_KEY=$(rnd)|" \
      .env.example > .env
  chmod 600 .env
  echo "Created .env with random tokens. Mail (SMTP/IMAP) is not set: edit .env and run ./install.sh again."
fi
docker compose up -d --build
set -a; . ./.env; set +a
echo; echo "Open:   https://$DOMAIN/app/"
echo "Owner token:   $OWNER_TOKEN"
echo "Manager token: $MANAGER_TOKEN"
echo "Firewall: only ports 22, 80 and 443 should be open."
