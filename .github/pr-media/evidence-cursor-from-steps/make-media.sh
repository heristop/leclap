#!/usr/bin/env bash
# Regenerates this PR's evidence: a walkthrough of a plain screen capture with no pointer track, whose cursor is made
# from the steps' focus regions (evidence.cursor.synthesize): it glides to each region, clicks it, and stays put on the
# step that has no region.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`.
set -euo pipefail
here=.github/pr-media/evidence-cursor-from-steps
work=build/evidence-cursor-from-steps
mkdir -p "$work"
# 1. One capture with no track (a fixture page), and the regions it clicked.
[ -f "$work/plain.webm" ] || node "$here/record.mjs" "$work"
# 2. The house asks for the synthesized cursor; the content names no cursor track.
echo '{"project":{"name":"LeClap"},"evidence":{"cursor":{"synthesize":true}}}' > "$work/leclap.config.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --config "$work/leclap.config.json" --assets apps/leclap-web/public --poster --manifest --qc --preview \
  -o "$work/leclap-evidence-cursor-from-steps-evidence.mp4"
cp "$work"/leclap-evidence-cursor-from-steps-evidence{.mp4,.webp,.preview.webp} "$here/"
