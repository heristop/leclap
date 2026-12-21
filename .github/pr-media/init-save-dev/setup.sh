#!/usr/bin/env bash
# Builds the neutral repository /tmp/lc-demo the recordings run in: a package.json (pnpm, two-space indent) and its lockfile.
set -euo pipefail
rm -rf /tmp/lc-demo
mkdir -p /tmp/lc-demo
cd /tmp/lc-demo
git init -q
printf '{\n  "name": "shop",\n  "private": true,\n  "scripts": { "build": "vite build" }\n}\n' > package.json
touch pnpm-lock.yaml
git add -A
git -c user.email=demo@example.com -c user.name=demo commit -qm init
