// Evidence for the custom aspect ratio pull request: the Basics panel on the merge base ("before": seven
// formats) and on the branch ("after": an eighth Custom tile with W and H fields, a refused 5:1, then a
// committed 3:1), the monitor framed at a custom 3:1 and 2:5 with a text and an image overlay in place, an
// imported template that carries both an orientation and an aspect (letterboxed preview and the note), and
// the 1024x768 / 390x844 recordings the evidence video is built from. The studio is dark-only, so it is shot
// once. Writes curated WebPs and content.json next to this file; raw captures go to the git-ignored build/pr-ca.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch), the CLI built on the branch and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5872 AFTER=http://localhost:5871 node .github/pr-media/custom-aspect/record.mjs [stills|video|all]
//
// The Expo captures (Release build on the iOS simulator, driven by Maestro, `xcrun simctl io booted`) are
// scaled into build/pr-ca/cap/ios-{before,after}.mp4 and referenced by the `ios` viewport below.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = {
  before: (process.env.BEFORE ?? 'http://localhost:5872').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5871').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-ca');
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
  await wait(page, 7000);
  await page
    .getByRole('button', { name: 'Got it' })
    .click({ timeout: 1000 })
    .catch(() => {});
  return { context, page };
}

const group = (page) => page.getByRole('radiogroup', { name: 'Orientation' });
const tile = (page, name) => group(page).getByRole('radio', { name });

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

let labelCount = 0;
// drawtext reads the text from a file: colons and commas in a label need no filtergraph escaping.
const labelFile = (text) => {
  const file = path.join(RAW, `label-${labelCount++}.txt`);
  fs.writeFileSync(file, text);
  return file;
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
  `scale=${w}:-2,pad=iw:ih+64:0:64:color=0x16171a,drawtext=fontfile='${FONT}':textfile='${labelFile(text)}':fontcolor=white:fontsize=36:x=24:y=14`;

/** Shots side by side under labelled bars. */
function row(shots, labels, dest, w) {
  const inputs = shots.slice(1).flatMap((s) => ['-i', s]);
  const parts = labels.map((l, i) => `[${i}:v]${label(l, w)}[v${i}]`).join(';');
  const stack = labels.map((_, i) => `[v${i}]`).join('');
  toWebp(shots[0], dest, [...inputs, '-filter_complex', `${parts};${stack}hstack=inputs=${labels.length}`]);
}

const fill = async (page, name, value) => {
  const input = page.getByLabel(name, { exact: true });
  await input.fill(String(value));
};

/** Custom tile, 5:1 refused (the inline error), then 3:1 committed. Returns the screenshots taken on the way. */
async function customFlow(page, shot) {
  await tile(page, /Custom/).click();
  await wait(page, 700);
  await fill(page, 'Width', 5);
  await fill(page, 'Height', 1);
  await page.getByLabel('Height', { exact: true }).blur();
  await wait(page, 800);
  await shot('error');
  await fill(page, 'Width', 3);
  await fill(page, 'Height', 1);
  await page.getByLabel('Height', { exact: true }).press('Enter');
  await wait(page, 1200);
  await shot('committed');
}

async function stills(browser) {
  for (const [vp, size] of Object.entries(VIEWPORTS)) {
    const file = (name) => path.join(RAW, `${name}-${vp}.png`);
    const mobile = size.width < 600;
    const preview = async (page) => {
      if (mobile) await page.getByRole('tab', { name: 'Preview' }).first().click();
      await wait(page, 1200);
    };
    const w = mobile ? 780 : 1400;

    {
      const { context, page } = await open(browser, 'before', 'base', { ...size, scale: 2 });
      await openBasics(page);
      await page.screenshot({ path: file('basics-before') });
      await context.close();
    }
    {
      const { context, page } = await open(browser, 'after', 'base', { ...size, scale: 2 });
      await openBasics(page);
      await customFlow(page, (name) => page.screenshot({ path: file(`basics-${name}`) }));
      await context.close();
    }
    row(
      [file('basics-before'), file('basics-error')],
      ['BEFORE, seven formats', 'AFTER, Custom tile, 5:1 refused'],
      path.join(OUT, `basics-${size.width}.webp`),
      w
    );
    row(
      [file('basics-error'), file('basics-committed')],
      ['AFTER, 5:1 keeps the last ratio', 'AFTER, 3:1 committed'],
      path.join(OUT, `committed-${size.width}.webp`),
      w
    );

    for (const name of ['a3x1', 'a2x5']) {
      const { context, page } = await open(browser, 'after', name, { ...size, scale: 2 });
      await preview(page);
      await page.screenshot({ path: file(`monitor-${name}`) });
      await context.close();
    }
    row(
      [file('monitor-a3x1'), file('monitor-a2x5')],
      ['CUSTOM 3:1, text and image in place', 'CUSTOM 2:5, text and image in place'],
      path.join(OUT, `monitor-${size.width}.webp`),
      w
    );

    // An imported template that carries an orientation and an aspect.
    const shots = [];
    for (const side of ['before', 'after']) {
      const { context, page } = await open(browser, side, 'import', { ...size, scale: 2 });
      if (mobile) {
        await openBasics(page);
        await page.screenshot({ path: file(`import-${side}-basics`) });
        await preview(page);
      } else await openBasics(page);
      await page.screenshot({ path: file(`import-${side}`) });
      await context.close();
      shots.push(side);
    }
    if (mobile) {
      row(
        [file('import-before'), file('import-after-basics'), file('import-after')],
        ['BEFORE', 'AFTER, the note', 'AFTER, letterboxed'],
        path.join(OUT, `import-${size.width}.webp`),
        520
      );
    } else {
      row(
        [file('import-before'), file('import-after')],
        ['BEFORE, orientation + aspect 3:1', 'AFTER, letterboxed preview and the note'],
        path.join(OUT, `import-${size.width}.webp`),
        w
      );
    }
  }
}

const FLOWS = [
  {
    name: 'builder',
    size: { width: 1024, height: 768 },
    title: ['Named formats only', 'Any ratio, 1:4 to 4:1'],
    desc: ['Seven fixed formats, no way to type one.', 'A Custom tile. 5:1 refused, 3:1 saved.'],
    callout: ['No custom ratio', 'Custom 3:1'],
  },
  {
    name: 'phone',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['Named formats only', 'Any ratio'],
    desc: ['Seven fixed formats.', 'A Custom tile, W and H.'],
    callout: ['No custom ratio', 'Custom 3:1'],
  },
];
const CLIP = 8.5;
const PRE = 6.6;
const FREEZE = 6.9;

async function afterFlow(page) {
  await glideClick(page, tile(page, /Custom/), true);
  await wait(page, 800);
  await fill(page, 'Width', 5);
  await fill(page, 'Height', 1);
  await glideClick(page, page.getByRole('radiogroup', { name: 'Orientation' }), true);
  await wait(page, 1400);
  await fill(page, 'Width', 3);
  await fill(page, 'Height', 1);
  await page.getByLabel('Height', { exact: true }).press('Enter');
  await wait(page, 900);
}

async function beforeFlow(page) {
  await glideClick(page, tile(page, /Cinema/), true);
  await wait(page, 1800);
  await glideClick(page, tile(page, /Tall/), true);
  await wait(page, 2200);
}

async function recordFlows(browser) {
  const timings = {};
  const rects = {};
  for (const flow of FLOWS) {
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
      await (side === 'after' ? afterFlow(page) : beforeFlow(page));
      const mark = (Date.now() - started) / 1000;
      const g = await group(page).boundingBox();
      const hint = side === 'after' ? await page.getByText(/^Two whole numbers/).boundingBox() : null;
      const y2 = hint ? hint.y + hint.height + 8 : g.y + g.height + 8;
      rects[`${flow.name}-${side}`] = {
        x: Math.max(0, Math.round(g.x) - 12),
        y: Math.round(g.y) - 36,
        w: Math.min(flow.size.width, Math.round(g.width) + 24),
        h: Math.round(y2 - g.y) + 36,
      };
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

// The Expo captures: Release build on the iOS simulator driven by Maestro (build/pr-ca/expo/*.yaml), scaled to
// 604x1312 into cap/ios-{before,after}.mp4. The `ios` viewport is added to content.json by hand from these trims
// (before 6.9, after 12.4: the last tap lands 6.6 s into the clip) and survives only until the next `video` run.
function writeContent({ timings, rects }) {
  const rel = (f) => path.relative(OUT, path.join(CAP, f)).split(path.sep).join('/');
  const content = {
    ticket: 'Custom aspect',
    summary: 'Custom aspect ratio picker in the web and Expo builders',
    intro: { headline: 'Any ratio, 1:4 to 4:1' },
    outro: { headline: 'Type the ratio, then export', subtitle: 'A Custom tile in the format picker, web and Expo' },
    sides: {
      before: { badge: 'BEFORE', chip: 'Named formats' },
      after: { badge: 'AFTER', chip: 'Custom ratio' },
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
        highlight: rects[`${flow.name}-${side}`],
        callout: flow.callout[i],
      })),
    })),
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
