// Deprecated since @leclap/cli 0.9.0: use `leclap capture` / `leclap attach`; this file is removed in the next minor.
// Record one flow at the size of each viewport of leclap.config.json, for one side of the comparison.
//
//   bash capture.sh before ../base     builds and serves the merge base, then runs this spec against it
//   EVIDENCE_HIGHLIGHT='#add' bash capture.sh after .
//
// Writes pr/raw/<viewport>-<side>.webm. With EVIDENCE_HIGHLIGHT=<css selector> it also writes that element's rect
// into pr/content.json (the copy of the comparison, committed beside it) as the highlight of the side being recorded;
// EVIDENCE_FOCUS=zoom|spotlight writes it as the viewport's zoom or spotlight too (from the after side).
// EVIDENCE_REDACT='#email,.card-number' writes every matching node's rect as the side's `redact` list (up to 8):
// the video shows those areas pixelated. Unset, the side's list is cleared. Redact anything private in a capture.
// EVIDENCE_CURSOR=1 records the pointer: drive the mouse through `cursor` in `walkThrough` (cursor.move, cursor.click)
// and the spec writes pr/raw/<viewport>-<side>.cursor.json and names it as the side's `cursor`, which a walkthrough
// or that side's compare pane draws as a styled cursor with click ripples. Unset, the side's cursor is cleared.
// Edit `walkThrough` to drive your own change. `leclap.config.json` lists the viewports: { name, width, height }.
import { test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { captureRect, redactMatches, withCapturedRect, withCapturedRedact } from './capture-rects.mjs';
import { recordCursor, withCapturedCursor, type CursorRecorder } from './capture-cursor.mjs';

const SIDES = ['before', 'after'] as const;
const side = process.env.EVIDENCE_SIDE as (typeof SIDES)[number];
const highlight = process.env.EVIDENCE_HIGHLIGHT;
const redact =
  process.env.EVIDENCE_REDACT?.split(',')
    .map((selector) => selector.trim())
    .filter(Boolean) ?? [];
const focus = process.env.EVIDENCE_FOCUS as 'zoom' | 'spotlight' | undefined;
const withCursor = process.env.EVIDENCE_CURSOR === '1';
const baseUrl = process.env.BASE_URL ?? 'http://localhost:4173';
const rawDir = path.resolve('pr/raw');
const contentFile = path.resolve('pr/content.json');
const viewports: { name: string; width: number; height: number }[] = JSON.parse(
  readFileSync(path.resolve('leclap.config.json'), 'utf8')
).viewports;

if (!SIDES.includes(side)) throw new Error('EVIDENCE_SIDE must be before or after');

/**
 * The flow, identical on both sides. Reach the change, then return the page for the highlight. Move the mouse
 * through `cursor` (it drives the page's mouse and logs the track), e.g. `await cursor.click(page.locator('#add'))`.
 */
async function walkThrough(page: Page, _cursor: CursorRecorder) {
  await page.goto(baseUrl);
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500);
}

for (const viewport of viewports) {
  test(`${viewport.name} ${side}`, async ({ browser }: { browser: Browser }) => {
    const size = { width: viewport.width, height: viewport.height };
    const context = await browser.newContext({ viewport: size, recordVideo: { dir: rawDir, size } });
    const page = await context.newPage();
    const video = page.video();
    // Created with the page, when the screencast starts: the track's clock is the capture's.
    const cursor = recordCursor(page, { size });

    await walkThrough(page, cursor);

    // Playwright records at recordVideo.size, not at the device pixel ratio: the scale is 1 here.
    const box = highlight ? await page.locator(highlight).first().boundingBox() : null;

    if (highlight && !box) throw new Error(`${highlight} is not on screen at ${viewport.name}`);

    // Without EVIDENCE_HIGHLIGHT the side's rect is cleared, so an earlier run leaves no frame behind.
    const content = JSON.parse(readFileSync(contentFile, 'utf8'));
    const withRect = withCapturedRect(content, {
      viewport: viewport.name,
      side: SIDES.indexOf(side),
      rect: box ? captureRect(box, size.width / viewport.width) : null,
      focus: side === 'after' ? focus : undefined,
    });

    // Every node a selector matches, not only the first: a repeated card number is as private as the first one.
    const matches = await Promise.all(
      redact.map(async (selector) => ({
        selector,
        boxes: (await Promise.all((await page.locator(selector).all()).map((node) => node.boundingBox()))).filter(
          (found) => found !== null
        ),
      }))
    );
    // Every selector must match something visible: one that matches nothing throws, naming it.
    const { rects, warnings } = redactMatches(matches, size.width / viewport.width, size);
    const redacted = withCapturedRedact(withRect, { viewport: viewport.name, side: SIDES.indexOf(side), rects });
    const trackName = `${viewport.name}-${side}.cursor.json`;
    // Relative to pr/content.json, which the CLI reads it against.
    const tracked = withCapturedCursor(redacted, {
      viewport: viewport.name,
      side: SIDES.indexOf(side),
      cursor: withCursor ? `raw/${trackName}` : null,
    });

    for (const warning of warnings) console.warn(`${viewport.name} ${side}: ${warning}`);

    writeFileSync(contentFile, `${JSON.stringify(tracked, null, 2)}\n`);

    await page.waitForTimeout(1500);
    await context.close();
    mkdirSync(rawDir, { recursive: true });
    renameSync((await video?.path()) as string, path.join(rawDir, `${viewport.name}-${side}.webm`));

    if (withCursor) writeFileSync(path.join(rawDir, trackName), `${JSON.stringify(cursor.track())}\n`);
  });
}
