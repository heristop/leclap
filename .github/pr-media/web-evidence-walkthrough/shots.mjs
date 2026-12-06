// Stills of the /evidence page: the "clips" section before (merge base) and after (branch), and the new
// "capabilities" section, at 1440x900 and 390x844, DPR 2, light and dark. Writes PNGs to the output folder.
//
// Usage: node shots.mjs <outDir>   with BEFORE (default http://localhost:5612) and AFTER (http://localhost:5611)
// dev servers running (`vite --port <p>` in apps/leclap-web of each worktree).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/web-evidence/shots');
const SIDES = {
  before: process.env.BEFORE ?? 'http://localhost:5612',
  after: process.env.AFTER ?? 'http://localhost:5611',
};
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
for (const [side, base] of Object.entries(SIDES)) {
  for (const [w, viewport] of Object.entries(SIZES)) {
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: 'reduce' });
      await ctx.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
      const page = await ctx.newPage();
      await page.goto(`${base}/evidence`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      for (const id of side === 'before' ? ['clips'] : ['clips', 'capabilities']) {
        const el = page.locator(`#${id}`);
        await el.scrollIntoViewIfNeeded();
        // Walk the section so its scroll-in animations have settled.
        const box = await el.boundingBox();
        for (let y = 0; y < box.height; y += 300) {
          await page.mouse.wheel(0, 300);
          await page.waitForTimeout(150);
        }
        await page.waitForTimeout(1200);
        // The sticky header would sit across the section: hide anything fixed or sticky for the still.
        await page.evaluate(() => {
          for (const n of document.querySelectorAll('body *')) {
            const pos = getComputedStyle(n).position;
            if ((pos === 'fixed' || pos === 'sticky') && !n.closest('#clips, #capabilities')) n.style.display = 'none';
          }
        });
        if (id === 'capabilities') {
          // Where the second still starts: just above the Sound group, so no item is cut in two.
          const split = await page.evaluate(() => {
            const h = [...document.querySelectorAll('#capabilities h3')].find((n) => n.textContent.trim().toLowerCase() === 'sound');
            return Math.round(h.getBoundingClientRect().top - document.querySelector('#capabilities').getBoundingClientRect().top - 32);
          });
          fs.writeFileSync(path.join(OUT, `after-capabilities-${w}-${theme}.split`), String(split));
        }
        await el.screenshot({ path: path.join(OUT, `${side}-${id}-${w}-${theme}.png`), animations: 'disabled' });
      }
      await ctx.close();
    }
  }
}
await browser.close();
