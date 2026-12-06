// The evidence showcase's review rig: renders the showcase with today's `evidence-house` and writes contact sheets
// of fixed moments (0.0 s, frame 1, 0.5 s, two frames either side of each cut, the middle of each hold and each
// walkthrough step, the last frame) plus `leclap snapshot --per-section --sheet`, so every change to the template
// is compared against the same frames.
//
//   node examples/evidence-showcase/rig.ts [--out <dir>]      (from the repository root)
//
// It renders from the committed inputs only (raw/, media/, content.json, leclap.config.json), so a clean checkout
// gives the same frames; record.ts re-shoots them. <dir> (default .github/pr-media/evidence-showcase-baseline)
// receives the video, its poster, moments.json and the sheets as still WebP; sheets left by an earlier run go first.
// Needs the engine and CLI dist built, and an FFmpeg with drawtext and libwebp on PATH.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fixedMoments, sheetLabel, staleSheets, type ShowcaseTimeline } from './rig-helpers.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const { values } = parseArgs({ options: { out: { type: 'string' } } });
const out = path.resolve(repo, values.out ?? '.github/pr-media/evidence-showcase-baseline');
const work = path.join(here, 'build/rig');
const cli = path.join(repo, 'packages/leclap-cli/dist/index.js');
const font = path.join(repo, 'packages/leclap-creative-kit/src/library/fonts/RobotoMono.ttf');
const VIDEO = 'kiln-shop-482-evidence';
const TILE = { width: 640, height: 360, caption: 36 };
const SHEET = { cols: 3, rows: 3 };

// Run from the showcase folder: its leclap.config.json is the house style and its folder the project root.
function leclap(args: string[]): string {
  return execFileSync('node', [cli, ...args], { cwd: here, encoding: 'utf8' });
}

function ffmpeg(args: string[]) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });
}

function fresh(dir: string): string {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });

  return dir;
}

function pad3(index: number): string {
  return `${String(index).padStart(3, '0')}.png`;
}

fresh(work);
mkdirSync(out, { recursive: true });

for (const file of staleSheets(readdirSync(out))) rmSync(path.join(out, file));

// 1. The render, as the pr-evidence skill makes it.
const video = path.join(work, `${VIDEO}.mp4`);

const SHOWCASE = ['evidence-house', '--content', 'content.json', '--assets', 'media'];
const WEBP = ['-c:v', 'libwebp', '-quality', '82'];

console.log(leclap(['render', ...SHOWCASE, '--poster', '--manifest', '--qc', '-o', video]));

// 2. The moments, from the timeline the render followed and the frames it wrote.
const timeline: ShowcaseTimeline = JSON.parse(
  leclap(['timeline', 'evidence-house', '--content', 'content.json', '--json'])
);
const probe = ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames'];
const frameCount = Number(execFileSync('ffprobe', [...probe, '-of', 'csv=p=0', video], { encoding: 'utf8' }).trim());
const moments = fixedMoments(timeline, frameCount);

// 3. Every moment's frame in one decode, then a caption under each tile, then the tiles in sheets.
const frames = fresh(path.join(work, 'frames'));
const select = moments.map((moment) => `eq(n\\,${moment.frame})`).join('+');

const pick = `select='${select}',scale=${TILE.width}:${TILE.height}`;

ffmpeg(['-i', video, '-vf', pick, '-fps_mode', 'passthrough', path.join(frames, '%03d.png')]);

const extracted = readdirSync(frames).toSorted();

// A tile captioned with another moment's label is worse than no sheet: the select must have found every frame.
if (extracted.length !== moments.length) {
  throw new Error(`extracted ${extracted.length} frames for ${moments.length} moments from ${video}`);
}

const tiles = fresh(path.join(work, 'tiles'));

for (const [index, file] of extracted.entries()) {
  const caption = sheetLabel(moments[index]).replaceAll("'", '');
  const captionBand = `pad=${TILE.width}:${TILE.height + TILE.caption}:0:0:color=0x0c0d11`;
  const text = `drawtext=fontfile=${font}:text='${caption}':x=12:y=${TILE.height + 9}:fontsize=18:fontcolor=0xf7f7f8`;

  ffmpeg(['-i', path.join(frames, file), '-vf', `${captionBand},${text}`, path.join(tiles, pad3(index))]);
}

const perSheet = SHEET.cols * SHEET.rows;
const sheetCount = Math.ceil(moments.length / perSheet);

for (let sheet = 0; sheet < sheetCount; sheet += 1) {
  const name = `moments-${sheet + 1}.webp`;
  const group = fresh(path.join(work, `sheet-${sheet + 1}`));
  const first = sheet * perSheet;

  for (let index = 0; index < Math.min(perSheet, moments.length - first); index += 1) {
    copyFileSync(path.join(tiles, pad3(first + index)), path.join(group, pad3(index)));
  }

  const tile = `tile=${SHEET.cols}x${SHEET.rows}:padding=8:margin=8:color=0x0c0d11`;

  ffmpeg(['-i', path.join(group, '%03d.png'), '-vf', tile, '-frames:v', '1', ...WEBP, path.join(out, name)]);
  console.log(path.join(out, name));
}

// 4. The CLI's own look: each section once its entrances have landed.
const snapshots = fresh(path.join(work, 'snapshots'));

console.log(leclap(['snapshot', ...SHOWCASE, '--per-section', '--sheet', '3x3', '--out', snapshots]));

const sheets = readdirSync(snapshots).filter((file) => file.includes('sheet') && file.endsWith('.png'));

if (sheets.length === 0) throw new Error(`leclap snapshot --sheet wrote no sheet in ${snapshots}`);

for (const [index, file] of sheets.toSorted().entries()) {
  ffmpeg(['-i', path.join(snapshots, file), ...WEBP, path.join(out, `per-section-${index + 1}.webp`)]);
}

// The manifest stays in build/rig: it records the absolute paths of the inputs, which are this machine's.
for (const file of [`${VIDEO}.mp4`, `${VIDEO}.webp`]) {
  copyFileSync(path.join(work, file), path.join(out, file));
}

writeFileSync(
  path.join(out, 'moments.json'),
  `${JSON.stringify({ fps: timeline.fps, frameCount, moments }, null, 2)}\n`
);
console.log(`${moments.length} moments in ${sheetCount} sheets → ${path.relative(repo, out)}`);
