import { describe, expect, it } from 'vitest';
import type { Filter, FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonRects, revealRect } from '@/core/layout/comparison-geometry';
import { comparisonWipe } from '@/core/layout/comparison-timeline';
import { fmt } from '@/core/motion/hermite';
import { comparisonGraph } from '@/editor/presets/layout-comparison';
import { assertPaneRedacted } from '@/editor/presets/layout-comparison-redact';
import { renderFilterGraph } from '@/editor/utils/filter-graph';

// The comparison wipe reveal: both panes share one rect, the after is composed over the before inside the pane
// (padded to twice its width, cropped at the edge, overlaid at pane size), and one overlay places the result.

const FRAME = { w: 1280, h: 720 };

function layout(
  overrides: Record<string, unknown> = {},
  panes: Record<string, unknown>[] = [{}, {}]
): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    reveal: 'wipe',
    orientation: 'landscape',
    duration: 4,
    hold: { at: 1.5, for: 2.4 },
    panes: [
      { source: 'a.webm', ...panes[0] },
      { source: 'b.webm', ...panes[1] },
    ],
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: FRAME.w,
    height: FRAME.h,
    fps: 30,
    duration: 6.4,
    self: 'cmp',
    sections: [],
    // Captures the size of the wipe pane: the wipe runs on the whole pane (the fitted area is its own test).
    sizes: [R, R].map(({ w, h }) => ({ w, h })),
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

const inputIndex: Record<string, number> = { cmp_0: 1, cmp_1: 2, cmp_mask_0: 3, cmp_mask_1: 4, cmp_mask_w: 5 };

function text(filter: Filter): string {
  if (filter.graph) return renderFilterGraph(filter.graph, text, (key) => inputIndex[key]);

  return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
}

function graphOf(chains: FilterGraphChain[]): string {
  return text({ type: 'graph', graph: chains } as Filter);
}

const R = revealRect(comparisonRects(layout({ reveal: undefined }), FRAME, 'landscape'));
const filtersOf = (chains: FilterGraphChain[], type: string) =>
  chains.flatMap((chain) => chain.filters.filter((f) => f.type === type).map((f) => String(f.value ?? '')));
const writer = (chains: FilterGraphChain[], label: string) => chains.find((c) => c.outputs?.includes(label));

// Every label upstream of `label`, `label` included.
function ancestors(chains: FilterGraphChain[], label: string, seen = new Set<string>()): Set<string> {
  if (seen.has(label)) return seen;

  seen.add(label);

  for (const input of writer(chains, label)?.inputs ?? []) ancestors(chains, input, seen);

  return seen;
}

describe('comparison wipe lowering', () => {
  it('a wipe overlays the after onto the before inside the pane', () => {
    const chains = comparisonGraph(layout(), env());
    const pads = filtersOf(chains, 'pad');
    const crops = filtersOf(chains, 'crop');
    const composite = chains.find((c) => c.inputs?.[1] === 'cmp_wa' && c.filters[0]?.type === 'overlay');
    const canvas = filtersOf(chains, 'overlay').filter((v) => v === `${R.x}:${R.y}:eof_action=repeat`);

    expect(pads).toContain(`w=${2 * R.w}:h=${R.h}:x=0:y=0`);
    expect(writer(chains, 'cmp_p1')).toBeDefined();
    expect(crops.some((v) => v.startsWith(`w=${R.w}:h=${R.h}:x='2*floor(`))).toBe(true);
    expect(composite).toBeDefined();
    expect(ancestors(chains, composite?.inputs?.[0] ?? '').has('cmp_p0')).toBe(true);
    expect(ancestors(chains, composite?.inputs?.[1] ?? '').has('cmp_p1')).toBe(true);
    expect(canvas).toHaveLength(1);
  });

  it('the sweep runs during the hold', () => {
    const l = layout();
    const wipe = comparisonWipe(l, 30);
    const chains = comparisonGraph(l, env());
    const crop = filtersOf(chains, 'crop').find((v) => v.includes('floor(')) ?? '';

    expect(wipe).toEqual({ at: 1.5, duration: 0.8 });
    expect(crop).toContain(`lt(t,${fmt(wipe?.at ?? 0)})`);
    expect(crop).toContain(`lt(t,${fmt((wipe?.at ?? 0) + (wipe?.duration ?? 0))})`);
    // Half-open: the divider, its keyline and the shadow are gone on the sweep's last instant, the poster time of a
    // short hold.
    expect(filtersOf(chains, 'overlay').filter((v) => v.endsWith(`enable='gte(t,1.5)*lt(t,2.3)'`))).toHaveLength(3);
    expect(filtersOf(chains, 'overlay').some((v) => v.includes('between('))).toBe(false);
    expect(filtersOf(chains, 'color').some((v) => v.startsWith(`c=0xFFFFFF@0.9:s=2x${R.h}`))).toBe(true);
  });

  it("wipe keeps each pane's redact chain first", () => {
    const rect = { x: 100, y: 60, w: 200, h: 120 };
    const chains = comparisonGraph(layout({}, [{ redact: [rect] }, {}]), env());
    const raw = chains.filter((c) => c.inputs?.includes('input:cmp_0'));
    const composite = chains.find((c) => c.inputs?.[1] === 'cmp_wa' && c.filters[0]?.type === 'overlay');
    const before = ancestors(chains, 'cmp_p0');

    expect(() => assertPaneRedacted(chains, 'input:cmp_0', 0)).not.toThrow();
    expect(raw).toHaveLength(1);
    expect(raw[0].filters[0].type).toBe('split');
    expect(before.has('cmp_r0')).toBe(true);
    expect(before.has('input:cmp_0')).toBe(true);
    expect(composite).toBeDefined();
    // The capture reaches the composite only through the redacted picture.
    expect(writer(chains, 'cmp_r0')).toBeDefined();
    expect(chains.filter((c) => c.inputs?.includes('cmp_r0')).every((c) => c.filters[0]?.type === 'trim')).toBe(true);
  });

  it('rounded corners mask the composed pane once', () => {
    const chains = comparisonGraph(layout({}, [{ radius: 12 }, { radius: 12 }]), env());
    const merges = chains.filter((c) => c.filters.some((f) => f.type === 'alphamerge'));
    const composite = chains.find((c) => c.inputs?.[1] === 'cmp_wa' && c.filters[0]?.type === 'overlay');
    const out = composite?.outputs?.[0] ?? '';

    expect(merges).toHaveLength(1);
    expect(ancestors(chains, merges[0].outputs?.[0] ?? '').has(out)).toBe(true);
    expect(filtersOf(chains, 'overlay').filter((v) => v === `${R.x}:${R.y}:eof_action=repeat`)).toHaveLength(1);
  });

  it('a spotlight is drawn once on a wipe', () => {
    const spotlight = { rect: [100, 100, 300, 200] };
    const count = (l: ComparisonLayout) => filtersOf(comparisonGraph(l, env()), 'drawbox').length;
    const wiped = count(layout({ spotlight }));
    const sideBySide = count(layout({ spotlight, reveal: 'side-by-side' }));

    expect(wiped).toBeGreaterThan(0);
    expect(wiped * 2).toBe(sideBySide);
  });

  it('a border is drawn once on a wipe', () => {
    const chains = comparisonGraph(layout({ geometry: { border: 2 } }), env());

    expect(filtersOf(chains, 'drawbox')).toHaveLength(1);
  });

  it('per-pane rects refuse a wipe', () => {
    const rects = [
      [10, 10, 100, 100],
      [20, 20, 100, 100],
    ];

    expect(() => comparisonGraph(layout({ focus: { rects } }), env())).toThrow(/comparison_wipe_rects/);
    expect(() => comparisonGraph(layout({ spotlight: { rects } }), env())).toThrow(/comparison_wipe_rects/);
    expect(() => comparisonGraph(layout({ outline: { rects } }), env())).toThrow(/comparison_wipe_rects/);
  });

  it('declared sizes that differ refuse a wipe', () => {
    const l = layout({}, [{ size: [1280, 720] }, { size: [1280, 800] }]);

    expect(() => comparisonGraph(l, env({ sizes: undefined }))).toThrow(/comparison_wipe_sizes/);
  });

  it('side by side is byte-identical', () => {
    const base = { reveal: undefined, hold: { at: 1.5, for: 2.4 }, spotlight: { rect: [100, 100, 300, 200] } };
    const panes = [{ radius: 12 }, { radius: 12 }];
    const without = graphOf(comparisonGraph(layout(base, panes), env()));

    expect(without).toContain('alphamerge');

    expect(graphOf(comparisonGraph(layout({ ...base, reveal: 'side-by-side' }, panes), env()))).toBe(without);
  });
});
