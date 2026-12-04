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
// Edit `walkThrough` to drive your own change. `leclap.config.json` lists the viewports: { name, width, height }.
import { test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { captureRect, redactRects, withCapturedRect, withCapturedRedact } from './capture-rects.mjs';

const SIDES = ['before', 'after'] as const;
const side = process.env.EVIDENCE_SIDE as (typeof SIDES)[number];
const highlight = process.env.EVIDENCE_HIGHLIGHT;
const redact =
  process.env.EVIDENCE_REDACT?.split(',')
    .map((selector) => selector.trim())
    .filter(Boolean) ?? [];
const focus = process.env.EVIDENCE_FOCUS as 'zoom' | 'spotlight' | undefined;
const baseUrl = process.env.BASE_URL ?? 'http://localhost:4173';
const rawDir = path.resolve('pr/raw');
const contentFile = path.resolve('pr/content.json');
const viewports: { name: string; width: number; height: number }[] = JSON.parse(
  readFileSync(path.resolve('leclap.config.json'), 'utf8')
).viewports;

if (!SIDES.includes(side)) throw new Error('EVIDENCE_SIDE must be before or after');

/** The flow, identical on both sides. Reach the change, then return the page for the highlight. */
async function walkThrough(page: Page) {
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

    await walkThrough(page);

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
    const boxes = (
      await Promise.all(
        redact.map(async (selector) =>
          Promise.all((await page.locator(selector).all()).map((node) => node.boundingBox()))
        )
      )
    )
      .flat()
      .filter((found) => found !== null);
    const { rects, warnings } = redactRects(boxes, size.width / viewport.width, size, redact);
    const redacted = withCapturedRedact(withRect, { viewport: viewport.name, side: SIDES.indexOf(side), rects });

    for (const warning of warnings) console.warn(`${viewport.name} ${side}: ${warning}`);

    if (redact.length > 0 && rects.length === 0)
      throw new Error(`EVIDENCE_REDACT matched nothing on screen at ${viewport.name}`);

    writeFileSync(contentFile, `${JSON.stringify(redacted, null, 2)}\n`);

    await page.waitForTimeout(1500);
    await context.close();
    mkdirSync(rawDir, { recursive: true });
    renameSync((await video?.path()) as string, path.join(rawDir, `${viewport.name}-${side}.webm`));
  });
}
