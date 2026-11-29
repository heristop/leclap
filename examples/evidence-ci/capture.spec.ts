// Record one flow at the size of each viewport of leclap.config.json, for one side of the comparison.
//
//   EVIDENCE_SIDE=before BASE_URL=http://localhost:4173 npx playwright test capture.spec.ts
//   EVIDENCE_SIDE=after  BASE_URL=http://localhost:4173 EVIDENCE_HIGHLIGHT='#add' npx playwright test capture.spec.ts
//
// Writes pr/raw/<viewport>-<side>.webm. With EVIDENCE_HIGHLIGHT=<css selector> it also writes that element's rect
// into pr/content.json (the copy of the comparison, committed beside it) as the highlight of the side being recorded;
// EVIDENCE_FOCUS=zoom|spotlight writes it as the viewport's zoom or spotlight too (from the after side).
// Edit `walkThrough` to drive your own change. `leclap.config.json` lists the viewports: { name, width, height }.
// @ts-expect-error resolved in the adopting repository, which installs Playwright
import { test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain ES module without declarations
import { captureRect, withCapturedRect } from './capture-rects.mjs';

const SIDES = ['before', 'after'] as const;
const side = process.env.EVIDENCE_SIDE as (typeof SIDES)[number];
const highlight = process.env.EVIDENCE_HIGHLIGHT;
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

    if (highlight) {
      const box = await page.locator(highlight).first().boundingBox();

      if (!box) throw new Error(`${highlight} is not on screen at ${viewport.name}`);

      // Playwright records at recordVideo.size, not at the device pixel ratio: the scale is 1 here.
      const rect = captureRect(box, size.width / viewport.width);
      const content = JSON.parse(readFileSync(contentFile, 'utf8'));
      const index = SIDES.indexOf(side);
      const withRect = withCapturedRect(content, {
        viewport: viewport.name,
        side: index,
        rect,
        focus: side === 'after' ? focus : undefined,
      });

      writeFileSync(contentFile, `${JSON.stringify(withRect, null, 2)}\n`);
    }

    await page.waitForTimeout(1500);
    await context.close();
    mkdirSync(rawDir, { recursive: true });
    renameSync((await video?.path()) as string, path.join(rawDir, `${viewport.name}-${side}.webm`));
  });
}
