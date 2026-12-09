// Records the home hero at 1024x768 with the engine's pointer recorder (recordCursor): the pointer glides over the
// eyebrow, then the headline. Usage: node record.mjs <outDir> <name>   (BASE defaults to http://localhost:5733)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { recordCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const { chromium } = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'))('@playwright/test');
const OUT = path.resolve(process.argv[2]);
const NAME = process.argv[3];
const BASE = process.env.BASE ?? 'http://localhost:5733';
const SIZE = { width: 1024, height: 768 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const dir = path.join(OUT, `raw-${NAME}`);
fs.rmSync(dir, { recursive: true, force: true });
const ctx = await browser.newContext({
  viewport: SIZE,
  colorScheme: 'dark',
  reducedMotion: 'reduce',
  recordVideo: { dir, size: SIZE },
});
await ctx.addInitScript(() => localStorage.setItem('leclap-theme', 'dark'));
const page = await ctx.newPage();
const cursor = recordCursor(page, { size: SIZE });
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await sleep(1500);
const center = async (sel) => {
  const b = await page.locator(sel).first().boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
};
await cursor.move(...(await center('h1')), { steps: 10 });
await sleep(600);
const [ex, ey] = await center('.hero-parallax p');
await cursor.move(ex - 60, ey, { steps: 10 });
await sleep(1200);
await cursor.move(ex + 60, ey, { steps: 10 });
await sleep(2200);
const video = page.video();
await ctx.close();
fs.renameSync(await video.path(), path.join(OUT, `${NAME}.webm`));
fs.writeFileSync(path.join(OUT, `${NAME}.cursor.json`), JSON.stringify(cursor.track()));
fs.rmSync(dir, { recursive: true, force: true });
await browser.close();
