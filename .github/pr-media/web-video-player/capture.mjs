// Before/after evidence for the video player: stills of the showcase sample's player in the states this PR
// changes, and a 1024x768 recording of one flow (play, shortcuts, a scrub, the end) for the LeClap evidence video.
// usage: node .github/pr-media/web-video-player/capture.mjs <before|after> <baseUrl> <outDir>
import { chromium } from '../../../node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/index.mjs';
import { mkdirSync } from 'node:fs';

const [side, base, out] = process.argv.slice(2);
const page = `${base}/showcase/type-impact`;
mkdirSync(out, { recursive: true });

const frameOf = async (p) => {
  const frame = p.locator('[data-chrome]').first();
  await frame.scrollIntoViewIfNeeded();
  return frame;
};

const play = async (p, mobile) => {
  const center = p.locator('[data-player-center]').first();
  if (mobile) await center.tap();
  else await center.click();
};

const toEnd = (p) =>
  p.evaluate(() => {
    const v = document.querySelector('[data-chrome] video');
    v.currentTime = v.duration - 0.05;
    v.play();
  });

async function stills(browser, scheme, mobile) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    colorScheme: scheme,
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 2,
  });
  const p = await ctx.newPage();
  const tag = `${mobile ? '390' : '1440'}-${scheme}`;
  await p.goto(page, { waitUntil: 'networkidle' });
  const frame = await frameOf(p);
  await p.waitForTimeout(600);
  await play(p, mobile);
  await p.waitForTimeout(1600);
  await frame.screenshot({ path: `${out}/${side}-${tag}-playing.png` });
  if (!mobile) {
    await p.locator('[data-player-play]').first().click();
    await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelector('[data-chrome]')?.focus());
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(250);
    await frame.screenshot({ path: `${out}/${side}-${tag}-key.png` });
  }
  await toEnd(p);
  await p.waitForTimeout(1500);
  await frame.screenshot({ path: `${out}/${side}-${tag}-ended.png` });
  await ctx.close();
}

async function record(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    colorScheme: 'dark',
    recordVideo: { dir: `${out}/video-${side}`, size: { width: 1024, height: 768 } },
  });
  const p = await ctx.newPage();
  await p.goto(page, { waitUntil: 'networkidle' });
  const frame = await frameOf(p);
  await p.evaluate(() => window.scrollBy(0, document.querySelector('[data-chrome]').getBoundingClientRect().top - 120));
  await p.waitForTimeout(1200);
  await play(p, false);
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelector('[data-chrome]')?.focus());
  for (const key of ['ArrowRight', 'Shift+Period', 'ArrowLeft']) {
    await p.keyboard.press(key);
    await p.waitForTimeout(900);
  }
  const seek = await frame.locator('.group\\/seek').first().boundingBox();
  await p.mouse.move(seek.x + seek.width * 0.15, seek.y + seek.height / 2, { steps: 8 });
  await p.mouse.down();
  await p.mouse.move(seek.x + seek.width * 0.75, seek.y + seek.height / 2, { steps: 40 });
  await p.waitForTimeout(500);
  await p.mouse.up();
  await p.mouse.move(seek.x + seek.width * 0.5, seek.y - 200, { steps: 6 });
  await p.waitForTimeout(800);
  await toEnd(p);
  await p.waitForTimeout(2500);
  await ctx.close();
}

const browser = await chromium.launch();
for (const scheme of ['dark', 'light']) {
  await stills(browser, scheme, false);
  await stills(browser, scheme, true);
}
await record(browser);
await browser.close();
console.log(`${side}: captured into ${out}`);
