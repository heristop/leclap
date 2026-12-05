// Evidence for the template toggles pull request (issue #246): Fast & Curious in the web builder with the first name
// filled and rounds 1 and 2 filmed, round 3 left unfilmed. On the merge base ("before") round 3 is a required
// clip, so "Create my video" stays disabled; on the branch ("after") the "Template inputs" scene shows the
// template's parts as include switches, round 3's is forced off with "Film its clip to include it", its scene
// is badged "Left out" and the video can be created. Also the switch in use: round 3 filmed, "Optional" while
// on, "Left out" once switched off. The studio is dark-only, so it is shot once. Writes curated WebPs and
// content.json next to this file; raw captures go to the git-ignored build/pr-246.
//
// From the repository root, with one dev server per side (`npx vite --port <p>` in apps/leclap-web of the
// merge-base worktree and of the branch) and ffmpeg (libwebp, drawtext) on PATH:
//
//   BEFORE=http://localhost:5191 AFTER=http://localhost:5192 node .github/pr-media/builder-toggles/record.mjs [stills|video|all]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = {
  before: (process.env.BEFORE ?? 'http://localhost:5191').replace(/\/$/, ''),
  after: (process.env.AFTER ?? 'http://localhost:5192').replace(/\/$/, ''),
};
const OUT = import.meta.dirname;
const WORK = path.join(ROOT, 'build/pr-246');
const RAW = path.join(WORK, 'raw');
const CAP = path.join(WORK, 'cap');
for (const dir of [RAW, CAP]) fs.mkdirSync(dir, { recursive: true });

const FONT = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Oswald.ttf');
const SAMPLE = path.join(ROOT, 'apps/leclap-web/public/videos/placeholder-landscape.mp4');
const wait = (page, ms) => page.waitForTimeout(ms);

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

async function open(browser, side, { width, height, scale, record, cursor }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: 'dark',
    ...(record ? { recordVideo: { dir: record, size: { width, height } } } : {}),
  });
  if (cursor) await context.addInitScript(CURSOR);
  const page = await context.newPage();
  page.side = side;
  page.on('pageerror', (error) => console.warn('pageerror:', error.message));
  await page.goto(`${SIDES[side]}/studio/new?template=fast-curious`, { waitUntil: 'networkidle', timeout: 300_000 });
  await wait(page, 5000);
  await page
    .getByRole('button', { name: 'Got it' })
    .click({ timeout: 1000 })
    .catch(() => {});
  return { context, page };
}

const scene = (page, name) =>
  page
    .getByRole('tab', { name: new RegExp(name) })
    .filter({ visible: true })
    .last();

async function glideClick(page, locator, glide) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  // On the merge base at 390 px the scene strip is wider than the screen and does not scroll: its last tile
  // sits past the right edge, out of reach of a pointer, so it is selected with a DOM click. The branch
  // scrolls the strip, so a tile out of reach there is a failure, not something to work around.
  if (box.x + box.width / 2 > page.viewportSize().width) {
    if (page.side !== 'before') throw new Error('scene tile out of reach on the after side');
    await locator.evaluate((el) => el.click());
    return;
  }
  if (glide) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
    await wait(page, 250);
  }
  await locator.click();
}

async function hover(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
}

async function openScene(page, name, glide = false) {
  await glideClick(page, scene(page, name), glide);
  await wait(page, 1200);
}

// The same answers on both sides: the first name, then a take on rounds 1 and 2. Round 3 stays unfilmed.
async function prepare(page, { glide = false, film3 = false } = {}) {
  await openScene(page, "Who's the star", glide);
  await page.getByPlaceholder('Enter your first name').fill('Maya');
  await wait(page, 400);
  for (const name of film3 ? ['Answer #1', 'Answer #2', 'Answer #3'] : ['Answer #1', 'Answer #2']) {
    await openScene(page, name, glide);
    await page.locator('input[type=file]').first().setInputFiles(SAMPLE);
    await wait(page, 3500);
  }
}

// On a phone the scene strip scrolls: bring round 3's tile (and its badge) into view.
async function revealRound3(page) {
  await scene(page, 'Answer #3').evaluate((el) =>
    el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
  );
  await wait(page, 700);
}

const roundSwitch = (page) => page.getByRole('switch', { name: 'Include round 3' });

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
const label = (text, w, size) =>
  `scale=${w}:-2,pad=iw:ih+${size + 28}:0:${size + 28}:color=0x16171a,drawtext=fontfile=${FONT}:textfile='${esc(text)}':fontcolor=white:fontsize=${size}:x=24:y=14`;

/** Shots side by side under labelled bars. */
function row(shots, labels, dest, w, size) {
  const inputs = shots.slice(1).flatMap((s) => ['-i', s]);
  const parts = labels.map((l, i) => `[${i}:v]${label(l, w, size)}[v${i}]`).join(';');
  const stack = labels.map((_, i) => `[v${i}]`).join('');
  toWebp(shots[0], dest, [...inputs, '-filter_complex', `${parts};${stack}hstack=inputs=${labels.length}`]);
}

// STILLS=unfilmed|toggle limits the run to one pair; VIEWPORT=d1440|m390 to one viewport.
async function stills(browser) {
  const want = (part) => !process.env.STILLS || process.env.STILLS === part;
  for (const [vp, size] of Object.entries(VIEWPORTS)) {
    if (process.env.VIEWPORT && process.env.VIEWPORT !== vp) continue;
    const shot = (name) => path.join(RAW, `${name}-${vp}.png`);
    const mobile = size.width < 600;
    const w = mobile ? 780 : 1400;
    const fontSize = mobile ? 26 : 36;
    const settle = async (page) => {
      await page.mouse.move(size.width - 4, 4);
      await wait(page, 700);
    };

    // 1. The answers filled, round 3 unfilmed: its scene on the merge base, the switches on the branch.
    if (want('unfilmed')) {
      const { context, page } = await open(browser, 'before', { ...size, scale: 2 });
      await prepare(page);
      await openScene(page, 'Answer #3');
      await settle(page);
      await page.screenshot({ path: shot('round3-before') });
      await context.close();
    }
    if (want('unfilmed')) {
      const { context, page } = await open(browser, 'after', { ...size, scale: 2 });
      await prepare(page);
      await openScene(page, 'Template inputs');
      await revealRound3(page);
      await settle(page);
      await page.screenshot({ path: shot('round3-after') });
      await context.close();
    }
    if (want('unfilmed'))
      row(
        [shot('round3-before'), shot('round3-after')],
        mobile
          ? ['BEFORE, round 3 required', 'AFTER, switched off']
          : ['BEFORE, round 3 unfilmed: Create stays disabled', 'AFTER, its switch forced off: Create is live'],
        path.join(OUT, `unfilmed-${size.width}.webp`),
        w,
        fontSize
      );

    // 2. The switch in use (branch only): round 3 filmed, "Optional" while on, "Left out" once off.
    if (want('toggle')) {
      const { context, page } = await open(browser, 'after', { ...size, scale: 2 });
      await prepare(page, { film3: true });
      await openScene(page, 'Template inputs');
      await revealRound3(page);
      await settle(page);
      await page.screenshot({ path: shot('toggle-on') });
      await roundSwitch(page).click();
      await settle(page);
      await page.screenshot({ path: shot('toggle-off') });
      await context.close();
    }
    if (want('toggle'))
      row(
        [shot('toggle-on'), shot('toggle-off')],
        mobile
          ? ['Round 3 on: Optional', 'Switched off: Left out']
          : ['AFTER, round 3 filmed and on: scene badged Optional', 'AFTER, switched off: scene badged Left out'],
        path.join(OUT, `toggle-${size.width}.webp`),
        w,
        fontSize
      );
  }
}

const FLOWS = [
  {
    name: 'builder',
    size: { width: 1024, height: 768 },
    title: ['Round 3 must be filmed', 'Round 3 switches off'],
    desc: [
      'Rounds 1 and 2 filmed, round 3 not: Create my video stays disabled.',
      'Its switch is forced off until it is filmed, the scene reads Left out, Create is live.',
    ],
    callout: ['Blocks the render', 'Forced off'],
  },
  {
    name: 'phone',
    size: { width: 390, height: 844 },
    portrait: true,
    title: ['Round 3 required', 'Round 3 switched off'],
    desc: ['Unfilmed, it blocks Create.', 'Forced off until filmed.'],
    callout: ['Blocks the render', 'Forced off'],
  },
];
const CLIP = 8;
const PRE = 4.5;
const FREEZE = 5;

// ONLY=before|after re-records one side and keeps the other side's timings from build/pr-246/timings.json.
async function recordFlows(browser) {
  const saved = path.join(WORK, 'timings.json');
  const { timings, rects } = fs.existsSync(saved)
    ? JSON.parse(fs.readFileSync(saved, 'utf8'))
    : { timings: {}, rects: {} };
  const sides = process.env.ONLY ? [process.env.ONLY] : ['before', 'after'];
  for (const flow of FLOWS) {
    for (const side of sides) {
      const dir = path.join(WORK, 'webm', `${flow.name}-${side}`);
      fs.rmSync(dir, { recursive: true, force: true });
      const started = Date.now();
      const { context, page } = await open(browser, side, { ...flow.size, scale: 1, record: dir, cursor: true });
      await prepare(page, { glide: true });
      await wait(page, 800);
      // The moment that differs: round 3's scene on the merge base, the "Template inputs" switches on the branch.
      const target = side === 'after' ? 'Template inputs' : 'Answer #3';
      await openScene(page, target, true);
      await wait(page, 600);
      let focus;
      if (side === 'after') {
        focus = roundSwitch(page);
        await hover(page, focus);
      } else {
        focus = page
          .getByText(/^(Drag & drop video files here|Choose a video)$/)
          .filter({ visible: true })
          .first();
        await hover(page, focus);
      }
      await wait(page, 300);
      const mark = (Date.now() - started) / 1000;
      // The highlight: the switch row with its cue (after), the empty uploader of round 3 (before).
      const box =
        side === 'after'
          ? await page.getByText('Film its clip to include it').evaluate((el) => {
              const r = el.closest('.fade-in').getBoundingClientRect();
              return { x: r.x, y: r.y, width: r.width, height: r.height };
            })
          : await focus.evaluate((el) => {
              // The empty uploader and the camera button under it: what round 3 still asks for.
              let zone = el;
              while (zone.parentElement && zone.getBoundingClientRect().width < 250) zone = zone.parentElement;
              const camera = [...document.querySelectorAll('button')].find(
                (b) => b.textContent.includes('Record with camera') && b.getBoundingClientRect().width > 0
              );
              const a = zone.getBoundingClientRect();
              const b = camera ? camera.getBoundingClientRect() : a;
              const x = Math.min(a.x, b.x);
              return { x, y: a.y, width: Math.max(a.right, b.right) - x, height: b.bottom - a.y };
            });
      const pad = 8;
      rects[`${flow.name}-${side}`] = {
        x: Math.max(0, Math.round(box.x) - pad),
        y: Math.max(0, Math.round(box.y) - pad),
        w: Math.min(flow.size.width - Math.max(0, Math.round(box.x) - pad), Math.round(box.width) + pad * 2),
        h: Math.round(box.height) + pad * 2,
      };
      // Then round 3's tile in the scene strip, and the header: the ready meter and the Create button,
      // disabled before and live after.
      await wait(page, 1600);
      await revealRound3(page);
      await wait(page, 600);
      await hover(page, page.getByRole('button', { name: 'Create my video' }));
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

function writeContent({ timings, rects }) {
  const rel = (f) => path.relative(OUT, path.join(CAP, f)).split(path.sep).join('/');
  const content = {
    ticket: 'Issue #246',
    summary: 'Template parts become include switches in the builder',
    intro: { headline: 'Parts switch on and off' },
    outro: { headline: 'Film what you have', subtitle: 'Optional parts switch off, the render goes on' },
    sides: {
      before: { badge: 'BEFORE', chip: 'Required clip' },
      after: { badge: 'AFTER', chip: 'Include switch' },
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
    synthesis: {
      points: ['One template, parts switch on and off', 'An unfilmed optional clip no longer blocks the render'],
    },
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
    if (FLOWS.every((f) => ['before', 'after'].every((side) => `${f.name}-${side}` in result.timings)))
      writeContent(result);
  }
} finally {
  await browser.close();
}
