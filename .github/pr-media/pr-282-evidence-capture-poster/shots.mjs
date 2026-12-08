// Stills of the export result, before and after, at 1440 and 390 (the studio is dark-only, so one theme).
// Usage: node shots.mjs <outDir>   with BEFORE (default http://localhost:5792) and AFTER (http://localhost:5791)
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');
const OUT = path.resolve(process.argv[2] ?? 'build/pr-282/shots');
const CLIP = path.join(ROOT, 'packages/leclap-creative-kit/src/library/videos/video_1.mp4');
const SIDES = { before: process.env.BEFORE ?? 'http://localhost:5792', after: process.env.AFTER ?? 'http://localhost:5791' };
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
for (const [side, base] of Object.entries(SIDES)) {
  const ctx = await browser.newContext({ viewport: SIZES[1440], deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('leclap-lang', 'en'));
  await page.goto(`${base}/studio/new`, { waitUntil: 'networkidle' });
  await page.locator('article, div').filter({ hasText: /^Present Yourself/ }).getByRole('button', { name: 'Use template' }).first().click();
  await page.getByPlaceholder('Enter your first name').fill('Alex');
  await page.getByText('Record your clip').first().click();
  await page.locator('input[type=file]').first().setInputFiles(CLIP);
  await sleep(3500);
  await page.getByText('Draft', { exact: true }).click();
  await page.getByText('Create my video', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Download video' }).waitFor({ timeout: 480_000 });
  await sleep(2500);
  for (const [name, size] of Object.entries(SIZES)) {
    await page.setViewportSize(size);
    await sleep(1200);
    await page.screenshot({ path: path.join(OUT, `${side}-${name}.png`) });
  }
  if (side === 'after') {
    for (const [name, size] of Object.entries(SIZES)) {
      await page.setViewportSize(size);
      await sleep(800);
      const poster = page.getByRole('button', { name: /Save poster|Poster saved/ });
      await poster.scrollIntoViewIfNeeded();
      await poster.click();
      await page.getByRole('button', { name: 'Poster saved' }).waitFor();
      await sleep(300);
      await page.screenshot({ path: path.join(OUT, `after-saved-${name}.png`) });
      await sleep(2800);
    }
  }
  await ctx.close();
}
await browser.close();
