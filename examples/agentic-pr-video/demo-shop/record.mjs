// Record before/after walkthroughs of the demo shop, with their pointer tracks — the evidence the before/after
// template expects.
//
//   node demo-shop/record.mjs                 → ./evidence/before.mp4, after.mp4, before.cursor.json, after.cursor.json
//   node demo-shop/record.mjs --out ./clips
//   node demo-shop/record.mjs --template before-after.json
//
// Needs ffmpeg-video-composer and Playwright, both resolved from the project you run this in (`npm i -D
// ffmpeg-video-composer @playwright/test` then `npx playwright install chromium`; inside the LeClap repository the
// engine's build is used), and ffmpeg on PATH, to trim the page load and write H.264.
//
// Playwright's screencast never paints the mouse, so the pointer is driven through the evidence recorder
// (`recordCursor` from ffmpeg-video-composer): every position, press and page cursor (arrow, hand over a link, I-beam
// over text) lands in `<variant>.cursor.json`, on the clip's clock, and LeClap draws the cursor from it. `--template`
// also writes both tracks into that template's `before` and `after` sections (`layout.cursor.track`), which is how
// ../before-after.json carries them.
//
// Each walkthrough is timed to its section of ../before-after.json (BEFORE 3.8 s, AFTER 4.2 s) and recorded at
// 1280x720, the size of the template's frame. In a real change, point the same two walkthroughs at your app on the
// base branch and on your branch.
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shop = pathToFileURL(path.join(here, 'index.html')).href;
function flag(name) {
  const index = process.argv.indexOf(name);

  return index === -1 ? undefined : process.argv[index + 1];
}

const outDir = path.resolve(flag('--out') ?? 'evidence');
const templateFile = flag('--template');
const SIZE = { width: 1280, height: 720 };
const START = { x: 420, y: 400 };
// A pointer sample every 25 ms while it glides: smooth enough for the engine's spring, few enough events to inline.
const SAMPLE_MS = 25;

/** The engine's pointer recorder: from the current project, then from next to this script, then the repo build. */
function loadRecordCursor() {
  const requirers = [createRequire(path.join(process.cwd(), 'package.json')), createRequire(import.meta.url)];

  for (const requireFrom of requirers) {
    try {
      return requireFrom('ffmpeg-video-composer').recordCursor;
    } catch {
      // try the next candidate
    }
  }

  try {
    return createRequire(import.meta.url)('../../../packages/ffmpeg-video-composer/dist/index.cjs').recordCursor;
  } catch {
    throw new Error('ffmpeg-video-composer not found. In your project: npm i -D ffmpeg-video-composer');
  }
}

const recordCursor = loadRecordCursor();

/** Playwright's chromium, from the current project first, then from next to this script. */
function loadChromium() {
  const requirers = [createRequire(path.join(process.cwd(), 'package.json')), createRequire(import.meta.url)];

  for (const requireFrom of requirers) {
    for (const name of ['@playwright/test', 'playwright']) {
      try {
        return requireFrom(name).chromium;
      } catch {
        // try the next candidate
      }
    }
  }

  throw new Error(
    'Playwright not found. In your project: npm i -D @playwright/test && npx playwright install chromium'
  );
}

function easeInOut(t) {
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * A hand-like glide from the pointer's position to (x, y) over `ms`: a gentle arc (a quadratic curve bowed to one
 * side by `bow` of the distance), eased in and out, logged by the recorder at every sample.
 */
async function glide(walk, x, y, ms, bow = 0.12) {
  const from = walk.at;
  const dx = x - from.x;
  const dy = y - from.y;
  const control = { x: from.x + dx / 2 - dy * bow, y: from.y + dy / 2 + dx * bow };
  function curve(e) {
    return {
      x: (1 - e) ** 2 * from.x + 2 * (1 - e) * e * control.x + e ** 2 * x,
      y: (1 - e) ** 2 * from.y + 2 * (1 - e) * e * control.y + e ** 2 * y,
    };
  }

  await glideStep(walk, curve, performance.now(), ms);
  walk.at = { x, y };
}

/** One sample of a glide, then the next until the curve's end: each waits for the clock, so they run in turn. */
async function glideStep(walk, curve, started, ms) {
  await walk.page.waitForTimeout(SAMPLE_MS);
  const t = Math.min(1, (performance.now() - started) / ms);
  const point = curve(easeInOut(t));
  await walk.cursor.move(point.x, point.y, { steps: 1 });

  if (t < 1) await glideStep(walk, curve, started, ms);
}

async function centerOf(page, selector, nudge = { x: 0, y: 0 }) {
  const box = await page.locator(selector).boundingBox();

  if (!box) throw new Error(`${selector} not on screen`);

  return { x: Math.round(box.x + box.width / 2 + nudge.x), y: Math.round(box.y + box.height / 2 + nudge.y) };
}

// Before: past the swatches, across the product copy (the I-beam), down to the faint link at the end of it (the
// hand); clicking it changes nothing but a small grey "Cart (1)" in the header, where the pointer goes to look.
async function before(walk) {
  const { page } = walk;
  const sage = await centerOf(page, '#sage');
  const link = await centerOf(page, '#tinyAdd', { x: -6, y: 1 });
  const cart = await centerOf(page, '#countPlain', { x: -4, y: 2 });

  await glide(walk, sage.x, sage.y, 450);
  await page.waitForTimeout(150);
  await glide(walk, 905, 360, 400, -0.1);
  await page.waitForTimeout(250);
  await glide(walk, link.x, link.y, 350);
  await page.waitForTimeout(100);
  await walk.cursor.click(link);
  await page.waitForTimeout(250);
  await glide(walk, cart.x, cart.y, 550, -0.14);
  await page.waitForTimeout(1500);
}

// After: one obvious button where the eye already is (the hand); it confirms, the badge pops, the drawer opens, and
// the pointer rests on its checkout.
async function after(walk) {
  const { page } = walk;
  const add = await centerOf(page, '#add', { x: -40, y: 4 });

  await glide(walk, add.x, add.y, 600);
  await page.waitForTimeout(150);
  await walk.cursor.click(add);
  await page.waitForTimeout(350);
  // The drawer slides in under the resting pointer: a nudge reads the page cursor again (the arrow, not the hand).
  await glide(walk, add.x + 4, add.y + 2, 100, 0);
  await page.waitForTimeout(300);
  const checkout = await centerOf(page, '#checkout', { x: -30, y: 4 });
  await glide(walk, checkout.x, checkout.y, 600, -0.12);
  await page.waitForTimeout(1900);
}

/** Trim the page load off Playwright's webm and write the H.264 clip the template takes. */
function transcode(webm, head, out) {
  const args = ['-v', 'error', '-y', '-ss', head.toFixed(3), '-i', webm, '-r', '30'];
  execFileSync('ffmpeg', [...args, '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-an', out]);
  console.log(`Recorded ${path.relative(process.cwd(), out)}`);
}

/** The track on the trimmed clip's clock: every event `head` seconds earlier, none before the clip starts. */
function shifted(track, head) {
  const events = track.events.map((event) => ({
    ...event,
    t: Math.max(0, Math.round((event.t - head) * 1000) / 1000),
  }));

  return { ...track, events };
}

/** Open the shop in the given variant, without the page's own drawn pointer (LeClap draws it from the track). */
async function openShop(page, variant) {
  await page.goto(`${shop}?v=${variant}`);
  await page.waitForLoadState('load');
  await page.addStyleTag({ content: '#cursor, .ripple { display: none !important; }' });
  await page.waitForTimeout(100);
}

/** Write the trimmed clip and its pointer track on the clip's clock. */
async function saveTake(video, cursor, head, variant) {
  transcode(await video.path(), head, path.join(outDir, `${variant}.mp4`));
  const track = shifted(cursor.track(), head);
  writeFileSync(path.join(outDir, `${variant}.cursor.json`), `${JSON.stringify(track)}\n`);

  return track;
}

/** Record one walkthrough of the shop in the given variant: its clip and its pointer track. */
async function record(chromium, variant, walk) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'leclap-demo-shop-'));
  const browser = await chromium.launch();

  try {
    const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir, size: SIZE } });
    const page = await context.newPage();
    // The video starts with the page: the recorder's clock starts there too.
    const started = performance.now();
    const cursor = recordCursor(page, { size: SIZE });
    await openShop(page, variant);
    const head = (performance.now() - started) / 1000;
    await cursor.move(START.x, START.y);
    await page.waitForTimeout(250);
    await walk({ page, cursor, at: START });
    const video = page.video();
    await context.close();

    return await saveTake(video, cursor, head, variant);
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One event per line, so the inlined track stays readable and the formatter leaves it as written. */
function trackJson(track, indent) {
  const pad = ' '.repeat(indent);
  const events = track.events.map(
    (event) => `${pad}    ${JSON.stringify(event).replaceAll(',"', ', "').replaceAll('":', '": ')}`
  );

  return [
    '{',
    `${pad}  "version": ${track.version},`,
    `${pad}  "size": [${track.size.join(', ')}],`,
    `${pad}  "events": [`,
    events.join(',\n'),
    `${pad}  ]`,
    `${pad}}`,
  ].join('\n');
}

/** Write each track into the template's section of the same name, as `layout.cursor.track`. */
function inlineTracks(file, tracks) {
  const template = JSON.parse(readFileSync(file, 'utf8'));
  function marker(name) {
    return `"@@track:${name}@@"`;
  }

  for (const name of Object.keys(tracks)) {
    const section = template.sections.find((item) => item.name === name);

    if (!section?.layout?.cursor) throw new Error(`${file}: section "${name}" has no layout.cursor to write into`);

    section.layout.cursor.track = `@@track:${name}@@`;
  }

  const text = Object.keys(tracks).reduce(
    (json, name) => {
      const line = json.split('\n').find((row) => row.includes(marker(name)));
      const indent = line.length - line.trimStart().length;

      return json.replace(marker(name), trackJson(tracks[name], indent).trimStart());
    },
    JSON.stringify(template, null, 2)
  );

  writeFileSync(file, `${text}\n`);
  console.log(`Wrote the pointer tracks into ${path.relative(process.cwd(), file)}`);
}

try {
  const chromium = loadChromium();
  mkdirSync(outDir, { recursive: true });
  const tracks = {
    before: await record(chromium, 'before', before),
    after: await record(chromium, 'after', after),
  };

  if (templateFile) inlineTracks(path.resolve(templateFile), tracks);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
