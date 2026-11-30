// Phone captures (390 x 844) of the LeClap demo shop (examples/agentic-pr-video/demo-shop).
// The shop has no phone layout, so a small stylesheet is injected at record time (the shop file is untouched).
//   node .github/pr-media/evidence-enhancements/record-phone.mjs <out-dir>  → <out-dir>/phone-before.mp4, phone-after.mp4
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const shop = pathToFileURL(path.join(repo, 'examples/agentic-pr-video/demo-shop/index.html')).href;
const outDir = path.resolve(process.argv[2] ?? 'raw');
const SIZE = { width: 390, height: 844 };
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const { chromium } = createRequire(path.join(repo, 'apps/leclap-web/package.json'))('@playwright/test');

const PHONE_CSS = `
  header { padding: 0 20px; height: 60px; }
  .logo { font-size: 22px; }
  nav, .icons > span:not(.cart) { display: none; }
  .crumbs { display: none; }
  main { grid-template-columns: minmax(0, 1fr); gap: 14px; padding: 14px 20px 0; }
  .hero { height: 250px; }
  .hero svg { transform: scale(0.62); }
  .thumbs { display: none; }
  main > section { min-width: 0; }
  .desc, .ship { max-width: 100%; }
  h1 { font-size: 32px; margin: 6px 0 4px; }
  .price { font-size: 24px; margin: 10px 0 12px; }
  .desc { font-size: 14px; margin-top: 14px; line-height: 1.5; }
  .ship { font-size: 12px; margin-top: 10px; line-height: 1.5; }
  .buy { margin-top: 16px; }
  .qty, .add { height: 52px; }
  .add { font-size: 17px; }
  .perks { font-size: 12px; }
  .drawer { width: 100%; padding: 24px 22px; }
`;

let pointer = { x: 200, y: 420 };

async function glide(page, x, y, ms) {
  const from = pointer;
  const steps = Math.max(1, Math.round(ms / 16));
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    await page.mouse.move(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased);
    await page.waitForTimeout(16);
  }
  pointer = { x, y };
}

async function centerOf(page, selector) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`${selector} not on screen`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function click(page) {
  await page.mouse.down();
  await page.waitForTimeout(70);
  await page.mouse.up();
}

async function before(page) {
  const link = await centerOf(page, '#tinyAdd');
  const cart = await centerOf(page, '#countPlain');
  await glide(page, 220, 560, 450);
  await glide(page, link.x - 6, link.y + 2, 600);
  await page.waitForTimeout(150);
  await click(page);
  await page.waitForTimeout(350);
  await glide(page, cart.x, cart.y + 4, 600);
  await page.waitForTimeout(1500);
}

async function after(page) {
  const add = await centerOf(page, '#add');
  await glide(page, add.x - 20, add.y + 4, 700);
  await page.waitForTimeout(150);
  await click(page);
  await page.waitForTimeout(750);
  const checkout = await centerOf(page, '#checkout');
  await glide(page, checkout.x - 30, checkout.y + 4, 600);
  await page.waitForTimeout(1600);
}

async function record(variant, walk) {
  const dir = mkdtempSync(path.join(outDir, '.rec-'));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir, size: SIZE } });
    const started = Date.now();
    const page = await context.newPage();
    await page.goto(`${shop}?v=${variant}`);
    await page.waitForLoadState('load');
    await page.addStyleTag({ content: PHONE_CSS });
    pointer = { x: 200, y: 420 };
    await page.mouse.move(pointer.x, pointer.y);
    await page.waitForTimeout(300);
    const head = (Date.now() - started) / 1000;
    await walk(page);
    const video = page.video();
    await context.close();
    const out = path.join(outDir, `phone-${variant}.mp4`);
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-ss',
      head.toFixed(2),
      '-i',
      await video.path(),
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-crf',
      '16',
      '-pix_fmt',
      'yuv420p',
      '-an',
      out,
    ]);
    console.log(`Recorded ${out}`);
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

mkdirSync(outDir, { recursive: true });
await record('before', before);
await record('after', after);
