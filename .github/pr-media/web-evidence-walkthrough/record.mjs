// Records the /evidence page for the PR video, three captures at 1024x768 (what the evidence template fills a
// pane with): the walkthrough of the new "Cursor and sound" section (after), and the "Rendered from
// configuration" section before and after, scrolled to the same place. Writes <out>/{walk,before,after}.webm
// and <out>/timing.json (trim and rects, for content.json).
//
// Usage: node record.mjs <outDir>   with BEFORE (default http://localhost:5612) and AFTER (http://localhost:5611)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/web-evidence');
const BEFORE = process.env.BEFORE ?? 'http://localhost:5612';
const AFTER = process.env.AFTER ?? 'http://localhost:5611';
const SIZE = { width: 1024, height: 768 };
fs.mkdirSync(OUT, { recursive: true });
const timing = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});

// Eased scroll to an absolute y, over ms, in the page's own frame loop (smooth at the recording's frame rate).
const glide = (page, y, ms) =>
  page.evaluate(
    ([to, dur]) =>
      new Promise((resolve) => {
        const from = window.scrollY;
        const t0 = performance.now();
        const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
        const tick = (now) => {
          const t = Math.min(1, (now - t0) / dur);
          window.scrollTo(0, from + (to - from) * ease(t));
          if (t < 1) return requestAnimationFrame(tick);
          resolve();
        };
        requestAnimationFrame(tick);
      }),
    [y, ms]
  );
const top = (page, sel) => page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY), sel);

async function record(name, base, run) {
  const dir = path.join(OUT, `raw-${name}`);
  fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await browser.newContext({
    viewport: SIZE,
    colorScheme: 'light',
    // The sections fade in on scroll; reduced motion keeps every frame fully visible.
    reducedMotion: 'reduce',
    recordVideo: { dir, size: SIZE },
  });
  await ctx.addInitScript(() => localStorage.setItem('leclap-theme', 'light'));
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(`${base}/evidence`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  // The sticky page header would sit across the section: leave it out of the capture.
  await page.addStyleTag({ content: 'header { display: none !important; }' });
  await sleep(800);
  const info = await run(page, () => (Date.now() - t0) / 1000);
  const video = page.video();
  await ctx.close();
  fs.renameSync(await video.path(), path.join(OUT, `${name}.webm`));
  fs.rmSync(dir, { recursive: true, force: true });
  timing[name] = info;
}

// 1. Walkthrough of the new section: heading, then the Cursor, Sound, Privacy and Your brand groups.
await record('walk', AFTER, async (page, now) => {
  const groupTop = (name) =>
    page.evaluate(
      (n) =>
        Math.round(
          [...document.querySelectorAll('#capabilities h3')]
            .find((h) => h.textContent.trim().toLowerCase() === n)
            .getBoundingClientRect().top + scrollY
        ),
      name
    );
  const y0 = (await top(page, '#capabilities')) + 90;
  await page.evaluate((y) => window.scrollTo(0, y), y0);
  await sleep(600);
  const start = now();
  await sleep(1500);
  // Each group in turn: glide so its heading sits near the top, then hold for its step.
  const stops = [
    ['cursor', 1800, 3600],
    ['sound', 1800, 2400],
    ['privacy', 1800, 2800],
    ['your brand', 1800, 4200],
  ];
  for (const [name, ms, hold] of stops) {
    await glide(page, (await groupTop(name)) - 70, ms);
    await sleep(hold);
  }
  return { trim: Math.round((start - 0.2) * 10) / 10 };
});

// 2. The reference section, before and after: scroll to the clips and hold on them.
for (const [name, base] of [
  ['before', BEFORE],
  ['after', AFTER],
]) {
  await record(name, base, async (page, now) => {
    const y = (await top(page, '#clips')) + 40;
    await glide(page, y, 1600);
    await sleep(600);
    const start = now();
    await glide(page, y + 170, 1800);
    await sleep(3200);
    const rects = await page.evaluate(() =>
      [...document.querySelectorAll('#clips li')].map((li) => {
        const r = li.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      })
    );
    return { trim: Math.round((start - 0.2) * 10) / 10, rects };
  });
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'timing.json'), JSON.stringify(timing, null, 2));
console.log(JSON.stringify(timing, null, 2));
