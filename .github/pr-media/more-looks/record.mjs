// Evidence for the five new grade looks: the same template (template.json, a real clip) opened in the web
// builder on the merge base ("before") and on the branch ("after", with a new look picked), plus the Looks
// doc page. Writes the WebP stills next to this file; the WebM captures and PNG frames go to build/pr/more-looks.
//
//   BEFORE=http://localhost:5902 AFTER=http://localhost:5901 MEDIA=http://127.0.0.1:5904 \
//     node .github/pr-media/more-looks/record.mjs [stills|video]
//
// BEFORE runs a dev server on the merge-base worktree, AFTER on the branch. MEDIA serves video_2.webm (the cafe
// clip, transcoded to VP9 because Playwright's Chromium has no H.264) with Range and
// Cross-Origin-Resource-Policy: cross-origin, which the builder's cross-origin isolation requires.
// ffmpeg (libwebp) must be on PATH and the core built on the branch (`packages/ffmpeg-video-composer/dist`).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');
const { createBuilderLink } = await import(path.join(ROOT, 'packages/ffmpeg-video-composer/dist/index.js'));

const SIDES = { before: process.env.BEFORE, after: process.env.AFTER };
const MEDIA = process.env.MEDIA ?? 'http://127.0.0.1:5904';
const OUT = import.meta.dirname;
const SCRATCH = path.join(ROOT, 'build/pr/more-looks');
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
const NEW_LOOK = 'Bleach bypass';
fs.mkdirSync(SCRATCH, { recursive: true });

const template = JSON.parse(fs.readFileSync(path.join(OUT, 'template.json'), 'utf8'));
template.sections[0].options.videoUrl = `${MEDIA}/video_2.webm`;

const link = async (base) => (await createBuilderLink(template, { baseUrl: base })).url;

function toWebp(png, name) {
  const dest = path.join(OUT, `${name}.webp`);
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    png,
    '-c:v',
    'libwebp',
    '-quality',
    '82',
    dest,
  ]);
  console.log(`${name}.webp  ${(fs.statSync(dest).size / 1024).toFixed(1)} KB`);
}

// Seek the clip to the same frame and hold it, so both sides show the identical footage.
const holdFrame = (page, seconds) =>
  page.evaluate(async (t) => {
    for (const v of document.querySelectorAll('video')) {
      v.pause();
      v.currentTime = t;
      await new Promise((r) => (v.onseeked = r));
    }
  }, seconds);

async function openBuilder(browser, side, viewport, options = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: 'dark', ...options });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.warn('pageerror:', e.message));
  await page.goto(await link(SIDES[side]), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('video', { state: 'attached', timeout: 60_000 });
  await page.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => v.readyState >= 2), null, {
    timeout: 60_000,
  });
  await page.waitForTimeout(2500);
  // The whole-video look & grade sit in the Advanced panel.
  await page.getByText('Advanced', { exact: true }).first().click();
  await page.waitForTimeout(800);
  return { context, page };
}

// Bring the look strip fully into view and scroll it so the cards just before "Duotone" show: that is where the
// new looks sit on the branch, and where the merge base goes straight from "Vivid pop" to "Duotone".
async function showStrip(page) {
  const strip = page.getByRole('radiogroup', { name: 'Look preset' }).first();
  await strip.evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
    const duotone = [...el.children].find((c) => c.textContent?.trim() === 'Duotone');
    el.scrollLeft = duotone ? duotone.offsetLeft - 2 * (duotone.offsetWidth + 8) : el.scrollWidth;
  });
  await page.waitForTimeout(500);
  return strip;
}

async function stills(browser) {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    for (const side of ['before', 'after']) {
      const { context, page } = await openBuilder(browser, side, viewport);
      if (side === 'after') {
        await page.getByRole('radio', { name: NEW_LOOK }).first().click();
        await page.waitForTimeout(400);
      }
      await showStrip(page);
      await holdFrame(page, 2);
      await page.waitForTimeout(400);
      const png = path.join(SCRATCH, `builder-${side}-${name}.png`);
      await page.screenshot({ path: png });
      toWebp(png, `builder-${side}-${name}`);
      await context.close();
    }
  }
}

async function docs(browser) {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    for (const scheme of ['light', 'dark']) {
      for (const side of ['before', 'after']) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
        const page = await context.newPage();
        await page.goto(`${SIDES[side]}/doc/looks`, { waitUntil: 'domcontentloaded' });
        await page.getByText('LUT-backed').first().waitFor({ timeout: 60_000 });
        // Same scroll on both sides: the first preset chip sits a fixed distance below the header.
        const chip = page.getByText('cinematic', { exact: true }).first();
        await chip.evaluate((el) =>
          window.scrollBy(0, el.getBoundingClientRect().top - (innerWidth < 600 ? 260 : 330))
        );
        await page.waitForTimeout(1200);
        const png = path.join(SCRATCH, `doc-${side}-${scheme}-${name}.png`);
        await page.screenshot({ path: png });
        toWebp(png, `doc-${side}-${scheme}-${name}`);
        await context.close();
      }
    }
  }
}

async function videos(browser) {
  for (const side of ['before', 'after']) {
    const dir = path.join(SCRATCH, `raw-${side}`);
    fs.rmSync(dir, { recursive: true, force: true });
    const { context, page } = await openBuilder(
      browser,
      side,
      { width: 1024, height: 768 },
      { deviceScaleFactor: 1, recordVideo: { dir, size: { width: 1024, height: 768 } } }
    );
    await showStrip(page);
    await page.waitForTimeout(2000);
    if (side === 'after') {
      // Walk the new looks one by one, the canvas regrading the same clip each time.
      for (const look of ['Golden hour', 'Cyberpunk', 'Vaporwave', 'Bleach bypass', 'Classic chrome']) {
        await page.getByRole('radio', { name: look }).first().click();
        await page.waitForTimeout(1500);
      }
    } else {
      await page.waitForTimeout(7500);
    }
    await context.close();
    const webm = fs.readdirSync(dir).find((f) => f.endsWith('.webm'));
    fs.renameSync(path.join(dir, webm), path.join(SCRATCH, `${side}.webm`));
  }
}

const browser = await chromium.launch();
const mode = process.argv[2] ?? 'stills';
if (mode === 'stills') {
  await stills(browser);
  await docs(browser);
}
if (mode === 'video') await videos(browser);
await browser.close();
