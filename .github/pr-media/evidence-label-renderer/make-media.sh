#!/usr/bin/env bash
# Regenerates this PR's evidence: the BEFORE / AFTER pill above an evidence pane with labels.renderer drawtext (the
# comparison layout's own label and chip) and html (the default html layer), then the tint pill the evidence shells
# now draw by default next to one tuned with the badge keys, rendered by LeClap itself.
# Run from the repository root once the engine and the CLI are built, with an FFmpeg that has drawtext (mise's or
# ffmpeg-static) on PATH. Both sides render this branch's evidence-comparison partial: only labelRenderer differs.
set -euo pipefail
here=.github/pr-media/evidence-label-renderer
work=build/evidence-label-renderer
leclap="node packages/leclap-cli/dist/index.js"
mkdir -p "$work"
# Two LeClap screens held as clips: the panes the pills label.
for shot in clips-1440-dark capabilities-1440-dark-1; do
  ffmpeg -y -v error -loop 1 -i ".github/pr-media/web-evidence-walkthrough/$shot.webp" -t 3 -r 30 \
    -vf "scale=1024:768:force_original_aspect_ratio=increase,crop=1024:768,format=yuv420p" "$work/$shot.mp4"
done
# One comparison section of the partial, through the engine's public entry.
cat > "$work/pills.mjs" <<'JS'
import fs from 'node:fs';
import path from 'node:path';
import { compile, expandSectionsSafe } from '../../packages/ffmpeg-video-composer/dist/index.js';

const [out, look] = process.argv.slice(2);
const work = path.resolve('build/evidence-label-renderer');
const before = path.join(work, 'clips-1440-dark.mp4');
const after = path.join(work, 'capabilities-1440-dark-1.mp4');
const partialFile = path.resolve('packages/leclap-creative-kit/src/partials/evidence-comparison.json');
const partial = { id: 'evidence-comparison', ...JSON.parse(fs.readFileSync(partialFile, 'utf8')) };
const variables = {
  beforeSource: before,
  afterSource: after,
  duration: 3,
  holdAt: null,
  callout: false,
  highlight: false,
  product: 'LeClap',
  ticket: 'EVIDENCE',
  beforeTitle: 'Clips',
  afterTitle: 'Capabilities',
  ...JSON.parse(look),
};
const expansion = expandSectionsSafe({
  partials: [partial],
  global: { orientation: 'landscape', musicEnabled: false, fps: 30 },
  sections: [{ type: 'partial', ref: 'evidence-comparison', prefix: 'p_', variables }],
});

if (!expansion.ok) throw new Error(`${expansion.error.code}: ${expansion.error.message}`);

const { partials: _partials, ...descriptor } = expansion.data;
const buildDir = path.join(work, `render-${path.basename(out, '.mp4')}`);
const config = {
  buildDir,
  assetsDir: path.resolve('packages/leclap-creative-kit/src/library'),
  currentLocale: 'en',
  userVideoPaths: { [before]: before, [after]: after },
  trustedFiles: [before, after],
};
const output = await compile(config, descriptor);

if (!output) throw new Error(`${out}: the render failed`);

fs.copyFileSync(output, out);
JS
for renderer in drawtext html; do
  node "$work/pills.mjs" "$work/$renderer-solid-full.mp4" "{\"labelRenderer\":\"$renderer\"}"
  node "$work/pills.mjs" "$work/$renderer-tint-full.mp4" "{\"labelRenderer\":\"$renderer\",\"badgeStyle\":\"tint\"}"
  # The capture each pane of the evidence shows: the before pane's pill, its chip and the top of the pane.
  for look in solid tint; do
    ffmpeg -y -v error -i "$work/$renderer-$look-full.mp4" -vf "crop=640:480:8:60" -c:v libx264 -crf 14 \
      -pix_fmt yuv420p "$work/$renderer-$look.mp4"
  done
done
# The tint pill the shells default to, and one tuned with the badge keys: a stronger fill, no dot, the label as written.
node "$work/pills.mjs" "$work/html-custom-full.mp4" \
  '{"badgeStyle":"tint","badgeFill":0.16,"badgeDot":false,"badgeCase":"none","beforeBadge":"Before","afterBadge":"After"}'
ffmpeg -y -v error -i "$work/html-custom-full.mp4" -vf "crop=640:480:8:60" -c:v libx264 -crf 14 -pix_fmt yuv420p \
  "$work/html-custom.mp4"
out="$here/leclap-evidence-label-renderer-evidence.mp4"
# The house template, with the house style of the root leclap.config.json and the web app's public assets.
$leclap render evidence-house --content "$here/content.json" --assets apps/leclap-web/public --qc -o "$out"
ffmpeg -y -v error -ss 9 -i "$out" -frames:v 1 -vf scale=640:-2 -c:v libwebp -quality 82 \
  "$here/leclap-evidence-label-renderer-evidence.webp"
# Checks of the final file: format, black frames.
ffprobe -v error -show_entries stream=codec_type,pix_fmt,color_space,r_frame_rate,duration -of compact "$out"
ffmpeg -v info -i "$out" -vf blackdetect=d=0.2:pic_th=0.98 -an -f null - 2>&1 | grep black_start || echo "no black stretch"
