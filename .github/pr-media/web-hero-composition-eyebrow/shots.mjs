// Stills of the home hero, and a one-line check of the eyebrow in every locale.
// Usage: node shots.mjs <outDir> <label>   (BASE defaults to http://localhost:5733)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const { chromium } = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'))('@playwright/test');
const OUT = path.resolve(process.argv[2]);
const LABEL = process.argv[3];
const BASE = process.env.BASE ?? 'http://localhost:5733';
const LOCALES = { en: '', fr: '/fr', de: '/de', es: '/es', it: '/it', pt: '/pt' };
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const report = [];
for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
  for (const theme of ['light', 'dark']) {
    for (const [loc, prefix] of Object.entries(LOCALES)) {
      if (LABEL === 'before' && loc !== 'en') continue;
      const ctx = await browser.newContext({
        viewport,
        deviceScaleFactor: 2,
        colorScheme: theme,
        reducedMotion: 'reduce',
      });
      await ctx.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
      const page = await ctx.newPage();
      await page.goto(`${BASE}${prefix}/`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1500);
      const eb = await page.evaluate(() => {
        const e = document.querySelector('.hero-parallax p');
        const r = e.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.2;
        return { text: e.textContent.trim(), h: r.height, lh, w: r.width, sw: e.scrollWidth, vw: innerWidth };
      });
      report.push({ vp: vpName, theme, loc, ...eb, lines: Math.round(eb.h / eb.lh) });
      if (loc === 'en') await page.screenshot({ path: path.join(OUT, `${LABEL}-${vpName}-${theme}.png`) });
      await ctx.close();
    }
  }
}
await browser.close();
fs.writeFileSync(path.join(OUT, `${LABEL}-report.json`), JSON.stringify(report, null, 1));
for (const r of report)
  console.log(r.vp, r.theme, r.loc, JSON.stringify(r.text), 'lines=' + r.lines, 'w=' + Math.round(r.w), 'sw=' + r.sw);
