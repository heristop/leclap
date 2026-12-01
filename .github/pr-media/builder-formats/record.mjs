// Evidence for the builder formats pull request (#226): the Basics panel on the merge base ("before": three
// formats, no resolution) and on the branch ("after": seven formats and the 720p / 1080p export resolution),
// the monitor framed at 4:5 and 21:9 with a text and an image overlay in place, the 4:3 and 2:3 frames, and
// the 1024x768 / 390x844 recordings the evidence video is built from. The studio is dark-only, so it is shot
// once. Writes curated WebPs and content.json next to this file; raw captures go to the git-ignored
// build/pr-226.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch), the CLI built on the branch and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5862 AFTER=http://localhost:5861 node .github/pr-media/builder-formats/record.mjs [stills|video|all]
//
// The Expo captures (build/pr-226/expo/*.png, *.mp4) are taken with `xcrun simctl io booted` and merged in by
// the `expo` mode (stills) and by content.json (the portrait viewport).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = {
  before: (process.env.BEFORE ?? 'http://localhost:5862').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5861').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-226');
const RAW = path.join(WORK, 'raw');
const CAP = path.join(WORK, 'cap');
for (const dir of [RAW, CAP]) fs.mkdirSync(dir, { recursive: true });

const CLI = path.join(ROOT, 'packages/leclap-cli/dist/index.js');
const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const wait = (page, ms) => page.waitForTimeout(ms);

const link = (side, name) =>
  execFileSync('node', [CLI, 'studio', path.join(OUT, `template-${name}.json`), '--base', SIDES[side]], {
    encoding: 'utf8',
  })
    .split('\n')
    .find((l) => l.startsWith('http'));

const VIEWPORTS = { d1440: { width: 1440, height: 900 }, m390: { width: 390, height: 844 } };

const CURSOR = () => {
  const dot = document.createElement('div');
  Object.assign(dot.style, {
    position: 'fixed',
    left: '-40px',
    top: '-40px',
    width: '18px',
    height: '18px',
    marginLeft: '-9px',
    marginTop: '-9px',
    borderRadius: '50%',
    background: 'rgba(255,255,255,0.9)',
    boxShadow: '0 0 0 3px rgba(146,152,251,0.7)',
    pointerEvents: 'none',
    zIndex: '2147483647',
  });
  const mount = () => document.body?.appendChild(dot);
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
  window.addEventListener('mousemove', (e) => {
    dot.style.left = `${e.clientX}px`;
    dot.style.top = `${e.clientY}px`;
  });
};

async function open(browser, side, name, { width, height, scale, record, cursor }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: 'dark',
    ...(record ? { recordVideo: { dir: record, size: { width, height } } } : {}),
  });
  if (cursor) await context.addInitScript(CURSOR);
  const page = await context.newPage();
  page.on('pageerror', (error) => console.warn('pageerror:', error.message));
  await page.goto(link(side, name));
  await wait(page, 6000);
  await page
    .getByRole('button', { name: 'Got it' })
    .click({ timeout: 1000 })
    .catch(() => {});
  return { context, page };
}

const group = (page) => page.getByRole('radiogroup', { name: 'Orientation' });
const format = (page, ratio) => group(page).getByRole('radio', { name: new RegExp(ratio.replace(':', ':')) });

async function openBasics(page) {
  await page.getByText('Basics', { exact: true }).first().click();
  await wait(page, 900);
}

async function glideClick(page, locator, glide) {
  if (glide) {
    const box = await locator.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
    await wait(page, 250);
  }
  await locator.click();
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
    '82',
    '-compression_level',
    '6',
    dest,
  ]);
  console.log(`${path.basename(dest)}  ${(fs.statSync(dest).size / 1024).toFixed(1)} KB`);
}

let labelCount = 0;
// drawtext reads the text from a file: colons and commas in a label need no filtergraph escaping.
const esc = (text) => {
  const file = path.join(RAW, `label-${labelCount++}.txt`);
  fs.writeFileSync(file, text);
  return file;
};
const label = (text, w) =>
  `scale=${w}:-2,pad=iw:ih+64:0:64:color=0x16171a,drawtext=fontfile=${FONT}:textfile='${esc(text)}':fontcolor=white:fontsize=36:x=24:y=14`;

/** Shots side by side under labelled bars, bottom-aligned so a shorter one is padded, not stretched. */
function row(shots, labels, dest, w) {
  const inputs = shots.slice(1).flatMap((s) => ['-i', s]);
  const parts = labels.map((l, i) => `[${i}:v]${label(l, w)}[v${i}]`).join(';');
  const stack = labels.map((_, i) => `[v${i}]`).join('');
  toWebp(shots[0], dest, [...inputs, '-filter_complex', `${parts};${stack}hstack=inputs=${labels.length}:shortest=1`]);
}

async function stills(browser) {
  for (const [vp, size] of Object.entries(VIEWPORTS)) {
    const shot = (name) => path.join(RAW, `${name}-${vp}.png`);
    const mobile = size.width < 600;
    const preview = async (page) => {
      if (mobile) await page.getByRole('tab', { name: 'Preview' }).first().click();
      await wait(page, 900);
    };
    const panel = async (page) => {
      if (mobile) await page.getByRole('tab').first().click();
      await wait(page, 600);
    };

    {
      const { context, page } = await open(browser, 'before', 'base', { ...size, scale: 2 });
      await openBasics(page);
      await page.screenshot({ path: shot('basics-before') });
      await context.close();
    }
    {
      const { context, page } = await open(browser, 'after', 'base', { ...size, scale: 2 });
      await openBasics(page);
      await page.screenshot({ path: shot('basics-after') });
      await context.close();
    }
    const w = mobile ? 780 : 1400;
    row(
      [shot('basics-before'), shot('basics-after')],
      ['BEFORE, three formats', 'AFTER, seven formats and 1080p'],
      path.join(OUT, `basics-${size.width}.webp`),
      w
    );

    for (const [name, ratio] of [
      ['feed', '4:5'],
      ['cinema', '21:9'],
    ]) {
      const { context, page } = await open(browser, 'after', name, { ...size, scale: 2 });
      await preview(page);
      await page.screenshot({ path: shot(`monitor-${name}`) });
      await context.close();
    }
    row(
      [shot('monitor-feed'), shot('monitor-cinema')],
      ['FEED 4:5, text and image in place', 'CINEMA 21:9, text and image in place'],
      path.join(OUT, `monitor-${size.width}.webp`),
      w
    );

    if (!mobile) {
      // The four added formats, each template authored in its own frame (switching a loaded template's
      // format keeps its image at the old frame's fraction, as before this change).
      const names = [];
      for (const [name, title] of [
        ['feed', 'FEED 4:5'],
        ['classic', 'CLASSIC 4:3'],
        ['cinema', 'CINEMA 21:9'],
        ['tall', 'TALL 2:3'],
      ]) {
        const { context, page } = await open(browser, 'after', name, { ...size, scale: 1 });
        const file = shot(`strip-${name}`);
        await page.screenshot({ path: file, clip: { x: 410, y: 132, width: 1030, height: 530 } });
        names.push([file, title]);
        await context.close();
      }
      execFileSync('ffmpeg', [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        ...names.flatMap(([f]) => ['-i', f]),
        '-filter_complex',
        names
          .map(
            ([, n], i) =>
              `[${i}:v]scale=720:-2,pad=iw:ih+56:0:56:color=0x16171a,drawtext=fontfile=${FONT}:textfile='${esc(n)}':fontcolor=white:fontsize=32:x=20:y=12[v${i}]`
          )
          .join(';') + ';[v0][v1]hstack[t];[v2][v3]hstack[b];[t][b]vstack',
        '-c:v',
        'libwebp',
        '-quality',
        '82',
        path.join(OUT, 'formats-added.webp'),
      ]);
    }
  }
}

const FLOWS = [
  {
    name: 'builder',
    size: { width: 1024, height: 768 },
    title: ['Three formats', 'Seven formats, 1080p'],
    desc: ['Landscape, portrait or square. 720p only.', 'Feed, classic, cinema, tall. 720p or 1080p.'],
    callout: ['Only three', 'Seven + 1080p'],
  },
  {
    name: 'phone',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['Three formats', 'Seven formats'],
    desc: ['Landscape, portrait, square.', 'Feed, classic, cinema, tall.'],
    callout: ['Only three', 'Seven + 1080p'],
  },
];
const CLIP = 7;
const PRE = 5.2;
const FREEZE = 5.5;

async function recordFlows(browser) {
  const timings = {};
  const rects = {};
  for (const flow of FLOWS) {
    const mobile = flow.size.width < 600;
    for (const side of ['before', 'after']) {
      const dir = path.join(WORK, 'webm', `${flow.name}-${side}`);
      fs.rmSync(dir, { recursive: true, force: true });
      const started = Date.now();
      const { context, page } = await open(browser, side, 'flow', {
        ...flow.size,
        scale: 1,
        record: dir,
        cursor: true,
      });
      await openBasics(page);
      await wait(page, 1200);
      const picks = side === 'after' ? ['4:5', '21:9'] : ['9:16', '1:1'];
      for (const ratio of picks) {
        await glideClick(page, format(page, ratio), true);
        await wait(page, 1500);
      }
      if (side === 'after') {
        const res = page
          .getByRole('radio', { name: '1080p' })
          .or(page.getByRole('button', { name: '1080p' }))
          .first();
        await glideClick(page, res, true);
        await wait(page, 900);
      } else await wait(page, 1200);
      if (mobile) {
        await glideClick(page, page.getByRole('tab', { name: 'Preview' }).first(), true);
        await wait(page, 1000);
      }
      const mark = (Date.now() - started) / 1000;
      // The monitor (phone) or the picker (builder) is what the freeze highlights.
      if (mobile) {
        rects[`${flow.name}-${side}`] = { x: 0, y: 170, w: 390, h: 500 };
      } else {
        const g = await group(page).boundingBox();
        const bottom = side === 'after' ? await page.getByText(/^720p renders fastest/).boundingBox() : null;
        const y2 = bottom ? bottom.y + bottom.height + 8 : g.y + g.height + 8;
        rects[`${flow.name}-${side}`] = {
          x: Math.round(g.x) - 12,
          y: Math.round(g.y) - 36,
          w: Math.round(g.width) + 24,
          h: Math.round(y2 - g.y) + 36,
        };
      }
      await wait(page, (CLIP + 1) * 1000);
      const video = page.video();
      await context.close();
      await video.saveAs(path.join(CAP, `${flow.name}-${side}.webm`));
      timings[`${flow.name}-${side}`] = Math.round((mark - PRE) * 10) / 10;
      console.log(flow.name, side, 'trim', timings[`${flow.name}-${side}`], rects[`${flow.name}-${side}`]);
    }
  }
  return { timings, rects };
}

// The Expo captures: Release build on the iOS simulator, `xcrun simctl io booted recordVideo --codec h264`,
// the wizard driven by Maestro (build/pr-226/expo/*.yaml), scaled to 603x1311 into cap/ios-{before,after}.mp4.
// The trims put the last tap (Square before, Feed 4:5 after) 5.2 s into the clip.
const IOS = {
  title: ['Three formats', 'Seven formats, 1080p'],
  desc: ['Landscape, portrait or square. 720p only.', 'Feed, classic, cinema, tall. 720p or 1080p.'],
  callout: ['Only three', 'Seven + 1080p'],
  trim: [31.5, 33.8],
  highlight: [
    { x: 15, y: 595, w: 573, h: 115 },
    { x: 15, y: 440, w: 573, h: 520 },
  ],
};

function writeContent({ timings, rects }) {
  const rel = (f) => path.relative(OUT, path.join(CAP, f)).split(path.sep).join('/');
  const content = {
    ticket: 'PR #226',
    summary: 'Format and export resolution pickers in the web and Expo builders',
    intro: { headline: 'Seven formats, two resolutions' },
    outro: { headline: 'Pick the frame, then export', subtitle: 'Feed, classic, cinema, tall, 720p and 1080p' },
    sides: {
      before: { badge: 'BEFORE', chip: 'Three formats' },
      after: { badge: 'AFTER', chip: 'Seven formats' },
    },
    viewports: [...FLOWS, null].map((flow) =>
      flow
        ? {
            name: flow.name,
            ...(flow.portrait ? { orientation: 'portrait' } : {}),
            clipSeconds: CLIP,
            freeze: { at: FREEZE },
            sides: ['before', 'after'].map((side, i) => ({
              capture: rel(`${flow.name}-${side}.webm`),
              trim: timings[`${flow.name}-${side}`],
              pane: { title: flow.title[i], desc: flow.desc[i] },
              highlight: rects[`${flow.name}-${side}`],
              callout: flow.callout[i],
            })),
          }
        : {
            name: 'ios',
            orientation: 'portrait',
            clipSeconds: CLIP,
            freeze: { at: FREEZE },
            sides: ['before', 'after'].map((side, i) => ({
              capture: rel(`ios-${side}.mp4`),
              trim: IOS.trim[i],
              pane: { title: IOS.title[i], desc: IOS.desc[i] },
              highlight: IOS.highlight[i],
              callout: IOS.callout[i],
            })),
          }
    ),
  };
  fs.writeFileSync(path.join(OUT, 'content.json'), `${JSON.stringify(content, null, 2)}\n`);
}

const mode = process.argv[2] ?? 'all';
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
