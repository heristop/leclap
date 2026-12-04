import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import type { Size } from '@/core/layout/comparison-geometry';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { comparisonPlaces } from '@/editor/presets/layout-comparison';
import { wipeBox } from '@/core/layout/comparison-wipe-options';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { generatedImage } from '@/editor/presets/generated-images';
import type { ExtraInputSource } from '@/editor/presets/sugar-context';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';

// The comparison wipe through real FFmpeg: a red before and a blue after, the edge sweeping right to left on the
// hold. The pane shows the before until the hold, the after once the sweep is over, and the before's left side
// while the edge is still on the right.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 10;
const CAPTURE: Size = { w: 640, h: 360 };
const COLORS = ['red', 'blue'];

type Rgb = [number, number, number];

describe('comparison wipe, real render', () => {
  let dir = '';
  const files = () => [join(dir, 'before.mp4'), join(dir, 'after.mp4')];

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmp-wipe-'));

    for (const [i, file] of files().entries()) {
      const source = `color=c=${COLORS[i]}:s=${CAPTURE.w}x${CAPTURE.h}:r=25:d=3`;

      execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-pix_fmt', 'yuv420p', file]);
    }
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const layout = (wipe?: Record<string, unknown>): ComparisonLayout =>
    ComparisonLayoutSchema.parse({
      type: 'comparison',
      reveal: 'wipe',
      orientation: 'landscape',
      duration: 2,
      hold: { at: 1, for: 2 },
      panes: files().map((source) => ({ source })),
      ...(wipe ? { wipe } : {}),
    });

  // The generated images a wipe reads (shadow, handle), registered as extra inputs after the two captures.
  let extras: Array<{ key: string; source: ExtraInputSource }> = [];
  const register = (key: string, source: ExtraInputSource) => {
    if (!extras.some((entry) => entry.key === key)) extras.push({ key, source });

    return `input:${key}`;
  };

  const env = (l: ComparisonLayout): LayoutEnv => ({
    width: FRAME.w,
    height: FRAME.h,
    fps: FPS,
    duration: comparisonTimeline(l, FPS).total,
    self: 'cmp',
    sections: [],
    sizes: [CAPTURE, CAPTURE],
    input: (key, source) => (key.startsWith('cmp_wipe') ? register(key, source) : `input:${key}`),
    color: (c) => c.replace('#', '0x'),
  });

  // The pixel at (x, y) of the output frame shown at `t` seconds.
  function pixel(t: number, x: number, y: number, l = layout()): Rgb {
    extras = [];
    const filters = layoutToFilters(l, env(l));
    const inputIndex: Record<string, number> = { cmp_0: 1, cmp_1: 2 };
    const images = extras.map(({ key, source }, index) => {
      const url = 'url' in source ? source.url : '';
      const file = join(dir, `${key}.png`);

      writeFileSync(file, generatedImage(url)?.produce() ?? new Uint8Array());
      inputIndex[key] = 3 + index;

      return { key, file, prep: 'url' in source ? { hold: source.hold === true, scaleTo: source.scaleTo } : undefined };
    });
    const prep = (key: string) => images.find((image) => image.key === key)?.prep;
    const text = (filter: Filter): string => {
      if (filter.graph) return renderFilterGraph(filter.graph, text, (key) => inputIndex[key], prep);

      return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
    };
    const graph = filters.map(text).join(',');
    const { total } = comparisonTimeline(l, FPS);
    const frame = Math.round(t * FPS);
    const out = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=0x202020:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=${total}`,
        '-i',
        files()[0],
        '-i',
        files()[1],
        ...images.flatMap((image) => ['-i', image.file]),
        '-filter_complex',
        `[0:v]${graph},select='eq(n\\,${frame})',format=rgb24,crop=1:1:${x}:${y}`,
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

  const isRed = ([r, g, b]: Rgb) => r > 180 && g < 70 && b < 70;
  const isBlue = ([r, g, b]: Rgb) => b > 180 && r < 70 && g < 70;

  it('uncovers the after from the right during the hold', () => {
    const [place] = comparisonPlaces(layout(), env(layout()));
    const fit = place.fit ?? { x: 0, y: 0, w: place.rect.w, h: place.rect.h };
    const y = place.rect.y + fit.y + Math.floor(fit.h / 2);
    const right = place.rect.x + fit.x + Math.floor((fit.w * 3) / 4);
    const left = place.rect.x + fit.x + Math.floor(fit.w / 4);

    expect(isRed(pixel(0.9, right, y))).toBe(true);
    expect(isRed(pixel(1.2, left, y))).toBe(true);
    expect(isBlue(pixel(2.1, right, y))).toBe(true);
    expect(isBlue(pixel(2.1, left, y))).toBe(true);
  });

  // Mid-sweep (1.0 to 1.8 s, so 1.4 s is half way) the edge sits at the middle of the pane: the before is to its
  // left and the after to its right, whatever the divider's width or the frame rounding.
  it('shows the before left of the edge and the after right of it half way through the sweep', () => {
    const [place] = comparisonPlaces(layout(), env(layout()));
    const fit = place.fit ?? { x: 0, y: 0, w: place.rect.w, h: place.rect.h };
    const y = place.rect.y + fit.y + Math.floor(fit.h / 2);
    const edge = place.rect.x + Math.floor(place.rect.w / 2);

    expect(isRed(pixel(1.4, edge - 200, y))).toBe(true);
    expect(isRed(pixel(1.4, edge - 12, y))).toBe(true);
    expect(isBlue(pixel(1.4, edge + 12, y))).toBe(true);
    expect(isBlue(pixel(1.4, edge + 200, y))).toBe(true);
  });

  // The sweep ends at 1.8 s with the edge at the pane's left: the divider is off there, no sliver at the left edge.
  it('draws no divider on the last instant of the sweep', () => {
    const [place] = comparisonPlaces(layout(), env(layout()));
    const fit = place.fit ?? { x: 0, y: 0, w: place.rect.w, h: place.rect.h };
    const y = place.rect.y + fit.y + Math.floor(fit.h / 2);
    const isWhite = ([r, g, b]: Rgb) => r > 200 && g > 200 && b > 200;

    expect(isWhite(pixel(1.8, place.rect.x, y))).toBe(false);
    // Mid-sweep the divider is drawn, a few pixels left of the middle at this frame rate.
    expect(isWhite(pixel(1.4, place.rect.x + Math.floor(place.rect.w / 2) - 3, y))).toBe(true);
  });

  // From the bottom, half way through the sweep: the before above the edge, the after below it.
  it('a wipe from the bottom uncovers the after upward', () => {
    const l = layout({ from: 'bottom' });
    const [place] = comparisonPlaces(l, env(l));
    const fit = place.fit ?? { x: 0, y: 0, w: place.rect.w, h: place.rect.h };
    const x = place.rect.x + fit.x + Math.floor(fit.w / 2);
    const edge = place.rect.y + Math.floor(place.rect.h / 2);

    expect(isRed(pixel(1.4, x, edge - 60, l))).toBe(true);
    expect(isBlue(pixel(1.4, x, edge + 60, l))).toBe(true);
    expect(isRed(pixel(1.1, x, place.rect.y + fit.y + 4, l))).toBe(true);
  });

  // The handle: a white knob on the edge a third of the way down the capture, and around it the picture, not a box
  // of black.
  it('draws the handle knob on the edge and keeps its corners transparent', () => {
    const l = layout({ handle: true });
    const [place] = comparisonPlaces(l, env(l));
    const box = wipeBox(place.rect, place.fit, false);
    const centre = { x: place.rect.x + box.x + box.w / 2, y: place.rect.y + box.y + Math.round(box.h / 3) };
    const isWhite = ([r, g, b]: Rgb) => r > 220 && g > 220 && b > 220;

    // Off the edge along the knob's diameter, clear of the chevrons and the divider.
    expect(isWhite(pixel(1.4, centre.x, centre.y - 14, l))).toBe(true);
    // The corners of the handle's box show the captures on either side.
    expect(isRed(pixel(1.4, centre.x - 22, centre.y - 22, l))).toBe(true);
    expect(isBlue(pixel(1.4, centre.x + 22, centre.y + 22, l))).toBe(true);
  });

  // The wipe runs on the capture, not on the pillarbox: mid-sweep, the bars either side keep the letterbox.
  it('leaves the letterbox untouched while the edge crosses the capture', () => {
    const l = layout();
    const [place] = comparisonPlaces(l, env(l));
    const box = wipeBox(place.rect, place.fit, false);
    const y = place.rect.y + place.rect.h / 2;
    const isDark = ([r, g, b]: Rgb) => r < 40 && g < 40 && b < 40;

    expect(box.x).toBeGreaterThan(0);
    expect(isDark(pixel(1.4, place.rect.x + box.x / 2, y, l))).toBe(true);
    expect(isDark(pixel(1.4, place.rect.x + box.x + box.w + box.x / 2, y, l))).toBe(true);
  });
});
