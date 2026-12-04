#!/usr/bin/env bash
# Rebuilds the evidence video of this PR from the repository root:
#   bash .github/pr-media/evidence-redact/make-media.sh
# The capture is a fake settings page (made-up email and token) drawn with ffmpeg; the render is the
# evidence-house template comparing it without and with `sides[].redact`. Needs an ffmpeg with drawtext.
set -euo pipefail
DIR=".github/pr-media/evidence-redact"
FONT="packages/leclap-creative-kit/src/library/fonts/RobotoMono.ttf"
ffmpeg -y -loglevel error -f lavfi -i "color=c=0xf5f5f7:s=1280x720:d=8:r=30" \
  -vf "drawbox=x=80:y=80:w=1120:h=560:color=white:t=fill,drawtext=fontfile=$FONT:text='Account settings':x=120:y=120:fontsize=44:fontcolor=0x1d1d1f,drawtext=fontfile=$FONT:text='Email':x=120:y=230:fontsize=26:fontcolor=0x6e6e73,drawtext=fontfile=$FONT:text='jane.doe@acme-corp.io':x=120:y=270:fontsize=34:fontcolor=0x1d1d1f,drawtext=fontfile=$FONT:text='API token':x=120:y=360:fontsize=26:fontcolor=0x6e6e73,drawtext=fontfile=$FONT:text='sk-live-4f9a2c7e1b88d03a':x=120:y=400:fontsize=34:fontcolor=0x1d1d1f,drawtext=fontfile=$FONT:text='Saved %{eif\:t\:d}s ago':x=120:y=520:fontsize=24:fontcolor=0x34c759" -c:v libx264 -pix_fmt yuv420p "$DIR/capture.mp4"
node packages/leclap-cli/dist/index.js render evidence-house --content "$DIR/content.json" \
  --config "$DIR/leclap.config.json" --qc --poster --preview -o "$DIR/evidence.mp4"
