import { describe, expect, it } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import { comparisonGraph } from '@/editor/presets/layout-comparison';
import { assertPaneRedacted, redactedLegs, redactedSourceLegs } from '@/editor/presets/layout-comparison-redact';
import { RedactError } from '@/editor/presets/redact-chain';
import { RedactListSchema } from '@/schemas/redact.schemas';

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

  it('never takes the declared pane size as the capture size of a redaction', () => {
    const declared = layout({}, { redact: [RECT], size: [640, 480] });

    expect(() => comparisonGraph(declared, env({ sizes: undefined }))).toThrow(/\[redact_unavailable\]/);
    expect(() => comparisonGraph(declared, env({ sizes: [null, null] }))).toThrow(/\[redact_unavailable\]/);
  });

  it('clamps to the probed size, not to a smaller declared one', () => {
    const declared = layout({}, { redact: [{ x: 600, y: 440, w: 100, h: 100 }], size: [620, 460] });
    const chains = comparisonGraph(declared, env());

    expect(chains.some((c) => c.filters.some((f) => f.type === 'crop' && f.value === '40:40:600:440'))).toBe(true);
  });

  it.each(['self', 'cmp', '#336699'])('throws redact_unavailable for a pane whose source is %s', (source) => {
    const bare = layout({}, { redact: [RECT], source });

    expect(() => comparisonGraph(bare, env({ self: 'cmp' }))).toThrow(/\[redact_unavailable\]/);
  });

  it('throws redact_unavailable for a pane naming another section (a clip)', () => {
    const clip = layout({}, { redact: [RECT], source: 'shot' });
    const sections = [{ name: 'shot', type: 'project_video' }];

    expect(() => comparisonGraph(clip, env({ sections: sections as never }))).toThrow(/\[redact_unavailable\]/);
  });

  it('still skips a non-media pane with no redact', () => {
    const skipped = layout({}, { source: '#336699' });

    expect(() => comparisonGraph(skipped, env())).not.toThrow();
  });

  it('pixelates with an odd block size', () => {
    const chains = comparisonGraph(layout({ redactBlock: 5 }), env());
    const values = chains.flatMap((c) => c.filters.map((f) => String(f.value)));

    expect(values).toContain('40:24:flags=area');
    expect(values).toContain('200:120:flags=neighbor');
    expect(values).toContain('200:120:0:0');
  });

  it('accepts and rejects the same pane rects as the redact schema', () => {
    const rect = (over: Record<string, unknown>) => ({ x: 0, y: 0, w: 1, h: 1, ...over });
    const lists: unknown[] = [
      [],
      [rect({})],
      [rect({ x: -1 })],
      [rect({ y: -1 })],
      [rect({ w: 0 })],
      [rect({ h: 0 })],
      [rect({ x: 1.5 })],
      [rect({ w: 2.5 })],
      [rect({ extra: 1 })],
      [{ x: 0, y: 0, w: 1 }],
      [rect({ x: '3' })],
      Array.from({ length: 8 }, () => rect({})),
      Array.from({ length: 9 }, () => rect({})),
    ];

    for (const list of lists) {
      const pane = ComparisonLayoutSchema.safeParse({
        type: 'comparison',
        duration: 4,
        panes: [{ source: 'a.webm', redact: list }, { source: 'b.webm' }],
      });

      expect(pane.success, JSON.stringify(list)).toBe(RedactListSchema.safeParse(list).success);
    }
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

describe('redactedSourceLegs', () => {
  // The comparison's redact goes through the prefix-parameterized legs the walkthrough layout shares.
  it('gives the comparison pane the same chains as its cmp_r prefix', () => {
    const comparison = layout({ redactBlock: 24 });
    const size = SIZES[0];
    const legs = (picture: string): FilterGraphChain[] => [
      { inputs: [picture], filters: [{ type: 'null' }], outputs: ['leg'] },
    ];
    const site = { rects: [RECT], block: 24, size, prefix: 'cmp_r0_', picture: 'cmp_r0', owner: 'comparison pane 0' };

    expect(redactedLegs({ layout: comparison, index: 0, size, env: {} }, RAW, legs)).toEqual(
      redactedSourceLegs(site, RAW, legs)
    );
  });
});
