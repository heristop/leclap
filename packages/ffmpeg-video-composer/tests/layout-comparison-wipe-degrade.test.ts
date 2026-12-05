import { describe, expect, it } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import { sectionLayoutFilters, type LayoutEnv } from '@/editor/presets/layout';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import type { Size } from '@/core/layout/comparison-geometry';
import { comparisonGraph } from '@/editor/presets/layout-comparison';

// The comparison wipe (`layout.wipe`) where a build or a segment cannot draw its shadow and handle, and the schema
// of its options.

const FRAME = { w: 1280, h: 720 };
const SIZES: Size[] = [
  { w: 1280, h: 720 },
  { w: 1280, h: 720 },
];
const AT = 1.5;

function layout(wipe?: Record<string, unknown>, overrides: Record<string, unknown> = {}): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    reveal: 'wipe',
    orientation: 'landscape',
    duration: 4,
    hold: { at: AT, for: 2.4 },
    panes: [{ source: 'a.webm' }, { source: 'b.webm' }],
    ...(wipe ? { wipe } : {}),
    ...overrides,
  });
}

type Bag = Partial<Record<string, string>>;
type TestEnv = LayoutEnv & { inputs: Bag; scales: Bag; notes: string[] };

function env(overrides: Partial<LayoutEnv> = {}): TestEnv {
  const inputs: Bag = {};
  const scales: Bag = {};
  const notes: string[] = [];

  return {
    width: FRAME.w,
    height: FRAME.h,
    fps: 30,
    duration: 6.4,
    self: 'cmp',
    sections: [],
    sizes: SIZES,
    input: (key, source) => {
      inputs[key] = 'url' in source ? source.url : '';
      scales[key] = 'url' in source ? (source.scaleTo ?? '') : '';

      return `input:${key}`;
    },
    color: (c) => c.replace('#', '0x'),
    warn: (message) => notes.push(message),
    inputs,
    scales,
    notes,
    ...overrides,
  };
}

const values = (chains: FilterGraphChain[], type: string) =>
  chains.flatMap((chain) => chain.filters.filter((f) => f.type === type).map((f) => String(f.value ?? '')));
const writer = (chains: FilterGraphChain[], label: string) => chains.find((c) => c.outputs?.includes(label));

describe('comparison wipe degrades', () => {
  it('without fade: a plain divider, no shadow nor handle, and a note', () => {
    const e = env({ missing: new Set(['fade']) });
    const chains = comparisonGraph(layout({ handle: true }), e);

    expect(values(chains, 'fade')).toEqual([]);
    expect(Object.keys(e.inputs).filter((key) => key.startsWith('cmp_wipe'))).toEqual([]);
    expect(writer(chains, 'cmp_wd')).toBeDefined();
    expect(e.notes.filter((n) => n.startsWith('[comparison_wipe_degraded]'))).toHaveLength(1);
  });

  it('without extra inputs: the divider still fades, no shadow nor handle, and a note', () => {
    const e = env();
    const input = e.input;

    e.input = (key, source) => (key.startsWith('cmp_wipe') ? null : input(key, source));
    const chains = comparisonGraph(layout({ handle: true }), e);

    expect(writer(chains, 'cmp_wd')?.filters.some((f) => f.type === 'fade')).toBe(true);
    expect(chains.some((c) => c.inputs?.some((i) => i.startsWith('input:cmp_wipe')))).toBe(false);
    expect(e.notes.filter((n) => n.startsWith('[comparison_wipe_degraded]'))).toHaveLength(1);
  });

  it('a build without fade reaches the wipe as a missing filter', () => {
    const notes: string[] = [];
    const masks = {
      available: true,
      input: (key: string) => `input:${key}`,
      color: (c: string) => c,
      warn: (m: string) => notes.push(m),
      has: (filter: string) => filter !== 'fade',
    };

    sectionLayoutFilters({ name: 'cmp', layout: layout() }, {
      scale: '1280:720',
      fps: 30,
      duration: 6.4,
      masks,
      layout: { sizes: SIZES },
    } as never);

    expect(notes.filter((n) => n.startsWith('[comparison_wipe_degraded]'))).toHaveLength(1);
  });

  it('nothing to degrade, no note', () => {
    const e = env({ missing: new Set(['fade']) });

    comparisonGraph(layout({ shadow: false, divider: false }), e);

    expect(e.notes).toEqual([]);
  });
});

describe('comparison wipe schema', () => {
  it('takes from, duration, ease, divider, shadow and handle, and refuses the rest', () => {
    const parse = (wipe: unknown) => ComparisonLayoutSchema.safeParse({ ...layout(), wipe }).success;

    expect(
      parse({ from: 'top', duration: 1, ease: 'out', divider: { color: '#000000', width: 3 }, shadow: false })
    ).toBe(true);
    expect(parse({ divider: false, handle: true })).toBe(true);
    expect(parse({ from: 'up' })).toBe(false);
    expect(parse({ duration: 0 })).toBe(false);
    expect(parse({ ease: 'spring(100, 10)' })).toBe(false);
    expect(parse({ divider: true })).toBe(false);
    expect(parse({ speed: 2 })).toBe(false);
  });
});
