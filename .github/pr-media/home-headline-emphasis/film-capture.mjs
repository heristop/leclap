// Film-section halo, before/after: the "before" set re-injects the rule the fix removed (film.css), so both
// sets come from the same build. usage: node film-capture.mjs <outdir>
import { chromium } from '@playwright/test';
const out = process.argv[2];
const OLD = `.film-lights{--film-dim:.4;display:block;position:absolute;inset-block:0 -10rem;left:50%;width:100vw;translate:-50% 0;background:var(--color-player-ink);opacity:0;pointer-events:none;mask-image:radial-gradient(ellipse 62% 52% at 50% 42%,black 30%,transparent 78%)}
.dark .film-lights{--film-dim:.75;background:color-mix(in oklch,var(--color-player-ink),black 70%);mask-image:linear-gradient(to bottom,transparent,black 9rem)}`;
const b = await chromium.launch();
const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
for (const [size, viewport] of Object.entries(sizes))
  for (const scheme of ['light', 'dark'])
    for (const side of ['before', 'after']) {
      const p = await b.newPage({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
      await p.goto('http://localhost:5199/');
      if (side === 'before') await p.addStyleTag({ content: OLD });
      await p.evaluate((t) => {
        localStorage.setItem('theme', t);
        document.documentElement.classList.toggle('dark', t === 'dark');
      }, scheme);
      await p.evaluate(() => {
        const f = document.querySelector('#film .film-house').getBoundingClientRect();
        window.scrollTo(0, f.top + scrollY + f.height / 2 - innerHeight / 2);
      });
      await p.waitForTimeout(2500);
      await p.screenshot({ path: `${out}/film-${size}-${scheme}-${side}.png` });
      await p.close();
    }
await b.close();
