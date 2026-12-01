// Evidence for the film-burn and light-leak transitions pull request (#225): the showcase's "Effects & editing"
// library before and after (the new Film burn and light leak card), and each transition from a real render of
// the branch: a few frames before the cut, the cut at its peak, a few frames after. Captures at 1440x900 and
// 390x844 (DPR 2, light and dark), plus the 1024x768 / 390x844 recordings the evidence video is built from.
// Writes curated WebPs and content.json next to this file; raw captures go to the git-ignored build/pr-burn.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch) and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5741 AFTER=http://localhost:5742 node .github/pr-media/burn-transitions/record.mjs [stills|video|frames|all]
//
// `frames` renders two 2-section templates (video_1 into video_2) with the branch's CLI first, so build the
// CLI (`pnpm --filter @leclap/cli build`) and stage the assets before. CHROMIUM=/path/to/chrome overrides the
// browser bundled with @playwright/test.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = {
  before: (process.env.BEFORE ?? 'http://localhost:5741').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5742').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-burn');
const RAW = path.join(WORK, 'raw');
const CAP = path.join(WORK, 'cap');
for (const dir of [RAW, CAP]) fs.mkdirSync(dir, { recursive: true });

const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const wait = (page, ms) => page.waitForTimeout(ms);

// The tile the new card takes: the one after Glitch transitions in the Effects & editing order. Before the
// change that slot holds the next sample down, so both sides frame the same place in the grid.
const slotId = (side) => (side === 'before' ? 'word-captions' : 'transitions-burn');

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
  for (const [vp, theme] of GALLERY_SHOTS) {
    const name = `effects-library-${vp}-${theme}`;
    for (const side of Object.keys(SIDES)) {
      const { context, page } = await open(browser, side, '/showcase?category=effects', { ...VIEWPORTS[vp], theme });
      await gallery(page, side);
      await page.screenshot({ path: path.join(RAW, `${side}-${name}.png`) });
      await context.close();
    }
    pair(name, vp);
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

// The two transitions between two real clips, rendered by the branch's CLI, then three frames each: just
// before the cut, the cut at its peak, just after. The transition is 0.8 s and ends the 3 s first section.
const TRANSITIONS = ['film-burn', 'light-leak'];
const FRAMES = [
  [2.33, 'BEFORE THE CUT'],
  [2.6, 'THE CUT'],
  [2.87, 'AFTER THE CUT'],
];

function template(type) {
  return {
    meta: { name: `${type} evidence` },
    global: { orientation: 'landscape', fps: 30, musicEnabled: false, seed: 23 },
    sections: [
      {
        name: 'one',
        type: 'video',
        options: { videoUrl: 'videos/video_1.mp4', duration: 3, clip: { from: 0.5, to: 3.5 } },
        transition: { type, duration: 0.8 },
      },
      {
        name: 'two',
        type: 'video',
        options: { videoUrl: 'videos/video_2.mp4', duration: 3, clip: { from: 0, to: 3 } },
      },
    ],
  };
}

function frames() {
  const dir = path.join(ROOT, 'build/burn-ev');
  fs.mkdirSync(dir, { recursive: true });
  for (const type of TRANSITIONS) {
    const json = path.join(dir, `${type}.json`);
    const mp4 = path.join(dir, `${type}.mp4`);
    fs.writeFileSync(json, JSON.stringify(template(type), null, 2));
    execFileSync(
      'node',
      [
        path.join(ROOT, 'packages/leclap-cli/dist/index.js'),
        'render',
        json,
        '--assets',
        path.join(ROOT, 'apps/leclap-web/public/assets'),
        '--build',
        path.join(dir, `b-${type}`),
        '-o',
        mp4,
        '--quiet',
      ],
      { stdio: 'inherit' }
    );
    const grabs = FRAMES.map(([t]) => {
      const file = path.join(RAW, `${type}-${t}.png`);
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
    });
    const w = 640;
    const chains = FRAMES.map(([, text], i) => `[${i}:v]${label(text.replaceAll(' ', '\\ '), w)}[v${i}]`);
    toWebp(grabs[0], path.join(OUT, `${type}-frames.webp`), [
      '-i',
      grabs[1],
      '-i',
      grabs[2],
      '-filter_complex',
      `${chains.join(';')};[v0][v1][v2]hstack=inputs=3`,
    ]);
  }
}

// The recordings: the page loads, then moves to the slot at t0; both sides reach it together once each
// capture is trimmed by its own load time.
const FLOWS = [
  {
    name: 'library',
    size: { width: 1024, height: 768 },
    title: ['Effects & editing, no burn', 'A film burn and light leak card'],
    desc: [
      'The library goes from Glitch transitions to Word captions.',
      'Two warm-light transitions between real scenes.',
    ],
    callout: ['No burn sample', 'Film burn is new'],
  },
  {
    name: 'phone',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['No burn sample', 'Film burn card'],
    desc: ['Word captions follows Glitch transitions.', 'The new sample sits right between them.'],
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
        const box = await page.locator('[data-sample-tile="transitions-burn"]').boundingBox();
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
    ticket: 'PR #225',
    summary: 'Film burn and light leak transitions, with a showcase sample',
    intro: { headline: 'Two transitions made of light' },
    outro: { headline: 'Film burn and light leak', subtitle: 'Warm light through the cut, in the library' },
    sides: { before: { badge: 'BEFORE', chip: 'No burn card' }, after: { badge: 'AFTER', chip: 'Film burn card' } },
    viewports: FLOWS.map((flow) => ({
      name: flow.name,
      ...(flow.portrait ? { orientation: 'portrait' } : {}),
      clipSeconds: CLIP,
      freeze: { at: FREEZE },
      sides: ['before', 'after'].map((side, i) => ({
        capture: rel(`${flow.name}-${side}.webm`),
        trim: timings[`${flow.name}-${side}`],
        pane: { title: flow.title[i], desc: flow.desc[i] },
        // The phone's before pane has no tile to point at: the slot holds an unrelated sample there.
        ...(flow.portrait && side === 'before' ? {} : { highlight: rects[flow.name], callout: flow.callout[i] }),
      })),
    })),
  };
  fs.writeFileSync(path.join(OUT, 'content.json'), `${JSON.stringify(content, null, 2)}\n`);
}

const mode = process.argv[2] ?? 'all';
if (mode === 'all' || mode === 'frames') frames();
if (mode !== 'frames') {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  try {
    if (mode === 'all' || mode === 'stills') await stills(browser);
    if (mode === 'all' || mode === 'video') {
      const result = await recordFlows(browser);
      fs.writeFileSync(path.join(WORK, 'timings.json'), JSON.stringify(result));
      writeContent(result);
    }
  } finally {
    await browser.close();
  }
}
