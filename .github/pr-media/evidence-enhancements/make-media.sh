#!/usr/bin/env bash
# Regenerates the evidence of the evidence enhancements PR: a LeClap evidence video of the demo shop
# (examples/agentic-pr-video/demo-shop) on a desktop and a phone viewport, with its poster, preview and PR block.
#   bash .github/pr-media/evidence-enhancements/make-media.sh
# Needs the built engine and CLI (pnpm --filter ffmpeg-video-composer build && pnpm --filter @leclap/cli build),
# Playwright's chromium (from apps/leclap-web) and an FFmpeg with drawtext and libwebp (mise's; Homebrew's has neither).
# Captures and scratch renders go to build/pr-media/evidence-enhancements/ (git-ignored); the curated media land here.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
cd "$ROOT"   # the house style is the root leclap.config.json, found from the working directory

FF="${FFMPEG:-$(mise which ffmpeg)}"
export PATH="$(dirname "$FF"):$PATH"
WORK="$ROOT/build/pr-media/evidence-enhancements"
NAME=leclap-evidence-enhancements-evidence
mkdir -p "$WORK/raw"

# 1. Captures: the demo shop's own desktop walkthroughs (1280 x 720) and phone ones (390 x 844).
if [ ! -f "$WORK/raw/after.mp4" ]; then
  (cd apps/leclap-web && node "$ROOT/examples/agentic-pr-video/demo-shop/record.mjs" --out "$WORK/raw")
fi
[ -f "$WORK/raw/phone-after.mp4" ] || FFMPEG="$FF" node "$HERE/record-phone.mjs" "$WORK/raw"

# 2. Render: captures are relative to the content file, so it sits beside them.
cp "$HERE/content.json" "$WORK/content.json"
LECLAP=(node "$ROOT/packages/leclap-cli/dist/index.js")
"${LECLAP[@]}" validate evidence-house --content "$WORK/content.json"
"${LECLAP[@]}" render evidence-house --content "$WORK/content.json" --assets apps/leclap-web/public \
  --poster --preview --pr-block github --qc --max-size 10 -o "$WORK/$NAME.mp4"

# 3. A contact sheet to look at before publishing (one frame a second).
"$FF" -v error -y -i "$WORK/$NAME.mp4" -vf "fps=1,scale=480:-2,tile=6x3:padding=4" -frames:v 1 \
  -c:v libwebp -quality 80 "$WORK/contact-sheet.webp"

cp "$WORK/$NAME.mp4" "$WORK/$NAME.webp" "$WORK/$NAME.preview.webp" "$WORK/$NAME.pr.md" "$WORK/contact-sheet.webp" "$HERE/"
echo "Wrote $HERE/$NAME.{mp4,webp,preview.webp,pr.md} and contact-sheet.webp"
