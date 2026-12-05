import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { comparisonOrientation, comparisonRects, type Size } from '@/core/layout/comparison-geometry';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { renderFilterGraph } from '@/editor/utils/filter-graph';

function layout(overrides: Record<string, unknown> = {}): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 4,
    panes: [{ source: 'a.webm' }, { source: 'b.webm' }],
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
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

const inputIndex: Record<string, number> = { cmp_0: 1, cmp_1: 2, cmp_mask_0: 3, cmp_mask_1: 4 };

function render(filter: Filter): string {
  if (filter.graph) return renderFilterGraph(filter.graph, render, (key) => inputIndex[key]);

  if (filter.values) {
    return `${filter.type}=${Object.entries(filter.values)
      .map(([k, v]) => `${k}=${v}`)
      .join(':')}`;
  }

  return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
}

function chainsOf(l: ComparisonLayout, e: LayoutEnv): string[] {
  return layoutToFilters(l, e).flatMap((f) => render(f).split(';'));
}

function graphOf(l: ComparisonLayout, e: LayoutEnv): string {
  return chainsOf(l, e).join(';');
}

const SIZES: (Size | null)[] = [
  { w: 1024, h: 768 },
  { w: 1024, h: 768 },
];
const env1024 = (overrides: Partial<LayoutEnv> = {}) => env({ sizes: SIZES, duration: 6, ...overrides });

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  from: number;
  to: number;
}

function boxesOf(graph: string): Box[] {
  const found = graph.matchAll(
    /drawbox=x=([\d.]+):y=([\d.]+):w=([\d.]+):h=([\d.]+):color=([^:]+):t=fill:enable='gte\(t,([\d.]+)\)\*lt\(t,([\d.]+)\)'/g
  );

  return [...found].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    w: Number(m[3]),
    h: Number(m[4]),
    color: m[5],
    from: Number(m[6]),
    to: Number(m[7]),
  }));
}

const FOCUS = { rect: [40, 600, 420, 120] };

describe('comparison focus lowering', () => {
  it('pushes into the focus rect with a smoothstep zoompan after the hold', () => {
    const g = graphOf(layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, focus: FOCUS }), env1024());

    expect(g).toMatch(/loop=loop=45:size=1:start=127.*zoompan=/s);
    expect(g).toContain('scale=2048:1536:flags=lanczos');
    expect(g).toContain(':d=1:s=592x444:fps=30');
    expect(g).toContain("x='80*");
    expect(g).toContain("y='906*");
    expect(g).toContain("z='1+(");
  });

  it('plays an overview pass before the focus pass', () => {
    const chains = chainsOf(
      layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, focus: { ...FOCUS, mode: 'overview-then-focus' } }),
      env1024()
    );
    const g = chains.join(';');

    expect(g.match(/split=2/g)).toHaveLength(2);
    expect(g.match(/concat=n=2:v=1:a=0/g)).toHaveLength(2);
    expect(g.match(/zoompan=/g)).toHaveLength(2);
    // The first leg is the plain chain: nothing between the split and the concat but the fit.
    const leg = chains.find((c) => c.startsWith('[cmp_s0a]'));

    expect(leg).toBeDefined();
    expect(leg).not.toContain('zoompan');
    expect(leg).not.toContain('loop=');
  });

  it('veils the pane around the spotlight rect during the hold only', () => {
    const g = graphOf(
      layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, spotlight: { rect: [40, 600, 420, 120] } }),
      env1024()
    );
    const boxes = boxesOf(g);
    const peak = boxes.filter((b) => b.color === '0x000000@0.5');

    expect(peak).toHaveLength(8);
    expect(Math.min(...boxes.map((b) => b.from))).toBe(4.2);
    expect(Math.max(...boxes.map((b) => b.to))).toBe(5.7);
    expect(peak.every((b) => b.from === 4.36 && b.to === 5.54)).toBe(true);
    // fade steps ramp up to the peak
    expect(boxes.some((b) => b.color.startsWith('0x000000@0.1666'))).toBe(true);
    expect(g.indexOf('drawbox')).toBeGreaterThan(g.lastIndexOf('overlay='));

    const rect = { x: 55, y: 499, w: 243, h: 69 };
    const first = peak.filter((b) => b.x < 600);

    expect(first.map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([
      { x: 32, y: 152, w: 592, h: 347 },
      { x: 32, y: 568, w: 592, h: 28 },
      { x: 32, y: 499, w: 23, h: 69 },
      { x: 298, y: 499, w: 326, h: 69 },
    ]);

    for (const b of first) {
      const apart = b.x + b.w <= rect.x || b.x >= rect.x + rect.w || b.y + b.h <= rect.y || b.y >= rect.y + rect.h;

      expect(apart).toBe(true);
    }
  });

  it('skips a veil with no area', () => {
    const g = graphOf(
      layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, spotlight: { rect: [40, 0, 420, 120] } }),
      env1024()
    );

    expect(boxesOf(g).filter((b) => b.color === '0x000000@0.5')).toHaveLength(6);
  });

  it('keeps panes static and rects mapped when zoompan is missing', () => {
    const warnings: string[] = [];
    const g = graphOf(
      layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, focus: FOCUS, spotlight: { rect: [40, 600, 420, 120] } }),
      env1024({ missing: new Set(['zoompan']), warn: (m) => warnings.push(m) })
    );

    expect(g).not.toContain('zoompan');
    expect(g).not.toContain('scale=2048');
    expect(boxesOf(g).filter((b) => b.color === '0x000000@0.5' && b.x < 600)[2]).toMatchObject({ x: 32, w: 23 });
    expect(warnings.some((m) => m.includes('zoompan'))).toBe(true);
  });

  it('keeps the panes unzoomed when the capture is too large to supersample', () => {
    for (const [sizes, size] of [
      [
        [
          { w: 9000, h: 6750 },
          { w: 9000, h: 6750 },
        ],
        undefined,
      ],
      [
        [null, null],
        [9000, 6750],
      ],
    ] as const) {
      const warnings: string[] = [];
      const panes = [{ source: 'a.webm' }, { source: 'b.webm' }].map((pane) => (size ? { ...pane, size } : pane));
      const g = graphOf(
        layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, focus: FOCUS, panes }),
        env({ sizes: sizes as unknown as (Size | null)[], duration: 6, warn: (m) => warnings.push(m) })
      );

      expect(g).not.toContain('zoompan');
      expect(g).not.toContain('scale=18000');
      expect(warnings.some((m) => /comparison_focus_unavailable.*9000x6750/.test(m))).toBe(true);
    }
  });

  it('still zooms the whole pane of a capture too large to supersample: frame pane supersamples the pane', () => {
    const warnings: string[] = [];
    const big = [
      { w: 9000, h: 6750 },
      { w: 9000, h: 6750 },
    ];
    const g = graphOf(
      layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, focus: { ...FOCUS, frame: 'pane' } }),
      env({ sizes: big, duration: 6, warn: (m) => warnings.push(m) })
    );

    expect(g).toContain('zoompan');
    expect(g).not.toContain('scale=18000');
    expect(warnings.some((m) => m.includes('comparison_focus_unavailable'))).toBe(false);
  });

  it('maps the spotlight through the zoom when both are set', () => {
    const g = graphOf(
      layout({ duration: 6, hold: { at: 4.2, for: 1.5 }, focus: FOCUS, spotlight: { rect: [40, 600, 420, 120] } }),
      env1024()
    );
    const peak = boxesOf(g).filter((b) => b.color === '0x000000@0.5' && b.x < 600);

    // The zoomed rect fills the pane width (592 wide); the left and right veils are empty.
    expect(peak.every((b) => b.w >= 1 && b.h >= 1)).toBe(true);
    expect(peak.length).toBeLessThan(4);
  });
});

describe('spotlight window under a focus zoom', () => {
  const spot = { rect: [40, 600, 420, 120] };
  const hold = { at: 4.2, for: 1.5 };

  it('draws the veil only while the zoom is full when focus.at and focus.until sit inside the hold', () => {
    const g = graphOf(
      layout({ duration: 6, hold, focus: { ...FOCUS, at: 4.5, until: 5 }, spotlight: spot }),
      env1024()
    );
    const boxes = boxesOf(g);

    expect(boxes.length).toBeGreaterThan(0);
    expect(Math.min(...boxes.map((b) => b.from))).toBe(4.5);
    expect(Math.max(...boxes.map((b) => b.to))).toBe(5);
  });

  it('keeps the whole hold when the zoom is full for all of it', () => {
    const g = graphOf(layout({ duration: 6, hold, focus: FOCUS, spotlight: spot }), env1024());
    const boxes = boxesOf(g);

    expect(Math.min(...boxes.map((b) => b.from))).toBe(4.2);
    expect(Math.max(...boxes.map((b) => b.to))).toBe(5.7);
  });

  it('skips the spotlight with one warning when the zoom is never full during the hold', () => {
    const warnings: string[] = [];
    const g = graphOf(
      layout({ duration: 6, hold, focus: { ...FOCUS, at: 5.8, until: 6 }, spotlight: spot }),
      env1024({ warn: (m) => warnings.push(m) })
    );

    expect(boxesOf(g)).toEqual([]);
    expect(warnings.filter((m) => m.includes('comparison_spotlight_unavailable'))).toHaveLength(1);
  });

  it('offsets the full-zoom window by the overview pass', () => {
    const g = graphOf(
      layout({
        duration: 6,
        hold,
        focus: { ...FOCUS, at: 4.5, until: 5, mode: 'overview-then-focus' },
        spotlight: spot,
      }),
      env1024()
    );
    const boxes = boxesOf(g);

    expect(Math.min(...boxes.map((b) => b.from))).toBe(10.5);
    expect(Math.max(...boxes.map((b) => b.to))).toBe(11);
  });
});

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');

describe('comparison focus lowering, real render', () => {
  let dir = '';
  const run = (...args: string[]) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...args]);
  const files = () => [join(dir, 'a b,c.mp4'), join(dir, 'b.mp4')];
  const frame = { w: 640, h: 360 };
  const sizes = [
    { w: 640, h: 480 },
    { w: 393, h: 851 },
  ];

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmp-focus-'));
    run('-f', 'lavfi', '-i', 'testsrc2=s=640x480:r=30:d=7', '-pix_fmt', 'yuv420p', join(dir, 'a b,c.mp4'));
    run('-f', 'lavfi', '-i', 'testsrc2=s=393x851:r=24:d=7', '-pix_fmt', 'yuv420p', join(dir, 'b.mp4'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const base = (overrides: Record<string, unknown>) =>
    layout({
      duration: 2,
      panes: files().map((source) => ({ source })),
      ...overrides,
    });

  // Each pane chain rendered alone, as one md5 per encoded (yuv420p) frame.
  const paneHashes = (l: ComparisonLayout, fps: number, tag: string): string[][] => {
    const { total } = comparisonTimeline(l, fps);
    const chains = chainsOf(l, env({ fps, width: frame.w, height: frame.h, duration: total, sizes })).filter(
      (chain) => !chain.includes('eof_action') && !chain.startsWith('null[')
    );
    const md5 = [0, 1].map((pane) => join(dir, `${tag}-${pane}-${fps}.md5`));
    const outputs = md5.flatMap((file, pane) => [
      '-map',
      `[cmp_p${pane}]`,
      '-t',
      String(total),
      '-pix_fmt',
      'yuv420p',
      '-f',
      'framemd5',
      file,
    ]);

    // Input 0 stands in for the section frame, so the panes read inputs 1 and 2.
    run('-i', files()[0], '-i', files()[0], '-i', files()[1], '-filter_complex', chains.join(';'), ...outputs);

    return md5.map((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line !== '' && !line.startsWith('#'))
        .map((line) => line.split(',').at(-1)?.trim() ?? '')
    );
  };

  const focus = { rect: [120, 140, 200, 120] };

  it.each([30, 25])('zooms during the hold window and nowhere else at %i fps', (fps) => {
    const hold = { at: 1, for: 0.5 };
    const zoomed = base({ hold, focus });
    const plain = base({ hold });
    const { total, holdStartFrame, holdFrames } = comparisonTimeline(zoomed, fps);
    const a = paneHashes(zoomed, fps, 'zoom');
    const b = paneHashes(plain, fps, 'plain');

    for (const [pane, stream] of a.entries()) {
      expect(stream).toHaveLength(Math.round(total * fps));
      const frozen = stream.slice(holdStartFrame, holdStartFrame + holdFrames + 1);

      expect(new Set(frozen).size).toBe(1);
      expect(frozen[0]).not.toBe(b[pane][holdStartFrame]);
    }
  });

  it('plays the plain overview pass, then the focus pass, for the summed length', () => {
    const fps = 30;
    const hold = { at: 1, for: 0.5 };
    const two = base({ hold, focus: { ...focus, mode: 'overview-then-focus' } });
    const plain = base({});
    const { total, overview, holdStartFrame, holdFrames } = comparisonTimeline(two, fps);
    const a = paneHashes(two, fps, 'ov');
    const b = paneHashes(plain, fps, 'ovplain');
    const shift = Math.round(overview * fps);

    expect(overview).toBe(2);

    for (const [pane, stream] of a.entries()) {
      expect(stream).toHaveLength(Math.round(total * fps));
      expect(stream.slice(0, shift)).toEqual(b[pane].slice(0, shift));

      const frozen = stream.slice(shift + holdStartFrame, shift + holdStartFrame + holdFrames + 1);

      expect(new Set(frozen).size).toBe(1);
      expect(frozen[0]).not.toBe(b[pane][holdStartFrame]);
    }
  });

  it('darkens the veiled region during the hold and leaves the rect and earlier frames alone', () => {
    const fps = 30;
    const hold = { at: 1, for: 1 };
    const rect = [200, 200, 100, 80];
    const veiled = base({ hold, spotlight: { rect } });
    const clear = base({ hold });
    const { total } = comparisonTimeline(veiled, fps);
    const [pane] = comparisonRects(veiled, frame, comparisonOrientation(veiled, sizes, frame));
    const plate = join(dir, 'plate.png');

    run('-f', 'lavfi', '-i', `color=c=white:s=${pane.w}x${pane.h}:d=1`, '-frames:v', '1', plate);

    const mean = (l: ComparisonLayout, n: number, x: number, y: number): number => {
      const text = graphOf(l, env({ fps, width: frame.w, height: frame.h, duration: total, sizes }));
      const out = execFileSync(
        ffmpeg,
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          `color=c=0x202020:s=${frame.w}x${frame.h}:r=${fps}:d=${total}`,
          '-i',
          files()[0],
          '-i',
          files()[1],
          '-filter_complex',
          `[0:v]${text},select=eq(n\\,${n}),crop=24:24:${x}:${y},scale=1:1:flags=area,format=rgb24[o]`,
          '-map',
          '[o]',
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-',
        ],
        { encoding: 'buffer' }
      );

      return out[0] + out[1] + out[2];
    };
    const inHold = 45;
    const veil = [pane.x + 20, pane.y + 6] as const;

    expect(mean(clear, inHold, ...veil)).toBeGreaterThan(40);
    expect(mean(veiled, inHold, ...veil)).toBeLessThan(mean(clear, inHold, ...veil) * 0.7);
    expect(mean(veiled, 5, ...veil)).toBe(mean(clear, 5, ...veil));
  });
});
