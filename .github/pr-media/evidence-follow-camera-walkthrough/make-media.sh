#!/usr/bin/env bash
# PR #297 evidence. inputs/capture.mp4 is a synthetic 12 s 1280x720 UI (FFmpeg drawbox/drawgrid), inputs/capture.cursor.json
# a recorded-style pointer track. Run from the repo root with an FFmpeg that has drawtext (mise's) on PATH.
#   before: the merge base (main) renders the walkthrough with follow left at region (no zoom key);
#   after:  this branch renders it with motion.zoom { follow: cursor, easing: spring }.
# Each side is rendered in its own worktree, from a copy of inputs/ under build/ (captures must sit in the project).
set -euo pipefail
M=.github/pr-media/evidence-follow-camera-walkthrough
W=build/ev297
mkdir -p "$W" && cp "$M"/inputs/* "$W"/
# On the merge base:  node packages/leclap-cli/dist/index.js render evidence-house --content $W/walkthrough-before.content.json \
#   --config $W/before.config.json --assets apps/leclap-web/public -o $W/before.mp4
node packages/leclap-cli/dist/index.js render evidence-house --content "$W/walkthrough-after.content.json" \
  --config "$W/after.config.json" --assets apps/leclap-web/public -o "$W/after.mp4"
cp "$M/content.json" "$W/content.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$W/content.json" \
  --assets apps/leclap-web/public --poster --manifest --qc -o "$W/leclap-pr-297-evidence.mp4"
row() { ffmpeg -v error -y -ss "$2" -i "$1" -vf "fps=$3,crop=1280:600:0:60,scale=320:-2,tile=${4}x1" -frames:v 1 "$5"; }
row "$W/before.mp4" 5.0 0.5 5 "$W/tb.png"; row "$W/after.mp4" 5.0 0.5 5 "$W/ta.png"
ffmpeg -v error -y -i "$W/tb.png" -i "$W/ta.png" -filter_complex vstack -c:v libwebp -quality 82 "$M/walkthrough-tracking.webp"
row "$W/before.mp4" 5.80 30 8 "$W/sb.png"; row "$W/after.mp4" 5.80 30 8 "$W/sa.png"
ffmpeg -v error -y -i "$W/sb.png" -i "$W/sa.png" -filter_complex vstack -c:v libwebp -quality 82 "$M/walkthrough-spring.webp"
