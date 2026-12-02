// pnpm quick start, before (main on :5199) and after (this branch on :5201): the home quick-start terminal and
// the "try" FAQ answer, as stills at 1440 and 390 px, plus a 1024×768 recording of both.
// usage: node capture.mjs <outdir>
import { chromium } from '@playwright/test';
const out = process.argv[2];
const SIDES = { before: 'http://localhost:5199/', after: 'http://localhost:5201/' };
const openTry = (p) =>
  p.evaluate(() => {
    const items = [...document.querySelectorAll('#faq details')];
    items.forEach((d) => (d.open = false));
    items.at(-1).open = true;
  });
const b = await chromium.launch();
for (const [side, url] of Object.entries(SIDES)) {
  for (const [size, viewport] of Object.entries({
    desktop: { width: 1440, height: 900 },
    phone: { width: 390, height: 844 },
  })) {
    const p = await b.newPage({ viewport, deviceScaleFactor: 2, colorScheme: 'light' });
    await p.goto(url);
    await p.evaluate(() => localStorage.setItem('theme', 'light'));
    await p.locator('#quick-start').scrollIntoViewIfNeeded();
    await p.waitForTimeout(4000);
    await p.locator('#quick-start').screenshot({ path: `${out}/quickstart-${size}-${side}.png` });
    await openTry(p);
    const item = p.locator('#faq details').last();
    await item.scrollIntoViewIfNeeded();
    await p.waitForTimeout(800);
    await item.screenshot({ path: `${out}/faq-${size}-${side}.png` });
    await p.close();
  }
  const ctx = await b.newContext({
    viewport: { width: 1024, height: 768 },
    colorScheme: 'light',
    recordVideo: { dir: out, size: { width: 1024, height: 768 } },
  });
  const p = await ctx.newPage();
  await p.goto(url);
  await p.evaluate(() => {
    const s = document.querySelector('#quick-start');
    window.scrollTo(0, s.getBoundingClientRect().top + scrollY - 40);
  });
  await p.waitForTimeout(6000);
  await openTry(p);
  await p.evaluate(() => document.querySelector('#faq details:last-of-type').scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(4000);
  const v = p.video();
  await ctx.close();
  await v.saveAs(`${out}/flow-${side}.webm`);
  await v.delete();
}
await b.close();
