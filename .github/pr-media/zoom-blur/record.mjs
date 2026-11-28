// Evidence for the zoom-blur fx pull request: the same template (template.json) opened in the web builder
// on the merge base ("before") and on the branch ("after"), with Playwright. Writes the WebP stills next to
// this file; the raw WebM captures and PNG frames go to build/pr/zoom-blur.
//
//   BEFORE=http://127.0.0.1:6312 AFTER=http://127.0.0.1:6311 node .github/pr-media/zoom-blur/record.mjs [stills|video]
//
// BEFORE runs a dev server on the merge-base worktree, AFTER on the branch. Both need the CLI built on the
// branch (`packages/leclap-cli/dist`, it makes the builder link) and ffmpeg (libwebp) on PATH.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = { before: process.env.BEFORE, after: process.env.AFTER };
const OUT = import.meta.dirname;
const SCRATCH = path.join(ROOT, 'build/pr/zoom-blur');
const TEMPLATE = path.join(OUT, 'template.json');
const CLI = path.join(ROOT, 'packages/leclap-cli/dist/index.js');
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
fs.mkdirSync(SCRATCH, { recursive: true });

const link = (base) =>
  execFileSync('node', [CLI, 'studio', TEMPLATE, '--base', base], { encoding: 'utf8' })
    .split('\n')
    .find((l) => l.startsWith('http'));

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

async function open(browser, side, viewport, options = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: 'dark', ...options });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.warn('pageerror:', e.message));
  await page.goto(link(SIDES[side]));
  await page.waitForTimeout(5000);
  return { context, page };
}

async function selectEffect(page) {
  await page.getByText('Effect', { exact: true }).first().click();
  await page.waitForTimeout(600);
}

async function stills(browser) {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    // before: zoom-blur is not a known effect, show what the builder really does with the link.
    {
      const { context, page } = await open(browser, 'before', viewport);
      await page.screenshot({ path: path.join(SCRATCH, `before-${name}.png`) });
      toWebp(path.join(SCRATCH, `before-${name}.png`), `before-${name}`);
      await context.close();
    }
    // after: the effect selected, the zoom-blur streaks on the canvas.
    {
      const { context, page } = await open(browser, 'after', viewport);
      await selectEffect(page);
      // On a phone the canvas sits behind the Preview tab.
      if (viewport.width < 600) await page.getByRole('tab', { name: 'Preview' }).click();
      // The cue (white rays) only paints while the effect window is active: hold the first second of
      // the loop, then screenshot.
      await page.waitForTimeout(Number(process.env.CUE_WAIT ?? 800));
      await page.screenshot({ path: path.join(SCRATCH, `after-${name}.png`) });
      toWebp(path.join(SCRATCH, `after-${name}.png`), `after-${name}`);
      await context.close();
    }
  }
}

async function videos(browser) {
  for (const side of ['before', 'after']) {
    const dir = path.join(SCRATCH, `raw-${side}`);
    fs.rmSync(dir, { recursive: true, force: true });
    const { context, page } = await open(
      browser,
      side,
      { width: 1024, height: 768 },
      {
        deviceScaleFactor: 1,
        recordVideo: { dir, size: { width: 1024, height: 768 } },
      }
    );
    if (side === 'after') await selectEffect(page);
    await page.waitForTimeout(9000);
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
