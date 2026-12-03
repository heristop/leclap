#!/usr/bin/env bash
# From the repo root, set BEFORE_URL and AFTER_URL to the two dev servers.
set -euo pipefail

MEDIA=.github/pr-media/home-agent-terminal
RAW=build/pr-home-agent-terminal/raw
CLI=packages/leclap-cli/dist/index.js
VIDEO=leclap-pr-240-evidence.mp4

node "$MEDIA/record.mjs"
for scene in hero walkthrough terminal faq; do
  for size in desktop phone; do
    for theme in light dark; do
      name="$scene-$size-$theme"
      background=0xf5f2fa
      if [[ "$theme" == dark ]]; then background=0x141416; fi
      ffmpeg -v error -y -i "$RAW/$name-before.png" -i "$RAW/$name-after.png" \
        -filter_complex "[0][1]xstack=inputs=2:layout=0_0|w0_0:fill=$background,scale='min(2400,iw)':-2" \
        -c:v libwebp -quality 82 "$MEDIA/$name.webp"
    done
  done
done

node "$CLI" validate evidence-house --content "$MEDIA/content.json"
node "$CLI" render evidence-house --content "$MEDIA/content.json" --assets apps/leclap-web/public \
  --poster --manifest --qc --max-size 10 -o "build/pr-home-agent-terminal/$VIDEO"
cp "build/pr-home-agent-terminal/$VIDEO" "build/pr-home-agent-terminal/${VIDEO%.mp4}.webp" "$MEDIA/"
