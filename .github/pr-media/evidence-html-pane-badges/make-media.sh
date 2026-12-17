#!/usr/bin/env bash
# Regenerates this PR's evidence: the BEFORE / AFTER pill above an evidence pane, drawn by drawtext on the merge base
# and as an html layer on this branch, rendered by LeClap itself.
# Run from the repository root once the engine and the CLI are built, with an FFmpeg that has drawtext (mise's or
# ffmpeg-static) on PATH. The engine is the same on both sides: only the evidence-comparison partial changed, so the
# before renders the merge base's partial with this engine.
set -euo pipefail
here=.github/pr-media/evidence-html-pane-badges
work=build/evidence-html-pane-badges
leclap="node packages/leclap-cli/dist/index.js"
mkdir -p "$work/base" "$work/branch"
git show "$(git merge-base origin/main HEAD)":packages/leclap-creative-kit/src/partials/evidence-comparison.json \
  > "$work/base/evidence-comparison.json"
cp packages/leclap-creative-kit/src/partials/evidence-comparison.json "$work/branch/evidence-comparison.json"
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

const [partialFile, out, look] = process.argv.slice(2);
const work = path.resolve('build/evidence-html-pane-badges');
const before = path.join(work, 'clips-1440-dark.mp4');
const after = path.join(work, 'capabilities-1440-dark-1.mp4');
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
for side in base branch; do
  node "$work/pills.mjs" "$work/$side/evidence-comparison.json" "$work/$side-tint-full.mp4" '{"badgeStyle":"tint"}'
  node "$work/pills.mjs" "$work/$side/evidence-comparison.json" "$work/$side-rounded-full.mp4" '{"badgeRadius":8}'
  # The capture each pane of the evidence shows: the before pane's pill, its chip and the top of the pane.
  for look in tint rounded; do
    ffmpeg -y -v error -i "$work/$side-$look-full.mp4" -vf "crop=640:480:8:60" -c:v libx264 -crf 14 -pix_fmt yuv420p \
      "$work/$side-$look.mp4"
  done
done
out="$here/leclap-evidence-html-pane-badges-evidence.mp4"
echo '{"project":{"name":"LeClap"}}' > "$work/config.json"
$leclap render evidence --content "$here/content.json" --config "$work/config.json" --qc -o "$out"
ffmpeg -y -v error -ss 9 -i "$out" -frames:v 1 -vf scale=640:-2 -c:v libwebp -quality 82 \
  "$here/leclap-evidence-html-pane-badges-evidence.webp"
# Checks of the final file: format, black frames.
ffprobe -v error -show_entries stream=codec_type,pix_fmt,color_space,r_frame_rate,duration -of compact "$out"
ffmpeg -v info -i "$out" -vf blackdetect=d=0.2:pic_th=0.98 -an -f null - 2>&1 | grep black_start || echo "no black stretch"
