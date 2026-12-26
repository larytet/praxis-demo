#!/usr/bin/env bash
# On the VPS, as root, from the unpacked bundle: sudo ./praxis/setup.sh [domain]
# No Docker. Installs Caddy from the distribution, runs the app as a systemd service. Safe to run again (update).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
rnd() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40; }
command -v caddy >/dev/null || { apt-get update -qq && apt-get install -y -qq caddy; }
id praxis >/dev/null 2>&1 || useradd --system --home /var/lib/praxis --create-home --shell /usr/sbin/nologin praxis
install -d /opt/praxis /etc/praxis
install -m 755 "$here/praxis-app" /opt/praxis/praxis-app
rm -rf /opt/praxis/app /opt/praxis/recruiting-engine
cp -r "$here/app" "$here/recruiting-engine" /opt/praxis/
install -m 644 "$here/praxis.service" /etc/systemd/system/praxis.service
if [ ! -f /etc/praxis/env ]; then
  domain="${1:-}"; if [ -z "$domain" ]; then domain="$(curl -fsS https://api.ipify.org)"; tls="tls internal"; else tls=""; fi
  umask 077
  cat > /etc/praxis/env <<ENV
DOMAIN=$domain
TLS_LINE=$tls
PORT=8080
DB_PATH=/var/lib/praxis/app.db
TRUST_PROXY=1
PUBLIC_URL=https://$domain
OWNER_TOKEN=$(rnd)
MANAGER_TOKEN=$(rnd)
WEBHOOK_SECRET=$(rnd)
MASTER_KEY=$(rnd)
# Mail: fill in, then: sudo systemctl restart praxis
SMTP_HOST=
SMTP_PORT=587
SMTP_TLS=starttls
SMTP_USER=
SMTP_PASS=
IMAP_HOST=
IMAP_PORT=993
IMAP_TLS=1
IMAP_USER=
IMAP_PASS=
MAIL_FROM=
ENV
fi
set -a; . /etc/praxis/env; set +a
cat > /etc/caddy/Caddyfile <<CADDY
{
	default_sni $DOMAIN
}
$DOMAIN {
	encode gzip
	$TLS_LINE
	header Strict-Transport-Security "max-age=31536000"
	redir / /app/ 302
	@api path /api/* /webhooks/* /optout/* /healthz
	handle @api { reverse_proxy 127.0.0.1:8080 }
	handle { root * /opt/praxis
	         file_server }
}
CADDY
systemctl daemon-reload
systemctl enable --now praxis
systemctl restart praxis caddy
echo; echo "Open:   https://$DOMAIN/app/"
echo "Owner token:   $OWNER_TOKEN"
echo "Manager token: $MANAGER_TOKEN"
echo "Firewall: open only 22, 80, 443. Port 8080 (the app) must stay closed: sudo ufw allow 22,80,443/tcp && sudo ufw enable"
