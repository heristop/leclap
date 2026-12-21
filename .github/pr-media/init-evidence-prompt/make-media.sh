#!/usr/bin/env bash
# Regenerates this PR's evidence. Run from the repository root of the branch's worktree, with mise's FFmpeg
# (drawtext + libwebp) and `vhs` on PATH. The merge base must be built in a sibling worktree first:
#   git worktree add --detach ../init-evidence-base "$(git merge-base origin/main HEAD)"
#   (cd ../init-evidence-base && CI=true pnpm install --frozen-lockfile --ignore-scripts \
#     && pnpm --filter ffmpeg-video-composer build && pnpm --filter @leclap/cli build)
# and the branch's engine and CLI built (`pnpm --filter ffmpeg-video-composer build && pnpm --filter @leclap/cli build`).
set -euo pipefail
here=.github/pr-media/init-evidence-prompt
mkdir -p build/init-evidence
vhs "$here/before.tape"
vhs "$here/after.tape"
node packages/leclap-cli/dist/index.js validate evidence-house --content "$here/content.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --assets apps/leclap-web/public --poster --qc --pr-block github \
  -o build/init-evidence/leclap-pr-308-evidence.mp4
cp build/init-evidence/leclap-pr-308-evidence.{mp4,webp,pr.md} "$here/"
