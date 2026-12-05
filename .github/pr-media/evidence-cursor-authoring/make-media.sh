#!/usr/bin/env bash
# Regenerates this PR's evidence: a viewport that brings back the cursor the house hides and switches the house loop
# off, the I-beam the recorder now writes over plain page text, the project's own cursor image with the house loop, and
# a viewport that keeps the house look (no cursor).
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`.
set -euo pipefail
here=.github/pr-media/evidence-cursor-authoring
work=build/evidence-cursor-authoring
mkdir -p "$work"
# 1. Three captures and their pointer tracks (a fixture page driven through capture-cursor.mjs), and pen.png.
[ -f "$work/pen.png" ] || node "$here/record.mjs" "$work"
# 2. The house hides the cursor, loops it and draws pen.png (relative to the project root, the config's folder).
echo '{"project":{"name":"LeClap"},"evidence":{"cursor":{"visible":false,"loop":true,"skin":{"image":"pen.png","hotspot":[6,4]}}}}' \
  > "$work/leclap.config.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --config "$work/leclap.config.json" --assets apps/leclap-web/public --poster --manifest --qc --preview \
  -o "$work/leclap-evidence-cursor-authoring-evidence.mp4"
cp "$work"/leclap-evidence-cursor-authoring-evidence{.mp4,.webp,.preview.webp} "$here/"
