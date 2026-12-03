import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(path.join(root, 'apps/leclap-web/package.json'));
const { chromium } = require('@playwright/test');
const raw = path.join(root, 'build/pr-home-agent-terminal/raw');
const sides = {
  before: process.env.BEFORE_URL ?? 'http://127.0.0.1:5184',
  after: process.env.AFTER_URL ?? 'http://127.0.0.1:5174',
};
const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

await mkdir(raw, { recursive: true });

async function open(context, url) {
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('main h1').waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function view(page, selector, offset = 80) {
  await page.locator(selector).evaluate((element, top) => {
    window.scrollBy({ top: element.getBoundingClientRect().top - top, behavior: 'instant' });
  }, offset);
}

async function scrub(page, selector, from, to = from, duration = 0) {
  await page.locator(selector).evaluate(
    (element, { from, to, duration }) => {
      const track = element.getBoundingClientRect();
      const start = scrollY + track.top - 64;
      const span = track.height - innerHeight + 64;
      const scroll = (progress) => scrollTo({ top: start + span * progress, behavior: 'instant' });
      scroll(from);
      if (!duration) return;

      return new Promise((resolve) => {
        const startTime = performance.now();
        const frame = (time) => {
          const progress = Math.min(1, (time - startTime) / duration);
          scroll(from + (to - from) * progress);
          if (progress === 1) resolve();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    },
    { from, to, duration }
  );
}

async function freezeVideo(page, selector, time) {
  await page.waitForFunction((selector) => document.querySelector(selector)?.readyState >= 2, selector);
  await page.locator(selector).evaluate(async (video, time) => {
    video.pause();
    if (Math.abs(video.currentTime - time) < 0.01) return;
    await new Promise((resolve) => {
      video.addEventListener('seeked', resolve, { once: true });
      video.currentTime = time;
    });
  }, time);
}

async function stills(browser, side, url, size, viewport, colorScheme) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    colorScheme,
    isMobile: size === 'phone',
    hasTouch: size === 'phone',
  });
  try {
    const page = await open(context, url);
    const shot = (name) => page.screenshot({ path: path.join(raw, `${name}-${size}-${colorScheme}-${side}.png`) });
    await page.getByRole('button', { name: 'Pause the hero film' }).click();
    await freezeVideo(page, '[data-landing-hero] video', 1);
    await page.waitForTimeout(1400);
    await shot('hero');

    await scrub(page, '.det-track', 0.26);
    await page.waitForTimeout(850);
    await shot('walkthrough');

    if (side === 'after' && size === 'desktop') {
      await scrub(page, '.agt-track', 0.83);
      await page.locator('#quick-start [data-phase="ready"]').waitFor();
      await freezeVideo(page, '#quick-start video', 3.55);
    } else await view(page, '#quick-start h2');
    await page.waitForTimeout(1000);
    await shot('terminal');

    const question = page.getByText('Does rendering cost tokens?', { exact: true });
    await question.click();
    const answer = question.locator('xpath=ancestor::details');
    await answer.screenshot({ path: path.join(raw, `faq-${size}-${colorScheme}-${side}.png`) });
  } finally {
    await context.close();
  }
}

async function record(browser, side, url, size) {
  const viewport = size === 'desktop' ? { width: 1024, height: 768 } : phone;
  const context = await browser.newContext({
    viewport,
    colorScheme: 'dark',
    isMobile: size === 'phone',
    hasTouch: size === 'phone',
    recordVideo: { dir: raw, size: viewport },
  });
  let video;
  try {
    const page = await open(context, url);
    video = page.video();
    await view(page, '#quick-start h2');
    await page.waitForTimeout(1600);
    if (side === 'after' && size === 'desktop') {
      await scrub(page, '.agt-track', 0, 0.84, 4700);
    } else {
      const target = side === 'after' ? '#quick-start .agt-terminal' : '#quick-start h2';
      await view(page, target);
      await page.waitForTimeout(4700);
    }
    await page.waitForTimeout(5500);
  } finally {
    await context.close();
  }
  await video.saveAs(path.join(raw, `${size}-${side}.webm`));
  await video.delete();
}

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
try {
  await Promise.all(
    Object.entries(sides).map(async ([side, url]) => {
      for (const [size, viewport] of Object.entries({ desktop, phone })) {
        for (const theme of ['light', 'dark']) await stills(browser, side, url, size, viewport, theme);
      }
    })
  );
  for (const size of ['desktop', 'phone']) {
    await Promise.all(Object.entries(sides).map(([side, url]) => record(browser, side, url, size)));
  }
} finally {
  await browser.close();
}
