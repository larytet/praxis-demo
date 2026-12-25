#!/usr/bin/env bash
# On your machine (needs Go). Builds the app for a Linux VPS and packs everything the server needs.
#   ./build.sh                    -> praxis-bundle.tgz (about 10 MB)
#   scp praxis-bundle.tgz user@vps:  then on the VPS: tar xzf praxis-bundle.tgz && sudo ./praxis/setup.sh [domain]
set -euo pipefail
cd "$(dirname "$0")"; root=../..
out=$(mktemp -d)/praxis; mkdir -p "$out"
(cd $root/backend && CGO_ENABLED=0 GOOS=linux GOARCH="${GOARCH:-amd64}" go build -trimpath -ldflags="-s -w" -o "$out/praxis-app" .)
cp -r $root/app $root/recruiting-engine "$out/"
cp setup.sh praxis.service "$out/"
tar czf praxis-bundle.tgz -C "$(dirname "$out")" praxis
ls -lh praxis-bundle.tgz
