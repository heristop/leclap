// Records one side of the builder motion comparison at 1024x768 (what the evidence template fills a pane with):
// the pointer picks the Basics tool in the dock, adds a Color background scene, then goes back to scene 1, so the
// tool pill, the scene cells and the press all change state on camera. The mouse is driven through the engine's
// pointer recorder, so the capture gets its track: <out>/<side>.webm, <side>.cursor.json and <side>.timing.json.
//
// Usage: node record.mjs <outDir> <before|after>   with BASE (default http://localhost:5391)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { recordCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/builder-motion');
const SIDE = process.argv[3] ?? 'after';
const BASE = process.env.BASE ?? 'http://localhost:5391';
const SIZE = { width: 1024, height: 768 };
const GLIDE_STEPS = 10;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tenth = (s) => Math.round(s * 10) / 10;

const browser = await chromium.launch();
const dir = path.join(OUT, `raw-${SIDE}`);
fs.rmSync(dir, { recursive: true, force: true });
const ctx = await browser.newContext({ viewport: SIZE, colorScheme: 'dark', recordVideo: { dir, size: SIZE } });
await ctx.addInitScript(() => localStorage.setItem('leclap-theme', 'dark'));
const page = await ctx.newPage();
const cursor = recordCursor(
  {
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    waitForTimeout: (ms) => page.waitForTimeout(ms),
    mouse: { move: (x, y) => page.mouse.move(x, y), down: () => page.mouse.down(), up: () => page.mouse.up() },
  },
  { size: SIZE }
);
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
await page.goto(`${BASE}/templates/new`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await sleep(1200);
// Cold start opens the starter presets: close them to reach the builder itself.
await page.keyboard.press('Escape');
await sleep(800);

const marks = {};
await cursor.click(page.getByRole('button', { name: /^basics$/i }).first(), { steps: GLIDE_STEPS });
marks.tool = now();
await sleep(900);
await cursor.click(page.getByRole('button', { name: /add scene/i }).first(), { steps: GLIDE_STEPS });
await sleep(600);
await cursor.click(page.getByRole('menuitem', { name: /color background/i }).first(), { steps: GLIDE_STEPS });
marks.add = now();
await sleep(1100);
await cursor.click(page.locator('[data-reorder-index="0"] button, [data-reorder-index="0"] [role="button"]').first(), {
  steps: GLIDE_STEPS,
});
marks.select = now();
await sleep(1800);
const strip = await page.locator('[data-scene-strip]').boundingBox();
const dock = await page.getByRole('button', { name: /^basics$/i }).first().boundingBox();

const video = page.video();
await ctx.close();
await browser.close();
fs.renameSync(await video.path(), path.join(OUT, `${SIDE}.webm`));
fs.writeFileSync(path.join(OUT, `${SIDE}.cursor.json`), JSON.stringify(cursor.track()));
fs.rmSync(dir, { recursive: true, force: true });
const rect = (b) => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) });
fs.writeFileSync(
  path.join(OUT, `${SIDE}.timing.json`),
  JSON.stringify({ tool: tenth(marks.tool), add: tenth(marks.add), select: tenth(marks.select), strip: rect(strip), dock: rect(dock) }, null, 2)
);
console.log(SIDE, 'recorded');
