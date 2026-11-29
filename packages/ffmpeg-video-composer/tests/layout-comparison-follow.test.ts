import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { validateLayouts } from '@/services/layout-validation';

// Per-pane focus and the marks drawn on the capture (lineage C): each pane zooms on its own rect, a zoom may wait
// inside the hold and keep a padding around its rect, it may zoom the whole pane (letterbox included), and the
// spotlight veils and the outline may be drawn on the pane before the zoom, so they show for the whole hold and
// move with the picture.

const GEOMETRY = { padding: 24, gap: 32, top: 136, bottom: 134, letterbox: '#fef9f3' };

function layout(overrides: Record<string, unknown> = {}): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 6,
    hold: { at: 3, for: 7.3 },
    geometry: GEOMETRY,
    panes: [{ source: 'a.webm' }, { source: 'b.webm' }],
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 13.3,
    self: 'cmp',
    sections: [],
    sizes: [
      { w: 1000, h: 750 },
      { w: 1000, h: 750 },
    ],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

const inputIndex: Record<string, number> = { cmp_0: 1, cmp_1: 2 };

function render(filter: Filter): string {
  if (filter.graph) return renderFilterGraph(filter.graph, render, (key) => inputIndex[key]);

  if (filter.values) {
    return `${filter.type}=${Object.entries(filter.values)
      .map(([k, v]) => `${k}=${v}`)
      .join(':')}`;
  }

  return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
}

function chainsOf(l: ComparisonLayout, e: LayoutEnv = env()): string[] {
  return layoutToFilters(l, e).flatMap((f) => render(f).split(';'));
}

const paneChain = (chains: string[], pane: number) => chains.find((c) => c.endsWith(`[cmp_p${pane}]`)) ?? '';

const BEFORE = [24, 320, 400, 52];
const AFTER = [45, 345, 300, 90];

describe('comparison layout: per-pane focus, zoom delay and padding, pane frame, follow marks', () => {
  it('accepts per-pane rects, a delay, a padding, a pane frame, follow veils and an outline', () => {
    const parsed = ComparisonLayoutSchema.safeParse({
      type: 'comparison',
      duration: 6,
      panes: [{ source: 'a.webm' }, { source: 'b.webm' }],
      hold: { at: 3, for: 7.3 },
      focus: { rects: [BEFORE, AFTER], delay: 2, padding: 20, ramp: 0.65, scale: 1.9, frame: 'pane' },
      spotlight: { rects: [BEFORE, AFTER], follow: true, dim: 0.65, color: '#fef9f3' },
      outline: { rects: [BEFORE, AFTER], colors: ['#904233', '#904233'], thickness: 3 },
    });

    expect(parsed.success).toBe(true);
    const bare = ComparisonLayoutSchema.parse({
      type: 'comparison',
      duration: 6,
      hold: { at: 1, for: 2 },
      panes: [{ source: 'a.webm' }, { source: 'b.webm' }],
      focus: { ramp: 1 },
    });
    const found = validateLayouts({ sections: [{ name: 'c', type: 'color_background', layout: bare }] } as never);

    expect(found.map((e) => e.code)).toContain('comparison_rect_missing');
  });

  it('ramps a delayed zoom in and out inside the hold', () => {
    const zoom = comparisonTimeline(layout({ focus: { rect: BEFORE, ramp: 0.65, delay: 2 } }), 30).zoom;

    expect(zoom).toEqual({ at: 5.65, until: 9.65, ramp: 0.65 });
  });

  it('reports a zoom delay without a hold, and one that leaves no room for both ramps', () => {
    const codes = (l: ComparisonLayout) =>
      validateLayouts({ sections: [{ name: 'c', type: 'color_background', layout: l }] } as never).map((e) => e.code);

    expect(codes(layout({ hold: undefined, focus: { rect: BEFORE, delay: 1 } }))).toContain('comparison_focus_delay');
    expect(codes(layout({ focus: { rect: BEFORE, delay: 7, ramp: 0.65 } }))).toContain('comparison_focus_window');
    expect(codes(layout({ focus: { rect: BEFORE, delay: 2, ramp: 0.65 } }))).toEqual([]);
    expect(codes(layout({ hold: undefined, outline: { rects: [BEFORE, AFTER] } }))).toContain(
      'comparison_outline_needs_hold'
    );
  });

  it('zooms each pane on its own rect', () => {
    const chains = chainsOf(layout({ focus: { rects: [BEFORE, AFTER], scale: 1.9 } }));
    const xs = [0, 1].map((pane) => /x='(\d+)\*/.exec(paneChain(chains, pane))?.[1]);

    // focusView on 1000x750 at 1.9: before centre 224 -> vx 0; after centre 195 -> vx 0 too, so check y.
    const ys = [0, 1].map((pane) => /y='(\d+)\*/.exec(paneChain(chains, pane))?.[1]);

    expect(xs).toEqual(['0', '0']);
    expect(ys).toEqual([String(2 * 149), String(2 * 193)]);
  });

  it('stops the zoom where the rect and its padding fill the pane', () => {
    const wide = [100, 300, 400, 100];
    const padded = paneChain(chainsOf(layout({ focus: { rect: wide, scale: 4, padding: 20 } })), 0);
    const bare = paneChain(chainsOf(layout({ focus: { rect: wide, scale: 4 } })), 0);

    // 400 capture px are 240 pane px: 600 / (240 + 2 * 20) = 2.142857.
    expect(padded).toContain("z='1+(2.142857-1)*");
    expect(bare).toContain("z='1+(4-1)*");
  });

  it('zooms the whole pane, letterbox included, around the centre of the rect', () => {
    const mobile = env({
      sizes: [
        { w: 374, h: 812 },
        { w: 374, h: 812 },
      ],
    });
    const chain = paneChain(
      chainsOf(
        layout({
          orientation: 'landscape',
          focus: { rects: [BEFORE.map((n) => n / 3), AFTER.map((n) => n / 3)], scale: 1.9, frame: 'pane' },
        }),
        mobile
      ),
      0
    );

    expect(chain).toMatch(/scale=412:900:flags=lanczos,setsar=1,pad=1200:900:394:0:0xfef9f3,.*zoompan=/);
    expect(chain).toContain(':d=1:s=600x450:fps=30');
    expect(chain).toContain("x='clip(iw/2+(");
    expect(chain).not.toMatch(/zoompan=[^,]*,setsar=1,pad=/);
  });

  it('draws the follow veils and the outline on the pane before the zoom, for the whole hold', () => {
    const chains = chainsOf(
      layout({
        focus: { rects: [BEFORE, AFTER], scale: 1.9, frame: 'pane', delay: 2, ramp: 0.65 },
        spotlight: { rects: [BEFORE, AFTER], follow: true, dim: 0.65, color: '#fef9f3' },
        outline: { rects: [BEFORE, AFTER], colors: ['#904233', '#904233'], thickness: 3 },
      })
    );
    const before = paneChain(chains, 0);
    const enable = "enable='between(t,3,10.3)'";

    // 1000x750 in a 600x450 pane at 0.6, doubled: the rect is 28,384 480x62.
    expect(before).toContain(`drawbox=x=0:y=0:w=1200:h=384:color=0xfef9f3@0.65:t=fill:${enable}`);
    expect(before).toContain(`drawbox=x=0:y=446:w=1200:h=454:color=0xfef9f3@0.65:t=fill:${enable}`);
    expect(before).toContain(`drawbox=x=0:y=384:w=28:h=62:color=0xfef9f3@0.65:t=fill:${enable}`);
    expect(before).toContain(`drawbox=x=508:y=384:w=692:h=62:color=0xfef9f3@0.65:t=fill:${enable}`);
    expect(before).toContain(`drawbox=x=28:y=384:w=480:h=62:color=0x904233:t=6:${enable}`);
    expect(before.lastIndexOf('drawbox')).toBeLessThan(before.indexOf('zoompan'));

    const composed = chains.find((c) => c.startsWith('[cmp_o0]')) ?? '';

    expect(composed).not.toContain('drawbox');
  });

  it('draws the follow marks after the fit when nothing zooms', () => {
    const chain = paneChain(
      chainsOf(
        layout({
          outline: { rects: [BEFORE, AFTER], thickness: 3 },
          panes: [{ source: 'a.webm', accent: '#ff0000' }, { source: 'b.webm' }],
        })
      ),
      0
    );

    expect(chain).toMatch(
      /pad=600:450:0:0:0xfef9f3,.*drawbox=x=14:y=192:w=240:h=31:color=0xff0000:t=3:enable='between\(t,3,10.3\)'/
    );
  });
});

describe('comparison follow marks on a letterboxed capture', () => {
  it('maps a capture rect through the scaled picture, each axis by its own even-rounded size', () => {
    // 374x812 in 600x450: the picture is 206x450 at x 197, so 343 capture px are 343 * 206 / 374 = 189 pane px.
    const chain = paneChain(
      chainsOf(
        layout({
          orientation: 'landscape',
          outline: { rects: [[16, 330, 343, 33], AFTER.map((n) => n / 3)], thickness: 3 },
        }),
        env({
          sizes: [
            { w: 374, h: 812 },
            { w: 374, h: 812 },
          ],
        })
      ),
      0
    );

    expect(chain).toContain('drawbox=x=206:y=183:w=189:h=18:');
  });
});

describe('comparison follow marks that round to nothing', () => {
  it('draws no outline for a rect under a pixel on the pane (drawbox reads w=0 as the whole frame)', () => {
    const chain = paneChain(chainsOf(layout({ outline: { rects: [[10, 10, 0.4, 0.4], AFTER], thickness: 3 } })), 0);

    expect(chain).not.toContain('drawbox');
  });
});

describe('comparison follow marks without the filters they need', () => {
  const marked = layout({
    focus: { rects: [BEFORE, AFTER], scale: 1.9, frame: 'pane', delay: 2, ramp: 0.65 },
    outline: { rects: [BEFORE, AFTER], colors: ['#904233', '#904233'], thickness: 3 },
  });

  it('keeps the outline on the unzoomed pane when zoompan is missing', () => {
    const warnings: string[] = [];
    const chain = paneChain(chainsOf(marked, env({ missing: new Set(['zoompan']), warn: (m) => warnings.push(m) })), 0);

    expect(chain).not.toContain('zoompan');
    expect(chain).toMatch(/pad=600:450:0:0:0xfef9f3,loop=.*,drawbox=x=14:y=192:w=240:h=31:color=0x904233:t=3:/);
    expect(warnings.some((w) => w.includes('comparison_focus_unavailable'))).toBe(true);
  });

  it('draws no mark and says so when drawbox is missing', () => {
    const warnings: string[] = [];
    const chains = chainsOf(marked, env({ missing: new Set(['drawbox']), warn: (m) => warnings.push(m) }));

    expect(chains.join(';')).not.toContain('drawbox');
    expect(warnings.some((w) => w.includes('comparison_marks_unavailable'))).toBe(true);
  });
});

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');

describe('comparison follow marks, real render', () => {
  let dir = '';
  const run = (...args: string[]) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...args]);

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmp-follow-'));
    run('-f', 'lavfi', '-i', 'color=c=white:s=1000x750:r=30:d=8', '-pix_fmt', 'yuv420p', join(dir, 'a.mp4'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // The red of the outline at frame n, in a 4x4 block at (x, y) of the composed frame.
  const redAt = (l: ComparisonLayout, n: number, x: number, y: number): number => {
    const e = env({ duration: comparisonTimeline(l, 30).total });
    const text = chainsOf(l, e).join(';');
    const out = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=0xfef9f3:s=1280x720:r=30:d=${e.duration}`,
        '-i',
        join(dir, 'a.mp4'),
        '-i',
        join(dir, 'a.mp4'),
        '-filter_complex',
        `[0:v]${text},select=eq(n\\,${n}),crop=4:4:${x}:${y},scale=1:1:flags=area,format=rgb24[o]`,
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

    return out[0] - out[2];
  };

  it('shows the outline unzoomed before the delay and moved by the zoom once it is full', () => {
    const l = layout({
      duration: 3,
      hold: { at: 1, for: 3 },
      focus: { rects: [BEFORE, AFTER], scale: 1.9, frame: 'pane', delay: 1, ramp: 0.5 },
      outline: { rects: [BEFORE, AFTER], colors: ['#ff0000', '#ff0000'], thickness: 3 },
      panes: [{ source: join(dir, 'a.mp4') }, { source: join(dir, 'a.mp4') }],
    });
    // Unzoomed, the bottom edge of the before outline is pane rows 220..222 (frame 356..358), x 24 + 14..254.
    const unzoomedEdge = [24 + 100, 136 + 220] as const;

    expect(redAt(l, 10, ...unzoomedEdge)).toBeLessThan(20);
    expect(redAt(l, 40, ...unzoomedEdge)).toBeGreaterThan(80);
    // At full zoom (frame 80: 1 + 1 + 0.5 s = 2.5 s, until 3.5 s) the edge has moved.
    expect(redAt(l, 80, ...unzoomedEdge)).toBeLessThan(20);
  });
});
