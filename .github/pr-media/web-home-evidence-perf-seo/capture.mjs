import { chromium } from '@playwright/test';
const [base, label, out] = process.argv.slice(2);
const browser = await chromium.launch();
const shots = [['/', 'home'], ['/evidence', 'evidence'], ['/evidence#start', 'evidence-start']];
for (const [path, name] of shots) for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: scheme, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(base + path, { waitUntil: 'load', timeout: 120000 });
  await page.waitForTimeout(3500);
  if (path.includes('#')) { await page.evaluate(() => document.getElementById('start')?.scrollIntoView()); await page.waitForTimeout(1500); }
  await page.screenshot({ path: `${out}/${name}-${vp.width}-${scheme}-${label}.png` });
  await ctx.close();
}
await browser.close();
