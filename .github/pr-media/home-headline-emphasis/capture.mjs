// Captures the home headline (hero and closing band) for the PR evidence: stills per viewport and theme, and one
// 1024×768 recording of the hero holding, then the band, for the LeClap evidence video.
import { chromium } from '@playwright/test';
import { mkdirSync, renameSync } from 'node:fs';

const [side, out] = process.argv.slice(2);
const BASE = process.env.BASE ?? 'http://localhost:5199';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();

const settle = (page) => page.waitForTimeout(2600);
const band = async (page) => {
  const rule = page.locator('.closing-rule').first();
  await rule.scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, 120));
  await page.waitForTimeout(1500);
};

for (const [w, h, name] of [
  [1440, 900, 'desktop'],
  [390, 844, 'phone'],
]) {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: 2,
      colorScheme: theme,
    });
    const page = await context.newPage();
    await page.addInitScript((t) => localStorage.setItem('leclap-theme', t), theme);
    await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 90000 });
    await page.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme);
    await settle(page);
    if (theme === 'dark') await page.screenshot({ path: `${out}/hero-${name}-${side}.png` });
    await band(page);
    await page.screenshot({ path: `${out}/band-${name}-${theme}-${side}.png` });
    await context.close();
  }
}

const context = await browser.newContext({
  viewport: { width: 1024, height: 768 },
  recordVideo: { dir: out, size: { width: 1024, height: 768 } },
});
const page = await context.newPage();
await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForTimeout(4000);
await band(page);
await page.waitForTimeout(3500);
const video = page.video();
await context.close();
renameSync(await video.path(), `${out}/flow-${side}.webm`);
await browser.close();
