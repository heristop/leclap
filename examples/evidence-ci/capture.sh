#!/usr/bin/env bash
# Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
# Build an app, serve it, record one side of the comparison against it, then stop the server.
#
#   bash evidence/capture.sh before ../base       # the merge base, checked out in a worktree
#   bash evidence/capture.sh after .
#
# Run it from the repository that holds leclap.config.json and pr/ (the second argument is the app to serve, default
# the current directory). EVIDENCE_HIGHLIGHT and EVIDENCE_FOCUS pass through to capture.spec.ts.
#
#   PORT          4173
#   BUILD_CMD     npm run build                              (run in the app directory)
#   SERVE_CMD     npx vite preview --port $PORT --strictPort (run in the app directory; must stay in the foreground)
#   RECORD_CMD    npx playwright test --config <this folder>/playwright.config.ts   (run where you called the script;
#                 the config's testDir is this folder, so your own Playwright config and testDir do not matter)
set -euo pipefail

side=${1:?usage: capture.sh <before|after> [app-dir]}
app=${2:-.}
PORT=${PORT:-4173}
BUILD_CMD=${BUILD_CMD:-npm run build}
SERVE_CMD=${SERVE_CMD:-npx vite preview --port $PORT --strictPort}
here=$(cd "$(dirname "$0")" && pwd)
RECORD_CMD=${RECORD_CMD:-npx playwright test --config $(printf %q "$here/playwright.config.ts")}
url="http://localhost:$PORT"

if curl -s -o /dev/null "$url"; then
  echo "$url already answers: stop that server first, or a stale app would be recorded" >&2
  exit 1
fi

(cd "$app" && bash -c "$BUILD_CMD")

# A job of its own process group, so the whole server tree stops with it.
set -m
(cd "$app" && export PORT && exec bash -c "$SERVE_CMD") &
server=$!
trap 'kill -- -"$server" 2>/dev/null || true' EXIT

for _ in $(seq 1 120); do
  curl -s -o /dev/null "$url" && break
  kill -0 "$server" 2>/dev/null || { echo "the server exited before answering on $url" >&2; exit 1; }
  sleep 0.5
done
curl -s -o /dev/null "$url" || { echo "$url did not answer within 60 s" >&2; exit 1; }

EVIDENCE_SIDE=$side BASE_URL=$url bash -c "$RECORD_CMD"
