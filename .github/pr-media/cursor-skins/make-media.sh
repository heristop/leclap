#!/usr/bin/env bash
# Regenerates the docs sheet of the cursor skins and this PR's evidence. Run from the repository root with mise's
# FFmpeg (drawtext + libwebp) on PATH, once the engine and the CLI are built:
#   PLAYWRIGHT=<playwright-core dir, its Chromium installed> bash .github/pr-media/cursor-skins/make-media.sh
set -euo pipefail
here=.github/pr-media/cursor-skins
work=build/cursor-skins
presets=packages/ffmpeg-video-composer/src/editor/presets
tsx="packages/ffmpeg-video-composer/node_modules/.bin/tsx --tsconfig packages/ffmpeg-video-composer/tsconfig.json"
mkdir -p "$work" docs/media/cursor-skins

$tsx "$here/sheet.mjs" "$presets/cursor-sprite.ts" "$work/skins.png" 5 4.4 230 arrow arrow-light arrow-bold arrow-round \
  arrow-sketch dot touch hand grab grabbing ibeam crosshair not-allowed resize-x resize-y
ffmpeg -y -v error -i "$work/skins.png" -c:v libwebp -quality 88 docs/media/cursor-skins/skins.webp

# Before is the merge base's own sprite module, read beside this branch's so its imports resolve.
before="$presets/cursor-sprite-before.tmp.ts"
trap 'rm -f "$before"' EXIT
git show "$(git merge-base origin/main HEAD):$presets/cursor-sprite.ts" > "$before"

for side in before:"$before" after:"$presets/cursor-sprite.ts"; do
  $tsx "$here/sheet.mjs" "${side#*:}" "$work/${side%%:*}.png" 3 8 240 arrow hand ibeam
  ffmpeg -y -v error -loop 1 -i "$work/${side%%:*}.png" -t 5 -r 30 -vf format=yuv420p "$work/${side%%:*}.mp4"
done

node "$here/record.mjs" "$PLAYWRIGHT" "$work"
ffmpeg -y -v error -i "$work/page.webm" -vf "tpad=stop_mode=clone:stop_duration=2,fps=30,format=yuv420p" -t 10 -crf 16 "$work/page.mp4"
ffmpeg -y -v error -loop 1 -i "$work/phone.png" -t 6 -r 30 -vf format=yuv420p "$work/phone.mp4"

out="$here/leclap-cursor-skins-evidence"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --assets apps/leclap-web/public --poster -o "$out.mp4"
