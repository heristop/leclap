// Evidence for the room / hall / cathedral / stadium / vinyl / bass-boost / treble-boost audio effects: the section
// "Audio" disclosure of the web builder, with its "Voice effect" picker, on the parent branch's tip ("before",
// a radio group of seven) and on this branch ("after", a Select of fourteen).
// Writes the WebP stills next to this file; WebM captures and PNGs go to $SCRATCH.
//
//   BEFORE=http://127.0.0.1:6521 AFTER=http://127.0.0.1:6522 MEDIA=http://127.0.0.1:6523 \
//     SCRATCH=/some/dir node .github/pr-media/audio-spaces/record.mjs [stills|video]
//
// BEFORE runs a dev server on the merge-base worktree, AFTER on the branch. MEDIA serves video_2.webm (made by
// make-audio-demo.sh, the cafe clip with a spoken greeting) through serve-media.mjs, with Range and
// Cross-Origin-Resource-Policy: cross-origin, which the builder's cross-origin isolation requires.
// ffmpeg (libwebp) must be on PATH.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = { before: process.env.BEFORE, after: process.env.AFTER };
const MEDIA = process.env.MEDIA ?? 'http://127.0.0.1:6523';
const OUT = import.meta.dirname;
const SCRATCH = process.env.SCRATCH ?? path.join(ROOT, 'build/pr/audio-spaces');
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
const NEW_EFFECTS = ['Room', 'Hall', 'Cathedral', 'Stadium', 'Vinyl', 'Bass boost', 'Treble boost'];
fs.mkdirSync(SCRATCH, { recursive: true });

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

const holdFrame = (page, seconds) =>
  page.evaluate(async (t) => {
    for (const v of document.querySelectorAll('video')) {
      v.pause();
      v.currentTime = t;
      await new Promise((r) => (v.onseeked = r));
    }
  }, seconds);

// The section's "Audio" disclosure lives in the authoring editor (/templates/new), which always runs in Advanced
// mode. Start blank, point the scene at the clip by URL, then open its Audio group.
async function openPicker(browser, side, viewport, options = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: 'dark', ...options });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.warn('pageerror:', e.message));
  await page.goto(`${SIDES[side]}/templates/new`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Start blank' }).click();
  await page.waitForTimeout(1200);
  await page.getByText('Video clip', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  await page.locator('[aria-label="Media source"]:visible').getByText(/^url$/i).click();
  await page
    .getByPlaceholder(/https?:\/\//)
    .first()
    .fill(`${MEDIA}/video_2.webm`);
  await page.waitForSelector('video', { state: 'attached', timeout: 90_000 });
  await page.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => v.readyState >= 2), null, {
    timeout: 90_000,
  });
  await page.waitForTimeout(2000);
  const group = page.getByRole('button', { name: /^Audio/ }).last();
  await group.scrollIntoViewIfNeeded();
  await group.click();
  await page.waitForTimeout(900);
  const picker =
    side === 'before' ? page.getByRole('radiogroup', { name: 'Voice effect' }) : page.getByLabel('Voice effect');
  await picker.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  return { context, page, picker };
}

async function stills(browser) {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    for (const side of ['before', 'after']) {
      const { context, page } = await openPicker(browser, side, viewport);
      if (side === 'after') {
        await page.getByLabel('Voice effect').click();
        await page.waitForTimeout(500);
        const last = page.getByRole('option', { name: 'Treble boost', exact: true });
        await last.evaluate((el) => el.scrollIntoView({ block: 'end' }));
        await last.hover();
        await page.waitForTimeout(400);
      }
      await holdFrame(page, 1);
      await page.waitForTimeout(400);
      const png = path.join(SCRATCH, `picker-${side}-${name}.png`);
      await page.screenshot({ path: png });
      toWebp(png, `picker-${side}-${name}`);
      await context.close();
    }
  }
}

async function videos(browser) {
  for (const side of ['before', 'after']) {
    const dir = path.join(SCRATCH, `raw-${side}`);
    fs.rmSync(dir, { recursive: true, force: true });
    const { context, page, picker } = await openPicker(
      browser,
      side,
      { width: 1024, height: 768 },
      { deviceScaleFactor: 1, recordVideo: { dir, size: { width: 1024, height: 768 } } }
    );
    console.log(side, 'picker box', JSON.stringify(await picker.boundingBox()));
    await page.waitForTimeout(2000);
    if (side === 'after') {
      for (const effect of NEW_EFFECTS) {
        await page.getByLabel('Voice effect').click();
        await page.waitForTimeout(500);
        await page.getByRole('option', { name: effect, exact: true }).click();
        await page.waitForTimeout(1100);
      }
    } else {
      await page.waitForTimeout(6000);
    }
    await context.close();
    const webm = fs.readdirSync(dir).find((f) => f.endsWith('.webm'));
    fs.renameSync(path.join(dir, webm), path.join(SCRATCH, `${side}.webm`));
  }
}

const browser = await chromium.launch();
const mode = process.argv[2] ?? 'stills';
if (mode === 'stills') await stills(browser);
if (mode === 'video') await videos(browser);
await browser.close();
