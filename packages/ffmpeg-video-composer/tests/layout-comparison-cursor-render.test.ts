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
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import { comparisonPlaces } from '@/editor/presets/layout-comparison';

// A comparison with a cursor on each pane through real FFmpeg: each pane shows its own cursor where its track says,
// and the hold freezes it with the capture.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 25;
const DURATION = 3;
const CAPTURE = { w: 640, h: 480 };
const track = (x0: number, x1: number) => ({
  version: 1,
  size: [CAPTURE.w, CAPTURE.h],
  events: [
    { t: 0.2, x: x0, y: 240, type: 'move' },
    { t: 2.6, x: x1, y: 240, type: 'move' },
  ],
});

describe('comparison pane cursors, real render', () => {
  let dir = '';
  const inputs: Array<{ key: string; path: string; hold: boolean }> = [];
  let graph = '';
  const layout = ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: DURATION,
    hold: { at: 1, for: 1 },
    panes: [
      { source: '0.mp4', cursor: { track: track(100, 500), idle: false, smoothing: 'off', skin: 'dot' } },
      { source: '1.mp4', cursor: { track: track(500, 100), idle: false, smoothing: 'off', skin: 'dot' } },
    ],
  });
  const env = { width: FRAME.w, height: FRAME.h, fps: FPS, duration: DURATION + 1, self: 'c', sections: [] };
  const places = comparisonPlaces(layout, { ...env, sizes: [CAPTURE, CAPTURE] });

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmp-cursor-'));

    for (const pane of [0, 1]) {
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
        join(dir, `${pane}.mp4`),
      ]);
      inputs.push({ key: `cmp_${pane}`, path: join(dir, `${pane}.mp4`), hold: false });
    }

    const [filter] = layoutToFilters(layout, {
      ...env,
      sizes: [CAPTURE, CAPTURE],
      color: (c: string) => c,
      input: (key, source) => {
        if (key === 'cmp_0' || key === 'cmp_1') return `input:${key}`;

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

  // The ink's centroid x on each pane at frame `n`, in capture px.
  function inkX(n: number): number[] {
    const out = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=white:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=${DURATION + 1}`,
        ...inputs.flatMap((input) => ['-i', input.path]),
        '-filter_complex',
        `[0:v]${graph},select='eq(n\\,${n})',format=gray`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 24 }
    );

    return places.map((place) => {
      const fit = place.fit as NonNullable<typeof place.fit>;
      let [mass, moment] = [0, 0];

      for (let y = place.rect.y; y < place.rect.y + place.rect.h; y++) {
        for (let x = place.rect.x; x < place.rect.x + place.rect.w; x++) {
          const ink = 255 - out[y * FRAME.w + x];

          mass += ink;
          moment += ink * x;
        }
      }

      return (moment / mass - place.rect.x - fit.x) / fit.scale;
    });
  }

  it("draws each pane's own cursor where its track says, and freezes both through the hold", () => {
    // 0.6 s in: 0.4 s of 2.4 s along the glide.
    const [left, right] = inkX(Math.round(0.6 * FPS));
    const held = [inkX(Math.round(1.2 * FPS)), inkX(Math.round(1.8 * FPS))];
    // After the 1 s hold the clip resumes from where it froze.
    const resumed = inkX(Math.round(2.6 * FPS));

    expect(left).toBeCloseTo(100 + (400 * 0.4) / 2.4, -1);
    expect(right).toBeCloseTo(500 - (400 * 0.4) / 2.4, -1);
    expect(held[0][0]).toBeCloseTo(held[1][0], 1);
    expect(held[0][1]).toBeCloseTo(held[1][1], 1);
    // Clip time 1.6 s: 1.4 s along the glide.
    expect(resumed[0]).toBeCloseTo(100 + (400 * 1.4) / 2.4, -1);
  });
});
