// The flow `leclap capture` runs on both sides: a real bundled template ("Present Yourself") rendered in the browser
// (WASM) with a bundled clip, then the export result. The same script runs on the merge base and on the branch: when
// the export has a "Save poster (WebP)" button (the branch) it glides to it and clicks, else the result simply rests.
// Each run writes timing-<side>.json beside the raw captures (seconds from the start of the video) to set the trims.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const CLIP = path.join(ROOT, 'packages/leclap-creative-kit/src/library/videos/video_1.mp4');
const RAW = path.join(ROOT, 'build/pr-282/raw');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async function flow({ page, cursor, baseUrl }) {
  const t0 = Date.now();
  const now = () => Math.round((Date.now() - t0) / 100) / 10;

  await page.addInitScript(() => localStorage.setItem('leclap-lang', 'en'));
  await page.goto(`${baseUrl}/studio/new`, { waitUntil: 'networkidle' });
  await page.locator('article, div').filter({ hasText: /^Present Yourself/ }).getByRole('button', { name: 'Use template' }).first().click();
  await page.getByPlaceholder('Enter your first name').fill('Alex');
  await page.getByText('Record your clip').first().click();
  await page.locator('input[type=file]').first().setInputFiles(CLIP);
  await sleep(3500);
  await page.getByText('Draft', { exact: true }).click();
  await page.getByText('Create my video', { exact: true }).first().click();

  // The render runs in the browser (about a minute): the evidence trims this wait out.
  const download = page.getByRole('button', { name: 'Download video' });
  await download.waitFor({ timeout: 480_000 });
  const resultAt = now();
  await sleep(2200);

  const poster = page.getByRole('button', { name: 'Save poster (WebP)' });
  const withPoster = (await poster.count()) > 0;
  const timing = { resultAt, withPoster };

  // Few, long moves: over the video's own download button first, then down to the new action.
  const dl = await download.boundingBox();
  await cursor.move(dl.x + dl.width * 0.55, dl.y + dl.height * 0.5, { steps: 10 });
  await sleep(600);

  if (withPoster) {
    timing.clickAt = now();
    await cursor.click(poster, { steps: 10 });
    await page.getByRole('button', { name: 'Creating poster…' }).waitFor({ timeout: 10_000 });
    timing.busyAt = now();
    await page.getByRole('button', { name: 'Poster saved' }).waitFor({ timeout: 120_000 });
    timing.savedAt = now();
    await sleep(2800);
  }

  if (!withPoster) await sleep(6000);

  timing.endAt = now();
  fs.writeFileSync(path.join(RAW, `timing-${withPoster ? 'after' : 'before'}.json`), JSON.stringify(timing, null, 2));
}
