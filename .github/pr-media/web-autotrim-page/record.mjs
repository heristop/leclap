// Records the new /autotrim page for the PR video: one walkthrough capture at the size of the evidence pane
// (1216x444 in the 1280x720 video), so the page fills it and its text is drawn 1:1. It opens on the home page's card,
// which leads there. Motion is on: the take folds its
// hesitations away as the page scrolls down and unfolds them as it scrolls back up, a side is picked and a cut is
// pressed, then the film, the passes, the numbers, the flags, the needs and the languages. The mouse goes through the
// engine's pointer recorder (recordCursor), so the capture gets its track: <out>/walk.webm and walk.cursor.json.
// Step times and focus regions are written into content.json.
//
// Usage: node record.mjs <outDir>   with AFTER (default http://127.0.0.1:5391) a dev server of the branch.
// evidence.sh runs it with the stills and the render.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { recordCursor, withCapturedCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/autotrim-evidence');
const AFTER = process.env.AFTER ?? 'http://127.0.0.1:5391';
const SIZE = { width: 1216, height: 444 };
const CONTENT = path.join(import.meta.dirname, 'content.json');
const GLIDE_STEPS = 10;
const MARGIN = 24;
const NEEDS = '#use .settle:has(> dl)';
const LANGUAGES = '#use .settle:has(> h3):not(:has(> dl))';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tenth = (s) => Math.round(s * 10) / 10;

// Eased scroll to an absolute y, over ms, in the page's own frame loop (smooth at the recording's frame rate).
const glide = (page, y, ms) =>
  page.evaluate(
    ([to, dur]) =>
      new Promise((resolve) => {
        const from = window.scrollY;
        const t0 = performance.now();
        const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
        const tick = (now) => {
          const t = Math.min(1, (now - t0) / dur);
          window.scrollTo({ top: from + (to - from) * ease(t), behavior: 'instant' });
          if (t < 1) return requestAnimationFrame(tick);
          resolve();
        };
        requestAnimationFrame(tick);
      }),
    [y, ms]
  );
const top = (page, sel) =>
  page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY), sel);
const box = async (locator) => {
  const b = await locator.boundingBox();
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};
// The region to point at, with room for the spotlight's soft edge. One that covers most of the pane is left out: the
// whole capture shows instead.
const region = ({ x, y, w, h }) => {
  const x0 = Math.max(0, x - MARGIN);
  const y0 = Math.max(0, y - MARGIN);
  const focus = {
    x: x0,
    y: y0,
    w: Math.min(SIZE.width, x + w + MARGIN) - x0,
    h: Math.min(SIZE.height, y + h + MARGIN) - y0,
  };

  return focus.w * focus.h > 0.75 * SIZE.width * SIZE.height ? undefined : focus;
};

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const dir = path.join(OUT, 'raw-walk');
fs.rmSync(dir, { recursive: true, force: true });
const ctx = await browser.newContext({
  viewport: SIZE,
  colorScheme: 'light',
  reducedMotion: 'no-preference',
  recordVideo: { dir, size: SIZE },
});
await ctx.addInitScript(() => localStorage.setItem('leclap-theme', 'light'));
const page = await ctx.newPage();
const cursor = recordCursor(page, { size: SIZE });
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
// Both pages once before the take, so the one that follows the click is ready.
await page.goto(`${AFTER}/autotrim`, { waitUntil: 'networkidle' });
await page.goto(AFTER, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
// The fixed site header would sit across the page: leave it out of the capture.
await page.addStyleTag({ content: 'body header.fixed { display: none !important; }' });
await sleep(800);

const steps = [];
const step = async (locator) => steps.push({ at: tenth(now() - start), focus: region(await box(locator)) });
// Brings a block to the middle of the pane, or its top when it is taller. The blocks settle as they rise, so the
// place is measured again once there.
const frame = async (locator, ms) => {
  for (const duration of [ms, 250]) {
    const b = await box(locator);
    const above = Math.max(MARGIN, (SIZE.height - b.h) / 2);
    await glide(page, Math.round((await page.evaluate(() => scrollY)) + b.y - above), duration);
  }
};

// The way in: the card of the home page, its loop playing under the pointer.
const card = page.locator('[data-card-id="autotrim"]');
await frame(card, 1200);
await sleep(600);
const start = now();
await step(card);
const link = await box(card);
await cursor.move(link.x + link.w * 0.6, link.y + link.h * 0.35, { steps: GLIDE_STEPS });
await sleep(2000);
await cursor.click(card.getByRole('link'), { steps: GLIDE_STEPS });
await page.waitForURL('**/autotrim');
await page.locator('.take-strip').waitFor();
await sleep(500);
await step(
  page
    .locator('header')
    .filter({ has: page.locator('h1') })
    .first()
);
await sleep(2200);

// Down: the strip folds its hesitations away as it rises. Up: they come back.
const strip = page.locator('.take-strip');
const stripTop = await top(page, '.take-strip');
// Its hesitations have all folded out once its middle is at the viewport's.
const folded = stripTop + Math.round(((await box(strip)).h - SIZE.height) / 2) + 8;
const open = stripTop - MARGIN;
await glide(page, open, 1400);
await step(strip);
await sleep(500);
await glide(page, folded, 3000);
await sleep(700);
await step(strip);
await glide(page, open, 2400);
await sleep(700);

// Or pick a side.
await step(strip);
await cursor.click(page.getByRole('tab', { name: /^autotrimmed/i }), { steps: GLIDE_STEPS });
await sleep(1500);
await cursor.click(page.getByRole('tab', { name: /as filmed/i }), { steps: GLIDE_STEPS });
await sleep(900);

// The cuts, up close: press one and it plays as filmed, then autotrimmed, a playhead crossing each lane.
const firstCut = page.getByRole('button', { name: /^Cut 1 of/ });
const bench = page.locator('.take-strip div:has(> ul)');
await frame(bench, 1200);
await sleep(200);
await step(bench);
await cursor.click(firstCut, { steps: GLIDE_STEPS });
await sleep(6700);

for (const [sel, hold] of [
  ['#demo :is(img, video)', 2200],
  ['#how ol', 2200],
  ['#quality div:has(> table)', 2200],
  ['#use ul:has(code)', 2400],
  [NEEDS, 2400],
]) {
  const target = page.locator(sel).first();
  await frame(target, 1500);
  await sleep(200);
  await step(target);
  const b = await box(target);
  await cursor.move(b.x + b.w * 0.5, Math.min(b.y + b.h * 0.6, SIZE.height - 60), { steps: GLIDE_STEPS });
  await sleep(hold);
}

// The languages: taller than the pane, so the page goes through the list down to its note.
const languages = page.locator(LANGUAGES);
await frame(languages, 1500);
steps.push({ at: tenth(now() - start) });
await sleep(1600);
const list = await box(languages);
await glide(page, (await page.evaluate(() => scrollY)) + Math.max(0, list.y + list.h + MARGIN - SIZE.height), 3600);
await sleep(2200);

const end = now();
const video = page.video();
await ctx.close();
await browser.close();
fs.renameSync(await video.path(), path.join(OUT, 'walk.webm'));
fs.writeFileSync(path.join(OUT, 'walk.cursor.json'), JSON.stringify(cursor.track()));
fs.rmSync(dir, { recursive: true, force: true });

let content = JSON.parse(fs.readFileSync(CONTENT, 'utf8'));
const walk = content.viewports.find((v) => v.name === 'autotrim');
walk.sides[0].trim = tenth(start - 0.2);
walk.clipSeconds = Math.ceil(end - start - 0.5);
walk.steps = walk.steps.map((s, i) => ({ ...s, at: tenth(steps[i].at + 0.2), focus: steps[i].focus }));
content = withCapturedCursor(content, {
  viewport: 'autotrim',
  side: 0,
  cursor: path.relative(import.meta.dirname, path.join(OUT, 'walk.cursor.json')),
});
fs.writeFileSync(CONTENT, `${JSON.stringify(content, null, 2)}\n`);
console.log(JSON.stringify({ start, steps }, null, 2));
