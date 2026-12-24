#!/usr/bin/env bash
# Turns the PNGs of shots.mjs into still WebP snapshots (q82): the address before|after at each width and theme,
# then the take as filmed|autotrimmed, and the film, numbers and "one flag" sections alone. Needs mise's FFmpeg
# (Homebrew's has no libwebp).
# Usage: stills.sh <pngDir> <outDir>
set -euo pipefail
in=${1:-build/autotrim-evidence/shots}
out=${2:-.github/pr-media/web-autotrim-page}
for w in 1440 390; do
  for t in light dark; do
    bg=$([ "$t" = light ] && echo 0xf0f0f4 || echo 0x121214)
    pair() {
      ffmpeg -y -loglevel error -i "$in/$1-$w-$t.png" -i "$in/$2-$w-$t.png" -filter_complex \
        "[0]scale=iw/2:-2[a];[1]scale=iw/2:-2[b];[a][b]xstack=inputs=2:layout=0_0|w0+16_0:fill=$bg" \
        -c:v libwebp -quality 82 "$out/$3-$w-$t.webp"
    }
    pair before after-hero page
    pair after-hero after-fold take
    for id in demo quality use; do
      ffmpeg -y -loglevel error -i "$in/after-$id-$w-$t.png" -vf scale=iw/2:-2 -c:v libwebp -quality 82 "$out/$id-$w-$t.webp"
    done
  done
done
