import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// Parity through real FFmpeg: the walkthrough layout on a color_background frame shows the capture where today's
// walkthrough `video` section does (packages/leclap-creative-kit/src/partials/evidence-walkthrough.json: scale
// with decrease, a letterbox pad to the pane, a surface pad to the frame), so the evidence partial can move onto
// the layout without the frame changing.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 25;
const PANE = { padding: 32, top: 152, bottom: 124 };
const PANE_SIZE = { w: FRAME.w - 2 * PANE.padding, h: FRAME.h - PANE.top - PANE.bottom };
const SURFACE = '0x14141f';
const LETTERBOX = '0x0c0d11';

type Rgb = [number, number, number];

describe('walkthrough layout, real render', () => {
  let dir = '';
  const capture = () => join(dir, 'capture.mp4');
  const quadrants = () => join(dir, 'quadrants.mp4');
  const kitPartial = fileURLToPath(
    new URL('../../leclap-creative-kit/src/partials/evidence-walkthrough.json', import.meta.url)
  );

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'wlk-parity-'));
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=3`,
      '-pix_fmt',
      'yuv420p',
      capture(),
    ]);
    // Four colours, red top-left, and a magenta square on the centre where the quadrants meet.
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=blue:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=3,` +
        'drawbox=x=0:y=0:w=640:h=360:color=red:t=fill,drawbox=x=640:y=0:w=640:h=360:color=green:t=fill,' +
        'drawbox=x=640:y=360:w=640:h=360:color=yellow:t=fill,drawbox=x=540:y=260:w=200:h=200:color=magenta:t=fill',
      '-pix_fmt',
      'yuv420p',
      quadrants(),
    ]);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // Today's section: the partial's `video` filters, read from the partial so the test follows it.
  function partialChain(): string {
    const partial = JSON.parse(readFileSync(kitPartial, 'utf8')) as {
      sections: Array<{ type: string; filters: Array<{ type: string; value?: string; values?: object }> }>;
    };
    const video = partial.sections.find((section) => section.type === 'video');
    const types = video?.filters.map((filter) => filter.type);

    expect(types).toEqual(['setsar', 'scale', 'pad', 'pad', 'setsar', 'scale']);

    const { w, h } = PANE_SIZE;

    return [
      `fps=${FPS}`,
      'setsar=1',
      `scale=w=${w}:h=${h}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
      `pad=w=${w}:h=${h}:x=(ow-iw)/2:y=(oh-ih)/2:color=${LETTERBOX}`,
      `pad=w=${FRAME.w}:h=${FRAME.h}:x=${PANE.padding}:y=${PANE.top}:color=${SURFACE}`,
      'setsar=1',
    ].join(',');
  }

  function layoutChain(extra: Record<string, unknown> = {}): string {
    const layout = WalkthroughLayoutSchema.parse({
      type: 'walkthrough',
      source: capture(),
      geometry: { ...PANE, letterbox: '#0c0d11' },
      ...extra,
    });
    const env: LayoutEnv = {
      width: FRAME.w,
      height: FRAME.h,
      fps: FPS,
      duration: 3,
      self: 'walkthrough',
      sections: [],
      sizes: [FRAME],
      input: (key) => `input:${key}`,
      color: (c) => c.replace('#', '0x'),
    };
    const text = (filter: Filter): string => {
      if (filter.graph) return renderFilterGraph(filter.graph, text, () => 1);

      return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
    };

    return layoutToFilters(layout, env).map(text).join(',');
  }

  function pixel(args: string[], filter: string, t: number, x: number, y: number): Rgb {
    const frame = Math.round(t * FPS);
    const out = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        ...args,
        '-filter_complex',
        `${filter},select='eq(n\\,${frame})',format=rgb24,crop=1:1:${x}:${y}`,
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

  const today = (x: number, y: number) => pixel(['-i', capture()], `[0:v]${partialChain()}`, 1, x, y);
  const layout = (x: number, y: number) =>
    pixel(
      ['-f', 'lavfi', '-i', `color=c=${SURFACE}:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=3`, '-i', capture()],
      `[0:v]${layoutChain()}`,
      1,
      x,
      y
    );

  // testsrc2 puts a bar boundary at the exact centre, where a pixel of scale rounding (790 vs 788 wide) flips the
  // colour: the sample sits at the pane centre's height, in the middle of the bar just right of it (1/12 of the
  // capture's 790 px fitted width).
  it('shows the capture at the pane centre as the video section does', () => {
    const [x, y] = [PANE.padding + PANE_SIZE.w / 2 + Math.round(790 / 12), PANE.top + PANE_SIZE.h / 2];
    const [a, b] = [today(x, y), layout(x, y)];

    for (const channel of [0, 1, 2]) {
      expect(Math.abs(a[channel] - b[channel]), `channel ${channel}`).toBeLessThanOrEqual(6);
    }
  });

  it('letterboxes the pane edge in both', () => {
    const letterbox: Rgb = [0x0c, 0x0d, 0x11];
    const surface: Rgb = [0x14, 0x14, 0x1f];
    const near = (a: Rgb, b: Rgb) => a.every((value, channel) => Math.abs(value - b[channel]) <= 4);

    for (const sample of [today(40, 160), layout(40, 160)]) {
      expect(near(sample, letterbox) || near(sample, surface), sample.join(',')).toBe(true);
    }
  });

  // A zoom on the red top-left quadrant: the whole capture first (the magenta centre), then, once the step's ramp
  // has run, the quadrant fills the pane and its centre reads red.
  it('zooms on the step region once its ramp has run', () => {
    const at = 0.5;
    const focus = { style: 'zoom', ramp: 0.4, steps: [{ at, rect: { x: 0, y: 0, w: 640, h: 360 } }] };
    const chain = layoutChain({ source: quadrants(), focus });
    const centre: [number, number] = [PANE.padding + PANE_SIZE.w / 2, PANE.top + PANE_SIZE.h / 2];
    const sample = (t: number) =>
      pixel(
        ['-f', 'lavfi', '-i', `color=c=${SURFACE}:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=3`, '-i', quadrants()],
        `[0:v]${chain}`,
        t,
        ...centre
      );
    const near = (a: Rgb, b: Rgb) => a.every((value, channel) => Math.abs(value - b[channel]) <= 40);

    expect(chain).toContain('zoompan');
    expect(near(sample(0.2), [255, 0, 255]), sample(0.2).join(',')).toBe(true);
    expect(near(sample(at + 0.4 + 0.1), [255, 0, 0]), sample(at + 0.5).join(',')).toBe(true);
  });
});
