// One real frame of the cafe clip under each retro look, lowered by the engine (the filter chains in
// looks.ts, rendered through `leclap snapshot`), not a CSS approximation. Writes looks-sheet.webp next to this file.
//
//   CLIP=/path/to/video_2.mp4 node .github/pr-media/retro-looks/make-looks-sheet.mjs
//
// Needs the CLI built on the branch (packages/leclap-cli/dist), and ffmpeg with drawtext and libwebp (mise's).
// The tracking band hops every 0.12 s, so the sixth tile shows the same look 0.3 s later with the band lower down.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const CLIP = process.env.CLIP ?? path.join(ROOT, 'packages/leclap-creative-kit/src/library/videos/video_2.mp4');
const CLI = path.join(ROOT, 'packages/leclap-cli/dist/index.js');
const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-looks-'));
const assets = path.join(work, 'assets');
fs.mkdirSync(path.join(assets, 'videos'), { recursive: true });
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-t',
  '6',
  '-i',
  CLIP,
  '-an',
  '-c:v',
  'libx264',
  '-preset',
  'veryfast',
  '-crf',
  '20',
  '-pix_fmt',
  'yuv420p',
  path.join(assets, 'videos/video_2.mp4'),
]);

const tiles = [
  ['none', 'No look', 1.1],
  ['vhs', 'VHS', 1.1],
  ['vhs-tracking', 'VHS tracking', 1.1],
  ['super-8', 'Super 8', 1.1],
  ['old-film', 'Old film', 1.1],
  ['vhs-tracking', 'VHS tracking, 0.3 s later', 1.4],
];
const W = 640;
const H = 360;

const pngs = tiles.map(([look, label, at], i) => {
  const global = {
    orientation: 'landscape',
    fps: 30,
    musicEnabled: false,
    seed: 2,
    ...(look === 'none' ? {} : { look }),
  };
  const template = {
    meta: { name: 'sheet' },
    global,
    sections: [{ name: 'clip', type: 'video', options: { duration: 4, videoUrl: 'videos/video_2.mp4' } }],
  };
  const tpl = path.join(work, `${i}.json`);
  fs.writeFileSync(tpl, JSON.stringify(template));
  const out = path.join(work, `out-${i}`);
  execFileSync('node', [CLI, 'snapshot', tpl, '--at', String(at), '--assets', assets, '--out', out], {
    stdio: 'ignore',
  });
  const frame = path.join(
    out,
    fs.readdirSync(out).find((f) => f.endsWith('.png'))
  );
  const dest = path.join(work, `tile-${i}.png`);
  const vf = `scale=${W}:${H},drawbox=x=0:y=ih-44:w=iw:h=44:c=black@0.6:t=fill,drawtext=fontfile=${FONT}:text='${label}':x=16:y=h-34:fontsize=26:fontcolor=white`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', frame, '-vf', vf, dest]);
  return dest;
});

const sheet = path.join(work, 'sheet.png');
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  ...pngs.flatMap((t) => ['-i', t]),
  '-filter_complex',
  '[0][1][2]hstack=inputs=3[a];[3][4][5]hstack=inputs=3[b];[a][b]vstack',
  sheet,
]);
const dest = path.join(import.meta.dirname, 'looks-sheet.webp');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', sheet, '-c:v', 'libwebp', '-quality', '82', dest]);
console.log(`looks-sheet.webp ${(fs.statSync(dest).size / 1024).toFixed(1)} KB`);
