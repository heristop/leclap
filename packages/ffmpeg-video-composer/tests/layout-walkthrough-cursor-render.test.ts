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

// The walkthrough cursor through real FFmpeg: its generated sprites written as the asset stage writes them, the
// layout's graph rendered as the segment renders it. The hotspot lands where the track says, the cursor is hidden
// before its first move, and a click draws the ripple around it.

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
    { t: 0.6, x: 200, y: 150, type: 'move' },
    { t: 1.6, x: 200, y: 150, type: 'down' },
    { t: 1.7, x: 200, y: 150, type: 'up' },
  ],
};

type Rgb = [number, number, number];

describe('walkthrough cursor, real render', () => {
  let dir = '';
  const layout = WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.mp4',
    geometry: { padding: 32, top: 152, bottom: 124 },
    cursor: { track: TRACK, idle: false },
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
    dir = mkdtempSync(join(tmpdir(), 'wlk-cursor-'));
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

  function pixel(t: number, x: number, y: number): Rgb {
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
        `[0:v]${graph},select='eq(n\\,${Math.round(t * FPS)})',format=rgb24,crop=1:1:${x}:${y}`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 20 }
    );

    return [out[0], out[1], out[2]];
  }

  const place = walkthroughPlace(layout, env);
  const fit = place.fit as NonNullable<typeof place.fit>;
  const hotspot = {
    x: Math.round(place.rect.x + fit.x + 200 * fit.scale),
    y: Math.round(place.rect.y + fit.y + 150 * fit.scale),
  };
  const dark = (rgb: Rgb) => rgb.every((c) => c < 80);
  const white = (rgb: Rgb) => rgb.every((c) => c > 235);

  it('draws the arrow body just below and right of the hotspot, once it has appeared', () => {
    expect(dark(pixel(1.2, hotspot.x + 3, hotspot.y + 9))).toBe(true);
  });

  it('shows the plain capture before the first move', () => {
    expect(white(pixel(0.2, hotspot.x + 3, hotspot.y + 9))).toBe(true);
  });

  it('draws a ripple ring around the hotspot after the click, and none before it', () => {
    // Up and to the left of the hotspot (the arrow points down and right), out to past the ring's final radius.
    const ring = (t: number) =>
      Array.from({ length: 16 }, (_, i) =>
        pixel(t, hotspot.x - Math.round((14 + 2 * i) * 0.7071), hotspot.y - Math.round((14 + 2 * i) * 0.7071))
      );

    expect(ring(1.2).every(white)).toBe(true);
    expect(ring(1.8).some((rgb) => !white(rgb))).toBe(true);
    // 32 real FFmpeg probes: past the 5 s default on a loaded CI runner.
  }, 60_000);
});
