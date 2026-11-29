// Evidence for the four retro looks: the same template (template.json, a real clip) opened in the web
// builder on the merge base ("before") and on the branch ("after", with a new look picked and tuned through its
// options panel), plus the Looks
// doc page. Writes the WebP stills next to this file; the WebM captures and PNG frames go to build/pr/retro-looks.
//
//   BEFORE=http://localhost:6201 AFTER=http://localhost:6202 MEDIA=http://127.0.0.1:6203 \
//     node .github/pr-media/retro-looks/record.mjs [stills|builder|video]
//
// `builder` records only the builder stills (not the doc pages); ONLY=after (or before) limits every mode to one
// side, so a refresh of the AFTER side needs no server on the merge base.
//
// BEFORE runs a dev server on the merge-base worktree, AFTER on the branch. MEDIA serves video_2.webm (serve-media.mjs) (the cafe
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
const MEDIA = process.env.MEDIA ?? 'http://127.0.0.1:6203';
const OUT = import.meta.dirname;
const SCRATCH = process.env.SCRATCH ?? path.join(ROOT, 'build/pr/retro-looks');
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
const NEW_LOOK = 'Old film';
const SIDE_LIST = process.env.ONLY ? [process.env.ONLY] : ['before', 'after'];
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

// Bring the look strip fully into view and scroll it to its end: the retro looks sit last on the branch, and
// the merge base ends at "Soft vignette".
async function showStrip(page) {
  const strip = page.getByRole('radiogroup', { name: 'Look preset' }).first();
  await strip.evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
    el.scrollLeft = el.scrollWidth;
  });
  await page.waitForTimeout(500);
  return strip;
}

async function stills(browser) {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    for (const side of SIDE_LIST) {
      const { context, page } = await openBuilder(browser, side, viewport);
      if (side === 'after') {
        await page.getByRole('radio', { name: NEW_LOOK, exact: true }).first().click();
        await page.waitForTimeout(400);
        // Tune it: the options panel under the strip, generated from the engine schema.
        await page.getByRole('radio', { name: 'Cyan', exact: true }).first().click();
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
      for (const side of SIDE_LIST) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
        const page = await context.newPage();
        await page.goto(`${SIDES[side]}/doc/looks`, { waitUntil: 'domcontentloaded' });
        await page.getByText('LUT-backed').first().waitFor({ timeout: 60_000 });
        // Same scroll on both sides: the paragraph that lists the looks sits a fixed distance below the header.
        const chip = page.getByText('LUT-backed').first();
        await chip.evaluate((el) =>
          window.scrollBy(0, el.getBoundingClientRect().top - (innerWidth < 600 ? 200 : 240))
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
  for (const side of SIDE_LIST) {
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
      for (const look of ['VHS', 'VHS tracking', 'Super 8', 'Old film']) {
        await page.getByRole('radio', { name: look, exact: true }).first().click();
        await page.waitForTimeout(1500);
      }
      // Then tune the old film through its options panel: a cyanotype, then a silver print.
      for (const tone of ['Cyan', 'Mono']) {
        await page.getByRole('radio', { name: tone, exact: true }).first().click();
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
if (mode === 'stills' || mode === 'builder') await stills(browser);
if (mode === 'stills') await docs(browser);
if (mode === 'video') await videos(browser);
await browser.close();
