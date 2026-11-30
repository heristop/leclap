// Evidence for the Remotion decommission pull request (#220): the docs and the showcase before and after.
// Captures the MCP docs (tools list, "Motion beyond filters"), the effects page and the showcase gallery
// at 1440x900 and 390x844 (DPR 2, light and dark), plus the 1024x768 / 390x844 recordings the evidence
// video is built from. Writes curated before/after WebP pairs and content.json next to this file; raw
// captures go to the git-ignored build/pr-220.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch) and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5611 AFTER=http://localhost:5612 node .github/pr-media/remotion-decommission/record.mjs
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
  before: (process.env.BEFORE ?? 'http://localhost:5611').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5612').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-220');
const RAW = path.join(WORK, 'raw');
const CAP = path.join(WORK, 'cap');
for (const dir of [RAW, CAP]) fs.mkdirSync(dir, { recursive: true });

const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const wait = (page, ms) => page.waitForTimeout(ms);

// The anchor of the section that replaced "Remotion intros".
const motionId = (side) => (side === 'before' ? 'remotion' : 'motion');

/** Scroll so the element with this id sits under the header. */
async function scrollToId(page, id, smooth) {
  await page.evaluate(
    ({ id, smooth }) => {
      const el = document.getElementById(id);
      const top = el.getBoundingClientRect().top + window.scrollY - 100;
      window.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' });
    },
    { id, smooth }
  );
}

/** The showcase gallery, filtered to Typography, scrolled to its heading. */
async function showGallery(page, smooth) {
  await page.getByRole('button', { name: 'Typography' }).first().click();
  await wait(page, 600);
  await page.evaluate((smooth) => {
    const h = [...document.querySelectorAll('h2')].find((e) => e.textContent.includes('motion library'));
    window.scrollTo({
      top: h.getBoundingClientRect().top + window.scrollY - 100,
      behavior: smooth ? 'smooth' : 'instant',
    });
  }, smooth);
}

const STATES = {
  'mcp-tools': {
    path: '/doc/mcp',
    run: async (page) => scrollToId(page, 'tools', false),
  },
  'mcp-motion': {
    path: '/doc/mcp',
    run: async (page, side) => scrollToId(page, motionId(side), false),
  },
  effects: {
    path: '/doc/effects',
    run: async (page) => page.evaluate(() => window.scrollTo({ top: 0 })),
  },
  showcase: {
    path: '/showcase',
    run: async (page) => {
      await showGallery(page, false);
      await wait(page, 2500);
    },
  },
};

async function open(browser, side, state, { width, height, scale, theme, record }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: theme,
    ...(record ? { recordVideo: { dir: record, size: { width, height } } } : {}),
  });
  await context.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
  const page = await context.newPage();
  page.on('pageerror', (error) => console.warn('pageerror:', error.message));
  await page.goto(SIDES[side] + STATES[state].path, { waitUntil: 'networkidle' });
  await wait(page, 1500);
  return { context, page };
}

// Stills: [state, viewport, theme] triples that make the curated set.
const VIEWPORTS = { d1440: { width: 1440, height: 900, scale: 2 }, m390: { width: 390, height: 844, scale: 2 } };
const SHOTS = [
  ['mcp-tools', 'd1440', 'light'],
  ['mcp-motion', 'd1440', 'light'],
  ['effects', 'd1440', 'light'],
  ['showcase', 'd1440', 'light'],
  ['mcp-motion', 'd1440', 'dark'],
  ['effects', 'd1440', 'dark'],
  ['showcase', 'd1440', 'dark'],
  ['mcp-tools', 'm390', 'light'],
  ['mcp-motion', 'm390', 'light'],
  ['effects', 'm390', 'light'],
  ['showcase', 'm390', 'light'],
  ['mcp-motion', 'm390', 'dark'],
];

async function stills(browser) {
  for (const [state, vp, theme] of SHOTS) {
    for (const side of Object.keys(SIDES)) {
      const { context, page } = await open(browser, side, state, { ...VIEWPORTS[vp], theme });
      await STATES[state].run(page, side);
      await wait(page, 800);
      await page.screenshot({ path: path.join(RAW, `${side}-${state}-${vp}-${theme}.png`) });
      await context.close();
    }
    pair(`${state}-${vp}-${theme}`, vp);
  }
}

// One before/after image: the two captures side by side under a labelled bar.
function pair(name, vp) {
  const w = vp === 'd1440' ? 1400 : 780;
  const label = (text) =>
    `scale=${w}:-2,pad=iw:ih+64:0:64:color=0x16171a,drawtext=fontfile=${FONT}:text=${text}:fontcolor=white:fontsize=36:x=24:y=14`;
  const dest = path.join(OUT, `${name}.webp`);
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    path.join(RAW, `before-${name}.png`),
    '-i',
    path.join(RAW, `after-${name}.png`),
    '-filter_complex',
    `[0:v]${label('BEFORE')}[a];[1:v]${label('AFTER')}[b];[a][b]hstack`,
    '-c:v',
    'libwebp',
    '-quality',
    '80',
    '-compression_level',
    '6',
    dest,
  ]);
  console.log(`${name}.webp  ${(fs.statSync(dest).size / 1024).toFixed(1)} KB`);
}

// The recordings: the page loads, then moves to the change at t0; both sides reach it together once each
// capture is trimmed by its own load time.
const FLOWS = [
  {
    name: 'mcp-tools',
    state: 'mcp-tools',
    size: { width: 1024, height: 768 },
    title: ['Remotion tools and flags listed', 'Three tools, five flags, gone'],
    desc: ['19 tools; Remotion opt-in adds three more.', '16 tools; Remotion tools and flags are gone.'],
    callout: ['Remotion opt-in tools', 'No Remotion tools'],
    highlight: { x: 296, y: 100, w: 620, h: 190 },
  },
  {
    name: 'mcp-motion',
    state: 'mcp-motion',
    size: { width: 1024, height: 768 },
    title: ['A Remotion intros section', 'Motion beyond filters'],
    desc: ['Render a clip from your own Remotion project.', 'HTML layers with a motion map, nothing to install.'],
    callout: ['Needs peer deps', 'Points to HTML layers'],
    highlight: { x: 296, y: 100, w: 640, h: 330 },
  },
  {
    name: 'showcase',
    state: 'showcase',
    size: { width: 1024, height: 768 },
    title: ['75 samples, an App demos tab', '71 samples, native editorial'],
    desc: ['Title and product reveals sat in the gallery.', 'Editorial previews re-rendered by the engine.'],
    callout: ['App demos tab', 'Review evidence last'],
    highlight: { x: 40, y: 80, w: 560, h: 150 },
  },
  {
    name: 'mcp-phone',
    state: 'mcp-motion',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['Remotion intros', 'Motion beyond filters'],
    desc: ['The docs sent agents to a Remotion project.', 'The docs point to HTML layers.'],
    callout: ['Bring your own', 'HTML layers'],
    highlight: { x: 16, y: 70, w: 358, h: 200 },
  },
];
const CLIP = 6;
const FREEZE = 2.6;

async function recordFlows(browser) {
  const timings = {};
  for (const flow of FLOWS) {
    for (const side of Object.keys(SIDES)) {
      const dir = path.join(WORK, 'webm', `${flow.name}-${side}`);
      fs.rmSync(dir, { recursive: true, force: true });
      const started = Date.now();
      const { context, page } = await open(browser, side, flow.state, {
        ...flow.size,
        scale: 1,
        theme: 'light',
        record: dir,
      });
      // The load is trimmed away; from t0 the page moves to the change and holds there.
      const t0 = (Date.now() - started) / 1000;
      if (flow.state === 'showcase') await showGallery(page, true);
      else await scrollToId(page, flow.state === 'mcp-tools' ? 'tools' : motionId(side), true);
      await wait(page, (CLIP + 3) * 1000);
      const video = page.video();
      await context.close();
      const dest = path.join(CAP, `${flow.name}-${side}.webm`);
      await video.saveAs(dest);
      timings[`${flow.name}-${side}`] = Math.round(t0 * 10) / 10;
      console.log(dest, 'trim', timings[`${flow.name}-${side}`]);
    }
  }
  return timings;
}

function writeContent(timings) {
  const rel = (f) => path.relative(OUT, path.join(CAP, f)).split(path.sep).join('/');
  const content = {
    ticket: 'PR #220',
    summary: 'Remotion is gone from the MCP docs, the effects page and the showcase',
    intro: { headline: 'Remotion decommissioned' },
    outro: { headline: 'One engine, HTML layers for motion', subtitle: 'Docs and showcase follow the code' },
    sides: { before: { badge: 'BEFORE', chip: 'Remotion docs' }, after: { badge: 'AFTER', chip: 'HTML layers' } },
    viewports: FLOWS.map((flow) => ({
      name: flow.name,
      ...(flow.portrait ? { orientation: 'portrait' } : {}),
      clipSeconds: CLIP,
      freeze: { at: FREEZE },
      sides: ['before', 'after'].map((side, i) => ({
        capture: rel(`${flow.name}-${side}.webm`),
        trim: timings[`${flow.name}-${side}`],
        pane: { title: flow.title[i], desc: flow.desc[i] },
        highlight: flow.highlight,
        callout: flow.callout[i],
      })),
    })),
  };
  fs.writeFileSync(path.join(OUT, 'content.json'), `${JSON.stringify(content, null, 2)}\n`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  const mode = process.argv[2] ?? 'all';
  if (mode === 'all' || mode === 'stills') await stills(browser);
  if (mode === 'all' || mode === 'video') {
    const timings = await recordFlows(browser);
    fs.writeFileSync(path.join(WORK, 'timings.json'), JSON.stringify(timings));
    writeContent(timings);
  }
} finally {
  await browser.close();
}
