import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter, FilterGraphChain } from '@/core/types';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { comparisonOrientation, comparisonRects } from '@/core/layout/comparison-geometry';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonGraph } from '@/editor/presets/layout-comparison';
import { assertPaneRedacted } from '@/editor/presets/layout-comparison-redact';
import { RedactError } from '@/editor/presets/redact-chain';

// A comparison pane's `redact` is lowered on the pane's own chain, in capture pixels, before trim, slow motion, fit,
// zoom and hold: the pane's raw capture stream is read by the redact chain and by nothing else.

const RECT = { x: 100, y: 60, w: 200, h: 120 };
const SIZES = [
  { w: 640, h: 480 },
  { w: 640, h: 480 },
];

function layout(overrides: Record<string, unknown> = {}, pane0: Record<string, unknown> = { redact: [RECT] }) {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 4,
    panes: [{ source: 'a.webm', ...pane0 }, { source: 'b.webm' }],
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 4,
    self: 'cmp',
    sections: [],
    sizes: SIZES,
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

const RAW = 'input:cmp_0';
const types = (chain: FilterGraphChain): string[] => chain.filters.map((f) => f.type);
const index = (chains: FilterGraphChain[], type: string): number => chains.findIndex((c) => types(c).includes(type));
const readers = (chains: FilterGraphChain[], label: string) => chains.filter((c) => c.inputs?.includes(label));

describe('comparison pane redact', () => {
  it('starts the pane chain with the redact, before the first trim, scale and fit', () => {
    const chains = comparisonGraph(layout(), env());
    const first = readers(chains, RAW);

    expect(first).toHaveLength(1);
    expect(types(first[0])).toEqual(['split']);
    expect(chains.indexOf(first[0])).toBeLessThan(index(chains, 'trim'));
    expect(chains.indexOf(first[0])).toBeLessThan(index(chains, 'scale'));

    const trim = chains.find((c) => types(c).includes('trim'));

    expect(trim?.inputs).toEqual(['cmp_r0']);
    expect(chains.some((c) => c.outputs?.includes('cmp_r0'))).toBe(true);
    expect(chains.some((c) => c.filters.some((f) => f.type === 'overlay' && f.value === '100:60'))).toBe(true);
  });

  it('names the pixelation by the layout block, default 16', () => {
    const scales = (chains: FilterGraphChain[]) =>
      chains.flatMap((c) => c.filters.filter((f) => String(f.value).includes('flags=area')).map((f) => f.value));

    expect(scales(comparisonGraph(layout(), env()))).toEqual(['13:8:flags=area']);
    expect(scales(comparisonGraph(layout({ redactBlock: 40 }), env()))).toEqual(['5:3:flags=area']);
  });

  it('keeps the redact before the zoom and the hold', () => {
    const chains = comparisonGraph(
      layout({ hold: { at: 2, for: 1 }, focus: { rect: [120, 80, 100, 60], at: 2, ramp: 0.5 } }),
      env()
    );
    const redact = chains.indexOf(readers(chains, RAW)[0]);

    expect(index(chains, 'zoompan')).toBeGreaterThan(redact);
    expect(index(chains, 'loop')).toBeGreaterThan(redact);
    expect(readers(chains, RAW)).toHaveLength(1);
  });

  it('redacts once for the plain and the zoomed pass of overview-then-focus', () => {
    const chains = comparisonGraph(
      layout({
        hold: { at: 2, for: 1 },
        focus: { rect: [120, 80, 100, 60], at: 2, ramp: 0.5, mode: 'overview-then-focus' },
      }),
      env()
    );

    expect(readers(chains, RAW)).toHaveLength(1);
    expect(readers(chains, 'cmp_r0')).toHaveLength(1);
    expect(types(readers(chains, 'cmp_r0')[0])).toContain('trim');
  });

  it('gives each pane its own redact pads', () => {
    const chains = comparisonGraph(
      ComparisonLayoutSchema.parse({
        type: 'comparison',
        duration: 4,
        panes: [
          { source: 'a.webm', redact: [RECT] },
          { source: 'b.webm', redact: [RECT] },
        ],
      }),
      env()
    );
    const outputs = chains.flatMap((c) => c.outputs ?? []);

    expect(new Set(outputs).size).toBe(outputs.length);
    expect(readers(chains, RAW)).toHaveLength(1);
    expect(readers(chains, 'input:cmp_1')).toHaveLength(1);
  });

  it('emits the same chains for a pane with no redact, an empty list or none', () => {
    const none = layout({}, {});
    const empty = layout({}, { redact: [] });
    const plain = JSON.stringify(comparisonGraph(none, env()));

    expect(JSON.stringify(comparisonGraph(empty, env()))).toBe(plain);
    expect(plain).not.toContain('flags=neighbor');
  });

  it('throws redact_unavailable when the capture size is unknown', () => {
    expect(() => comparisonGraph(layout(), env({ sizes: undefined }))).toThrow(/\[redact_unavailable\]/);
  });

  it('takes the capture size of the pane when the probe has none', () => {
    const chains = comparisonGraph(layout({}, { redact: [RECT], size: [640, 480] }), env({ sizes: undefined }));

    expect(readers(chains, RAW)).toHaveLength(1);
  });

  it('throws redact_unavailable when split is absent from the build', () => {
    expect(() => comparisonGraph(layout(), env({ missing: new Set(['split']) }))).toThrow(/\[redact_unavailable\]/);
  });

  it('throws redact_outside_capture for a rect past the capture', () => {
    const outside = layout({}, { redact: [{ x: 640, y: 0, w: 20, h: 20 }] });

    expect(() => comparisonGraph(outside, env())).toThrow(/\[redact_outside_capture\]/);
  });

  it('clamps a rect that partly overlaps the capture', () => {
    const edge = layout({}, { redact: [{ x: 600, y: 440, w: 100, h: 100 }] });
    const chains = comparisonGraph(edge, env());

    expect(chains.some((c) => c.filters.some((f) => f.type === 'crop' && f.value === '40:40:600:440'))).toBe(true);
  });
});

// Every pane option that touches the source, each with a redact: the raw stream stays behind the redact chain.
const OPTIONS: Record<string, Record<string, unknown>> = {
  plain: {},
  trim: { panes: [{ source: 'a.webm', redact: [RECT], trim: { from: 1.2 } }, { source: 'b.webm' }] },
  slowmo: { slowmo: { at: 0.5, span: 1, factor: 0.5 } },
  hold: { hold: { at: 2, for: 1 } },
  zoom: { hold: { at: 2, for: 1 }, focus: { rect: [120, 80, 100, 60], at: 2, ramp: 0.5 } },
  'zoom on the pane': { hold: { at: 2, for: 1 }, focus: { rect: [120, 80, 100, 60], frame: 'pane' } },
  'zoom with a delay': { hold: { at: 2, for: 1 }, focus: { rect: [120, 80, 100, 60], delay: 0.4 } },
  'overview then focus': {
    hold: { at: 2, for: 1 },
    focus: { rect: [120, 80, 100, 60], at: 2, ramp: 0.5, mode: 'overview-then-focus' },
  },
  spotlight: { hold: { at: 2, for: 1 }, spotlight: { rect: [120, 80, 100, 60] } },
  'following spotlight': {
    hold: { at: 2, for: 1 },
    focus: { rect: [120, 80, 100, 60] },
    spotlight: { rect: [120, 80, 100, 60], follow: true },
  },
  outline: {
    outline: {
      rects: [
        [120, 80, 100, 60],
        [120, 80, 100, 60],
      ],
    },
  },
  radius: {
    panes: [
      { source: 'a.webm', redact: [RECT], radius: 16 },
      { source: 'b.webm', radius: 16 },
    ],
  },
  cover: { panes: [{ source: 'a.webm', redact: [RECT], fit: 'cover' }, { source: 'b.webm' }] },
  everything: {
    panes: [
      { source: 'a.webm', redact: [RECT], trim: { from: 0.5 }, radius: 12 },
      { source: 'b.webm', radius: 12 },
    ],
    hold: { at: 2, for: 1 },
    slowmo: { at: 0.5, span: 1, factor: 0.5 },
    focus: { rect: [120, 80, 100, 60], at: 2, ramp: 0.5, mode: 'overview-then-focus' },
    spotlight: { rect: [120, 80, 100, 60], follow: true },
    outline: {
      rects: [
        [120, 80, 100, 60],
        [120, 80, 100, 60],
      ],
    },
  },
};

describe('comparison pane redact guard', () => {
  it.each(Object.entries(OPTIONS))('reads the raw stream only through the redact chain: %s', (_name, options) => {
    const chains = comparisonGraph(layout({ duration: 4, ...options }), env({ input: (key) => `input:${key}` }));

    expect(readers(chains, RAW)).toHaveLength(1);
    expect(types(readers(chains, RAW)[0])).toEqual(['split']);
    expect(() => assertPaneRedacted(chains, RAW, 0)).not.toThrow();
  });

  const good = (): FilterGraphChain[] => comparisonGraph(layout(), env());

  it('refuses a chain that reads the raw stream outside the redact', () => {
    const leak: FilterGraphChain = { inputs: [RAW], filters: [{ type: 'scale', value: '10:10' }], outputs: ['leak'] };

    expect(() => assertPaneRedacted([...good(), leak], RAW, 0)).toThrow(RedactError);
    expect(() => assertPaneRedacted([...good(), leak], RAW, 0)).toThrow(/\[redact_unavailable\]/);
  });

  it('refuses a pane whose raw stream is read without a redact chain', () => {
    const bare: FilterGraphChain[] = [{ inputs: [RAW], filters: [{ type: 'trim', value: 'start=0' }], outputs: ['x'] }];

    expect(() => assertPaneRedacted(bare, RAW, 0)).toThrow(/\[redact_unavailable\]/);
  });

  it('refuses a graph that never reads the raw stream', () => {
    expect(() => assertPaneRedacted([], RAW, 0)).toThrow(/\[redact_unavailable\]/);
  });

  it('refuses a redact whose output is not what the pane goes on to read', () => {
    const broken = good().map((c) => ({ ...c, outputs: c.outputs?.map((o) => (o === 'cmp_r0' ? 'other' : o)) }));

    expect(() => assertPaneRedacted(broken, RAW, 0)).toThrow(/\[redact_unavailable\]/);
  });
});

// Review focus: a zoom in overview-then-focus mode over a redacted rect, through real FFmpeg. The redact rect holds the
// capture's centre and the zoom's target, so the pane centre shows pixelated source at every moment: the overview
// pass, the ramp, the hold and after. With block 64 (the rect starts on x = 72, so the blocks are 72-136, ..., 264-328,
// 328-392 and a pane-centre sample stays in one of them while the zoom drifts) each sample must be flat, and it must
// differ from the same render with no redact.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 10;
const BIG = { x: 72, y: 60, w: 384, h: 300 };
const PROBED = { w: 640, h: 480 };

describe('comparison pane redact, real render', () => {
  let dir = '';
  const files = () => [join(dir, 'a.mp4'), join(dir, 'b.mp4')];
  const run = (...args: string[]) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...args]);

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmp-redact-'));

    for (const file of ['a.mp4', 'b.mp4']) {
      run(
        '-f',
        'lavfi',
        '-i',
        'testsrc2=s=640x480:r=25:d=2,noise=alls=80:allf=t',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '8',
        join(dir, file)
      );
    }
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const lowered = (redact: boolean): ComparisonLayout =>
    ComparisonLayoutSchema.parse({
      type: 'comparison',
      duration: 2,
      redactBlock: 64,
      hold: { at: 1, for: 1 },
      focus: { rect: [200, 150, 160, 120], at: 1, until: 2, ramp: 0.5, mode: 'overview-then-focus' },
      panes: [{ source: files()[0], ...(redact ? { redact: [BIG] } : {}) }, { source: files()[1] }],
    });

  function frames(redact: boolean): Buffer {
    const l = lowered(redact);
    const { total } = comparisonTimeline(l, FPS);
    const inputIndex: Record<string, number> = { cmp_0: 1, cmp_1: 2 };
    const text = (filter: Filter): string => {
      if (filter.graph) return renderFilterGraph(filter.graph, text, (key) => inputIndex[key]);

      return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
    };
    const graph = layoutToFilters(l, env({ fps: FPS, width: FRAME.w, height: FRAME.h, duration: total }))
      .map(text)
      .join(',');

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
        `[0:v]${graph}`,
        '-t',
        String(total),
        '-pix_fmt',
        'gray',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 29 }
    );
  }

  function patch(video: Buffer, at: number, centre: { x: number; y: number }): number[] {
    const size = FRAME.w * FRAME.h;
    const base = Math.round(at * FPS) * size;
    const values: number[] = [];

    for (let y = centre.y - 3; y < centre.y + 3; y++) {
      for (let x = centre.x - 3; x < centre.x + 3; x++) values.push(video[base + y * FRAME.w + x]);
    }

    return values;
  }

  const spread = (values: number[]): number => Math.max(...values) - Math.min(...values);

  it('pixelates the pane centre in the overview pass, the ramp, the hold and after', () => {
    const l = lowered(true);
    const timeline = comparisonTimeline(l, FPS);
    const sizes = [PROBED, PROBED];
    const [pane] = comparisonRects(l, FRAME, comparisonOrientation(l, sizes, FRAME));
    const centre = { x: Math.round(pane.x + pane.w / 2), y: Math.round(pane.y + pane.h / 2) };
    const zoom = timeline.zoom as { at: number; until: number; ramp: number };
    const phases: Record<string, number> = {
      overview: timeline.overview / 2,
      ramp: timeline.overview + zoom.at - zoom.ramp / 2,
      hold: timeline.overview + (zoom.at + zoom.until) / 2,
      after: timeline.total - 0.2,
    };
    const redacted = frames(true);
    const plain = frames(false);

    for (const [phase, at] of Object.entries(phases)) {
      const own = patch(redacted, at, centre);
      const open = patch(plain, at, centre);
      const diff = own.reduce((sum, v, i) => sum + Math.abs(v - open[i]), 0) / own.length;

      expect(spread(own), `${phase}: flat`).toBeLessThanOrEqual(6);
      expect(spread(open), `${phase}: the source has detail here`).toBeGreaterThan(30);
      expect(diff, `${phase}: differs from the unredacted render`).toBeGreaterThan(8);
    }
  }, 120000);
});
