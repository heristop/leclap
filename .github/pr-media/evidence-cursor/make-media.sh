#!/usr/bin/env bash
# Regenerates this PR's evidence: a walkthrough with the cursor drawn from its recorded pointer track.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`.
set -euo pipefail
here=.github/pr-media/evidence-cursor
mkdir -p build/evidence-cursor
# 1. The capture and its pointer track: a fixture product page driven through examples/evidence-ci/capture-cursor.mjs.
node "$here/record.mjs" build/evidence-cursor/ui
# 2. The evidence: that capture explained step by step, with the cursor, a ripple on each click and the idle fade.
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --assets apps/leclap-web/public --poster --manifest --qc --preview -o "build/evidence-cursor/leclap-evidence-cursor-evidence.mp4"
cp build/evidence-cursor/leclap-evidence-cursor-evidence{.mp4,.webp,.preview.webp} "$here/"
