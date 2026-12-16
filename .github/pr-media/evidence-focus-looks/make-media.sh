#!/usr/bin/env bash
# Regenerates this PR's evidence: the same LeClap capture walked through in the classic spotlight and in the new
# house look (rounded), side by side. Run from the repository root with mise's FFmpeg (drawtext + libwebp) on PATH,
# after `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`.
# LOOKS=1 also renders soft, ring and lift and writes the docs still of the five looks.
set -euo pipefail
here=.github/pr-media/evidence-focus-looks
work=build/pr/evidence-focus-looks
leclap="node packages/leclap-cli/dist/index.js"
mkdir -p "$work"

# A 12 s capture of the web app's capabilities page (a still screenshot held, 1440x1094).
ffmpeg -hide_banner -loglevel error -y -loop 1 -i .github/pr-media/web-evidence-walkthrough/capabilities-1440-light-1.webp \
  -t 12 -r 30 -vf format=yuv420p -c:v libx264 -crf 18 "$work/capabilities.mp4"

# The walkthrough in one look: the house shell, motion.spotlight.look overridden by the content file.
walk() {
  python3 - "$here/walkthrough.json" "$work/walk-$1.json" "$1" <<'PY'
import json, sys
content = json.load(open(sys.argv[1]))
content['motion'] = {'spotlight': {'look': sys.argv[3]}}
json.dump(content, open(sys.argv[2], 'w'), indent=2)
PY
  $leclap render evidence-house --content "$work/walk-$1.json" --assets apps/leclap-web/public -o "$work/walk-$1.mp4"
}

looks=(classic rounded)
[ "${LOOKS:-0}" = 1 ] && looks=(classic soft rounded ring lift)
for look in "${looks[@]}"; do walk "$look"; done

# The walkthrough's pane alone (between the intro and the outro cards, without the header and the captions), as the
# two sides of the comparison, so each look reads at a useful size.
for side in before:classic after:rounded; do
  ffmpeg -hide_banner -loglevel error -y -ss 4 -t 11 -i "$work/walk-${side#*:}.mp4" -an \
    -vf crop=592:444:344:152 -c:v libx264 -crf 16 "$work/${side%%:*}.mp4"
done

$leclap validate evidence-house --content "$here/content.json"
$leclap render evidence-house --content "$here/content.json" --assets apps/leclap-web/public \
  -o "$work/evidence-focus-looks.mp4"
cp "$work/evidence-focus-looks.mp4" "$here/leclap-focus-looks-evidence.mp4"

if [ "${LOOKS:-0}" = 1 ]; then
  # One still per look, the title step settled (7 s into the render), for docs/media/focus-looks/looks.webp.
  args=()
  for look in classic soft rounded ring lift; do args+=(-ss 7 -i "$work/walk-$look.mp4"); done
  ffmpeg -hide_banner -loglevel error -y "${args[@]}" -filter_complex \
    "[0:v]crop=730:280:280:95,scale=486:-2[a];[1:v]crop=730:280:280:95,scale=486:-2[b];[2:v]crop=730:280:280:95,scale=486:-2[c];[3:v]crop=730:280:280:95,scale=486:-2[d];[4:v]crop=730:280:280:95,scale=486:-2[e];[a][b][c][d][e]xstack=inputs=5:layout=0_0|w0_0|w0+w1_0|0_h0|w0_h0:fill=0x141416" \
    -frames:v 1 -c:v libwebp -quality 85 docs/media/focus-looks/looks.webp
fi
