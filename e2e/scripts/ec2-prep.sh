#!/usr/bin/env bash
# Prepare a THROWAWAY EC2 host (Ubuntu) for the e2e suite.
# DESTRUCTIVE: deletes all kind clusters and removes ALL unused docker images, containers, networks and volumes.
# Usage: ./ec2-prep.sh [-y]
set -euo pipefail
if [ "${1:-}" != "-y" ]; then
  echo "This deletes every kind cluster and runs 'docker system prune -af --volumes' on THIS host."
  read -r -p "Type yes to continue: " a; [ "$a" = "yes" ] || exit 1
fi
echo "== disk before"; df -h / | tail -1
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sudo sh; sudo usermod -aG docker "$USER" || true; fi
D="docker"; $D ps >/dev/null 2>&1 || D="sudo docker"
if command -v kind >/dev/null; then
  for c in $(kind get clusters 2>/dev/null); do kind delete cluster --name "$c"; done
fi
# kind node containers, in case the kind binary is gone
ids=$($D ps -aq --filter "label=io.x-k8s.kind.cluster" || true); [ -z "$ids" ] || $D rm -f $ids
$D system prune -af --volumes
echo "== disk after"; df -h / | tail -1
$D compose version
