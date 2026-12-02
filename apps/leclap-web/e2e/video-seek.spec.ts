import { chromium, expect, test, type Page } from '@playwright/test';

// Seeking a film, as a visitor does it: a click on the seek bar, then a drag along it, in real Google Chrome
// (Playwright's own Chromium cannot decode H.264). It runs against a Pages build (`pnpm preview:pages`) or any
// deployed host through E2E_BASE_URL, e.g. a *.pages.dev preview:
//
//   E2E_PAGES=1 E2E_BASE_URL=http://localhost:5413 pnpm --filter @leclap/web exec playwright test e2e/video-seek.spec.ts
//
// A host that ignores byte ranges leaves a video with nothing seekable, and every seek snaps to 0:00. The link is
// throttled so that the in-memory fallback (lib/seekable-video.ts) cannot land in time and hide such a host: the
// seek has to work a few seconds in, on the file as the host serves it.

const FILMS = [
  { name: 'the 7:16 effects tour on the showcase', path: '/showcase', scope: '.showcase-player', length: 436.14 },
  { name: 'the 1:02 film on the homepage', path: '/', scope: '#film', length: 62.02 },
];

const DOWNLOAD_MBPS = 10;
// A real visitor's browser: the app keeps automation away from its service worker (lib/isBot.ts).
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

interface Reading {
  time: number;
  duration: number;
  paused: boolean;
  seekableEnd: number;
  source: string;
  /** Where the last finished seek landed. */
  landed: number | null;
}

const read = (page: Page, scope: string): Promise<Reading> =>
  page.evaluate((selector) => {
    const video = document.querySelector<HTMLVideoElement>(`${selector} video`);
    const { landed = null } = globalThis as { landed?: number | null };

    if (!video) return { time: 0, duration: 0, paused: true, seekableEnd: 0, source: '', landed };

    return {
      time: video.currentTime,
      duration: video.duration,
      paused: video.paused,
      seekableEnd: video.seekable.length > 0 ? video.seekable.end(video.seekable.length - 1) : 0,
      source: video.currentSrc,
      landed,
    };
  }, scope);

// The seek bar's box, brought well inside the viewport first.
const seekBar = async (page: Page, scope: string) => {
  await page.evaluate((selector) => {
    const thumb = document.querySelector(`${selector} [aria-label="Seek"]`);

    if (thumb) scrollBy(0, thumb.getBoundingClientRect().top - innerHeight * 0.6);
  }, scope);
  await page.waitForTimeout(500);

  return page.evaluate((selector) => {
    let bar = document.querySelector(`${selector} [aria-label="Seek"]`);

    while (bar && bar.getBoundingClientRect().width < 300) bar = bar.parentElement;

    const box = bar?.getBoundingClientRect();

    return { left: box?.left ?? 0, y: (box?.top ?? 0) + (box?.height ?? 0) / 2, width: box?.width ?? 0 };
  }, scope);
};

test.describe('seeking a film on its progress bar', () => {
  test.skip(process.env.E2E_PAGES !== '1', 'Requires Google Chrome and a Pages build (pnpm preview:pages)');

  for (const film of FILMS) {
    test(`a click and a drag land where they point on ${film.name}`, async ({ baseURL }) => {
      test.setTimeout(120_000);

      const browser = await chromium.launch({
        channel: 'chrome',
        headless: true,
        args: ['--disable-blink-features=AutomationControlled'],
      });
      const context = await browser.newContext({
        baseURL,
        userAgent: USER_AGENT,
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      const answers: Array<{ status: number; contentRange: string | undefined }> = [];

      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 20,
        downloadThroughput: (DOWNLOAD_MBPS * 1e6) / 8,
        uploadThroughput: 1e6,
      });
      page.on('response', (response) => {
        if (!/\.mp4$/.test(new URL(response.url()).pathname) || !response.request().headers().range) return;

        answers.push({ status: response.status(), contentRange: response.headers()['content-range'] });
      });

      await page.goto(film.path, { waitUntil: 'load' });
      await page.locator(film.scope).first().waitFor();
      await page.evaluate(
        (selector) => document.querySelector(selector)?.scrollIntoView({ block: 'center' }),
        film.scope
      );
      await page.waitForTimeout(1500);

      // A showcase sample waits for its play button; the homepage film starts by itself.
      if ((await read(page, film.scope)).paused) await page.locator(`${film.scope} button`).first().click();

      await expect.poll(async () => !(await read(page, film.scope)).paused, { timeout: 30_000 }).toBe(true);
      await page.evaluate((selector) => {
        const video = document.querySelector<HTMLVideoElement>(`${selector} video`);

        video?.addEventListener('seeked', () => {
          (globalThis as { landed?: number }).landed = video.currentTime;
        });
      }, film.scope);
      // A few seconds in, as in the report ("0:08 / 7:16"), and long before a whole-file download could end.
      await page.waitForTimeout(6000);

      const playing = await read(page, film.scope);

      expect(playing.duration).toBeCloseTo(film.length, 0);
      expect(playing.source, 'the film plays from the host, not from a copy in memory').toMatch(/^https?:/);
      expect(playing.seekableEnd, 'the whole film is seekable').toBeGreaterThan(film.length - 1);
      expect(answers.length).toBeGreaterThan(0);

      for (const answer of answers) {
        expect(answer.status, 'a range request gets a partial answer').toBe(206);
        expect(answer.contentRange).toMatch(/^bytes \d+-\d+\/\d+$/);
      }

      let bar = await seekBar(page, film.scope);

      // Over the frame first, so the controls are up.
      await page.mouse.move(bar.left + bar.width * 0.5, bar.y - 40);
      await page.waitForTimeout(300);
      await page.mouse.click(bar.left + bar.width * 0.5, bar.y);
      await page.waitForTimeout(1200);

      const clicked = await read(page, film.scope);

      expect(Math.abs((clicked.landed ?? 0) - film.length * 0.5), 'a click at 50%').toBeLessThanOrEqual(1);
      expect(clicked.time).toBeGreaterThan(film.length * 0.5 - 1);

      bar = await seekBar(page, film.scope);
      await page.mouse.move(bar.left + bar.width * 0.2, bar.y);
      await page.mouse.down();

      for (let step = 1; step <= 20; step++) {
        await page.mouse.move(bar.left + bar.width * (0.2 + (0.5 * step) / 20), bar.y);
        await page.waitForTimeout(30);
      }

      const dragging = await read(page, film.scope);

      await page.mouse.up();
      await page.waitForTimeout(1200);

      const dropped = await read(page, film.scope);

      expect(Math.abs(dragging.time - film.length * 0.7), 'the playhead follows the drag').toBeLessThanOrEqual(1);
      expect(Math.abs((dropped.landed ?? 0) - film.length * 0.7), 'a drag from 20% to 70%').toBeLessThanOrEqual(1);
      expect(dropped.time).toBeGreaterThan(film.length * 0.7 - 1);

      await browser.close();
    });
  }

  // Before the first play the player knows no length yet (the showcase waits for its play button), so a click
  // on the bar used to land on "50% of 0 s" and the tour started from 0:00.
  test('a click on the bar before the first play lands where it points', async ({ baseURL }) => {
    test.setTimeout(120_000);

    const film = FILMS[0];
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--disable-blink-features=AutomationControlled'],
    });
    const context = await browser.newContext({
      baseURL,
      userAgent: USER_AGENT,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    await page.goto(film.path, { waitUntil: 'load' });
    await page.locator(film.scope).first().waitFor();
    await page.evaluate(
      (selector) => document.querySelector(selector)?.scrollIntoView({ block: 'center' }),
      film.scope
    );
    await page.waitForTimeout(1500);
    await page.evaluate((selector) => {
      const video = document.querySelector<HTMLVideoElement>(`${selector} video`);

      video?.addEventListener('seeked', () => {
        (globalThis as { landed?: number }).landed = video.currentTime;
      });
    }, film.scope);

    const before = await read(page, film.scope);

    expect(before.paused, 'nothing has played yet').toBe(true);

    const bar = await seekBar(page, film.scope);

    await page.mouse.move(bar.left + bar.width * 0.5, bar.y - 40);
    await page.waitForTimeout(300);
    await page.mouse.click(bar.left + bar.width * 0.5, bar.y);

    await expect
      .poll(async () => (await read(page, film.scope)).landed ?? -1, { timeout: 30_000 })
      .toBeGreaterThan(film.length * 0.5 - 1);

    const landed = await read(page, film.scope);

    expect(Math.abs((landed.landed ?? 0) - film.length * 0.5), 'a click at 50% before playing').toBeLessThanOrEqual(1);
    expect(landed.time).toBeGreaterThan(film.length * 0.5 - 1);

    await browser.close();
  });
});
