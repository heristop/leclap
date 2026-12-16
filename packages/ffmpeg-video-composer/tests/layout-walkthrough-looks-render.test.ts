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
import { mapSourceRect, type Rect } from '@/core/layout/comparison-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// The walkthrough spotlight through real FFmpeg, classic and rounded: the pixels a viewer sees. Classic veils the
// pane in black at half strength around a square hole; rounded leaves the region in its colours, drains and darkens
// the rest, rounds the hole's corners and softens its edge, with no lighter band around it, and glides the hole to
// the next region.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 25;
const DURATION = 4;
const CAPTURE = { w: 640, h: 480 };
const A = { x: 80, y: 80, w: 240, h: 140 };
const B = { x: 360, y: 280, w: 200, h: 120 };
// A saturated red capture: its colour shows what the look drains, its level what it darkens.
const RED: Rgb = [200, 40, 40];

type Rgb = [number, number, number];

function renderer(look: Record<string, unknown>) {
  let dir = '';
  const inputs: Array<{ key: string; path: string; hold: boolean }> = [];
  let graph = '';
  const layout = WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.mp4',
    geometry: { padding: 32, top: 152, bottom: 124 },
    focus: {
      style: 'spotlight',
      steps: [
        { at: 0.4, rect: A },
        { at: 2, rect: B },
      ],
      ...look,
    },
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

  function setup(): void {
    dir = mkdtempSync(join(tmpdir(), 'wlk-look-'));
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=0x${RED.map((c) => c.toString(16).padStart(2, '0')).join('')}:s=${CAPTURE.w}x${CAPTURE.h}:r=${FPS}:d=${DURATION}`,
      '-pix_fmt',
      'yuv420p',
      join(dir, 'capture.mp4'),
    ]);
    inputs.push({ key: 'wlk_0', path: join(dir, 'capture.mp4'), hold: false });

    const lowered = layoutToFilters(layout, {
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
    const text = (f: Filter): string => {
      if (f.graph) {
        return renderFilterGraph(
          f.graph,
          text,
          (key) => {
            const index = inputs.findIndex((input) => input.key === key);

            return index === -1 ? undefined : index + 1;
          },
          (key) => (inputs.find((input) => input.key === key)?.hold ? { hold: true } : undefined)
        );
      }

      const values = f.values ? Object.entries(f.values).map(([k, v]) => `${k}=${v}`) : [];

      if (values.length > 0) return `${f.type}=${values.join(':')}`;

      return f.value === undefined ? f.type : `${f.type}=${f.value}`;
    };

    graph = lowered.map(text).join(',');
  }

  /** One row of pixels at frame time `t`, from `x` over `w` px. */
  function row(t: number, x: number, y: number, w = 1): Rgb[] {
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
        `[0:v]${graph},select='eq(n\\,${Math.round(t * FPS)})',format=rgb24,crop=${w}:1:${x}:${y}`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 22 }
    );

    return Array.from({ length: w }, (_, i) => [out[3 * i], out[3 * i + 1], out[3 * i + 2]] as Rgb);
  }

  const place = walkthroughPlace(layout, env);
  const frame = (rect: Rect) => mapSourceRect(rect, place.fit as NonNullable<typeof place.fit>, place.rect);

  return {
    setup,
    teardown: () => rmSync(dir, { recursive: true, force: true }),
    pixel: (t: number, x: number, y: number) => row(t, x, y)[0],
    row,
    frame,
  };
}

const near = (a: Rgb, b: Rgb, tolerance = 12) => a.every((c, i) => Math.abs(c - b[i]) <= tolerance);
const chroma = (rgb: Rgb) => Math.max(...rgb) - Math.min(...rgb);
const luma = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('walkthrough classic spotlight, real render', () => {
  const view = renderer({});

  beforeAll(() => view.setup());
  afterAll(() => view.teardown());

  it('veils the pane in black at half strength around a square hole', () => {
    const a = view.frame(A);
    const outside = view.pixel(1.2, a.x + a.w + 60, a.y + a.h / 2);

    expect(near(view.pixel(1.2, a.x + a.w / 2, a.y + a.h / 2), RED)).toBe(true);
    expect(luma(outside) / luma(RED)).toBeGreaterThan(0.4);
    expect(luma(outside) / luma(RED)).toBeLessThan(0.65);
    // Square: the very corner of the region is lit.
    expect(near(view.pixel(1.2, a.x + 1, a.y + 1), RED)).toBe(true);
  });
});

describe('walkthrough rounded spotlight, real render', () => {
  const view = renderer({ look: 'rounded' });

  beforeAll(() => view.setup());
  afterAll(() => view.teardown());

  it('keeps the region in its colours and drains and darkens the rest', () => {
    const a = view.frame(A);
    const outside = view.pixel(1.2, a.x + a.w + 80, a.y + a.h / 2);

    expect(near(view.pixel(1.2, a.x + a.w / 2, a.y + a.h / 2), RED)).toBe(true);
    expect(chroma(outside)).toBeLessThan(chroma(RED) * 0.25);
    expect(luma(outside)).toBeLessThan(luma(RED) * 0.85);
  });

  it('rounds the corners of the hole', () => {
    const a = view.frame(A);
    const corner = view.pixel(1.2, a.x + 1, a.y + 1);
    const edge = view.pixel(1.2, a.x + a.w / 2, a.y + 1);

    expect(chroma(corner)).toBeLessThan(chroma(edge));
  });

  it('softens the edge, with no lighter band around the hole', () => {
    const a = view.frame(A);
    const y = a.y + Math.round(a.h / 2);
    const pixels = view.row(1.2, a.x + a.w - 12, y, 40);
    const across = pixels.map(luma);
    const colour = pixels.map(chroma);

    // From the region out, the light only ever falls: no lighter band around it.
    expect(across.every((value, i) => i === 0 || value <= across[i - 1] + 2)).toBe(true);

    // The colour drains over several pixels: no single step carries most of it (a crisp edge would carry ~80 %).
    const drop = colour[0] - (colour.at(-1) as number);
    const steepest = Math.max(...colour.slice(1).map((value, i) => colour[i] - value));

    expect(drop).toBeGreaterThan(chroma(RED) * 0.6);
    expect(steepest).toBeLessThan(drop * 0.4);
  });

  it('glides the hole to the next region', () => {
    const [a, b] = [view.frame(A), view.frame(B)];
    const middle = { x: (a.x + a.w / 2 + b.x + b.w / 2) / 2, y: (a.y + a.h / 2 + b.y + b.h / 2) / 2 };

    // Half-way through the half-second glide, the hole is between the two regions.
    expect(chroma(view.pixel(2.24, Math.round(middle.x), Math.round(middle.y)))).toBeGreaterThan(chroma(RED) * 0.6);
    expect(near(view.pixel(3, b.x + b.w / 2, b.y + b.h / 2), RED)).toBe(true);
    expect(chroma(view.pixel(3, a.x + a.w / 2, a.y + a.h / 2))).toBeLessThan(chroma(RED) * 0.25);
  });
});
