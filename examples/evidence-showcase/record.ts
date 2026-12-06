// Records the evidence showcase's captures from the Kiln & Co. shop (./shop), the pointer tracks they are drawn
// with, and the brand assets the house style names. Before and after are the shop's two variants (?v=before|after),
// driven by the same flow, so both sides run real pages with real copy.
//
//   node examples/evidence-showcase/record.ts [--only <viewport>]     (from the repository root)
//
// --only desktop|phone|checkout|tour re-shoots one viewport's takes and leaves the other captures, their content
// and media/ as they are.
//
// Overwrites the committed inputs rig.ts renders from: raw/*.webm, the captures; raw/*.cursor.json, their pointer
// tracks; media/, the logo beat, its jingle, the mark and the cursor (brand-assets.ts); and the trims and rects of
// content.json (each side's trim, highlights and redactions, the phone spotlight, the tour's step focus). Run it
// only to re-shoot: a new take moves every frame of the baseline, so re-run rig.ts and commit both.
// Needs Playwright's Chromium (resolved from apps/leclap-web) and an FFmpeg with libvpx-vp9 and aac on PATH.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { recordCursor } from '../evidence-ci/capture-cursor.mjs';
import { brandAssets } from './brand-assets.ts';
import { chromium, inSequence, type Page } from './browser.ts';
import {
  applyRecording,
  tourStepsProblem,
  captureRect,
  focusAround,
  type Box,
  type Rect,
  type Recording,
  type SideRecording,
  type Size,
} from './rig-helpers.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(here, 'raw');
// Playwright writes each take under a random name here; record() renames it into raw/ once the take is whole.
const TAKES = path.join(here, 'build/takes');
const SHOP = pathToFileURL(path.join(here, 'shop')).href;
const FPS = 30;
// A made-up customer: the checkout capture types these, and the video pixelates both fields.
const EMAIL = 'camille.durand@example.com';
const CARD_WITH_TYPO = '4242424242424241';

const DESKTOP: Size = { width: 1024, height: 768 };
const PHONE: Size = { width: 390, height: 844 };
const STAGE: Size = { width: 1280, height: 720 };

// The tour's steps (content.json) and when the synthesized cursor clicks in each: it lands 0.15 s after the step's
// `at` and releases 0.12 s later, so the page is clicked then.
const STEPS = [0.6, 1.6, 6, 10];
const SYNTH_CLICK = 0.27;

function ease(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
}

function centre(box: Box) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);

  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** One recording in progress: the page, its pointer track, and the clock of the clip (0 when the page was ready). */
class Take {
  readonly name: string;
  readonly page: Page;
  private readonly cursor: ReturnType<typeof recordCursor>;
  private readonly started: number;
  private readonly ready: number;
  private last: { x: number; y: number } | null = null;

  constructor(
    name: string,
    page: Page,
    cursor: ReturnType<typeof recordCursor>,
    clock: { started: number; ready: number }
  ) {
    this.name = name;
    this.page = page;
    this.cursor = cursor;
    this.started = clock.started;
    this.ready = clock.ready;
  }

  /** Waits until `t` seconds of the clip. */
  async at(t: number) {
    const wait = (this.ready + t) * 1000 - (performance.now() - this.started);

    if (wait > 0) await this.page.waitForTimeout(wait);
  }

  /** Glides the pointer to (x, y) from clip time `from` to `to`, one logged move a frame; the first call places it. */
  async glide(x: number, y: number, from: number, to: number) {
    await this.at(from);

    const start = this.last;

    this.last = { x, y };

    if (!start) {
      await this.cursor.move(x, y);

      return;
    }

    const count = Math.max(1, Math.round((to - from) * FPS));
    const frames = Array.from({ length: count }, (_, index) => (index + 1) / count);

    await inSequence(frames, async (p) => {
      await this.at(from + p * (to - from));
      await this.cursor.move(start.x + (x - start.x) * ease(p), start.y + (y - start.y) * ease(p), { steps: 1 });
    });
  }

  /** Presses and releases where the last glide left the pointer, at clip time `t`, logged in the track. */
  async click(t: number) {
    await this.at(t);

    if (!this.last) throw new Error(`${this.name}: a click before the pointer has a position`);

    await this.cursor.click(this.last);
  }

  async box(selector: string): Promise<Box> {
    const found = await this.page.locator(selector).first().boundingBox();

    if (!found) throw new Error(`${this.name}: ${selector} is not on screen`);

    return found;
  }

  track() {
    return this.cursor.track();
  }
}

interface Shot {
  name: string;
  url: string;
  size: Size;
  clipSeconds: number;
  /** Write the pointer track (raw/<name>.cursor.json); the tour's cursor is synthesized instead. */
  track?: boolean;
}

type Extra = Omit<SideRecording, 'trim'> & { spotlight?: Rect; focus?: (Rect | null)[] };

/** Records `shot` while `flow` drives it; resolves with the side's trim and what the flow measured. */
async function record(shot: Shot, flow: (take: Take) => Promise<Extra>): Promise<SideRecording & Extra> {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: shot.size, recordVideo: { dir: TAKES, size: shot.size } });
  const page = await context.newPage();
  const started = performance.now();
  const cursor = recordCursor(page, { size: shot.size });

  await page.goto(shot.url);
  await page.waitForTimeout(400);

  const ready = (performance.now() - started) / 1000;
  const take = new Take(shot.name, page, cursor, { started, ready });
  const extra = await flow(take);

  await take.at(shot.clipSeconds + 0.6);

  const video = page.video();

  await context.close();
  await browser.close();

  if (!video) throw new Error(`${shot.name}: no video was recorded`);

  renameSync(await video.path(), path.join(RAW, `${shot.name}.webm`));

  if (shot.track !== false) {
    writeFileSync(path.join(RAW, `${shot.name}.cursor.json`), `${JSON.stringify(take.track(), null, 2)}\n`);
  }

  console.log(`${shot.name}.webm  trim ${ready.toFixed(2)} s`);

  return { trim: Math.round(ready * 100) / 100, ...extra };
}

/** Desktop: the cursor heads for the add to cart, clicks it, and the page answers (or barely does). */
function desktop(variant: 'before' | 'after') {
  const shot = { name: `desktop-${variant}`, url: `${SHOP}/index.html?v=${variant}`, size: DESKTOP, clipSeconds: 6 };

  return record(shot, async (take) => {
    const target = centre(await take.box(variant === 'before' ? '#tinyAdd' : '#add'));

    await take.glide(560, 300, 0.2, 0.2);
    await take.glide(target.x, target.y, 0.9, 2.1);
    await take.click(variant === 'before' ? 2.35 : 2.55);
    await take.at(3.3);

    if (variant === 'before') return { highlight: captureRect(await take.box('#countPlain'), DESKTOP, 8) };

    return { highlight: captureRect(await take.box('.drawer'), DESKTOP) };
  });
}

/** Phone: a touch heads for the action and rests on it through the hold, then taps. */
function phone(variant: 'before' | 'after') {
  const shot = { name: `phone-${variant}`, url: `${SHOP}/index.html?v=${variant}`, size: PHONE, clipSeconds: 5 };

  return record(shot, async (take) => {
    const button = await take.box(variant === 'before' ? '#tinyAdd' : '#add');
    const target = centre(button);

    await take.glide(200, 420, 0.3, 0.3);
    await take.glide(target.x, target.y, 0.6, 1.6);
    await take.click(2.4);

    const highlight = captureRect(button, PHONE, 8);

    return variant === 'after' ? { highlight, spotlight: captureRect(button, PHONE, 10) } : { highlight };
  });
}

// The fields the video pixelates: the email and the whole card (number, expiry, CVC).
const PRIVATE_FIELDS = ['#email', '#card', '#exp', '#cvc'];

async function fieldRects(take: Take): Promise<Rect[]> {
  const rects: Rect[] = [];

  await inSequence(PRIVATE_FIELDS, async (selector) => {
    rects.push(captureRect(await take.box(selector), DESKTOP, 2));
  });

  return rects;
}

/** Checkout: the email and a card number with one wrong digit are typed, then Pay is pressed. Every payment
 * field is pixelated, so no part of the card shows. */
function checkout(variant: 'before' | 'after') {
  const shot = {
    name: `checkout-${variant}`,
    url: `${SHOP}/checkout.html?v=${variant}`,
    size: DESKTOP,
    clipSeconds: 6,
  };

  return record(shot, async (take) => {
    const atStart = await fieldRects(take);
    const email = await take.box('#email');
    const card = await take.box('#card');
    const pay = centre(await take.box('#pay'));

    // Over the label (page text, the I-beam), into the field, typed; then the card number; then Pay.
    await take.glide(email.x + 40, email.y - 20, 0.2, 0.2);
    await take.glide(email.x + 120, email.y + email.height / 2, 0.3, 0.7);
    await take.click(0.75);
    await take.page.keyboard.type(EMAIL, { delay: 32 });
    await take.glide(card.x + 150, card.y + card.height / 2, 1.95, 2.3);
    await take.click(2.35);
    await take.page.keyboard.type(CARD_WITH_TYPO, { delay: 34 });
    await take.glide(pay.x, pay.y, 3.45, 3.85);
    await take.click(3.95);
    await take.at(4.6);

    // Every field at its widest over the clip: the redaction never lets a pixel of them through.
    const redact = (await fieldRects(take)).map((rect, index) => union(atStart[index], rect));

    // Before: the field the error will be about, unmarked at the freeze. After: the field and its error.
    if (variant === 'before') return { redact, highlight: captureRect(card, DESKTOP, 8) };

    const error = await take.box('#cardError');
    const field = { x: card.x, y: card.y, width: card.width, height: error.y + error.height - card.y };

    return { redact, highlight: captureRect(field, DESKTOP, 8) };
  });
}

/**
 * The tour: add to cart, the drawer, one more mug, then checkout, clicked where and when the synthesized cursor
 * clicks. No track: the showcase draws this cursor from the steps (cursor.synthesize).
 */
function tour() {
  const shot = { name: 'tour', url: `${SHOP}/index.html?v=after`, size: STAGE, clipSeconds: 14, track: false };

  return record(shot, async (take) => {
    const add = centre(await take.box('#add'));
    const focusAdd = focusAround(add, { w: 420, h: 200 }, STAGE);

    await take.at(STEPS[0] + SYNTH_CLICK);
    await take.page.mouse.click(add.x, add.y, { delay: 90 });
    await take.at(1.4);

    const plus = centre(await take.box('#plus'));
    const pay = centre(await take.box('#checkout'));

    await take.at(STEPS[2] + SYNTH_CLICK);
    await take.page.mouse.click(plus.x, plus.y, { delay: 90 });
    await take.at(STEPS[3] + SYNTH_CLICK);
    await take.page.mouse.click(pay.x, pay.y, { delay: 90 });

    const focus = [
      focusAdd,
      null,
      focusAround(plus, { w: 360, h: 200 }, STAGE),
      focusAround(pay, { w: 420, h: 200 }, STAGE),
    ];

    return { focus };
  });
}

function side(recorded: SideRecording): SideRecording {
  return {
    trim: recorded.trim,
    ...(recorded.highlight && { highlight: recorded.highlight }),
    ...(recorded.redact && { redact: recorded.redact }),
  };
}

const VIEWPORTS = ['desktop', 'phone', 'checkout', 'tour'] as const;

type Viewport = (typeof VIEWPORTS)[number];

async function shoot(viewport: Viewport): Promise<Recording> {
  if (viewport === 'desktop') {
    return { desktop: { sides: [await desktop('before'), await desktop('after')].map(side) } };
  }

  if (viewport === 'phone') {
    const sides = [await phone('before'), await phone('after')];

    return { phone: { sides: sides.map(side), ...(sides[1].spotlight && { spotlight: sides[1].spotlight }) } };
  }

  if (viewport === 'checkout') {
    return { checkout: { sides: [await checkout('before'), await checkout('after')].map(side) } };
  }

  const walk = await tour();

  return { tour: { sides: [side(walk)], ...(walk.focus && { focus: walk.focus }) } };
}

async function main() {
  const { values } = parseArgs({ options: { only: { type: 'string' } } });
  const only = values.only;

  if (only !== undefined && !VIEWPORTS.includes(only as Viewport)) {
    throw new Error(`--only takes one of ${VIEWPORTS.join(', ')}, not "${only}"`);
  }

  const file = path.join(here, 'content.json');
  const content = JSON.parse(readFileSync(file, 'utf8'));
  const problem = tourStepsProblem(
    content.viewports.find((viewport: { name: string }) => viewport.name === 'tour').steps,
    STEPS
  );

  if (problem) throw new Error(problem);

  mkdirSync(RAW, { recursive: true });
  mkdirSync(TAKES, { recursive: true });

  if (only === undefined) await brandAssets(here);

  const recording: Recording = {};

  await inSequence(only === undefined ? VIEWPORTS : [only as Viewport], async (viewport) => {
    Object.assign(recording, await shoot(viewport));
  });

  writeFileSync(file, `${JSON.stringify(applyRecording(content, recording), null, 2)}\n`);
  console.log(`content.json: trims and rects updated (${Object.keys(recording).join(', ')})`);
}

await main();
