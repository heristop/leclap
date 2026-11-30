// Evidence for the impact graphic pull request (#221): the showcase's "Effects & editing" library before
// and after (the new Impact hit card), the sample's own dialog paused on the hit, and the frame the hit
// lands on against the one before it. Captures at 1440x900 and 390x844 (DPR 2, light and dark), plus the
// 1024x768 / 390x844 recordings the evidence video is built from. Writes curated WebPs and content.json next
// to this file; raw captures go to the git-ignored build/pr-221.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch) and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5731 AFTER=http://localhost:5732 node .github/pr-media/impact/record.mjs [stills|video|frames|all]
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
  before: (process.env.BEFORE ?? 'http://localhost:5731').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5732').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-221');
const RAW = path.join(WORK, 'raw');
const CAP = path.join(WORK, 'cap');
for (const dir of [RAW, CAP]) fs.mkdirSync(dir, { recursive: true });

const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const wait = (page, ms) => page.waitForTimeout(ms);

// The tile the new card takes: the one after Strobe pulses in the Effects & editing order. Before the
// change that slot holds the next sample down, so both sides frame the same place in the grid.
const slotId = (side) => (side === 'before' ? 'resolution-1080p' : 'impact');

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
  // The sample's own dialog, after only (the sample does not exist before), paused on the hit at 1.2 s (`dialog` mode redoes only these two).
  for (const [vp, theme] of [
    ['d1440', 'light'],
    ['m390', 'dark'],
  ]) {
    const { context, page } = await open(browser, 'after', '/showcase?category=effects&sample=impact', {
      ...VIEWPORTS[vp],
      theme,
    });
    await page.waitForSelector('[role="dialog"] video');
    await page.evaluate(async () => {
      const video = document.querySelector('[role="dialog"] video');
      video.pause();
      await new Promise((resolve) => {
        video.addEventListener('seeked', resolve, { once: true });
        video.currentTime = 1.22;
      });
      await new Promise((resolve) => {
        video.requestVideoFrameCallback(() => resolve());
        setTimeout(resolve, 1000);
      });
    });
    await wait(page, 800);
    const dest = path.join(OUT, `impact-dialog-${vp}-${theme}.webp`);
    const png = path.join(RAW, `after-impact-dialog-${vp}-${theme}.png`);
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

// The effect itself, from the sample rendered on the branch: the frame before the hit and the hit.
function frames() {
  const mp4 = path.join(ROOT, 'apps/leclap-web/public/videos/showcase/impact.mp4');
  const HIT = Number(process.env.HIT ?? 1.2);
  const grab = (t, file) =>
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
  const prev = path.join(RAW, 'frame-before-hit.png');
  const hit = path.join(RAW, 'frame-hit.png');
  grab((HIT - 0.12).toFixed(4), prev);
  grab((HIT + Number(process.env.HIT_OFFSET ?? 0.04)).toFixed(4), hit);
  const w = 800;
  toWebp(prev, path.join(OUT, 'impact-frames.webp'), [
    '-i',
    hit,
    '-filter_complex',
    `[0:v]${label('JUST BEFORE THE HIT', w)}[a];[1:v]${label('THE HIT', w)}[b];[a][b]hstack`,
  ]);
}

// The recordings: the page loads, then moves to the slot at t0; both sides reach it together once each
// capture is trimmed by its own load time.
const FLOWS = [
  {
    name: 'library',
    size: { width: 1024, height: 768 },
    title: ['Effects & editing, no hit', 'A new Impact hit card'],
    desc: ['The library has Strobe pulses, then 1080p render.', 'One hit: split, zoom-blur, flash and shake.'],
    callout: ['No impact sample', 'Impact hit is new'],
  },
  {
    name: 'phone',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['No impact sample', 'Impact hit card'],
    desc: ['The Effects tab ends at Strobe pulses.', 'The new sample sits right after it.'],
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
        const box = await page.locator('[data-sample-tile="impact"]').boundingBox();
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
    ticket: 'PR #221',
    summary: 'A new impact graphic and its showcase sample',
    intro: { headline: 'One hit, four effects' },
    outro: { headline: 'Impact hit in the library', subtitle: 'Split, zoom-blur, flash and shake together' },
    sides: { before: { badge: 'BEFORE', chip: 'No impact card' }, after: { badge: 'AFTER', chip: 'Impact hit' } },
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
