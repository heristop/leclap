#!/usr/bin/env bash
# Turns the PNGs of shots.mjs into the still WebP snapshots (q82): before|after pairs for the clips section,
# the new capabilities section alone. Needs mise's FFmpeg (Homebrew's has no libwebp).
# Usage: stills.sh <pngDir> <outDir>
set -euo pipefail
in=${1:-build/web-evidence/shots}
out=${2:-.github/pr-media/web-evidence-walkthrough}
for w in 1440 390; do
  for t in light dark; do
    # Pad the shorter side to the taller one (theme background), then put before on the left.
    bg=$([ "$t" = light ] && echo 0xf0f0f4 || echo 0x121214)
    ffmpeg -y -loglevel error -i "$in/before-clips-$w-$t.png" -i "$in/after-clips-$w-$t.png" -filter_complex \
      "[0]scale=iw/2:-2[a];[1]scale=iw/2:-2[b];[a][b]xstack=inputs=2:layout=0_0|w0+16_0:fill=$bg" \
      -c:v libwebp -quality 82 "$out/clips-$w-$t.webp"
    # The capabilities section is tall: two stills, split just above the Sound group (CSS px written by shots.mjs).
    h=$(ffprobe -v error -show_entries stream=height -of csv=p=0 "$in/after-capabilities-$w-$t.png")
    split=$(( $(cat "$in/after-capabilities-$w-$t.split") * 2 ))
    ffmpeg -y -loglevel error -i "$in/after-capabilities-$w-$t.png" \
      -vf "crop=iw:$split:0:0,scale=iw/2:-2" -c:v libwebp -quality 82 "$out/capabilities-$w-$t-1.webp"
    ffmpeg -y -loglevel error -i "$in/after-capabilities-$w-$t.png" \
      -vf "crop=iw:$((h - split)):0:$split,scale=iw/2:-2" -c:v libwebp -quality 82 "$out/capabilities-$w-$t-2.webp"
  done
done
