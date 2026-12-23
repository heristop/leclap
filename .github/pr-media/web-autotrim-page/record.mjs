// Records the new /autotrim page for the PR video: one walkthrough capture at 1280x600 (the evidence
// pane is wide: a 4:3 capture would sit small between two bars), motion on, so the scroll-driven fold and settle play. The take folds its hesitations away as
// the page scrolls down and unfolds them as it scrolls back up, a side is picked and a cut is pressed, then the film, the passes, the numbers,
// the command and the languages. The mouse goes through the engine's pointer recorder (recordCursor), so the capture
// gets its track: <out>/walk.webm and walk.cursor.json. Step times and focus regions are written into content.json.
//
// Usage: node record.mjs <outDir>   with AFTER (default http://127.0.0.1:5391) a dev server of the branch.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { recordCursor, withCapturedCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/autotrim-evidence');
const AFTER = process.env.AFTER ?? 'http://127.0.0.1:5391';
const SIZE = { width: 1280, height: 600 };
const CONTENT = path.join(import.meta.dirname, 'content.json');
const GLIDE_STEPS = 10;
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
const inside = ({ x, y, w, h }) => {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  return { x: x0, y: y0, w: Math.min(SIZE.width, x + w) - x0, h: Math.min(SIZE.height, y + h) - y0 };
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
await page.goto(`${AFTER}/autotrim`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
// The fixed site header would sit across the page: leave it out of the capture.
await page.addStyleTag({ content: 'body header.fixed { display: none !important; }' });
await sleep(800);

const steps = [];
const step = async (locator) => steps.push({ at: tenth(now() - start), focus: inside(await box(locator)) });

const h1 = await box(page.locator('h1'));
await cursor.move(h1.x + h1.w * 0.5, h1.y + h1.h * 0.5);
const start = now();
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
await step(strip);
await glide(page, folded, 2600);
await sleep(1000);
await step(strip);
await glide(page, Math.max(0, stripTop - 330), 2000);
await sleep(700);
await glide(page, folded, 1400);
await sleep(400);

// Or pick a side.
await step(strip);
await cursor.click(page.getByRole('tab', { name: /as filmed/i }), { steps: GLIDE_STEPS });
await sleep(1300);

// The cuts, up close: press one and it plays as filmed, then autotrimmed, a playhead crossing each lane.
const firstCut = page.getByRole('button', { name: /^Cut 1 of/ });
await glide(page, (await top(page, '.take-strip ul')) - 90, 1200);
await sleep(200);
await step(page.locator('.take-strip div:has(> ul)'));
await cursor.click(firstCut, { steps: GLIDE_STEPS });
await sleep(6700);

for (const [sel, offset, hold] of [
  ['#demo', 120, 3000],
  ['#how', 120, 2800],
  ['#quality', 120, 3000],
  ['#use', 120, 3400],
  [NEEDS, -60, 3200],
  [LANGUAGES, -40, 3200],
]) {
  await glide(page, (await top(page, sel)) + offset, 1800);
  await sleep(300);
  const target = [NEEDS, LANGUAGES].includes(sel) ? page.locator(sel) : page.locator(sel).locator('> div').first();
  await step(target);
  const b = await box(target);
  await cursor.move(b.x + Math.min(b.w * 0.5, 600), Math.min(b.y + 60, SIZE.height - 60), { steps: GLIDE_STEPS });
  await sleep(hold);
}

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
