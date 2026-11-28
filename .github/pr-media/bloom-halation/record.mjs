// Evidence for the bloom halation pull request: the same template (template.json) opened in the web builder
// on the merge base ("before") and on the branch ("after"), with Playwright, plus an engine-rendered
// comparison of plain bloom against halation on real footage. Writes the WebP stills next to this file;
// the raw WebM captures and PNG frames go to build/pr/bloom-halation.
//
//   BEFORE=http://127.0.0.1:6602 AFTER=http://127.0.0.1:6601 node .github/pr-media/bloom-halation/record.mjs [stills|video|compare]
//
// BEFORE runs a dev server on the merge-base worktree, AFTER on the branch. Both need the CLI built on the
// branch (`packages/leclap-cli/dist`, it makes the builder link) and ffmpeg (libwebp, drawtext) on PATH.
// `compare` reads the showcase preview (apps/leclap-web/public/videos/showcase/fx-halation.mp4).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');

const SIDES = { before: process.env.BEFORE, after: process.env.AFTER };
const OUT = import.meta.dirname;
const SCRATCH = path.join(ROOT, 'build/pr/bloom-halation');
const TEMPLATE = path.join(OUT, 'template.json');
const CLI = path.join(ROOT, 'packages/leclap-cli/dist/index.js');
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
fs.mkdirSync(SCRATCH, { recursive: true });

const link = (base) =>
  execFileSync('node', [CLI, 'studio', TEMPLATE, '--base', base], { encoding: 'utf8' })
    .split('\n')
    .find((l) => l.startsWith('http'));

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
}

function toWebp(png, name) {
  const dest = path.join(OUT, `${name}.webp`);
  ffmpeg(['-i', png, '-c:v', 'libwebp', '-quality', '82', dest]);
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
  await page.getByText('Bloom', { exact: true }).first().click();
  await page.waitForTimeout(1200);
}

async function stills(browser) {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    // before: the link is refused, the builder says why.
    {
      const { context, page } = await open(browser, 'before', viewport);
      await page.screenshot({ path: path.join(SCRATCH, `before-${name}.png`) });
      toWebp(path.join(SCRATCH, `before-${name}.png`), `before-${name}`);
      await context.close();
    }
    // after: the effect selected; the preview glows at the halation ceiling.
    {
      const { context, page } = await open(browser, 'after', viewport);
      await selectEffect(page);
      if (viewport.width < 600) await page.getByRole('tab', { name: 'Preview' }).click();
      else await page.getByText('Film halation').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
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
      { deviceScaleFactor: 1, recordVideo: { dir, size: { width: 1024, height: 768 } } }
    );
    if (side === 'after') await selectEffect(page);
    await page.waitForTimeout(9000);
    await context.close();
    const webm = fs.readdirSync(dir).find((f) => f.endsWith('.webm'));
    fs.renameSync(path.join(dir, webm), path.join(SCRATCH, `${side}.webm`));
  }
}

// Plain bloom (section 2) against halation (section 3) of the showcase sample, one second into each clip.
function compare() {
  const src = path.join(ROOT, 'apps/leclap-web/public/videos/showcase/fx-halation.mp4');
  const font = path.join(ROOT, 'packages/leclap-creative-kit/src/library/fonts/Rubik.ttf');
  const label = (text) =>
    `drawtext=fontfile=${font}:text='${text}':fontcolor=white:fontsize=34:box=1:boxcolor=black@0.7:boxborderw=12:x=24:y=h-th-24`;
  const png = path.join(SCRATCH, 'compare.png');
  ffmpeg([
    '-i',
    src,
    '-filter_complex',
    `[0:v]select='eq(n,120)',${label('bloom')}[a];[0:v]select='eq(n,225)',${label('bloom + halation\\: true')}[b];[a][b]hstack`,
    '-frames:v',
    '1',
    png,
  ]);
  toWebp(png, 'bloom-vs-halation');
}

const mode = process.argv[2] ?? 'stills';
if (mode === 'compare') compare();
else {
  const browser = await chromium.launch();
  if (mode === 'stills') await stills(browser);
  if (mode === 'video') await videos(browser);
  await browser.close();
}
