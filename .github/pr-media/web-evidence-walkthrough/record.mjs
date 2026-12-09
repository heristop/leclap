// Records the /evidence page for the PR video, three captures at 1024x768 (what the evidence template fills a
// pane with): the walkthrough of the new "Beyond the capture" section (after), and the "Rendered from configuration"
// section before and after, scrolled to the same place. The mouse is driven through the engine's pointer recorder
// (recordCursor), so each capture gets its track: <out>/{walk,before,after}.webm and .cursor.json, plus
// <out>/timing.json. The trims, step times, focus regions, highlight and track paths are then written into
// content.json beside this script.
//
// Usage: node record.mjs <outDir>   with BEFORE (default http://localhost:5612) and AFTER (http://localhost:5611)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { recordCursor, withCapturedCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const OUT = path.resolve(process.argv[2] ?? 'build/web-evidence');
const BEFORE = process.env.BEFORE ?? 'http://localhost:5612';
const AFTER = process.env.AFTER ?? 'http://localhost:5611';
const SIZE = { width: 1024, height: 768 };
const CONTENT = path.join(import.meta.dirname, 'content.json');
// In the compare clip, both panes press play at this second, and the freeze lands once the clip has started.
const CLICK_AT = 1.4;
const FREEZE_AT = 2.2;
// Few, long moves: the render smooths the path, and each logged move samples the page cursor, so many short ones over
// lines of text would flicker between the I-beam and the arrow.
const GLIDE_STEPS = 10;
fs.mkdirSync(OUT, { recursive: true });
const timing = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tenth = (s) => Math.round(s * 10) / 10;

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
const top = (page, sel) =>
  page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY), sel);
const box = async (locator) => {
  const b = await locator.boundingBox();
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};
// A rect clamped to the capture, so a focus or highlight never reaches past it.
const inside = ({ x, y, w, h }) => {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  return {
    x: x0,
    y: y0,
    w: Math.min(SIZE.width, x + w) - x0,
    h: Math.min(SIZE.height, y + h) - y0,
  };
};

// The recorder presses with Playwright's mouse; a double click needs the second press to carry clickCount 2, so the
// page it drives forwards the mouse with the current count.
function drivenPage(page) {
  const state = { clicks: 1 };
  const driven = {
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    waitForTimeout: (ms) => page.waitForTimeout(ms),
    mouse: {
      move: (x, y) => page.mouse.move(x, y),
      down: () => page.mouse.down({ clickCount: state.clicks }),
      up: () => page.mouse.up({ clickCount: state.clicks }),
    },
  };
  return { driven, state };
}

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
  // The video starts with the page: the track's clock starts with it, in capture pixels (scale 1 at this size).
  const { driven, state } = drivenPage(page);
  const cursor = recordCursor(driven, { size: SIZE });
  const doubleClick = async (target) => {
    await cursor.click(target, { hold: 60, steps: GLIDE_STEPS });
    state.clicks = 2;
    await cursor.click(target, { hold: 60, steps: GLIDE_STEPS });
    state.clicks = 1;
  };
  const t0 = Date.now();
  await page.goto(`${base}/evidence`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  // The fixed site header would sit across the section: leave it out of the capture (only it: the group tiles have
  // a <header> of their own, with their heading).
  await page.addStyleTag({ content: 'body header.fixed { display: none !important; }' });
  await sleep(800);
  const info = await run(page, { cursor, doubleClick, now: () => (Date.now() - t0) / 1000 });
  const video = page.video();
  await ctx.close();
  fs.renameSync(await video.path(), path.join(OUT, `${name}.webm`));
  fs.writeFileSync(path.join(OUT, `${name}.cursor.json`), JSON.stringify(cursor.track()));
  fs.rmSync(dir, { recursive: true, force: true });
  timing[name] = info;
}

// 1. Walkthrough of the new section: each group glides up, the pointer reads its heading (the I-beam over the text),
// then double-clicks a word of its code chip, which the page selects.
await record('walk', AFTER, async (page, { cursor, doubleClick, now }) => {
  const group = (id) => page.locator(`section[aria-labelledby="evidence-capabilities-${id}"]`);
  const groupTop = async (id) =>
    Math.round(
      await group(id)
        .locator('h3')
        .evaluate((h) => h.getBoundingClientRect().top + scrollY)
    );
  const y0 = (await top(page, '#capabilities')) + 90;
  await page.evaluate((y) => window.scrollTo(0, y), y0);
  await sleep(600);
  // The pointer rests over the section heading before the walk starts.
  const heading = await box(page.locator('#capabilities h2').first());
  await cursor.move(heading.x + heading.w * 0.5, heading.y + heading.h * 0.5);
  const start = now();
  await sleep(1500);
  const stops = [
    ['cursor', 1800, 3600],
    ['sound', 1800, 2400],
    ['privacy', 1800, 2800],
    ['brand', 1800, 4200],
  ];
  const steps = [];
  for (const [id, ms, hold] of stops) {
    await glide(page, (await groupTop(id)) - 70, ms);
    const at = now() - start;
    const held = Date.now();
    const tile = group(id);
    steps.push({ at: tenth(at), focus: inside(await box(tile)) });
    const title = await box(tile.locator('h3'));
    await cursor.move(title.x + Math.min(title.w * 0.6, 140), title.y + title.h * 0.5, { steps: GLIDE_STEPS });
    await sleep(500);
    const chip = tile.locator('code').first();
    if (await chip.isVisible()) await doubleClick(chip);
    await sleep(Math.max(0, hold - (Date.now() - held)));
  }
  return { trim: tenth(start - 0.2), steps };
});

// 2. The reference section, before and after: scroll to the clips, then the pointer glides to the clip this change is
// about (the only one before, the new Walkthrough clip after) and presses play on it.
for (const [name, base] of [
  ['before', BEFORE],
  ['after', AFTER],
]) {
  await record(name, base, async (page, { cursor, now }) => {
    const y = (await top(page, '#clips')) + 40;
    await glide(page, y, 1600);
    await sleep(400);
    await glide(page, y + 170, 1400);
    const clip = page.locator('#clips li').last();
    const words = await box(clip.locator('h3'));
    // The clip's title, or the bottom of the capture when the title sits below it (the one large clip before).
    await cursor.move(words.x + words.w * 0.3, Math.min(words.y + words.h * 0.5, SIZE.height - 48));
    await sleep(500);
    const play = clip.getByRole('button', { name: /^play/i }).first();
    const target = (await play.isVisible()) ? play : clip.locator('video');
    await cursor.click(target, { steps: 30 });
    const clicked = now();
    await sleep(3800);
    const rects = await page.evaluate(() =>
      [...document.querySelectorAll('#clips li')].map((li) => {
        const r = li.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      })
    );
    return { trim: tenth(clicked - CLICK_AT), rects };
  });
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'timing.json'), JSON.stringify(timing, null, 2));

// Write what was measured into content.json: trims, the walkthrough's step times and focus, the highlight, the tracks.
const track = (name) => path.relative(import.meta.dirname, path.join(OUT, `${name}.cursor.json`));
let content = JSON.parse(fs.readFileSync(CONTENT, 'utf8'));
const compare = content.viewports.find((v) => v.name === 'desktop');
compare.freeze = { at: FREEZE_AT };
compare.sides[0].trim = timing.before.trim;
compare.sides[1].trim = timing.after.trim;
compare.sides[1].highlight = inside(timing.after.rects.at(-1));
const walk = content.viewports.find((v) => v.name === 'beyond-capture');
walk.sides[0].trim = timing.walk.trim;
walk.steps = walk.steps.map((step, i) => ({
  ...step,
  at: tenth(timing.walk.steps[i].at + 0.2),
  focus: timing.walk.steps[i].focus,
}));
content = withCapturedCursor(content, { viewport: 'desktop', side: 0, cursor: track('before') });
content = withCapturedCursor(content, { viewport: 'desktop', side: 1, cursor: track('after') });
content = withCapturedCursor(content, { viewport: 'beyond-capture', side: 0, cursor: track('walk') });
fs.writeFileSync(CONTENT, `${JSON.stringify(content, null, 2)}\n`);
console.log(JSON.stringify(timing, null, 2));
