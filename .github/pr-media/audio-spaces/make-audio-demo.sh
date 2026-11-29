#!/usr/bin/env bash
# Renders the audio demo: one spoken greeting on the cafe clip, eight times (original, room, hall, cathedral, stadium, vinyl,
# bass boost, treble boost), a caption per version, rendered by this branch's own CLI. Needs mise's ffmpeg on PATH,
# macOS `say`, the core + CLI built, and the cafe clip (packages/leclap-creative-kit/src/library/videos/video_2.mp4)
# as real media (not an LFS pointer). Also writes per-effect clips, band levels and spectrograms to $WORK.
#   WORK=/path/to/scratch bash make-audio-demo.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
WORK="${WORK:-$ROOT/build/pr/audio-spaces}"
SRC="${SRC:-$ROOT/packages/leclap-creative-kit/src/library/videos/video_2.mp4}"
CLI="node $ROOT/packages/leclap-cli/dist/index.js"
mkdir -p "$WORK/assets"
say -v Samantha -r 170 -o "$WORK/speech.aiff" "Welcome to the cafe. Your coffee is ready, and it is on the house."
ffmpeg -hide_banner -loglevel error -y -i "$SRC" -i "$WORK/speech.aiff" \
  -filter_complex "[0:v]scale=1280:720,fps=30[v];[1:a]adelay=300|300,apad,aresample=44100,aformat=channel_layouts=stereo[a]" \
  -map "[v]" -map "[a]" -t 5 -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 128k "$WORK/assets/speech.mp4"
# the same clip as VP9/Opus for the web builder captures (Playwright's Chromium has no H.264)
ffmpeg -hide_banner -loglevel error -y -i "$WORK/assets/speech.mp4" -c:v libvpx-vp9 -b:v 1M -deadline realtime -cpu-used 8 -c:a libopus "$WORK/video_2.webm"
cp "$HERE/audio-demo.template.json" "$WORK/audio-demo.template.json"
$CLI validate "$WORK/audio-demo.template.json"
$CLI render "$WORK/audio-demo.template.json" --assets "$WORK/assets" --build "$WORK/build" \
  -o "$WORK/audio-demo.raw.mp4" --manifest --qc
# H.264 yuv420p bt709, AAC, faststart
ffmpeg -hide_banner -loglevel error -y -i "$WORK/audio-demo.raw.mp4" -c:v libx264 -crf 27 -preset slow -pix_fmt yuv420p \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 160k -movflags +faststart \
  "$HERE/leclap-187-audio-spaces-audio.mp4"
ls -la "$HERE/leclap-187-audio-spaces-audio.mp4"
