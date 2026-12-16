#!/usr/bin/env bash
# PR #298 evidence. inputs/before.mp4 and inputs/after.mp4 are synthetic 10 s 1920x1080 UIs (FFmpeg drawbox/drawgrid),
# each with its own pointer track. Run from the repo root with an FFmpeg that has drawtext (mise's) on PATH.
#   before: the base branch (#297) renders the comparison with follow left at region (no zoom key);
#   after:  this branch renders it with motion.zoom { follow: cursor, easing: spring }.
# Each side is rendered in its own worktree, from a copy of inputs/ under build/ (captures must sit in the project).
set -euo pipefail
M=.github/pr-media/evidence-follow-camera-compare
W=build/ev298
mkdir -p "$W" && cp "$M"/inputs/* "$W"/
# On #297:  node packages/leclap-cli/dist/index.js render evidence-house --content $W/compare-before.content.json \
#   --config $W/before.config.json --assets apps/leclap-web/public -o $W/compare-before.mp4
node packages/leclap-cli/dist/index.js render evidence-house --content "$W/compare-after.content.json" \
  --config "$W/after.config.json" --assets apps/leclap-web/public -o "$W/compare-after.mp4"
cp "$M/content.json" "$W/content.json"
sed -i.bak 's#"before.mp4"#"compare-before.mp4"#; s#"after.mp4"#"compare-after.mp4"#' "$W/content.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$W/content.json" \
  --assets apps/leclap-web/public --poster --manifest --qc -o "$W/leclap-pr-298-evidence.mp4"
row() { ffmpeg -v error -y -ss "$2" -i "$1" -vf "fps=$3,crop=1280:330:0:200,scale=400:-2,tile=${4}x1" -frames:v 1 "$5"; }
row "$W/compare-before.mp4" 5.6 0.6667 6 "$W/tb.png"; row "$W/compare-after.mp4" 5.6 0.6667 6 "$W/ta.png"
ffmpeg -v error -y -i "$W/tb.png" -i "$W/ta.png" -filter_complex vstack -c:v libwebp -quality 82 "$M/compare-tracking.webp"
row "$W/compare-before.mp4" 5.3 30 8 "$W/sb.png"; row "$W/compare-after.mp4" 5.3 30 8 "$W/sa.png"
ffmpeg -v error -y -i "$W/sb.png" -i "$W/sa.png" -filter_complex vstack -c:v libwebp -quality 82 "$M/compare-spring.webp"
