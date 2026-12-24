import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { screenRect, walkthroughPlace } from '@/core/layout/walkthrough-geometry';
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

const near = (a: Rgb, b: Rgb, by: number) => a.every((value, channel) => Math.abs(value - b[channel]) <= by);

// The plate the engine rasterises for a radius: white, transparent outside its rounded corners.
function roundedPng(r: number): string {
  const [dx, dy] = [`max(max(${r}-X\\,X-(W-1-${r}))\\,0)`, `max(max(${r}-Y\\,Y-(H-1-${r}))\\,0)`];

  return `format=rgba,geq=r=255:g=255:b=255:a='255*lte(hypot(${dx}\\,${dy})\\,${r})'`;
}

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
      if (filter.graph) return renderFilterGraph(filter.graph, text, (key) => (key === 'wlk_0' ? 1 : 2));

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

  // FFmpeg's own answer to the odd pane: before the pane was brought to even sides this graph did not configure.
  it('renders a 1024x768 capture in a pane of an odd width', () => {
    const chain = layoutChain({ size: [1024, 768], geometry: { padding: 278, top: 152, pane: [725, 544] } });
    const source = ['-f', 'lavfi', '-i', `testsrc2=s=1024x768:r=${FPS}:d=3`];
    const canvas = ['-f', 'lavfi', '-i', `color=c=${SURFACE}:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=3`];

    expect(chain).toContain('pad=724:544');
    expect(() => pixel([...canvas, ...source], `[0:v]${chain}`, 1, 640, 400)).not.toThrow();
  });

  it('cuts the corners of the screen and of its dim, and leaves the rest alone', () => {
    const mask = join(dir, 'mask.png');
    // The 16:9 capture fitted in the wider pane: its corners are rounded, not those of the letterbox round it.
    const { x, y, w, h } = screenRect(
      walkthroughPlace(WalkthroughLayoutSchema.parse({ type: 'walkthrough', source: 'a.mp4', geometry: PANE }), {
        width: FRAME.w,
        height: FRAME.h,
        sizes: [FRAME],
      })
    );

    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=white:s=${w}x${h}`,
      '-vf',
      roundedPng(24),
      '-frames:v',
      '1',
      mask,
    ]);

    const focus = { style: 'spotlight', steps: [{ at: 0, rect: { x: 540, y: 260, w: 200, h: 200 } }] };
    const chain = (geometry: object) =>
      layoutChain({ source: quadrants(), geometry: { ...PANE, letterbox: '#ff00ff', ...geometry }, focus });
    const frame = (geometry: object) =>
      execFileSync(
        ffmpeg,
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          `color=c=${SURFACE}:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=3`,
          '-i',
          quadrants(),
          '-loop',
          '1',
          '-i',
          mask,
          '-filter_complex',
          `[0:v]${chain(geometry)},format=rgb24`,
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-',
        ],
        { maxBuffer: FRAME.w * FRAME.h * 4 }
      );
    const at = (picture: Buffer, [x, y]: [number, number]): Rgb => {
      const offset = (y * FRAME.w + x) * 3;

      return [picture[offset], picture[offset + 1], picture[offset + 2]];
    };
    const [square, rounded] = [frame({}), frame({ radius: 24 })];
    const corner: [number, number] = [x + 1, y + 1];
    const centre: [number, number] = [x + w / 2, y + h / 2];
    const beside: [number, number] = [x - 20, y + h / 2];

    expect(w).toBeLessThan(PANE_SIZE.w);
    expect(near(at(square, corner), [0x14, 0x14, 0x1f], 4)).toBe(false);
    expect(near(at(square, beside), [0xff, 0, 0xff], 8), 'square: the letterbox').toBe(true);
    expect(near(at(rounded, beside), [0x14, 0x14, 0x1f], 4), 'rounded: no letterbox').toBe(true);
    expect(near(at(rounded, corner), [0x14, 0x14, 0x1f], 4), 'the corner shows the surface').toBe(true);
    expect(near(at(rounded, centre), at(square, centre), 3), 'the picture is untouched').toBe(true);
  }, 60_000);
});
