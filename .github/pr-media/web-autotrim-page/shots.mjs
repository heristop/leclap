// Stills of /autotrim: before (the base, where the address is a 404) and after (the branch), at 1440x900 and
// 390x844, DPR 2, light and dark. After: the hero with the take as filmed, the take autotrimmed (scrolled until the
// fold is done), then the film, the numbers and the "one flag" sections. Writes PNGs to the output folder.
//
// Usage: node shots.mjs <outDir>   with AFTER (default http://127.0.0.1:5391), and BEFORE for the base, dev servers
// running (`vite --port <p>` in apps/leclap-web of each worktree). Without BEFORE, the before PNGs in <outDir> stay.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/autotrim-evidence/shots');
const BEFORE = process.env.BEFORE;
const AFTER = process.env.AFTER ?? 'http://127.0.0.1:5391';
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});

const open = async (base, viewport, theme) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme });
  await ctx.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
  const page = await ctx.newPage();
  await page.goto(`${base}/autotrim`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  return { ctx, page };
};

// Jump there, then let the scroll-driven settle and fold rest; twice, since the page's smooth scroll may still be
// easing toward the first target.
const scrollTo = async (page, y) => {
  for (let pass = 0; pass < 2; pass += 1) {
    await page.evaluate((to) => window.scrollTo({ top: to, behavior: 'instant' }), y);
    await page.waitForTimeout(900);
  }
};

const sectionTop = (page, sel) =>
  page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY), sel);

for (const [w, viewport] of Object.entries(SIZES)) {
  for (const theme of ['light', 'dark']) {
    if (BEFORE) {
      const before = await open(BEFORE, viewport, theme);
      await before.page.screenshot({ path: path.join(OUT, `before-${w}-${theme}.png`) });
      await before.ctx.close();
    }

    const { ctx, page } = await open(AFTER, viewport, theme);
    await page.screenshot({ path: path.join(OUT, `after-hero-${w}-${theme}.png`) });
    // The fold is done once the take is halfway through the viewport: its middle at the viewport's.
    const strip = await sectionTop(page, '.take-strip');
    const height = await page.evaluate(() => document.querySelector('.take-strip').offsetHeight);
    await scrollTo(page, Math.max(0, strip - Math.round((viewport.height - height) / 2) + 8));
    await page.screenshot({ path: path.join(OUT, `after-fold-${w}-${theme}.png`) });
    for (const id of ['demo', 'quality', 'use']) {
      await scrollTo(page, (await sectionTop(page, `#${id}`)) + (w === '390' ? 60 : 100));
      await page.screenshot({ path: path.join(OUT, `after-${id}-${w}-${theme}.png`) });
    }
    await ctx.close();
  }
}
await browser.close();
