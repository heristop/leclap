// Records the docs sidebar for the PR evidence, one side per run (the same flow on the merge base and on the branch):
// a 1024x768 capture with its pointer track, where the pointer clicks two pages down the sidebar and then scrolls it,
// plus the stills (1440x900 and the 390x844 menu, light and dark, at scale 2).
//
// Usage: SIDE=before|after BASE=http://localhost:5288 [STILLS_ONLY=1] node record.mjs <outDir>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { recordCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/docs-left-nav');
const SIDE = process.env.SIDE ?? 'after';
const BASE = process.env.BASE ?? 'http://localhost:5288';
const SIZE = { width: 1024, height: 768 };
const GLIDE_STEPS = 10;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tenth = (s) => Math.round(s * 10) / 10;
const box = async (locator) => {
  const b = await locator.boundingBox();
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};
const center = async (locator) => {
  const b = await box(locator);
  return [b.x + Math.min(b.w * 0.35, 90), b.y + b.h / 2];
};

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const sidebar = (page) => page.locator('#main-content nav[aria-label="Documentation"]');
const link = (page, name) => sidebar(page).getByRole('link', { name, exact: true });

// 1. The capture: rest over the sidebar, click Transitions, then Captions further down, then scroll the sidebar.
// STILLS_ONLY=1 skips it.
if (!process.env.STILLS_ONLY) {
  const dir = path.join(OUT, `raw-${SIDE}`);
  fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await browser.newContext({ viewport: SIZE, colorScheme: 'light', recordVideo: { dir, size: SIZE } });
  await ctx.addInitScript(() => localStorage.setItem('leclap-theme', 'light'));
  const page = await ctx.newPage();
  const cursor = recordCursor(page, { size: SIZE });
  const t0 = Date.now();
  const now = () => (Date.now() - t0) / 1000;
  await page.goto(`${BASE}/doc/sections`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(600);
  const [sx, sy] = await center(link(page, 'Sections & types'));
  await cursor.move(sx + 40, sy);
  const start = now();
  await sleep(900);
  await cursor.click(link(page, 'Transitions'), { steps: GLIDE_STEPS });
  await sleep(1300);
  await cursor.click(link(page, 'Captions'), { steps: GLIDE_STEPS });
  const clicked = now() - start;
  await sleep(1500);
  const rail = await box(sidebar(page));
  await page.mouse.wheel(0, 260);
  await sleep(1400);
  await page.mouse.wheel(0, 400);
  await sleep(1600);
  const video = page.video();
  await ctx.close();
  fs.renameSync(await video.path(), path.join(OUT, `${SIDE}.webm`));
  fs.writeFileSync(path.join(OUT, `${SIDE}.cursor.json`), JSON.stringify(cursor.track()));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.writeFileSync(
    path.join(OUT, `${SIDE}.timing.json`),
    JSON.stringify({ trim: tenth(start - 0.2), clicked: tenth(clicked + 0.2), rail }, null, 2)
  );
}

// 2. The stills, on the Captions page.
for (const theme of ['light', 'dark']) {
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
  await desk.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
  const page = await desk.newPage();
  await page.goto(`${BASE}/doc/captions`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await link(page, 'Transitions').hover();
  await sleep(700);
  await page.screenshot({ path: path.join(OUT, `${SIDE}-1440-${theme}.png`) });
  await desk.close();

  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: theme,
    isMobile: true,
    hasTouch: true,
  });
  await phone.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
  const mobile = await phone.newPage();
  await mobile.goto(`${BASE}/doc/captions`, { waitUntil: 'networkidle' });
  await mobile.evaluate(() => document.fonts.ready);
  await mobile.getByRole('button', { name: /documentation menu/i }).click();
  await sleep(600);
  // The current page sits below the fold of the open menu: bring it up so the indicator is in the shot.
  await mobile.locator('a[aria-current="page"]:visible').last().evaluate((a) => a.scrollIntoView({ block: 'center' }));
  await sleep(700);
  await mobile.screenshot({ path: path.join(OUT, `${SIDE}-390-${theme}.png`) });
  await phone.close();
}
await browser.close();
