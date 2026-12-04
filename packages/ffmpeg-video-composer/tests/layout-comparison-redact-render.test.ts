import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { mapSourceRect, type FocusView, type Rect, type Size } from '@/core/layout/comparison-geometry';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { comparisonPlaces } from '@/editor/presets/layout-comparison';
import { focusPlan } from '@/editor/presets/layout-comparison-focus';
import { outwardRect } from '@/editor/presets/redact-chain';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';

// A comparison pane's redact through real FFmpeg, on pictures with detail everywhere. The rect is mapped onto the
// frame for each phase of an overview-then-focus zoom (the overview pass, mid-ramp, the hold, after) with the pane's
// own fit and zoom transform; there each block must be flat and differ from the unredacted render, and a band just
// outside the region must equal the unredacted render. A redaction offset by a block must fail the same checks.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 10;
const DURATION = 2;
const OVERVIEW = DURATION * FPS;
const ZOOM = { at: 1, until: 2, ramp: 0.5 };
// Output frames sampled: the overview pass, mid-ramp (focus frame 7), the hold (15), after the ramp out (28).
const PHASES: Record<string, number> = { overview: 8, ramp: OVERVIEW + 7, hold: OVERVIEW + 15, after: OVERVIEW + 28 };

type Pane = 0 | 1;
const CAPTURES: Size[] = [
  { w: 640, h: 480 },
  { w: 480, h: 640 },
];

function smooth(frame: number, edge: number, ramp: number): number {
  const p = Math.min(Math.max((frame - edge) / ramp, 0), 1);

  return p * p * (3 - 2 * p);
}

// The zoom's progress on a focus-pass frame: smoothstep in, held, smoothstep out (layout-comparison-focus.ts).
function progress(focusFrame: number): number {
  const ramp = ZOOM.ramp * FPS;

  return smooth(focusFrame, ZOOM.at * FPS - ramp, ramp) * (1 - smooth(focusFrame, ZOOM.until * FPS, ramp));
}

interface Scene {
  name: string;
  pane: Pane;
  rect: { x: number; y: number; w: number; h: number };
  focus: [number, number, number, number];
  block?: number;
}

const SCENES: Scene[] = [
  { name: 'odd rect, pane 0', pane: 0, rect: { x: 101, y: 63, w: 151, h: 77 }, focus: [90, 50, 240, 160] },
  { name: 'odd rect, letterboxed pane 1', pane: 1, rect: { x: 61, y: 87, w: 133, h: 71 }, focus: [40, 60, 220, 180] },
  { name: 'rect on the capture edge', pane: 0, rect: { x: 541, y: 401, w: 99, h: 79 }, focus: [300, 200, 340, 280] },
  { name: 'odd block size', pane: 0, rect: { x: 101, y: 63, w: 151, h: 77 }, focus: [90, 50, 240, 160], block: 5 },
];

describe('comparison pane redact, real render', () => {
  let dir = '';
  const files = () => [join(dir, 'a.mp4'), join(dir, 'b.mp4')];
  const run = (...args: string[]) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...args]);

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmp-redact-'));

    for (const [i, file] of files().entries()) {
      const { w, h } = CAPTURES[i];

      run(
        '-f',
        'lavfi',
        '-i',
        `testsrc2=s=${w}x${h}:r=25:d=2,noise=alls=80:allf=t`,
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '8',
        file
      );
    }
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function layoutOf(scene: Scene, redact: Scene['rect'] | null): ComparisonLayout {
    const block = scene.block ?? 32;

    return ComparisonLayoutSchema.parse({
      type: 'comparison',
      orientation: 'landscape',
      duration: DURATION,
      redactBlock: block,
      hold: { at: 1, for: 1 },
      focus: { rect: scene.focus, ...ZOOM, mode: 'overview-then-focus' },
      panes: files().map((source, i) => ({ source, ...(i === scene.pane && redact ? { redact: [redact] } : {}) })),
    });
  }

  const env = (layout: ComparisonLayout): LayoutEnv => ({
    width: FRAME.w,
    height: FRAME.h,
    fps: FPS,
    duration: comparisonTimeline(layout, FPS).total,
    self: 'cmp',
    sections: [],
    sizes: CAPTURES,
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
  });

  // The sampled frames, in PHASES order, as gray frames.
  function frames(layout: ComparisonLayout): Buffer {
    const inputIndex: Record<string, number> = { cmp_0: 1, cmp_1: 2 };
    const text = (filter: Filter): string => {
      if (filter.graph) return renderFilterGraph(filter.graph, text, (key) => inputIndex[key]);

      return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
    };
    const graph = layoutToFilters(layout, env(layout)).map(text).join(',');
    const select = Object.values(PHASES)
      .map((n) => `eq(n\\,${n})`)
      .join('+');
    const { total } = comparisonTimeline(layout, FPS);

    return execFileSync(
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
        '-filter_complex',
        `[0:v]${graph},select='${select}'`,
        '-fps_mode',
        'passthrough',
        '-pix_fmt',
        'gray',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 29 }
    );
  }

  // The rect on the frame in each phase: the pane's own fit and the zoom view of that frame.
  function mapped(layout: ComparisonLayout, scene: Scene, rect: Rect, frame: number): Rect {
    const place = comparisonPlaces(layout, env(layout))[scene.pane];
    const plan = focusPlan(layout, place, env(layout), () => undefined);
    const p = frame < OVERVIEW ? 0 : progress(frame - OVERVIEW);
    const full = plan?.view;
    const view: FocusView | null =
      frame < OVERVIEW || !full ? null : { ...full, scale: 1 + (full.scale - 1) * p, vx: full.vx * p, vy: full.vy * p };

    return mapSourceRect(rect, place.fit as NonNullable<typeof place.fit>, place.rect, view, 0);
  }

  const pixel = (video: Buffer, shot: number, x: number, y: number): number =>
    video[shot * FRAME.w * FRAME.h + y * FRAME.w + x];

  function region(video: Buffer, shot: number, box: Rect): number[] {
    const values: number[] = [];

    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) values.push(pixel(video, shot, x, y));
    }

    return values;
  }

  const mean = (list: number[]): number => list.reduce((sum, v) => sum + v, 0) / list.length;
  const spread = (list: number[]): number => Math.max(...list) - Math.min(...list);
  const inside = (box: Rect, by: number): Rect => ({
    x: box.x + by,
    y: box.y + by,
    w: box.w - 2 * by,
    h: box.h - 2 * by,
  });

  // The band 10 px wide, `gap` px outside the box, inside the frame: mean absolute difference between two renders.
  function ringDifference(a: Buffer, b: Buffer, shot: number, box: Rect, gap: number): number {
    let total = 0;
    let count = 0;

    for (let y = Math.max(0, box.y - gap - 10); y < Math.min(FRAME.h, box.y + box.h + gap + 10); y++) {
      for (let x = Math.max(0, box.x - gap - 10); x < Math.min(FRAME.w, box.x + box.w + gap + 10); x++) {
        const dx = Math.max(box.x - x, x - (box.x + box.w - 1), 0);
        const dy = Math.max(box.y - y, y - (box.y + box.h - 1), 0);
        const distance = Math.max(dx, dy);

        if (distance < gap || distance >= gap + 10) continue;

        total += Math.abs(pixel(a, shot, x, y) - pixel(b, shot, x, y));
        count++;
      }
    }

    return count === 0 ? 0 : total / count;
  }

  // What is wrong with the redaction in `redacted` against `plain`, per phase; empty when it is right.
  function problems(scene: Scene, redacted: Buffer, plain: Buffer): string[] {
    const layout = layoutOf(scene, scene.rect);
    const capture = CAPTURES[scene.pane];
    const block = scene.block ?? 32;
    const outward = outwardRect(scene.rect, { width: capture.w, height: capture.h });
    const found: string[] = [];

    for (const [shot, [phase, frame]] of Object.entries(PHASES).entries()) {
      const box = mapped(layout, scene, scene.rect, frame);
      const k = box.w / scene.rect.w;

      if (box.w < 8 || box.h < 8) {
        found.push(`${phase}: the rect is not on the frame`);
        continue;
      }

      const inset = Math.ceil(k * 2) + 2;
      const whole = region(redacted, shot, inside(box, inset));
      const open = region(plain, shot, inside(box, inset));
      const diff = mean(whole.map((v, i) => Math.abs(v - open[i])));

      if (diff <= 6) found.push(`${phase}: the region matches the unredacted render (${diff.toFixed(1)})`);

      let sampled = 0;

      // The region is a grid of blocks anchored at the rounded rect; each is flat. (Five-pixel blocks are too small
      // to sample on the frame: the region check above stands for them.)
      for (let y = outward.y; y < outward.y + outward.h; y += block) {
        for (let x = outward.x; x < outward.x + outward.w; x += block) {
          const cell = mapped(
            layout,
            scene,
            { x, y, w: Math.min(block, outward.x + outward.w - x), h: Math.min(block, outward.y + outward.h - y) },
            frame
          );
          const core = inside(cell, inset);

          if (core.w < 3 || core.h < 3 || block < 16) continue;

          sampled++;

          const flat = spread(region(redacted, shot, core));

          if (flat > 10) found.push(`${phase}: block ${x},${y} is not flat (${flat})`);
        }
      }

      if (sampled === 0 && block >= 16) found.push(`${phase}: no block could be sampled`);

      // Clear of the scaler's reach (3 capture px each side of an edge) and of the outward rounding.
      const gap = Math.ceil(k * 4) + 4;
      const ring = ringDifference(redacted, plain, shot, box, gap);

      if (ring > 1.5) found.push(`${phase}: pixels outside the region changed (${ring.toFixed(1)})`);
    }

    return found;
  }

  describe.each(SCENES)('$name', (scene) => {
    let plain: Buffer;
    let redacted: Buffer;

    beforeAll(() => {
      plain = frames(layoutOf(scene, null));
      redacted = frames(layoutOf(scene, scene.rect));
    }, 120000);

    it('pixelates the mapped rect in every phase and leaves its surroundings alone', () => {
      expect(problems(scene, redacted, plain)).toEqual([]);
    });

    it('is caught when the redaction sits a block off', () => {
      const block = Math.max(scene.block ?? 32, 16);
      const shifted = { ...scene.rect, x: scene.rect.x + block };
      const wrong = frames(
        layoutOf(
          scene,
          shifted.x + shifted.w > CAPTURES[scene.pane].w ? { ...scene.rect, y: scene.rect.y - block } : shifted
        )
      );

      expect(problems(scene, wrong, plain).length).toBeGreaterThan(0);
    }, 120000);
  });
});
