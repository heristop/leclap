#!/usr/bin/env bash
# Regenerates this PR's evidence: three before/after stills of evidence card copy a box used to clip (the house intro
# summary, the house outro subtitle, the light shell's callout pill), rendered by LeClap itself with `leclap snapshot`.
# "before" is the code at origin/main, "after" is this checkout; both read the same content.json.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`. BEFORE_DIR is a built checkout of
# origin/main (default: a detached worktree made in build/evidence-text-fit/main, which you must build the same way).
set -euo pipefail
here=$(pwd)/.github/pr-media/evidence-text-fit
work=$(pwd)/build/evidence-text-fit
after=$(pwd)
cli=packages/leclap-cli/dist/index.js
mkdir -p "$work"
ffmpeg -y -v error -f lavfi -i testsrc2=size=1280x720:rate=30 -t 6 -pix_fmt yuv420p "$work/tour.mp4"
before=${BEFORE_DIR:-$work/main}
[ -d "$before" ] || git worktree add --detach "$before" origin/main
shoot() { # <checkout> <template> <seconds> <out.png>
  rm -rf "$work/shot"
  # A capture must sit inside the project: mirror the content and the capture into the checkout being shot.
  if [ "$1" != "$after" ]; then
    mkdir -p "$1/.github/pr-media/evidence-text-fit" "$1/build/evidence-text-fit"
    cp "$here/content.json" "$1/.github/pr-media/evidence-text-fit/"
    cp "$work/tour.mp4" "$1/build/evidence-text-fit/"
  fi
  (cd "$1" && node "$cli" snapshot "$2" --content .github/pr-media/evidence-text-fit/content.json \
    --assets "$1/apps/leclap-web/public" --at "$3" --out "$work/shot")
  mv "$work"/shot/frame-*.png "$4"
}
for side in before after; do
  dir=$after
  [ "$side" = before ] && dir=$before
  shoot "$dir" evidence-house 2.5 "$here/house-intro-$side.png"
  shoot "$dir" evidence-house 12.7 "$here/house-outro-$side.png"
  shoot "$dir" evidence 7.1 "$here/light-callout-$side.png"
done
