// Evidence for the echo fx pull request (#224): the showcase's "Effects & editing" library before
// and after (the new Echo motion trails card) and the sample's own dialog paused inside the trail. Captures at 1440x900 and 390x844 (DPR 2, light and dark), plus the
// 1024x768 / 390x844 recordings the evidence video is built from. Writes curated WebPs and content.json next
// to this file; raw captures go to the git-ignored build/pr-224.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch) and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5751 AFTER=http://localhost:5752 node .github/pr-media/echo-fx/record.mjs [stills|video|frames|all]
//
// CHROMIUM=/path/to/chrome overrides the browser bundled with @playwright/test.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = {
  before: (process.env.BEFORE ?? 'http://localhost:5751').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5752').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-224');
const RAW = path.join(WORK, 'raw');
const CAP = path.join(WORK, 'cap');
for (const dir of [RAW, CAP]) fs.mkdirSync(dir, { recursive: true });

const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const wait = (page, ms) => page.waitForTimeout(ms);

// The tile the new card takes: the one before Bloom and halation in the Effects & editing order. Before the
// change that slot holds the next sample down, so both sides frame the same place in the grid.
const slotId = (side) => (side === 'before' ? 'fx-halation' : 'fx-echo');

/** Centre the slot's tile in the viewport. */
async function scrollToSlot(page, side, smooth) {
  await page.evaluate(
    ({ id, smooth }) => {
      document
        .querySelector(`[data-sample-tile="${id}"]`)
        .scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'instant' });
    },
    { id: slotId(side), smooth }
  );
}

async function open(browser, side, url, { width, height, scale, theme, record }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: theme,
    ...(record ? { recordVideo: { dir: record, size: { width, height } } } : {}),
  });
  await context.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
  const page = await context.newPage();
  page.on('pageerror', (error) => console.warn('pageerror:', error.message));
  await page.goto(SIDES[side] + url, { waitUntil: 'networkidle' });
  await wait(page, 1500);
  return { context, page };
}

const VIEWPORTS = { d1440: { width: 1440, height: 900, scale: 2 }, m390: { width: 390, height: 844, scale: 2 } };

// The library filtered to Effects & editing, the slot centred, every thumbnail loaded.
async function gallery(page, side) {
  await scrollToSlot(page, side, false);
  await wait(page, 2500);
  await page.waitForFunction(() =>
    [...document.images]
      .filter((i) => i.getBoundingClientRect().bottom > 0 && i.getBoundingClientRect().top < window.innerHeight)
      .every((i) => i.complete)
  );
}

const GALLERY_SHOTS = [
  ['d1440', 'light'],
  ['d1440', 'dark'],
  ['m390', 'light'],
  ['m390', 'dark'],
];

async function stills(browser) {
  for (const [vp, theme] of process.argv[2] === 'dialog' ? [] : GALLERY_SHOTS) {
    const name = `effects-library-${vp}-${theme}`;
    for (const side of Object.keys(SIDES)) {
      const { context, page } = await open(browser, side, '/showcase?category=effects', { ...VIEWPORTS[vp], theme });
      await gallery(page, side);
      await page.screenshot({ path: path.join(RAW, `${side}-${name}.png`) });
      await context.close();
    }
    pair(name, vp);
  }
  // The sample's own dialog, after only (the sample does not exist before), paused inside the trail at 2 s (`dialog` mode redoes only these two).
  for (const [vp, theme] of [
    ['d1440', 'light'],
    ['m390', 'dark'],
  ]) {
    const { context, page } = await open(browser, 'after', '/showcase?category=effects&sample=fx-echo', {
      ...VIEWPORTS[vp],
      theme,
    });
    await page.waitForSelector('[role="dialog"] video');
    await page.evaluate(async () => {
      const video = document.querySelector('[role="dialog"] video');
      video.pause();
      await new Promise((resolve) => {
        video.addEventListener('seeked', resolve, { once: true });
        video.currentTime = 2.0;
      });
      await new Promise((resolve) => {
        video.requestVideoFrameCallback(() => resolve());
        setTimeout(resolve, 1000);
      });
    });
    await wait(page, 800);
    const dest = path.join(OUT, `fx-echo-dialog-${vp}-${theme}.webp`);
    const png = path.join(RAW, `after-fx-echo-dialog-${vp}-${theme}.png`);
    await page.screenshot({ path: png });
    toWebp(png, dest);
    await context.close();
  }
}

function toWebp(src, dest, extra = []) {
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    src,
    ...extra,
    '-c:v',
    'libwebp',
    '-quality',
    '80',
    '-compression_level',
    '6',
    dest,
  ]);
  console.log(`${path.basename(dest)}  ${(fs.statSync(dest).size / 1024).toFixed(1)} KB`);
}

const label = (text, w) =>
  `scale=${w}:-2,pad=iw:ih+64:0:64:color=0x16171a,drawtext=fontfile=${FONT}:text=${text}:fontcolor=white:fontsize=36:x=24:y=14`;

// One before/after image: the two captures side by side under a labelled bar.
function pair(name, vp) {
  const w = vp === 'd1440' ? 1400 : 780;
  toWebp(path.join(RAW, `before-${name}.png`), path.join(OUT, `${name}.webp`), [
    '-i',
    path.join(RAW, `after-${name}.png`),
    '-filter_complex',
    `[0:v]${label('BEFORE', w)}[a];[1:v]${label('AFTER', w)}[b];[a][b]hstack`,
  ]);
}

// The effect itself, rendered by the branch's engine on real moving footage (the creative kit's barista clip,
// video_2.mp4, 5.5 s in: he reaches over the counter and the handheld camera drifts): the same frame as the
// plain clip, as an echo trail and as an echo ghost (6 frames each), side by side.
function frames() {
  const section = (name, fx) => ({
    name,
    type: 'video',
    options: { videoUrl: 'videos/video_2.mp4', duration: 2.5, clip: { from: 5.5, to: 8 } },
    ...(fx
      ? { graphics: [{ type: 'fx', effect: 'echo', at: 0.5, duration: 1.9, frames: 6, decay: 0.95, ...fx }] }
      : {}),
  });
  const template = {
    meta: { name: 'echo stills' },
    global: { orientation: 'landscape', fps: 30, musicEnabled: false, transition: { type: 'cut' }, seed: 41 },
    sections: [section('plain'), section('trail', {}), section('ghost', { mode: 'ghost' })],
  };
  const json = path.join(WORK, 'stills.json');
  const mp4 = path.join(WORK, 'stills.mp4');
  fs.writeFileSync(json, JSON.stringify(template, null, 1));
  execFileSync(
    'node',
    [
      path.join(ROOT, 'packages/leclap-cli/dist/index.js'),
      'render',
      json,
      '--assets',
      path.join(ROOT, 'packages/leclap-creative-kit/src/library'),
      '-q',
      '-o',
      mp4,
    ],
    { cwd: ROOT, stdio: 'inherit' }
  );
  const grab = (t, name) => {
    const file = path.join(RAW, `echo-${name}.png`);
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-ss',
      String(t),
      '-i',
      mp4,
      '-frames:v',
      '1',
      file,
    ]);
    return file;
  };
  // Each section is 2.5 s long: the same clip moment, 1.4 s in, on all three.
  const plain = grab(1.4, 'plain');
  const trail = grab(3.9, 'trail');
  const ghost = grab(6.4, 'ghost');
  const w = 800;
  toWebp(plain, path.join(OUT, 'echo-modes.webp'), [
    '-i',
    trail,
    '-i',
    ghost,
    '-filter_complex',
    `[0:v]${label('SOURCE FRAME', w)}[a];[1:v]${label('ECHO TRAIL - 6 FRAMES', w)}[b];[2:v]${label('ECHO GHOST - 6 FRAMES', w)}[c];[a][b][c]hstack=3`,
  ]);
}

// The recordings: the page loads, then moves to the slot at t0; both sides reach it together once each
// capture is trimmed by its own load time.
const FLOWS = [
  {
    name: 'library',
    size: { width: 1024, height: 768 },
    title: ['Effects, no echo card', 'A new Echo trails card'],
    desc: ['Fisheye lens is followed by Bloom and halation.', 'Echo motion trails sits in between.'],
    callout: ['No echo sample', 'Echo trails is new'],
  },
  {
    name: 'phone',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['No echo sample', 'Echo trails card'],
    desc: ['Bloom and halation follows Fisheye lens.', 'The new sample sits right before it.'],
    callout: ['Not there yet', 'New sample'],
  },
];
const CLIP = 6;
const FREEZE = 2.6;

async function recordFlows(browser) {
  const timings = {};
  const rects = {};
  for (const flow of FLOWS) {
    for (const side of Object.keys(SIDES)) {
      const dir = path.join(WORK, 'webm', `${flow.name}-${side}`);
      fs.rmSync(dir, { recursive: true, force: true });
      const started = Date.now();
      const { context, page } = await open(browser, side, '/showcase', {
        ...flow.size,
        scale: 1,
        theme: 'light',
        record: dir,
      });
      const t0 = (Date.now() - started) / 1000;
      await page.getByRole('button', { name: 'Effects & editing' }).first().click();
      await wait(page, 600);
      await scrollToSlot(page, side, true);
      await wait(page, 2500);
      if (side === 'after') {
        const box = await page.locator('[data-sample-tile="fx-echo"]').boundingBox();
        rects[flow.name] = {
          x: Math.max(0, Math.round(box.x) - 8),
          y: Math.max(0, Math.round(box.y) - 8),
          w: Math.min(flow.size.width, Math.round(box.width) + 16),
          h: Math.round(box.height) + 16,
        };
      }
      await wait(page, (CLIP + 1) * 1000);
      const video = page.video();
      await context.close();
      const dest = path.join(CAP, `${flow.name}-${side}.webm`);
      await video.saveAs(dest);
      timings[`${flow.name}-${side}`] = Math.round(t0 * 10) / 10;
      console.log(dest, 'trim', timings[`${flow.name}-${side}`]);
    }
  }
  return { timings, rects };
}

function writeContent({ timings, rects }) {
  const rel = (f) => path.relative(OUT, path.join(CAP, f)).split(path.sep).join('/');
  const content = {
    ticket: 'PR #224',
    summary: 'A new echo motion trail and its showcase sample',
    intro: { headline: 'Motion trails on footage' },
    outro: { headline: 'Echo trails in the library', subtitle: 'Trail and ghost modes on moving footage' },
    sides: { before: { badge: 'BEFORE', chip: 'No echo card' }, after: { badge: 'AFTER', chip: 'Echo trails' } },
    viewports: FLOWS.map((flow) => ({
      name: flow.name,
      ...(flow.portrait ? { orientation: 'portrait' } : {}),
      clipSeconds: CLIP,
      freeze: { at: FREEZE },
      sides: ['before', 'after'].map((side, i) => ({
        capture: rel(`${flow.name}-${side}.webm`),
        trim: timings[`${flow.name}-${side}`],
        pane: { title: flow.title[i], desc: flow.desc[i] },
        highlight: rects[flow.name],
        callout: flow.callout[i],
      })),
    })),
  };
  fs.writeFileSync(path.join(OUT, 'content.json'), `${JSON.stringify(content, null, 2)}\n`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  const mode = process.argv[2] ?? 'all';
  if (mode === 'all' || mode === 'frames') frames();
  if (mode === 'all' || mode === 'stills' || mode === 'dialog') await stills(browser);
  if (mode === 'all' || mode === 'video') {
    const result = await recordFlows(browser);
    fs.writeFileSync(path.join(WORK, 'timings.json'), JSON.stringify(result));
    writeContent(result);
  }
} finally {
  await browser.close();
}
