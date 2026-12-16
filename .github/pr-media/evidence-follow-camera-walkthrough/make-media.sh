#!/usr/bin/env bash
# Regenerates this PR's evidence. Run from the repository root with mise's FFmpeg (drawtext) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`. The capture is a synthetic
# 12 s app recording with its pointer track (capture.cursor.json); the config turns on motion.zoom.follow: cursor.
set -euo pipefail
here=.github/pr-media/evidence-follow-camera-walkthrough
mkdir -p build/follow-camera
cd "$here"
node ../../../packages/leclap-cli/dist/index.js render evidence-house --content content.json \
  --assets ../../../apps/leclap-web/public -o ../../../build/follow-camera/leclap-pr-297-evidence.mp4
cp ../../../build/follow-camera/leclap-pr-297-evidence.mp4 .
