#!/usr/bin/env bash
# Regenerates this PR's evidence. Run from the repository root with mise's FFmpeg (drawtext + libwebp) on PATH,
# after `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`, with two dev servers
# running: the merge base on BEFORE (default :5612) and the branch on AFTER (default :5611), each started with
# `vite --port <p>` in its worktree's apps/leclap-web.
set -euo pipefail
here=.github/pr-media/web-evidence-walkthrough
mkdir -p build/web-evidence
node "$here/shots.mjs" build/web-evidence/shots
"$here/stills.sh" build/web-evidence/shots "$here"
node "$here/record.mjs" build/web-evidence
node packages/leclap-cli/dist/index.js validate evidence-house --content "$here/content.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --assets apps/leclap-web/public --poster --manifest --qc --pr-block github \
  -o build/web-evidence/leclap-web-evidence-walkthrough-evidence.mp4
cp build/web-evidence/leclap-web-evidence-walkthrough-evidence.{mp4,webp,pr.md} "$here/"
