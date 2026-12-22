#!/usr/bin/env bash
# The evidence clips of the home page and /evidence, from the demo shop to the files the site serves.
#
#   bash .github/pr-media/site-video-polish/make-media.sh            # record, render, encode
#   SKIP_RECORD=1 bash .github/pr-media/site-video-polish/make-media.sh   # keep the recordings
#
# The renders run one after the other: they share the engine's build folder.
# Needs ffmpeg on PATH, the engine and the CLI built (pnpm build), Playwright's Chromium.
set -euo pipefail

cd "$(dirname "$0")/../../.."
here=.github/pr-media/site-video-polish
work=build/site-video-polish
site=apps/leclap-web/public/videos/home/evidence
mkdir -p "$work"

[ -n "${SKIP_RECORD:-}" ] || node "$here/record.mjs" "$work/raw"

for name in loop compare walkthrough scroll; do
  cp "$here/$name.content.json" "$work/"
  node packages/leclap-cli/dist/index.js render evidence-house --content "$work/$name.content.json" \
    --assets apps/leclap-web/public --manifest --qc -o "$work/$name.mp4"
done

h264=(-c:v libx264 -preset slow -profile:v high -pix_fmt yuv420p
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart)

# encode <render> <file> <width> <crf> <poster second> [ffmpeg options]
encode() {
  local render=$1 file=$2 width=$3 crf=$4 poster=$5
  shift 5
  ffmpeg -v error -y -i "$work/$render.mp4" -vf "scale=$width:-2:flags=lanczos" "${h264[@]}" -crf "$crf" "$@" "$site/$file.mp4"
  ffmpeg -v error -y -ss "$poster" -i "$site/$file.mp4" -frames:v 1 -c:v libwebp -quality 82 "$site/$file.webp"
}

# The home card's loop, on the freeze: silent, a frame wide enough for the card on a 2x screen.
encode loop shop-123-loop 1280 21 3.6 -an
# The two clips play muted in a loop: no audio track to fetch.
encode compare shop-123-desktop-phone 1280 22 7.2 -an
encode walkthrough shop-123-walkthrough 1280 22 7.4 -an
# The clip the scroll scrubs: a key frame every half second, so any position decodes at once.
encode scroll shop-123-scrub 960 23 7.2 -an -g 15 -keyint_min 15 -sc_threshold 0

# The recordings' frames at the freeze (2.6 s): the scroll's captures and the proof's stills.
for side in before after; do
  ffmpeg -v error -y -ss 2.6 -i "$work/raw/$side.mp4" -frames:v 1 -vf scale=640:-2:flags=lanczos \
    -c:v libwebp -quality 82 "$site/shop-123-capture-$side.webp"
done

ls -l "$site"
# What evidence-trust.logic.ts records.
shasum -a 256 "$work/raw/before.mp4" "$work/raw/after.mp4" "$work/scroll.mp4"
