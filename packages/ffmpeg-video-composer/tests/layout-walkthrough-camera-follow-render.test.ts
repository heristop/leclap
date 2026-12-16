import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { cameraFilters } from '@/editor/presets/layout-walkthrough-camera';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// Through real FFmpeg: the window of a camera that follows the cursor tracks the pointer. The capture is a ramp whose
// grey level is its x (or its y), so the first and last pixel of a row of the filmed pane read the window's extent.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const SIZE = { w: 1280, h: 720 };
const FPS = 30;
// The pointer clicks at (900, 500), rests, then leaves for (250, 180) and rests there.
const TRACK = {
  version: 1,
  size: [SIZE.w, SIZE.h],
  events: [
    { t: 0, x: 200, y: 200, type: 'move' },
    { t: 0.6, x: 900, y: 500, type: 'move' },
    { t: 1, x: 900, y: 500, type: 'down' },
    { t: 1.1, x: 900, y: 500, type: 'up' },
    { t: 3.2, x: 900, y: 500, type: 'move' },
    { t: 3.8, x: 250, y: 180, type: 'move' },
  ],
};
const TIMES = [0.2, 2.5, 5.5];

const layout = WalkthroughLayoutSchema.parse({
  type: 'walkthrough',
  source: 'capture.mp4',
  geometry: { padding: 32, top: 152, bottom: 124 },
  focus: {
    style: 'zoom',
    follow: 'cursor',
    idle: 5,
    easing: 'spring',
    steps: [{ at: 0.5 }, { at: 3 }],
  },
  cursor: { track: TRACK },
});
const env: LayoutEnv = {
  width: 1280,
  height: 720,
  fps: FPS,
  duration: 6,
  self: 'walkthrough',
  sections: [],
  sizes: [SIZE],
  input: (key) => `input:${key}`,
  color: (c) => c.replace('#', '0x'),
};
const place = walkthroughPlace(layout, env);
const fit = place.fit as NonNullable<typeof place.fit>;

// The window's extent along one axis at each time, in capture px, read off the filmed ramp.
function extents(axis: 'x' | 'y'): Array<[number, number]> {
  const camera = (cameraFilters(layout, place, env, () => {}) ?? []).map((f) => `${f.type}=${f.value}`).join(',');
  // Video range: 16 + 219 · share, which the grey output reads back as 255 · share.
  const ramp = axis === 'x' ? `16+X*219/W` : `16+Y*219/H`;
  const side = axis === 'x' ? fit.w : fit.h;
  const line = axis === 'x' ? `crop=${fit.w}:1:0:${fit.h / 2}` : `crop=1:${fit.h}:${fit.w / 2}:0`;
  const frames = TIMES.map((t) => `eq(n\\,${Math.round(t * FPS)})`).join('+');
  const out = execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `nullsrc=s=${SIZE.w}x${SIZE.h}:r=${FPS}:d=6,format=yuv444p,geq=lum='${ramp}':cb=128:cr=128`,
      '-vf',
      `${camera},select='${frames}',format=gray,${line}`,
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: 1 << 22 }
  );
  const full = axis === 'x' ? SIZE.w : SIZE.h;

  return TIMES.map((_, k) => {
    const row = out.subarray(k * side, (k + 1) * side);

    return [(row[0] * full) / 255, (row[side - 1] * full) / 255];
  });
}

describe('walkthrough camera that follows the cursor, real render', () => {
  it('the window holds the whole capture, then the click, then the pointer where it rests again', () => {
    const [xs, ys] = [extents('x'), extents('y')];
    const slack = 12;

    // Before the pointer dwells: the whole capture.
    expect(xs[0][0]).toBeLessThan(slack);
    expect(xs[0][1]).toBeGreaterThan(SIZE.w - slack);

    // On the click: a half-size window centred on it.
    expect(xs[1][1] - xs[1][0]).toBeGreaterThan(SIZE.w / 2 - 2 * slack);
    expect(xs[1][1] - xs[1][0]).toBeLessThan(SIZE.w / 2 + 2 * slack);
    expect(Math.abs((xs[1][0] + xs[1][1]) / 2 - 900)).toBeLessThan(slack);
    expect(Math.abs((ys[1][0] + ys[1][1]) / 2 - 500)).toBeLessThan(slack);

    // Where it rests at last: in the window, which stays inside the capture.
    expect(xs[2][0]).toBeLessThan(250);
    expect(xs[2][1]).toBeGreaterThan(250);
    expect(ys[2][0]).toBeLessThan(180);
    expect(ys[2][1]).toBeGreaterThan(180);
    expect(xs[2][1] - xs[2][0]).toBeLessThan(SIZE.w / 2 + 2 * slack);
  }, 60_000);
});
