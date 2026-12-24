#!/usr/bin/env bash
# The /autotrim card of the home page's use cases: a poster and a silent loop of about three seconds, cut from the
# product film where the four hesitations leave the words and the waveform. Two crops of the film on its own ground:
# the words, and the waveform running off the left edge. The speaker is left out of the frame.
# Usage: use-case-loop.sh <film.mp4> [outDir]   (needs FFmpeg, cwebp and img2webp; frames go to build/use-case-loop)
set -euo pipefail
film=$1
out=${2:-apps/leclap-web/public/images/use-cases}
work=build/use-case-loop
mkdir -p "$work"

compose="split=2[a][b];\
[a]crop=900:250:738:326,scale=1.75*iw:-2:flags=lanczos[words];\
[b]crop=1034:176:790:832,scale=1.75*iw:-2:flags=lanczos[wave];\
[bg][words]overlay=112:150:shortest=1[top];[top][wave]overlay=0:640:shortest=1"
ground=$(ffmpeg -v error -ss 9.5 -i "$film" -frames:v 1 -vf crop=8:8:1700:40,scale=1:1 -f rawvideo -pix_fmt rgb24 - | xxd -p)
# frames <count> <fps> <width> <prefix>: that many frames from 9.5 s, when the four hesitations are all up.
frames() {
  ffmpeg -v error -y -f lavfi -i "color=0x$ground:s=1920x1080:r=60" -ss 9.5 -i "$film" -filter_complex \
    "[0]format=gbrp[bg];[1]fps=60,format=gbrp,$compose,fps=$2,scale=$3:-2:flags=lanczos" \
    -frames:v "$1" "$work/$4-%03d.png"
}

frames 1 60 720 poster
cwebp -quiet -q 84 "$work/poster-001.png" -o "$out/autotrim.webp"

# The hesitations rest, leave one by one, and the clean take rests before the loop starts again.
count=25
frames "$count" 15 416 loop
args=()
for i in $(seq 1 "$count"); do
  ms=67
  if [ "$i" = 1 ]; then ms=600; fi
  if [ "$i" = "$count" ]; then ms=1200; fi
  args+=(-lossy -q 74 -d "$ms" "$work/loop-$(printf %03d "$i").png")
done
img2webp -loop 0 -m 6 "${args[@]}" -o "$out/autotrim-loop.webp"
ls -l "$out"/autotrim*.webp
