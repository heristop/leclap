import { test, expect, type Page } from '@playwright/test';

// The home page's template stage, a guided tour of one template: on every beat the frame and the lit line share the
// screen and the lit line sits inside the file's panel; the stage pins only where it fits, a jump lands on a whole
// state, the copy fits in German, it works without its clips and under reduced motion, and "Play with sound" plays.

const HEADER = 64;
// Each beat's midpoint on the stage's progress (determinism-stage.logic.ts STARTS).
const BEATS = {
  intro: 0.04,
  transition: 0.12,
  clip: 0.2,
  name: 0.3,
  role: 0.37,
  accent: 0.45,
  logo: 0.53,
  music: 0.61,
  outro: 0.69,
  inputs: 0.78,
  change: 0.875,
  again: 0.96,
} as const;
const CHAPTERS = ['intro', 'clip', 'lowerThird', 'finish', 'outro', 'runs'];

const open = async (page: Page, size: { width: number; height: number }, path = '/') => {
  await page.setViewportSize(size);
  await page.goto(path);
  await expect(page.locator('.det')).toHaveCount(1);
  // The client takes over from the prerendered stage: a pinned stage gets its beat from the scroll hook.
  if (size.height >= 600) {
    await expect(page.locator('.det')).toHaveAttribute('data-beat', /.+/);

    return;
  }
  // An unpinned stage looks the same before and after the client mounts: give it the time to.
  await page.waitForTimeout(1500);
};

const scrollToBeat = async (page: Page, share: number) => {
  await page.evaluate((at) => {
    const track = document.querySelector('.det-track')!.getBoundingClientRect();

    scrollTo(0, track.top + scrollY - 64 + (track.height - (innerHeight - 64)) * at);
  }, share);
  // The playhead glides to the scroll: wait until it rests there.
  await expect
    .poll(async () => {
      const read = () => page.locator('.det').evaluate((stage) => stage.style.getPropertyValue('--p'));
      const first = await read();
      await page.waitForTimeout(100);

      return first !== '' && first === (await read());
    })
    .toBe(true);
};

/** Where the visible parts of the stage sit, in viewport pixels. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (element: Element | null | undefined) => {
      const rect = element?.getBoundingClientRect();

      return rect ? { top: rect.top, bottom: rect.bottom } : null;
    };
    const det = document.querySelector<HTMLElement>('.det');
    const panel = document.querySelector('.det-scroller')?.getBoundingClientRect();
    const lit = [...document.querySelectorAll('.template-source-line-lit')].map((line) => line.getBoundingClientRect());
    const litInPanel =
      panel !== undefined && lit.some((rect) => rect.top >= panel.top - 1 && rect.bottom <= panel.bottom + 1);

    return {
      beat: det?.dataset.beat,
      frame: box(document.querySelector('.det-frame')),
      file: box(document.querySelector('.det-file')),
      panel: panel ? { top: panel.top, bottom: panel.bottom } : null,
      litInPanel,
      height: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });

for (const [name, size] of [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1440, height: 900 }],
] as const) {
  test(`the frame and the lit line share the screen on every beat, ${name}`, async ({ page }) => {
    await open(page, size);
    await expect(page.locator('.det')).toHaveAttribute('data-pinned', '');

    for (const [beat, share] of Object.entries(BEATS)) {
      await scrollToBeat(page, share);
      const { frame, panel, litInPanel, height, scrollWidth, ...state } = await layout(page);

      expect(state.beat, beat).toBe(beat);
      expect(frame?.top, beat).toBeGreaterThanOrEqual(HEADER - 1);
      expect(frame?.bottom, beat).toBeLessThanOrEqual(height);
      expect(panel?.bottom, beat).toBeLessThanOrEqual(height + 1);
      expect(litInPanel, beat).toBe(true);
      expect(scrollWidth, beat).toBeLessThanOrEqual(size.width);
    }
  });
}

test('a chapter on the timeline takes the stage to its first beat', async ({ page }) => {
  await open(page, { width: 390, height: 844 });

  for (const [chapter, beat] of [
    ['lowerThird', 'name'],
    ['runs', 'inputs'],
    ['intro', 'intro'],
  ] as const) {
    await page.locator(`.det-timeline [data-notch="${chapter}"]`).click();
    await expect(page.locator('.det')).toHaveAttribute('data-beat', beat, { timeout: 10_000 });
  }
  const notches = await page
    .locator('.det-timeline [data-notch]')
    .evaluateAll((all) => all.map((notch) => notch.getAttribute('data-notch')));

  expect(notches).toEqual(CHAPTERS);
});

test('a phone on its side gets the stage unpinned and finished', async ({ page }) => {
  await open(page, { width: 844, height: 390 });

  await expect(page.locator('.det')).not.toHaveAttribute('data-pinned', '');
  await expect(page.locator('.det')).toHaveAttribute('data-rest', '');
  await expect(page.locator('.det-mark')).toHaveCount(3);
  await expect(page.locator('.det-caption')).toHaveCount(12);
  for (const caption of await page.locator('.det-caption').all()) await expect(caption).toBeVisible();
});

test('a jump into the person swap lands on run 2, the template locked', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  await scrollToBeat(page, 0.8);

  await expect(page.locator('.det')).toHaveAttribute('data-beat', 'inputs');
  await expect(page.locator('.det')).toHaveAttribute('data-run', '2');
  await expect
    .poll(() => page.locator('.det-run[data-run="2"]').evaluate((video) => getComputedStyle(video).opacity))
    .toBe('1');
  await expect(page.locator('.det-locked')).toHaveCSS('opacity', '1');
});

for (const size of [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
]) {
  test(`the stage fits under the header in German at ${size.width}×${size.height}`, async ({ page }) => {
    await open(page, size, '/de');
    await expect(page.locator('.det')).toHaveAttribute('data-pinned', '');

    for (const [beat, share] of Object.entries(BEATS)) {
      await scrollToBeat(page, share);
      const { frame, file, height } = await layout(page);
      const lines = await page
        .locator('.det-caption[aria-current="step"]')
        .evaluate((caption) =>
          Math.round(caption.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(caption).lineHeight))
        );

      expect(lines, beat).toBeLessThanOrEqual(2);
      expect(frame?.top, beat).toBeGreaterThanOrEqual(HEADER - 1);
      expect(file?.bottom, beat).toBeLessThanOrEqual(height + 1);
    }
  });
}

test('the beats still step when the clips never load', async ({ page }) => {
  await page.route('**/videos/home/determinism/**', (route) => route.abort());
  await open(page, { width: 390, height: 844 });

  for (const share of [BEATS.name, BEATS.inputs, BEATS.again]) await scrollToBeat(page, share);
  await expect(page.locator('.det')).toHaveAttribute('data-beat', 'again');
  await expect(page.locator('.det-run[data-run="1"]')).toHaveAttribute('poster', /minute-1080p\.webp$/);
});

test('reduced motion: no pin, every caption in the page', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();

  await page.goto('/');
  await page.waitForTimeout(1500);
  await expect(page.locator('.det')).not.toHaveAttribute('data-pinned', '');
  await expect(page.locator('.det-caption')).toHaveCount(12);
  for (const caption of await page.locator('.det-caption').all()) await expect(caption).toBeVisible();
  await context.close();
});

test('"Play with sound" plays the run on show unmuted, and stops on a second press', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  await scrollToBeat(page, BEATS.name);
  const button = page.locator('.det-sound-button');
  const box = await button.boundingBox();

  expect(box?.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(button).toHaveAttribute('data-playing', 'true');
  await expect
    .poll(() => page.locator('.det-sound').evaluate((video: HTMLVideoElement) => !video.paused && !video.muted))
    .toBe(true);
  await button.click();
  await expect(button).toHaveAttribute('data-playing', 'false');
});

test('the stage prints no fingerprint', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  const text = await page.locator('#deterministic').innerText();

  expect(text).not.toMatch(/\b[0-9a-f]{12}\b/);
});
