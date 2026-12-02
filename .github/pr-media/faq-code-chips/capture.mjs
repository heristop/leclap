// FAQ code chips, before/after: the "before" set overrides the chip back to the bare monospace it replaced
// (faq.css), so both sets come from the same build. Stills of the open "try" answer at 1440 and 390 px in both
// themes, plus a 1024×768 recording that opens it. usage: node capture.mjs <outdir>
import { chromium } from '@playwright/test';
const out = process.argv[2];
const OLD = `.faq-code{padding:0;border-radius:0;background:none;box-shadow:none;font-size:.8125em}`;
const open = (p, t) =>
  p.evaluate((theme) => {
    localStorage.setItem('theme', theme);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const items = [...document.querySelectorAll('#faq details')];
    items.forEach((d) => (d.open = false));
    items.at(-1).open = true;
  }, t);
const b = await chromium.launch();
for (const side of ['before', 'after']) {
  for (const [size, viewport] of Object.entries({
    desktop: { width: 1440, height: 900 },
    phone: { width: 390, height: 844 },
  }))
    for (const scheme of ['light', 'dark']) {
      const p = await b.newPage({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
      await p.goto('http://localhost:5199/');
      if (side === 'before') await p.addStyleTag({ content: OLD });
      await open(p, scheme);
      const item = p.locator('#faq details').last();
      await item.scrollIntoViewIfNeeded();
      await p.waitForTimeout(900);
      await item.screenshot({ path: `${out}/faq-${size}-${scheme}-${side}.png` });
      await p.close();
    }
  const ctx = await b.newContext({
    viewport: { width: 1024, height: 768 },
    colorScheme: 'light',
    recordVideo: { dir: out, size: { width: 1024, height: 768 } },
  });
  const p = await ctx.newPage();
  await p.goto('http://localhost:5199/');
  if (side === 'before') await p.addStyleTag({ content: OLD });
  await p.evaluate(() => document.querySelector('#faq details:last-of-type').scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(2500);
  await open(p, 'light');
  await p.waitForTimeout(6000);
  const v = p.video();
  await ctx.close();
  await v.saveAs(`${out}/flow-${side}.webm`);
  await v.delete();
}
await b.close();
