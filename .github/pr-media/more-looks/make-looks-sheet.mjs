// One real frame, graded by each new look: the engine's generated .cube LUTs (lut-library.ts) applied with
// ffmpeg's lut3d, exactly the filter the looks lower to. Writes looks-sheet.webp next to this file.
//
//   CLIP=/path/to/video_2.mp4 node --experimental-transform-types .github/pr-media/more-looks/make-looks-sheet.mjs
//
// Needs ffmpeg with drawtext and libwebp (mise's) on PATH, and node >= 24 (runs the engine's .ts directly).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const CLIP = process.env.CLIP ?? path.join(ROOT, 'packages/leclap-creative-kit/src/library/videos/video_2.mp4');
const SRC = path.join(ROOT, 'packages/ffmpeg-video-composer/src');
const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'looks-'));

// lut-library.ts imports '@/core/footage/lut-cube'; stage both files side by side with a relative import.
fs.copyFileSync(path.join(SRC, 'core/footage/lut-cube.ts'), path.join(work, 'lut-cube.ts'));
fs.writeFileSync(
  path.join(work, 'lut-library.ts'),
  fs
    .readFileSync(path.join(SRC, 'editor/presets/lut-library.ts'), 'utf8')
    .replace('@/core/footage/lut-cube', './lut-cube.ts')
);
const { cubeFor } = await import(path.join(work, 'lut-library.ts'));

const looks = [
  ['none', 'No look'],
  ['golden-hour', 'Golden hour'],
  ['cyberpunk', 'Cyberpunk'],
  ['vaporwave', 'Vaporwave'],
  ['bleach-bypass', 'Bleach bypass'],
  ['classic-chrome', 'Classic chrome'],
];
const W = 640;
const H = 360;
const frame = path.join(work, 'frame.png');
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-ss',
  '2',
  '-i',
  CLIP,
  '-frames:v',
  '1',
  '-vf',
  `scale=${W}:${H}`,
  frame,
]);

const tiles = looks.map(([id, label]) => {
  const out = path.join(work, `${id}.png`);
  let vf = '';
  if (id !== 'none') {
    const cube = path.join(work, `${id}.cube`);
    fs.writeFileSync(cube, cubeFor(id));
    vf = `lut3d=file=${cube},`;
  }
  vf += `drawbox=x=0:y=ih-44:w=iw:h=44:c=black@0.6:t=fill,drawtext=fontfile=${FONT}:text='${label}':x=16:y=h-34:fontsize=26:fontcolor=white`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', frame, '-vf', vf, out]);
  return out;
});

const sheet = path.join(work, 'sheet.png');
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  ...tiles.flatMap((t) => ['-i', t]),
  '-filter_complex',
  '[0][1][2]hstack=inputs=3[a];[3][4][5]hstack=inputs=3[b];[a][b]vstack',
  sheet,
]);
const dest = path.join(import.meta.dirname, 'looks-sheet.webp');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', sheet, '-c:v', 'libwebp', '-quality', '82', dest]);
fs.copyFileSync(sheet, '/tmp/looks-sheet.png');
console.log(`looks-sheet.webp ${(fs.statSync(dest).size / 1024).toFixed(1)} KB`);
