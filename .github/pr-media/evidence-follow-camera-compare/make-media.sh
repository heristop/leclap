#!/usr/bin/env bash
# Regenerates this PR's evidence. Run from the repository root with mise's FFmpeg (drawtext) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`. The two sides are synthetic
# 1920x1080 captures with their own pointer tracks; leclap.config.json sets motion.zoom.follow: cursor.
set -euo pipefail
here=.github/pr-media/evidence-follow-camera-compare
mkdir -p build/follow-camera-compare
cd "$here"
node ../../../packages/leclap-cli/dist/index.js render evidence-house --content content.json \
  --assets ../../../apps/leclap-web/public \
  -o ../../../build/follow-camera-compare/leclap-pr-298-evidence.mp4
cp ../../../build/follow-camera-compare/leclap-pr-298-evidence.mp4 .
