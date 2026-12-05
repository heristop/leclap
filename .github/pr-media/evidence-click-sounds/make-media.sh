#!/usr/bin/env bash
# Regenerates this PR's evidence: a walkthrough whose synthesized cursor clicks softly on each press
# (evidence.cursor.click.sound) over a quiet music bed (evidence.music), then the audio checks: the volume of the
# clicks and of the bed, and the stretches of silence the output QC would count.
# Run from the repository root with an FFmpeg that has drawtext (mise's or ffmpeg-static) on PATH, after
# `pnpm --filter ffmpeg-video-composer build` and `pnpm --filter @leclap/cli build`. The bed is a royalty-free track of
# the web app's music library (apps/leclap-web/public/musics, credited in public/CREDITS.txt), copied into the project.
set -euo pipefail
here=.github/pr-media/evidence-click-sounds
work=build/evidence-click-sounds
mkdir -p "$work"
# 1. One capture with no pointer track (the fixture page of the synthesized cursor's evidence).
[ -f "$work/plain.webm" ] || node .github/pr-media/evidence-cursor-from-steps/record.mjs "$work"
cp apps/leclap-web/public/musics/afterword-zen-lofi.mp3 "$work/bed.mp3"
# 2. The house asks for the click sound and the bed; the project root is the folder of the config.
echo '{"project":{"name":"LeClap"},"evidence":{"cursor":{"synthesize":true,"click":{"sound":true}},"music":{"src":"bed.mp3"}}}' > "$work/leclap.config.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --config "$work/leclap.config.json" --assets apps/leclap-web/public --poster --manifest --qc --preview \
  -o "$work/leclap-evidence-click-sounds-evidence.mp4"
cp "$work"/leclap-evidence-click-sounds-evidence{.mp4,.webp,.preview.webp} "$here/"
# 3. The same render with neither key: what the QC flagged before.
echo '{"project":{"name":"LeClap"},"evidence":{"cursor":{"synthesize":true}}}' > "$work/leclap.silent.json"
node packages/leclap-cli/dist/index.js render evidence-house --content "$here/content.json" \
  --config "$work/leclap.silent.json" --assets apps/leclap-web/public --qc -o "$work/silent.mp4"
# 4. The audio, before and after: peak and mean level, and the stretches under -50 dB (the QC counts the share of the
# video they cover: 98% before, 47% with the clicks and the bed). Two waveforms: before above, after below.
{
  for f in "$work/silent.mp4" "$work/leclap-evidence-click-sounds-evidence.mp4"; do
    echo "== $f"
    ffmpeg -hide_banner -nostats -i "$f" -vn -af volumedetect,silencedetect=n=-50dB:d=0.1 -f null - 2>&1 \
      | grep -E 'mean_volume|max_volume|silence_(start|end)' || true
  done
} | tee "$here/audio-check.txt"
ffmpeg -hide_banner -loglevel error -y -i "$work/silent.mp4" -i "$work/leclap-evidence-click-sounds-evidence.mp4" -filter_complex \
  "[0:a]showwavespic=s=1280x180:colors=0xff6b6b:scale=sqrt[a];[1:a]showwavespic=s=1280x180:colors=0x7C83FD:scale=sqrt[b];[a][b]vstack" \
  -frames:v 1 "$here/leclap-evidence-click-sounds-audio.png"
