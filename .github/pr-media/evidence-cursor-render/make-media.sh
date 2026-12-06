#!/usr/bin/env bash
# Regenerates this PR's evidence: the cursor under the walkthrough zoom, a slow glide placed a quarter of a pixel at a
# time, fast flicks with the motion blur, and a side-by-side comparison with a cursor on each pane.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`.
set -euo pipefail
here=.github/pr-media/evidence-cursor-render
work=build/evidence-cursor-render
mkdir -p "$work"
# 1. Five captures and their pointer tracks: a fixture page driven through capture-cursor.mjs.
[ -f "$work/after.cursor.json" ] || node "$here/record.mjs" "$work"
# 2. The house zooms on a step's focus and blurs the cursor's fast moves.
echo '{"project":{"name":"LeClap"},"evidence":{"motion":{"focus":"zoom"},"cursor":{"motionBlur":true}}}' > "$work/leclap.config.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --config "$work/leclap.config.json" --assets apps/leclap-web/public --poster --manifest --qc --preview \
  -o "$work/leclap-evidence-cursor-render-evidence.mp4"
cp "$work"/leclap-evidence-cursor-render-evidence{.mp4,.webp,.preview.webp} "$here/"
