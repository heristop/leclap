#!/usr/bin/env bash
# Regenerates this PR's evidence video from LeClap's own placeholder clips. Run from the repository root with
# mise's FFmpeg on PATH, after building ffmpeg-video-composer and @leclap/cli.
set -euo pipefail
here=.github/pr-media/evidence-still-outro-touch-cursor
mkdir -p build/pr-294
ffmpeg -y -v error -i ${VIDEOS:-apps/leclap-web/public/videos}/placeholder-landscape.mp4 -t 16 -an -c:v libx264 -pix_fmt yuv420p build/pr-294/landscape.mp4
ffmpeg -y -v error -i ${VIDEOS:-apps/leclap-web/public/videos}/placeholder-portrait.mp4 -t 12 -an -c:v libx264 -pix_fmt yuv420p build/pr-294/portrait.mp4
node packages/leclap-cli/dist/index.js validate evidence-house --content "$here/content.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --assets apps/leclap-web/public --poster -o build/pr-294/leclap-pr-294-evidence.mp4
cp build/pr-294/leclap-pr-294-evidence.mp4 "$here/"
