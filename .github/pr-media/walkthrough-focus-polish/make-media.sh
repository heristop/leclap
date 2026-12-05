#!/usr/bin/env bash
# Regenerates this PR's evidence: the polished per-step focus of an evidence walkthrough (settle, glide, release, zoom pull-back), rendered by LeClap itself.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH.
set -euo pipefail
here=.github/pr-media/walkthrough-focus-polish
work=build/walkthrough-focus-polish
leclap="node packages/leclap-cli/dist/index.js"
mkdir -p "$work"
ffmpeg -y -v error -f lavfi -i testsrc2=size=1280x720:rate=30 -t 8 -pix_fmt yuv420p build/walkthrough-focus-polish/tour.mp4
: > "$work/list.txt"
for style in spotlight zoom highlight; do
  echo "{\"project\":{\"name\":\"LeClap\"},\"evidence\":{\"motion\":{\"focus\":\"$style\"}}}" > "$work/$style.config.json"
  sed "s/STYLE/$style/g" "$here/content.json" > "$here/.content.$style.json"
  $leclap render evidence-house --content "$here/.content.$style.json" --config "$work/$style.config.json" \
    --qc -o "$work/$style.mp4"
  rm -f "$here/.content.$style.json"
  echo "file '$style.mp4'" >> "$work/list.txt"
done
# Cut the renders by their known layout (19.4 s each: intro to 4.3 s, walkthrough to 11.4 s, synthesis and outro after
# 11.6 s) and keep one intro, the three walkthroughs, one synthesis and outro, with a 0.3 s fade between them.
f=0.3
ffmpeg -y -v error \
  -i "$work/spotlight.mp4" -i "$work/zoom.mp4" -i "$work/highlight.mp4" \
  -filter_complex "
    [0:v]trim=0:11.4,setpts=PTS-STARTPTS[v0];  [0:a]atrim=0:11.4,asetpts=PTS-STARTPTS[a0];
    [1:v]trim=4.3:11.4,setpts=PTS-STARTPTS[v1];[1:a]atrim=4.3:11.4,asetpts=PTS-STARTPTS[a1];
    [2:v]trim=4.3:11.4,setpts=PTS-STARTPTS[v2];[2:a]atrim=4.3:11.4,asetpts=PTS-STARTPTS[a2];
    [2:v]trim=11.6,setpts=PTS-STARTPTS[v3];    [2:a]atrim=11.6,asetpts=PTS-STARTPTS[a3];
    [v0][v1]xfade=transition=fade:duration=$f:offset=11.1[x1];
    [x1][v2]xfade=transition=fade:duration=$f:offset=17.9[x2];
    [x2][v3]xfade=transition=fade:duration=$f:offset=24.7,format=yuv420p[v];
    [a0][a1]acrossfade=d=$f[b1];[b1][a2]acrossfade=d=$f[b2];[b2][a3]acrossfade=d=$f[a]" \
  -map "[v]" -map "[a]" -r 30 -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 128k -movflags +faststart \
  "$here/leclap-walkthrough-focus-polish-evidence.mp4"
# The poster and the preview show the spotlight walkthrough, step 1's mark in.
ffmpeg -y -v error -ss 6 -i "$here/leclap-walkthrough-focus-polish-evidence.mp4" -frames:v 1 -vf scale=640:-2 -c:v libwebp -quality 82 "$here/leclap-walkthrough-focus-polish-evidence.webp"
ffmpeg -y -v error -ss 4.6 -t 5 -i "$here/leclap-walkthrough-focus-polish-evidence.mp4" -vf fps=8,scale=480:-2 -loop 0 -c:v libwebp -quality 55 "$here/leclap-walkthrough-focus-polish-evidence.preview.webp"
# Checks of the final file: format, black frames, length of audio against video.
out="$here/leclap-walkthrough-focus-polish-evidence.mp4"
ffprobe -v error -show_entries stream=codec_type,pix_fmt,color_space,color_primaries,color_transfer,r_frame_rate,duration -of compact "$out"
ffmpeg -v info -i "$out" -vf blackdetect=d=0.2:pic_th=0.98 -an -f null - 2>&1 | grep black_start || echo "no black stretch"
