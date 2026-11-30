// Evidence for the white balance pull request (#222): the builder's grade panel ("Fine-tune") on the merge
// base ("before": no Temperature or Tint) and on the branch ("after": both sliders, the live preview set
// warm and cool), the real engine render of the same footage at temperature -0.8 / 0 / +0.8 (and tint),
// and the 1024x768 / 390x844 recordings the evidence video is built from. The studio is dark-only, so
// it is shot once. Writes curated WebPs and content.json next to this file; raw captures go to the
// git-ignored build/pr-222.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch), the CLI built on the branch and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5851 AFTER=http://localhost:5852 node .github/pr-media/white-balance/record.mjs [stills|frames|video|all]
//
// `frames` reads the five renders of build/pr-222/wb (see render-frames below) made with the branch's CLI.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = {
  before: (process.env.BEFORE ?? 'http://localhost:5851').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5852').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-222');
const RAW = path.join(WORK, 'raw');
const CAP = path.join(WORK, 'cap');
const WB = path.join(WORK, 'wb');
for (const dir of [RAW, CAP, WB]) fs.mkdirSync(dir, { recursive: true });

const CLI = path.join(ROOT, 'packages/leclap-cli/dist/index.js');
const TEMPLATE = path.join(OUT, 'template.json');
const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const wait = (page, ms) => page.waitForTimeout(ms);

const link = (side) =>
  execFileSync('node', [CLI, 'studio', TEMPLATE, '--base', SIDES[side]], { encoding: 'utf8' })
    .split('\n')
    .find((l) => l.startsWith('http'));

const VIEWPORTS = { d1440: { width: 1440, height: 900 }, m390: { width: 390, height: 844 } };

async function open(browser, side, { width, height, scale, record }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: 'dark',
    ...(record ? { recordVideo: { dir: record, size: { width, height } } } : {}),
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.warn('pageerror:', error.message));
  await page.goto(link(side));
  await wait(page, 4500);
  return { context, page };
}

/** Advanced tab, "Fine-tune" open, the last slider of the panel scrolled into view. */
async function openGrade(page, side) {
  await page.getByText('Advanced', { exact: true }).first().click();
  await wait(page, 700);
  await page.getByText('Fine-tune').first().click();
  await wait(page, 700);
  await scrollSliders(page, side);
}

async function scrollSliders(page, side) {
  const last = side === 'after' ? /^Tint/ : /^Film grain/i;
  await page
    .getByLabel(last)
    .first()
    .evaluate(
      (el, extra) => {
        el.scrollIntoView({ block: 'end', behavior: 'instant' });
        // Then a little further, so the last slider shows whole with its end captions.
        for (let node = el.parentElement; node; node = node.parentElement) {
          if (node.scrollHeight <= node.clientHeight + 4) continue;
          if (!['auto', 'scroll'].includes(getComputedStyle(node).overflowY)) continue;
          node.scrollTop += extra;
          return;
        }
      },
      side === 'after' ? 40 : 0
    );
  await wait(page, 500);
}

const setSlider = async (page, label, value) => {
  await page.getByLabel(label).first().fill(String(value));
  await wait(page, 700);
};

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
    '82',
    '-compression_level',
    '6',
    dest,
  ]);
  console.log(`${path.basename(dest)}  ${(fs.statSync(dest).size / 1024).toFixed(1)} KB`);
}

const label = (text, w) =>
  `scale=${w}:-2,pad=iw:ih+64:0:64:color=0x16171a,drawtext=fontfile=${FONT}:text='${text}':fontcolor=white:fontsize=36:x=24:y=14`;

/** Two shots side by side under labelled bars. */
function pair(a, b, labels, dest, w) {
  toWebp(a, dest, [
    '-i',
    b,
    '-filter_complex',
    `[0:v]${label(labels[0], w)}[a];[1:v]${label(labels[1], w)}[b];[a][b]hstack`,
  ]);
}

async function stills(browser) {
  for (const [vp, size] of Object.entries(VIEWPORTS)) {
    const shot = (name) => path.join(RAW, `${name}-${vp}.png`);
    const mobile = size.width < 600;
    const panelView = async (page) => {
      if (mobile) await page.getByRole('tab').first().click();
    };
    const previewView = async (page) => {
      if (mobile) await page.getByRole('tab', { name: 'Preview' }).first().click();
      await wait(page, 700);
    };

    {
      const { context, page } = await open(browser, 'before', { ...size, scale: 2 });
      await openGrade(page, 'before');
      await page.screenshot({ path: shot('before') });
      await context.close();
    }
    {
      const { context, page } = await open(browser, 'after', { ...size, scale: 2 });
      await openGrade(page, 'after');
      await setSlider(page, /^Temperature/, 0.8);
      await page.screenshot({ path: shot('after-warm-panel') });
      if (mobile) {
        await previewView(page);
        await page.screenshot({ path: shot('after-warm') });
        await panelView(page);
      } else await page.screenshot({ path: shot('after-warm') });
      await setSlider(page, /^Temperature/, -0.8);
      if (mobile) {
        await previewView(page);
        await page.screenshot({ path: shot('after-cool') });
      } else await page.screenshot({ path: shot('after-cool') });
      await context.close();
    }
    const w = mobile ? 780 : 1400;
    pair(
      shot('before'),
      shot('after-warm-panel'),
      ['BEFORE, no white balance', 'AFTER, temperature and tint'],
      path.join(OUT, `grade-panel-${size.width}.webp`),
      w
    );
    pair(
      shot('after-cool'),
      shot('after-warm'),
      ['TEMPERATURE -0.8', 'TEMPERATURE +0.8'],
      path.join(OUT, `live-preview-${size.width}.webp`),
      w
    );
  }
}

// The real engine: one frame of the same footage graded by the branch, from the five renders
// (videos/video_1.mp4, `leclap render build/pr-222/wb/<name>.json --assets packages/leclap-creative-kit/src/library`).
function frames() {
  const grab = (name) => {
    const png = path.join(RAW, `wb-${name}.png`);
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-ss',
      '1',
      '-i',
      path.join(WB, `${name}.mp4`),
      '-frames:v',
      '1',
      png,
    ]);
    return png;
  };
  const trio = (names, labels, dest) => {
    const inputs = names.flatMap((n) => ['-i', grab(n)]);
    const parts = labels.map((l, i) => `[${i}:v]${label(l, 640)}[v${i}]`).join(';');
    const stack = labels.map((_, i) => `[v${i}]`).join('');
    toWebp(grab(names[0]), dest, [
      ...inputs.slice(2),
      '-filter_complex',
      `${parts};${stack}hstack=inputs=${labels.length}`,
    ]);
  };
  trio(
    ['cool', 'asshot', 'warm'],
    ['TEMPERATURE -0.8', 'AS SHOT', 'TEMPERATURE +0.8'],
    path.join(OUT, 'render-temperature.webp')
  );
  trio(['green', 'asshot', 'magenta'], ['TINT -0.8', 'AS SHOT', 'TINT +0.8'], path.join(OUT, 'render-tint.webp'));
}

const FLOWS = [
  {
    name: 'builder',
    size: { width: 1024, height: 768 },
    title: ['No white balance', 'Temperature and tint'],
    desc: ['Fine-tune ends at Film grain.', 'Two sliders grade cool to warm, live.'],
    callout: ['Not there yet', 'New sliders'],
  },
  {
    name: 'phone',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['No white balance', 'Temperature, tint'],
    desc: ['Fine-tune ends at Film grain.', 'Two sliders grade cool to warm.'],
    callout: ['Not there yet', 'New sliders'],
  },
];
const CLIP = 7;
const PRE = 5.2;
const FREEZE = 5.5;

/** Drags the Temperature slider cool, then slowly to warm. */
async function dragTemperature(page) {
  const input = page.getByLabel(/^Temperature/).first();
  const box = await input.boundingBox();
  const at = (f) => box.x + 8 + f * (box.width - 16);
  const y = box.y + box.height / 2;
  await page.mouse.move(at(0.5), y);
  await page.mouse.down();
  await page.mouse.move(at(0.1), y, { steps: 10 });
  await wait(page, 700);
  await page.mouse.move(at(0.95), y, { steps: 45 });
  await page.mouse.up();
}

async function recordFlows(browser) {
  const timings = {};
  const rects = {};
  for (const flow of FLOWS) {
    for (const side of ['before', 'after']) {
      const dir = path.join(WORK, 'webm', `${flow.name}-${side}`);
      fs.rmSync(dir, { recursive: true, force: true });
      const started = Date.now();
      const { context, page } = await open(browser, side, { ...flow.size, scale: 1, record: dir });
      await openGrade(page, side);
      await wait(page, 1200);
      await scrollSliders(page, side);
      if (side === 'after') {
        const box = await page
          .getByLabel(/^Temperature/)
          .first()
          .boundingBox();
        const tint = await page.getByLabel(/^Tint/).first().boundingBox();
        rects.after = {
          x: Math.max(0, Math.round(Math.min(box.x, tint.x)) - 12),
          y: Math.max(0, Math.round(box.y) - 104),
          w: Math.round(Math.max(box.width, tint.width)) + 24,
          h: Math.round(tint.y + tint.height - box.y) + 108,
        };
        await dragTemperature(page);
      } else await wait(page, 4000);
      // The change has landed: both captures are cut so this moment sits PRE seconds into the clip.
      const mark = (Date.now() - started) / 1000;
      await wait(page, (CLIP + 1) * 1000);
      const video = page.video();
      await context.close();
      await video.saveAs(path.join(CAP, `${flow.name}-${side}.webm`));
      timings[`${flow.name}-${side}`] = Math.round((mark - PRE) * 10) / 10;
      console.log(flow.name, side, 'trim', timings[`${flow.name}-${side}`]);
    }
  }
  return { timings, rects };
}

function writeContent({ timings, rects }) {
  const rel = (f) => path.relative(OUT, path.join(CAP, f)).split(path.sep).join('/');
  const content = {
    ticket: 'PR #222',
    summary: 'White balance: temperature and tint on the footage grade',
    intro: { headline: 'Cool to warm, in one slider' },
    outro: { headline: 'White balance in the grade', subtitle: 'Temperature and tint, in the builder and the engine' },
    sides: {
      before: { badge: 'BEFORE', chip: 'No white balance' },
      after: { badge: 'AFTER', chip: 'Temperature, tint' },
    },
    viewports: FLOWS.map((flow) => ({
      name: flow.name,
      ...(flow.portrait ? { orientation: 'portrait' } : {}),
      clipSeconds: CLIP,
      freeze: { at: FREEZE },
      sides: ['before', 'after'].map((side, i) => ({
        capture: rel(`${flow.name}-${side}.webm`),
        trim: timings[`${flow.name}-${side}`],
        pane: { title: flow.title[i], desc: flow.desc[i] },
        highlight: rects.after,
        callout: flow.callout[i],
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
