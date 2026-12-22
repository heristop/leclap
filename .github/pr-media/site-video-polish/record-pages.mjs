// Films the two pages before and after, for the pull request's own evidence video and its snapshots:
//   node .github/pr-media/site-video-polish/record-pages.mjs build/site-video-polish/pages
// Before is the live site (the merge base, deployed); after is this branch's dev server.
//   BEFORE=https://leclap.dev AFTER=http://127.0.0.1:5188 (the defaults); SHOTS=1 or TAKES=1 runs one half.
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { recordCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const { chromium } = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'))('@playwright/test');
const OUT = path.resolve(process.argv[2] ?? 'build/site-video-polish/pages');
const SIDES = {
  before: process.env.BEFORE ?? 'https://leclap.dev',
  after: process.env.AFTER ?? 'http://127.0.0.1:5188',
};
const DESKTOP = { width: 1024, height: 768 };
const PHONE = { width: 390, height: 844 };

mkdirSync(OUT, { recursive: true });

const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Scrolls the page to `top` over `ms`, eased, as a hand on a trackpad would. */
const scrollTo = (page, top, ms) =>
  page.evaluate(
    async ([to, duration]) => {
      const from = globalThis.scrollY;
      const started = performance.now();
      const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
      await new Promise((resolve) => {
        const step = () => {
          const t = duration === 0 ? 1 : Math.min(1, (performance.now() - started) / duration);
          globalThis.scrollTo({ top: from + (to - from) * ease(t), behavior: 'instant' });
          if (t < 1) requestAnimationFrame(step);
          if (t >= 1) resolve();
        };
        step();
      });
    },
    [top, ms]
  );

const topOf = (page, selector, offset) =>
  page.evaluate(
    ([s, o]) => document.querySelector(s).getBoundingClientRect().top + globalThis.scrollY - o,
    [selector, offset]
  );

/** Where the template stage's progress is `p`, in page pixels. */
const stageTop = (page, p) =>
  page.evaluate((at) => {
    const track = document.querySelector('.det-track').getBoundingClientRect();
    return globalThis.scrollY + track.top + (track.height - globalThis.innerHeight) * at;
  }, p);

const boxOf = async (page, selector) => {
  const { x, y, width, height } = await page.locator(selector).first().boundingBox();
  return { x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) };
};

async function glide(walk, to, ms) {
  const from = walk.at;
  const steps = Math.round(ms / 25);
  for (let i = 1; i <= steps; i += 1) {
    const e = easeInOut(i / steps);
    await walk.cursor.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e, { steps: 1 });
    await walk.page.waitForTimeout(25);
  }
  walk.at = to;
}

const CASE = '#use-cases a[href*="evidence"], a[href$="/evidence"]:has(img), a[href$="/evidence"]:has(video)';
const PLAYER = '#clips :is(video, img)';

const TAKES = {
  // The home's big card: a crop of the 58 s film before, a loop made for the card after.
  home: {
    size: DESKTOP,
    path: '/',
    start: async (page) => scrollTo(page, await topOf(page, CASE, 210), 0),
    walk: async (walk) => {
      await walk.page.waitForTimeout(700);
      const box = await boxOf(walk.page, CASE);
      await glide(walk, { x: box.x + box.w * 0.62, y: box.y + box.h * 0.55 }, 900);
      await walk.page.waitForTimeout(6500);
      walk.boxes.card = await boxOf(walk.page, CASE);
    },
  },
  // The evidence page: the film near the top, then the two clips, which now play by themselves.
  evidence: {
    size: DESKTOP,
    path: '/evidence',
    start: async (page) => scrollTo(page, 0, 0),
    walk: async (walk) => {
      await walk.page.waitForTimeout(1200);
      await scrollTo(walk.page, await topOf(walk.page, PLAYER, 150), 1500);
      walk.boxes.player = await boxOf(walk.page, PLAYER);
      const { x, y, w, h } = walk.boxes.player;
      await glide(walk, { x: x + w * 0.5, y: y + h * 0.7 }, 800);
      await walk.page.waitForTimeout(6500);
    },
  },
  // The template stage on a phone: the name, then the role on the second bar.
  phone: {
    size: PHONE,
    path: '/',
    start: async (page) => scrollTo(page, await stageTop(page, 0.2), 0),
    walk: async (walk) => {
      await walk.page.waitForTimeout(700);
      await scrollTo(walk.page, await stageTop(walk.page, 0.385), 2200);
      await walk.page.waitForTimeout(3600);
      walk.boxes.frame = await boxOf(walk.page, '.det-frame');
    },
  },
};

async function take(browser, name, side) {
  const { size, path: at, start, walk: flow } = TAKES[name];
  const context = await browser.newContext({
    viewport: size,
    colorScheme: 'light',
    recordVideo: { dir: OUT, size },
  });
  const born = performance.now();
  const page = await context.newPage();
  const cursor = recordCursor(page, { size });
  await page.goto(`${SIDES[side]}${at}`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await start(page);
  await page.waitForTimeout(2500);
  const rest = { x: Math.round(size.width * 0.8), y: Math.round(size.height * 0.85) };
  const walk = { page, cursor, at: rest, boxes: {} };
  if (name !== 'phone') await cursor.move(rest.x, rest.y, { steps: 1 });
  const trim = (performance.now() - born) / 1000;
  await flow(walk);
  const file = path.join(OUT, `${name}-${side}`);
  writeFileSync(`${file}.cursor.json`, JSON.stringify(cursor.track()));
  const video = page.video();
  await context.close();
  renameSync(await video.path(), `${file}.webm`);
  console.log(name, side, 'trim', trim.toFixed(2), JSON.stringify(walk.boxes));
}

const SHOTS = [
  ['evidence-top', '/evidence', async () => undefined],
  ['evidence-clips', '/evidence', async (page) => scrollTo(page, await topOf(page, '#clips', 90), 0)],
  ['home-case', '/', async (page) => scrollTo(page, await topOf(page, CASE, 260), 0)],
  [
    'home-stage',
    '/',
    async (page) => {
      // Scrolled, not jumped: the headless browser keeps painting the intro card after a jump.
      await scrollTo(page, await stageTop(page, 0.2), 0);
      await scrollTo(page, await stageTop(page, 0.385), 2200);
      // The clip under the bars has been found: the speaker, not the intro card.
      await page.waitForFunction(() => {
        const clip = document.querySelector('.det-zoom video');

        return clip && !clip.seeking && clip.currentTime > 3;
      });
    },
  ],
];

/** `SHOTS=home-stage` takes that pair alone. */
const ONLY = SHOTS.find(([shot]) => shot === process.env.SHOTS)?.[0];

async function shots(browser, side, viewport, colorScheme) {
  const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  for (const [name, at, go] of SHOTS.filter(([shot]) => !ONLY || shot === ONLY)) {
    const page = await context.newPage();
    await page.goto(`${SIDES[side]}${at}`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await go(page);
    await page.waitForTimeout(5000);
    await page.screenshot({ path: path.join(OUT, `${name}-${viewport.width}-${colorScheme}-${side}.png`) });
    await page.close();
  }
  await context.close();
}

const browser = await chromium.launch();

if (!process.env.SHOTS)
  for (const name of Object.keys(TAKES)) for (const side of ['before', 'after']) await take(browser, name, side);

if (!process.env.TAKES) {
  for (const viewport of [{ width: 1440, height: 900 }, PHONE]) {
    for (const scheme of ['light', 'dark']) {
      await Promise.all(['before', 'after'].map((side) => shots(browser, side, viewport, scheme)));
      for (const [name] of SHOTS) {
        const pair = `${name}-${viewport.width}-${scheme}`;
        const inputs = ['before', 'after'].flatMap((side) => ['-i', path.join(OUT, `${pair}-${side}.png`)]);
        execFileSync('ffmpeg', [
          ...['-v', 'error', '-y', ...inputs],
          ...['-filter_complex', '[0]pad=iw+24:ih:0:0:white[a];[a][1]hstack', '-frames:v', '1'],
          ...['-c:v', 'libwebp', '-quality', '82', path.join(OUT, `${pair}.webp`)],
        ]);
      }
    }
  }
}

await browser.close();
