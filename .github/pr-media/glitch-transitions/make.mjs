// Regenerates the glitch / rgb-split / flash review media (issue #164).
//   node .github/pr-media/glitch-transitions/make.mjs <assets-dir> <work-dir>
// Needs the built engine and CLI (packages/leclap-cli/dist) and an ffmpeg with drawtext (mise's, not Homebrew's).
// <assets-dir> is any assets folder (the templates use only generated colour sections and the bundled font).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [assets, work] = process.argv.slice(2);
const out = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(out, '../../..');
const cli = path.join(repo, 'packages/leclap-cli/dist/index.js');
const FF = process.env.FFMPEG ?? 'ffmpeg';
mkdirSync(work, { recursive: true });

const palette = [
  { bg: '#121826', card: '#C9D2E0', ink: '#E8553A' },
  { bg: '#E8553A', card: '#F0E8DC', ink: '#121826' },
  { bg: '#2F6BFF', card: '#121826', ink: '#F0E8DC' },
  { bg: '#F0E8DC', card: '#CDBFA9', ink: '#2F6BFF' },
];

function section(i, label, seconds, transition) {
  const c = palette[i % palette.length];
  return {
    name: `s${i}`,
    type: 'color_background',
    options: {
      backgroundColor: c.bg,
      duration: seconds,
      layers: [{ color: c.card, x: 256, y: 172, w: 768, h: 374 }],
    },
    ...(transition ? { transition } : {}),
    kinetic: [
      {
        id: `t${i}`,
        text: { en: label },
        preset: 'fade',
        delay: 0,
        duration: 0.01,
        size: 150,
        y: 'center',
        color: c.ink,
      },
    ],
  };
}

function descriptor(name, sections) {
  return {
    meta: { name, description: 'glitch transitions review' },
    global: { orientation: 'landscape', musicEnabled: false, seed: 7, transition: { type: 'cut' } },
    sections,
  };
}

function render(name, d) {
  const file = path.join(work, `${name}.json`);
  writeFileSync(file, JSON.stringify(d, null, 2));
  execFileSync(
    'node',
    [
      cli,
      'render',
      file,
      '--assets',
      assets,
      '--build',
      path.join(work, `b-${name}`),
      '-o',
      path.join(work, `${name}.mp4`),
      '-q',
    ],
    { stdio: 'inherit' }
  );
  return path.join(work, `${name}.mp4`);
}

const t = (type, duration = 0.4) => ({ type, duration });

// 1. Back to back: 1.2 s sections, 0.4 s transitions (3.6 s). Transition k starts at frame 24k (30 fps).
const demo = render(
  'demo',
  descriptor('demo', [
    section(0, 'GLITCH', 1.2, t('glitch')),
    section(1, 'RGB-SPLIT', 1.2, t('rgb-split')),
    section(2, 'FLASH', 1.2, t('flash')),
    section(3, 'END', 1.2),
  ])
);

// 2. Short sections: four 0.6 s sections with one transition each.
for (const type of ['glitch', 'rgb-split', 'flash']) {
  const secs = ['A', 'B', 'C', 'D'].map((l, i) => section(i, l, 0.6, i < 3 ? t(type, 0.3) : undefined));
  render(`short-${type}`, descriptor(`short-${type}`, secs));
}

// 3. Contact sheets: ten consecutive frames around each cut, 5x2, labelled with the frame number.
const starts = { glitch: 24, 'rgb-split': 48 - 24 + 24, flash: 72 };
const first = { glitch: 26, 'rgb-split': 50, flash: 74 };
for (const [type, n0] of Object.entries(first)) {
  const png = path.join(work, `${type}.png`);
  execFileSync(FF, [
    '-v',
    'error',
    '-y',
    '-i',
    demo,
    '-vf',
    `select='between(n,${n0},${n0 + 9})',scale=384:216,drawtext=text='f%{eif\\:n+${n0}\\:d}':x=6:y=6:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.6,tile=5x2:padding=4:color=0x111111`,
    '-vsync',
    '0',
    '-frames:v',
    '1',
    png,
  ]);
  execFileSync(FF, [
    '-v',
    'error',
    '-y',
    '-i',
    png,
    '-c:v',
    'libwebp',
    '-lossless',
    '1',
    path.join(out, `${type}-sheet.webp`),
  ]);
}
void starts;

// 4. The review video: H.264 yuv420p bt709, faststart.
execFileSync(FF, [
  '-v',
  'error',
  '-y',
  '-i',
  demo,
  '-vf',
  'scale=1280:720,format=yuv420p',
  '-c:v',
  'libx264',
  '-crf',
  '20',
  '-preset',
  'slow',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-color_range',
  'tv',
  '-movflags',
  '+faststart',
  '-an',
  path.join(out, 'glitch-transitions.mp4'),
]);
