// Records the LeClap demo shop (examples/agentic-pr-video/demo-shop) for the site's evidence clips: the change on a
// desktop (4:3, the shape of an evidence pane) and on a phone (390 x 844), before and after, plus one longer
// take of the after page for the walkthrough, in the shape of its wide pane. Every take gets its pointer track. The shop file is untouched: its
// layout for each size is a stylesheet injected while recording.
//
//   node .github/pr-media/site-video-polish/record.mjs <out-dir> [take...]
//   → <out-dir>/{before,after,phone-before,phone-after,walk}.mp4 and .cursor.json, marks.json (seconds of each click)
//
// Chrome's screencast delivers one pixel per CSS pixel whatever the device scale factor, so the window is twice the
// size and the page is zoomed to fill it: the captures stay sharp under the walkthrough's camera.
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

import { recordCursor } from '../../../packages/ffmpeg-video-composer/dist/index.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const { chromium } = createRequire(path.join(ROOT, 'apps/leclap-web/package.json'))('@playwright/test');
const SHOP = pathToFileURL(path.join(ROOT, 'examples/agentic-pr-video/demo-shop/index.html')).href;
const [outArg = 'raw', ...only] = process.argv.slice(2);
const OUT = path.resolve(outArg);
const FPS = 30;
const SAMPLE_MS = 25;

// The shop draws its own pointer, and its closed drawer casts a shadow on the page's right edge: neither is filmed.
const HIDE_POINTER = '#cursor, .ripple { visibility: hidden; } body:not(.open) .drawer { box-shadow: none; }';
// An 800 x 600 layout drawn at 2048 x 1536: its text still reads once the pane is small.
const DESKTOP_CSS = `
  html { zoom: 2.56; }
  header { padding: 0 28px; height: 60px; }
  nav { margin-left: 40px; gap: 24px; }
  .icons > span:not(.cart) { display: none; }
  .crumbs { padding: 14px 28px 0; }
  main { grid-template-columns: 352px minmax(0, 1fr); gap: 36px; padding: 14px 28px 0; }
  .hero { height: 400px; }
  .hero svg { width: 310px; height: 310px; }
  .thumbs div { width: 79px; height: 60px; }
  .desc { margin-top: 18px; }
  .drawer { width: 340px; padding: 24px 26px; }
`;
const PHONE_CSS = `
  html { zoom: 2; }
  header { padding: 0 20px; height: 60px; }
  .logo { font-size: 22px; }
  nav, .icons > span:not(.cart) { display: none; }
  .crumbs, .thumbs { display: none; }
  main { grid-template-columns: minmax(0, 1fr); gap: 14px; padding: 14px 20px 0; }
  .hero { height: 250px; }
  .hero svg { transform: scale(0.62); }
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
// A 1216 x 444 layout, the shape of a walkthrough's single pane, drawn at twice the size.
const WIDE_CSS = `
  html { zoom: 2; }
  header { padding: 0 48px; height: 56px; }
  .crumbs, .thumbs { display: none; }
  main { grid-template-columns: 420px minmax(0, 1fr); gap: 64px; padding: 20px 48px 0; }
  .hero { height: 348px; }
  .hero svg { width: 290px; height: 290px; }
  h1 { font-size: 40px; margin: 6px 0 4px; }
  .price { margin: 10px 0 12px; }
  .buy { margin-top: 18px; max-width: 460px; }
  .desc { display: none; }
  .drawer { width: 400px; padding: 24px 28px; }
`;
const DESKTOP = { size: { width: 2048, height: 1536 }, css: DESKTOP_CSS, start: { x: 760, y: 940 } };
const WIDE = { size: { width: 2432, height: 888 }, css: WIDE_CSS, start: { x: 900, y: 560 } };
const PHONE = { size: { width: 780, height: 1688 }, css: PHONE_CSS, start: { x: 400, y: 840 } };

const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** A hand-like glide to `to` over `ms`: a gentle arc, eased in and out, logged at every sample. */
async function glide(walk, to, ms, bow = 0.12) {
  const from = walk.at;
  const control = {
    x: from.x + (to.x - from.x) / 2 - (to.y - from.y) * bow,
    y: from.y + (to.y - from.y) / 2 + (to.x - from.x) * bow,
  };
  const started = performance.now();
  let t = 0;

  while (t < 1) {
    await walk.page.waitForTimeout(SAMPLE_MS);
    t = Math.min(1, (performance.now() - started) / ms);
    const e = easeInOut(t);
    const at = (axis) => (1 - e) ** 2 * from[axis] + 2 * (1 - e) * e * control[axis] + e ** 2 * to[axis];
    await walk.cursor.move(at('x'), at('y'), { steps: 1 });
  }

  walk.at = to;
}

async function pointOn(walk, selector, nudge = { x: 0, y: 0 }) {
  const box = await walk.page.locator(selector).boundingBox();

  if (!box) throw new Error(`${selector} not on screen`);
  walk.boxes[selector] = Object.fromEntries(
    Object.entries({ x: box.x, y: box.y, w: box.width, h: box.height }).map(([key, v]) => [key, Math.round(v)])
  );

  return { x: Math.round(box.x + box.width / 2 + nudge.x), y: Math.round(box.y + box.height / 2 + nudge.y) };
}

async function click(walk, name, point) {
  walk.marks[name] = Number(walk.now().toFixed(2));
  await walk.cursor.click(point);
}

const rest = (walk, ms) => walk.page.waitForTimeout(ms);

// Before: down to the faint link at the end of the copy, then up to the count, the only thing that moved.
async function before(walk) {
  const link = await pointOn(walk, '#tinyAdd', { x: -12, y: 2 });
  await glide(walk, link, 900);
  await rest(walk, 200);
  await click(walk, 'add', link);
  await rest(walk, 250);
  const cart = await pointOn(walk, '#countPlain', { x: -8, y: 8 });
  await glide(walk, cart, 650, -0.14);
  await rest(walk, 2600);
}

// After: the button where the eye already is; it confirms, the drawer opens, the pointer rests on its checkout.
async function after(walk) {
  const add = await pointOn(walk, '#add', { x: -60, y: 8 });
  await glide(walk, add, 900);
  await rest(walk, 200);
  await click(walk, 'add', add);
  await rest(walk, 700);
  const checkout = await pointOn(walk, '#checkout', { x: -60, y: 8 });
  await glide(walk, checkout, 600, -0.12);
  await rest(walk, 2600);
}

// The walkthrough: pick the sage glaze, add to cart, watch the drawer open, stop on checkout.
async function tour(walk) {
  await rest(walk, 900);
  const sage = await pointOn(walk, '#sage');
  await glide(walk, sage, 900);
  await rest(walk, 500);
  await click(walk, 'sage', sage);
  await rest(walk, 2300);
  const add = await pointOn(walk, '#add', { x: -60, y: 8 });
  await glide(walk, add, 700, -0.1);
  await rest(walk, 700);
  await click(walk, 'add', add);
  await rest(walk, 2600);
  await pointOn(walk, '.line');
  const checkout = await pointOn(walk, '#checkout', { x: -60, y: 8 });
  await glide(walk, checkout, 900, -0.12);
  walk.marks.checkout = Number(walk.now().toFixed(2));
  await rest(walk, 4200);
}

const TAKES = {
  before: { ...DESKTOP, variant: 'before', walk: before },
  after: { ...DESKTOP, variant: 'after', walk: after },
  'phone-before': { ...PHONE, variant: 'before', walk: before },
  'phone-after': { ...PHONE, variant: 'after', walk: after },
  walk: { ...WIDE, variant: 'after', walk: tour },
};

/** The frames held for as long as each stayed on screen, from `start`: a constant-rate H.264 at capture pixels. */
function encode(frames, start, end, dest) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'leclap-shop-'));
  const first = frames.findLastIndex(({ at }) => at <= start);
  const shown = frames.slice(Math.max(0, first)).map((frame, i) => ({ ...frame, at: i === 0 ? start : frame.at }));
  const entries = shown.map(({ data, at }, i) => {
    const file = path.join(dir, `${String(i).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(data, 'base64'));

    return `file '${file}'\nduration ${Math.max(0.001, (shown[i + 1]?.at ?? end) - at).toFixed(4)}`;
  });
  const last = path.join(dir, `${String(shown.length - 1).padStart(5, '0')}.jpg`);
  const list = path.join(dir, 'frames.ffconcat');
  writeFileSync(list, ['ffconcat version 1.0', ...entries, `file '${last}'`].join('\n'));
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-an'],
    ...['-vf', `fps=${FPS},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`],
    ...['-c:v', 'libx264', '-crf', '14', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
    ...['-t', (end - start).toFixed(3), '-threads', '4', dest],
  ]);
  rmSync(dir, { recursive: true, force: true });

  return shown.length;
}

async function record(browser, name, { size, css, start, variant, walk: run }) {
  const context = await browser.newContext({ viewport: size });
  const page = await context.newPage();
  await page.goto(`${SHOP}?v=${variant}`);
  await page.addStyleTag({ content: HIDE_POINTER + css });
  await page.waitForTimeout(300);
  const cdp = await context.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    frames.push({ data, at: metadata.timestamp });
    // The last frames can land once the context is closing.
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 95,
    maxWidth: size.width,
    maxHeight: size.height,
  });
  await page.waitForTimeout(300);
  const t0 = Date.now() / 1000;
  const now = () => Date.now() / 1000 - t0;
  const cursor = recordCursor(page, { size, now: () => Date.now() });
  const walk = { page, cursor, at: start, marks: {}, boxes: {}, now };
  await cursor.move(start.x, start.y);
  await run(walk);
  await cdp.send('Page.stopScreencast');
  const end = Date.now() / 1000;
  await context.close();
  const count = encode(frames, t0, end, path.join(OUT, `${name}.mp4`));
  writeFileSync(path.join(OUT, `${name}.cursor.json`), `${JSON.stringify(cursor.track())}\n`);
  console.log(`${name}: ${(end - t0).toFixed(1)} s, ${count} painted frames`);

  return { seconds: Number((end - t0).toFixed(2)), marks: walk.marks, boxes: walk.boxes };
}

mkdirSync(OUT, { recursive: true });
const marksFile = path.join(OUT, 'marks.json');
const marks = existsSync(marksFile) ? JSON.parse(readFileSync(marksFile, 'utf8')) : {};
const browser = await chromium.launch();

try {
  for (const name of only.length > 0 ? only : Object.keys(TAKES)) {
    marks[name] = await record(browser, name, TAKES[name]);
    writeFileSync(marksFile, `${JSON.stringify(marks, null, 2)}\n`);
  }
} finally {
  await browser.close();
}
