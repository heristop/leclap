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
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// `follow: "page"` through real FFmpeg: the I-beam takes over from the arrow on the frame the track says the page
// showed text, and the arrow is back after it. Above the hotspot the arrow draws nothing; the I-beam's stem is there.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 25;
const DURATION = 3;
const CAPTURE = { w: 640, h: 480 };
const TRACK = {
  version: 1,
  size: [CAPTURE.w, CAPTURE.h],
  events: [
    { t: 0, x: 200, y: 150, type: 'move', kind: 'arrow' },
    { t: 1, x: 200, y: 150, type: 'move', kind: 'ibeam' },
    { t: 2, x: 200, y: 150, type: 'move', kind: 'arrow' },
  ],
};

type Rgb = [number, number, number];

describe('walkthrough cursor following the page cursor, real render', () => {
  let dir = '';
  const layout = WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.mp4',
    geometry: { padding: 32, top: 152, bottom: 124 },
    cursor: { track: TRACK, idle: false, follow: 'page', smoothing: 'off' },
  });
  const env = {
    width: FRAME.w,
    height: FRAME.h,
    fps: FPS,
    duration: DURATION,
    self: 'walkthrough',
    sections: [],
    sizes: [CAPTURE],
    color: (c: string) => c,
  };
  const inputs: Array<{ key: string; path: string; hold: boolean }> = [];
  let graph = '';

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'wlk-follow-'));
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
      ...env,
      input: (key, source) => {
        if (key === 'wlk_0') return 'input:wlk_0';

        if (!('url' in source)) return null;

        const generated = generatedImage(source.url);

        if (!generated) return null;

        const path = join(dir, generated.name);
        writeFileSync(path, generated.produce());
        inputs.push({ key, path, hold: Boolean(source.hold) });

        return `input:${key}`;
      },
    });
    const text = (f: Filter): string => (f.value === undefined ? f.type : `${f.type}=${f.value}`);

    graph = renderFilterGraph(
      filter.graph ?? [],
      text,
      (key) => {
        const index = inputs.findIndex((input) => input.key === key);

        return index === -1 ? undefined : index + 1;
      },
      (key) => (inputs.find((input) => input.key === key)?.hold ? { hold: true } : undefined)
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // The darkest of three pixels across a column, at frame time t.
  function darkest(t: number, x: number, y: number): number {
    const out = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=0x14141f:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=${DURATION}`,
        ...inputs.flatMap((input) => ['-i', input.path]),
        '-filter_complex',
        `[0:v]${graph},select='eq(n\\,${Math.round(t * FPS)})',format=rgb24,crop=3:1:${x - 1}:${y}`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 20 }
    );
    const pixels: Rgb[] = [0, 3, 6].map((at) => [out[at], out[at + 1], out[at + 2]]);

    return Math.min(...pixels.map((rgb) => Math.max(...rgb)));
  }

  const place = walkthroughPlace(layout, env);
  const fit = place.fit as NonNullable<typeof place.fit>;
  const above = {
    x: Math.round(place.rect.x + fit.x + 200 * fit.scale),
    y: Math.round(place.rect.y + fit.y + 150 * fit.scale) - 6,
  };

  it('draws the I-beam stem above the hotspot while the page shows text, and nothing there with the arrow', () => {
    expect(darkest(0.5, above.x, above.y)).toBeGreaterThan(235);
    expect(darkest(1.5, above.x, above.y)).toBeLessThan(80);
    expect(darkest(2.5, above.x, above.y)).toBeGreaterThan(235);
  });
});
