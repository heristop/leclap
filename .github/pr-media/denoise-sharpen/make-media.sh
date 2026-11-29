#!/usr/bin/env bash
# Before/after evidence for grade.denoise and grade.sharpen: the four scenes of the footage-cleanup sample
# (as shot, denoise, sharpen, both), rendered by the engine at 1280x720, cropped 1:1 (480x240 around the
# laptop corner and logo) and tiled 2x2. Needs `node examples/showcase/render-previews.mjs --id footage-cleanup` first
# and an ffmpeg with drawtext and libwebp (mise's).
set -euo pipefail
cd "$(dirname "$0")/../../.."
SRC=build/showcase/full/footage-cleanup/output.mp4
OUT=.github/pr-media/denoise-sharpen
FONT=packages/leclap-creative-kit/src/library/fonts/Oswald.ttf
LABELS=("As shot" "denoise 0.8" "sharpen 0.6" "denoise 0.8 + sharpen 0.6")
panel() { # index
  local i=$1 s
  s=$(awk "BEGIN{print $i*2.5+0.3}")
  echo "[0:v]trim=start=$s:duration=2,setpts=PTS-STARTPTS,crop=480:240:330:290,drawbox=x=0:y=0:w=480:h=34:color=black@0.65:t=fill,drawtext=fontfile=$FONT:text='${LABELS[$i]}':fontsize=24:fontcolor=white:x=10:y=5[p$i]"
}
GRAPH="$(panel 0);$(panel 1);$(panel 2);$(panel 3);[p0][p1][p2][p3]xstack=inputs=4:layout=0_0|480_0|0_240|480_240,format=yuv420p[v]"
ffmpeg -hide_banner -loglevel error -y -i "$SRC" -filter_complex "$GRAPH" -map '[v]' -r 24 \
  -c:v libx264 -crf 24 -preset slow -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -movflags +faststart -an "$OUT/denoise-sharpen-crops.mp4"
ffmpeg -hide_banner -loglevel error -y -i "$OUT/denoise-sharpen-crops.mp4" -ss 0.8 -frames:v 1 -c:v libwebp -lossless 1 "$OUT/engine-sheet.webp"
