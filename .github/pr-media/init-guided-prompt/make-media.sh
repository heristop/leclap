#!/usr/bin/env bash
# Regenerates this PR's evidence. Run from the repository root of the branch's worktree, with an FFmpeg that has
# drawtext + libwebp and `vhs` on PATH. The merge base CLI must be built in a sibling worktree first:
#   git worktree add --detach ../init-guided-base origin/main
#   (cd ../init-guided-base && CI=true pnpm install --frozen-lockfile --ignore-scripts \
#     && cp -R ../init-guided-prompt/packages/ffmpeg-video-composer/dist packages/ffmpeg-video-composer/dist \
#     && pnpm --filter @leclap/cli build)
# and the branch's engine and CLI built (`pnpm --filter ffmpeg-video-composer build && pnpm --filter @leclap/cli build`).
set -euo pipefail
here=.github/pr-media/init-guided-prompt
mkdir -p build/init-guided
vhs "$here/before.tape"
vhs "$here/after.tape"
node packages/leclap-cli/dist/index.js validate evidence-house --content "$here/content.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --assets apps/leclap-web/public --poster --qc --pr-block github \
  -o build/init-guided/leclap-pr-310-evidence.mp4
cp build/init-guided/leclap-pr-310-evidence.{mp4,webp,pr.md} "$here/"
