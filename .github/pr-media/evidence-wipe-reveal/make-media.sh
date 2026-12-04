#!/usr/bin/env bash
# Regenerates this PR's evidence: the wipe reveal, shown on pairs of captures that differ in one button. A dark page
# wipes from the right with the knob, a light page wipes from the bottom, and the dark pair also plays side by side.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH.
set -euo pipefail
here=.github/pr-media/evidence-wipe-reveal
cap=build/evidence-self/wipe-captures
mkdir -p "$cap" build/evidence-self
echo '{"project":{"name":"LeClap"}}' > build/evidence-self/leclap.config.json
# 1. Two pairs of 1280x720 captures of the same page: only the button colour differs.
dark="drawbox=x=0:y=0:w=1280:h=64:color=0x2a2f45:t=fill,drawbox=x=80:y=140:w=520:h=24:color=0x4a5070:t=fill,drawbox=x=80:y=190:w=420:h=24:color=0x4a5070:t=fill,drawbox=x=80:y=440:w=1120:h=180:color=0x252a3d:t=fill"
light="drawbox=x=0:y=0:w=1280:h=64:color=0xffffff:t=fill,drawbox=x=0:y=64:w=1280:h=1:color=0xdfe2e8:t=fill,drawbox=x=80:y=140:w=520:h=24:color=0xc9cdd6:t=fill,drawbox=x=80:y=190:w=420:h=24:color=0xdfe2e8:t=fill,drawbox=x=80:y=440:w=1120:h=180:color=0xffffff:t=fill,drawbox=x=80:y=440:w=1120:h=180:color=0xdfe2e8:t=2"
for side in before after; do
  [ "$side" = before ] && button=0x3b6fe0 || button=0x2fb36b
  ffmpeg -y -v error -f lavfi -i color=c=0x171a28:size=1280x720:rate=30 -t 8 \
    -vf "$dark,drawbox=x=860:y=300:w=280:h=84:color=$button:t=fill" -pix_fmt yuv420p "$cap/$side.mp4"
  ffmpeg -y -v error -f lavfi -i color=c=0xf4f5f7:size=1280x720:rate=30 -t 8 \
    -vf "$light,drawbox=x=860:y=300:w=280:h=84:color=$button:t=fill" -pix_fmt yuv420p "$cap/light-$side.mp4"
done
# 2. The evidence: a wipe from the right with the knob, a wipe from the bottom, and a side-by-side viewport.
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --config build/evidence-self/leclap.config.json --qc --poster --preview \
  -o "$here/leclap-evidence-wipe-reveal-evidence.mp4"
