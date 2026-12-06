import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { layoutToFilters } from '@/editor/presets/layout';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { generatedImage } from '@/editor/presets/generated-images';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';

// A slow glide through real FFmpeg: the cursor's ink moves by fractions of a pixel from frame to frame (the gridded
// sprite cropped and scaled down per frame), not by a whole pixel every few frames.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 25;
const DURATION = 3;
const CAPTURE = { w: 640, h: 480 };
// 6 capture px in 2.5 s: well under a pixel a frame on the output.
const TRACK = {
  version: 1,
  size: [CAPTURE.w, CAPTURE.h],
  events: [
    { t: 0.2, x: 200, y: 150, type: 'move' },
    { t: 2.8, x: 206, y: 150, type: 'move' },
  ],
};

describe('walkthrough cursor sub-pixel glide, real render', () => {
  let dir = '';
  const inputs: Array<{ key: string; path: string; hold: boolean }> = [];
  let graph = '';
  const layout = WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.mp4',
    geometry: { padding: 32, top: 152, bottom: 124 },
    cursor: { track: TRACK, idle: false, smoothing: 'off', skin: 'dot', shadow: false },
  });
  const place = walkthroughPlace(layout, { width: FRAME.w, height: FRAME.h, sizes: [CAPTURE] } as never);
  const fit = place.fit as NonNullable<typeof place.fit>;
  // Around the dot's path on the frame.
  const WINDOW = {
    x: Math.round(place.rect.x + fit.x + 200 * fit.scale) - 40,
    y: Math.round(place.rect.y + fit.y + 150 * fit.scale) - 30,
    w: 100,
    h: 60,
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'wlk-subpixel-'));
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=white:s=${CAPTURE.w}x${CAPTURE.h}:r=${FPS}:d=${DURATION}`,
      '-pix_fmt',
      'yuv420p',
      join(dir, 'capture.mp4'),
    ]);
    inputs.push({ key: 'wlk_0', path: join(dir, 'capture.mp4'), hold: false });

    const [filter] = layoutToFilters(layout, {
      width: FRAME.w,
      height: FRAME.h,
      fps: FPS,
      duration: DURATION,
      self: 'w',
      sections: [],
      sizes: [CAPTURE],
      color: (c: string) => c,
      input: (key, source) => {
        if (key === 'wlk_0') return 'input:wlk_0';

        const generated = 'url' in source ? generatedImage(source.url) : null;

        if (!generated) return null;

        const path = join(dir, generated.name);

        writeFileSync(path, generated.produce());
        inputs.push({ key, path, hold: 'hold' in source && Boolean(source.hold) });

        return `input:${key}`;
      },
    });
    const text = (f: Filter): string => (f.value === undefined ? f.type : `${f.type}=${f.value}`);
    const index = (key: string) => inputs.findIndex((input) => input.key === key) + 1 || undefined;

    graph = renderFilterGraph(filter.graph ?? [], text, index, (key) =>
      inputs.find((input) => input.key === key)?.hold ? { hold: true } : undefined
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // The ink's centroid along x in the window, per frame from `first` to `last`.
  function centroids(first: number, last: number): number[] {
    const { x, y, w, h } = WINDOW;
    const out = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=white:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=${DURATION}`,
        ...inputs.flatMap((input) => ['-i', input.path]),
        '-filter_complex',
        `[0:v]${graph},select='between(n\\,${first}\\,${last})',format=gray,crop=${w}:${h}:${x}:${y}`,
        '-vsync',
        '0',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 24 }
    );
    const frames = out.length / (w * h);

    return Array.from({ length: frames }, (_, f) => {
      let [mass, moment] = [0, 0];

      for (let i = 0; i < w * h; i++) {
        const ink = 255 - out[f * w * h + i];

        mass += ink;
        moment += ink * (i % w);
      }

      return moment / mass;
    });
  }

  it('moves the ink by quarter pixels, never a whole one at once', () => {
    const xs = centroids(20, 50);
    const steps = xs.slice(1).map((value, i) => value - xs[i]);

    expect(xs.length).toBe(31);
    expect(xs.at(-1) as number).toBeGreaterThan((xs[0] as number) + 1.5);
    // Quarter-pixel steps, about every third frame at this speed (0.09 px a frame), where whole pixels would jump
    // two or three times by a full pixel.
    expect(Math.max(...steps)).toBeLessThan(0.4);
    expect(Math.min(...steps)).toBeGreaterThan(-0.05);
    expect(steps.filter((step) => step > 0.1).length).toBeGreaterThanOrEqual(6);
  });
});
