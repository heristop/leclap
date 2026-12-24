#!/usr/bin/env bash
# Everything the PR shows of /autotrim, in one run: the "after" stills, the walkthrough capture, its render and its poster.
# Needs a dev server of the branch on AFTER, the engine and the CLI built (dist/), and mise's FFmpeg.
# The base's stills are taken again only with BEFORE (see shots.mjs). SKIP_STILLS=1 leaves all the stills alone.
# Usage: evidence.sh [workDir]
set -euo pipefail
cd "$(dirname "$0")/../../.."
kit=.github/pr-media/web-autotrim-page
out=${1:-build/autotrim-evidence}
name=leclap-web-autotrim-page-evidence
export AFTER=${AFTER:-http://127.0.0.1:5391}
curl -sfo /dev/null "$AFTER/autotrim" || { echo "no dev server on $AFTER" >&2; exit 1; }
mkdir -p "$out"

if [ -z "${SKIP_STILLS:-}" ]; then
  node "$kit/shots.mjs" "$out/shots"
  bash "$kit/stills.sh" "$out/shots" "$kit"
fi

node "$kit/record.mjs" "$out"
node packages/leclap-cli/dist/index.js validate evidence-house --content "$kit/content.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$kit/content.json" \
  --assets apps/leclap-web/public --poster --manifest --qc --pr-block github -o "$out/$name.mp4"

# GitHub plays a dropped video up to 10 MB.
ffmpeg -y -loglevel error -i "$out/$name.mp4" -c:v libx264 -preset slow -crf 19 -pix_fmt yuv420p \
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:a copy -movflags +faststart "$kit/$name.mp4"
cp "$out/$name.webp" "$out/$name.pr.md" "$kit/"
ls -l "$kit/$name.mp4"
