#!/usr/bin/env bash
# Builds the neutral demo repository /tmp/shop (a git repo with a web/ subfolder).
set -euo pipefail
rm -rf /tmp/shop
mkdir -p /tmp/shop/web
cd /tmp/shop
git init -q
printf '{ "name": "shop", "private": true }\n' > package.json
printf '{ "name": "web", "private": true }\n' > web/package.json
