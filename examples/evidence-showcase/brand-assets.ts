// The Kiln & Co. house style's images and sound, drawn here rather than shipped from elsewhere: the logo beat (an
// animated lockup, its wordmark alone, its mark), a short jingle, and the house cursor, written to media/ (committed
// as plain blobs, read by the render through `--assets media`).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { chromium, inSequence, type Browser } from './browser.ts';
import type { Size } from './rig-helpers.ts';

const SURFACE = '#141416';
const FPS = 30;
const BEAT_SECONDS = 3.2;
// The lockup settles over this many seconds, then holds.
const SETTLE = 1.6;
const MEDIA: Size = { width: 960, height: 540 };

function ease(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function mark(px: number): string {
  return (
    `<div style="width:${px}px;height:${px}px;border-radius:${px * 0.24}px;background:#b4532a;display:flex;` +
    `align-items:center;justify-content:center;font:${px * 0.5}px Georgia,serif;color:#faf7f2;` +
    `letter-spacing:-1px">k&amp;</div>`
  );
}

const WORDMARK =
  '<div style="font:84px Georgia,serif;color:#faf7f2;letter-spacing:1px;white-space:nowrap">' +
  'kiln <span style="color:#e08a5f">&amp;</span> co.</div>';

/**
 * The lockup in the beat's 960 x 540 media at `progress` (0 to 1 is the whole build): the mark at (210, 210),
 * 120 px, scaling in, then the wordmark sliding in beside it. leclap.config.json's `logoBeat.mark.from` is that
 * mark's place in the 1280 x 720 frame, the media being centred: (370, 300).
 */
function lockup(withMark: boolean, progress: number): string {
  const markIn = clamp01(progress * 2.5);
  const wordIn = clamp01(progress * 2.5 - 0.5);
  const markScale = 0.8 + 0.2 * ease(markIn);
  const markStyle = `position:absolute;left:210px;top:210px;opacity:${markIn};transform:scale(${markScale})`;
  const markLayer = withMark ? `<div style="${markStyle}">${mark(120)}</div>` : '';
  const wordShift = -24 * (1 - ease(wordIn));
  const wordStyle = `position:absolute;left:362px;top:212px;opacity:${wordIn};transform:translateX(${wordShift}px)`;

  return (
    `<div style="position:relative;width:${MEDIA.width}px;height:${MEDIA.height}px;overflow:hidden">${markLayer}` +
    `<div style="${wordStyle}">${WORDMARK}</div></div>`
  );
}

const POINTER =
  '<svg width="40" height="52" viewBox="0 0 40 52"><path d="M3 2 L3 40 L13 31 L20 47 L27 44 L20 28 L33 28 Z" ' +
  'fill="#b4532a" stroke="#faf7f2" stroke-width="2.5" stroke-linejoin="round"/></svg>';

/** Screenshots an HTML snippet on a transparent background, `size` CSS px at one device pixel each. */
async function still(browser: Browser, html: string, size: Size, file: string) {
  const page = await browser.newPage({ viewport: size });

  await page.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`);
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
}

/** The beat's frames, one screenshot per frame on the surface colour (the media has no alpha). */
async function beatFrames(browser: Browser, dir: string) {
  const page = await browser.newPage({ viewport: MEDIA });
  const frames = Array.from({ length: Math.round(BEAT_SECONDS * FPS) }, (_, index) => index);

  await inSequence(frames, async (index) => {
    await page.setContent(
      `<html><body style="margin:0;background:${SURFACE}">${lockup(true, index / FPS / SETTLE)}</body></html>`
    );
    await page.screenshot({ path: path.join(dir, `${String(index).padStart(3, '0')}.png`) });
  });
  await page.close();
}

function ffmpeg(args: string[]) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });
}

// Three soft notes rising into a held chord: 1.6 s under the beat.
const JINGLE =
  "aevalsrc='0.18*sin(2*PI*523.25*t)*exp(-3*t)*between(t,0,1.6)" +
  '+0.18*sin(2*PI*659.25*t)*exp(-3*(t-0.18))*between(t,0.18,1.6)' +
  "+0.2*sin(2*PI*783.99*t)*exp(-2.2*(t-0.36))*between(t,0.36,1.6)':s=48000:d=1.6";

/** Writes media/brand/{logo-intro.webm, logo-text.png, mark.png, jingle.m4a} and media/cursors/pointer.png. */
export async function brandAssets(root: string) {
  const brand = path.join(root, 'media/brand');
  const cursors = path.join(root, 'media/cursors');
  const frames = path.join(root, 'build/logo-frames');

  rmSync(frames, { recursive: true, force: true });

  for (const dir of [brand, cursors, frames]) mkdirSync(dir, { recursive: true });

  const browser = await chromium.launch();

  await beatFrames(browser, frames);
  await still(browser, lockup(false, 1), MEDIA, path.join(brand, 'logo-text.png'));
  await still(browser, mark(120), { width: 120, height: 120 }, path.join(brand, 'mark.png'));
  await still(browser, POINTER, { width: 40, height: 52 }, path.join(cursors, 'pointer.png'));
  await browser.close();

  const vp9 = ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-pix_fmt', 'yuv420p'];
  const aac = ['-af', 'afade=t=out:st=1.2:d=0.4', '-c:a', 'aac', '-b:a', '128k'];

  ffmpeg(['-framerate', String(FPS), '-i', path.join(frames, '%03d.png'), ...vp9, path.join(brand, 'logo-intro.webm')]);
  ffmpeg(['-f', 'lavfi', '-i', JINGLE, ...aac, path.join(brand, 'jingle.m4a')]);
  rmSync(frames, { recursive: true, force: true });
}
