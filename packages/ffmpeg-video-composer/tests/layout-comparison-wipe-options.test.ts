import { describe, expect, it } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonRects, revealRect } from '@/core/layout/comparison-geometry';
import { wipeFades, wipeLook } from '@/core/layout/comparison-wipe-options';
import { comparisonGraph } from '@/editor/presets/layout-comparison';
import { parseSpriteUrl } from '@/editor/presets/fx-sprites';
import { parseTraceUrl } from '@/editor/presets/path-raster';
import { decodeCommands } from '@/editor/presets/path-svg';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';

// The options of the comparison wipe (`layout.wipe`): the edge it enters from, its timing and ease, and the divider,
// the shadow and the handle that ride the edge, each fading in and out with the sweep.

const FRAME = { w: 1280, h: 720 };
const AT = 1.5;
const SWEEP = 0.8;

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
    // Captures the size of the wipe pane: the wipe runs on the whole pane (the fitted area is its own test).
    sizes: [R, R].map(({ w, h }) => ({ w, h })),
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

const R = revealRect(comparisonRects(layout(undefined, { reveal: undefined }), FRAME, 'landscape'));
const values = (chains: FilterGraphChain[], type: string) =>
  chains.flatMap((chain) => chain.filters.filter((f) => f.type === type).map((f) => String(f.value ?? '')));
const writer = (chains: FilterGraphChain[], label: string) => chains.find((c) => c.outputs?.includes(label));
// The quoted expression of `key` in a filter value (`x='…'`).
const quoted = (value: string, key: string) => new RegExp(`${key}='([^']*)'`).exec(value)?.[1] ?? '';
const edgeCrop = (chains: FilterGraphChain[]) => values(chains, 'crop').find((v) => v.includes('floor(')) ?? '';
const at = (expr: string, t: number) => evaluateExpr(expr, { t });

describe('comparison wipe direction', () => {
  it('from right (the default) sweeps the edge right to left along x', () => {
    const chains = comparisonGraph(layout(), env());
    const x = quoted(edgeCrop(chains), 'x');

    expect(values(chains, 'pad')).toContain(`w=${2 * R.w}:h=${R.h}:x=0:y=0`);
    expect([at(x, AT), at(x, AT + SWEEP / 2), at(x, AT + SWEEP)]).toEqual([R.w, R.w / 2, 0]);
    expect(values(chains, 'overlay').some((v) => v.startsWith(`x='${x}':y=0`))).toBe(true);
  });

  it('from left uncovers the after from the left edge', () => {
    const chains = comparisonGraph(layout({ from: 'left' }), env());
    const x = quoted(edgeCrop(chains), 'x');

    expect(values(chains, 'pad')).toContain(`w=${2 * R.w}:h=${R.h}:x=${R.w}:y=0`);
    expect([at(x, AT), at(x, AT + SWEEP)]).toEqual([0, R.w]);
    expect(values(chains, 'overlay').some((v) => v.startsWith(`x='${x}-${R.w}':y=0`))).toBe(true);
  });

  it('from bottom sweeps along y, bottom to top', () => {
    const chains = comparisonGraph(layout({ from: 'bottom' }), env());
    const crop = edgeCrop(chains);
    const y = quoted(crop, 'y');

    expect(values(chains, 'pad')).toContain(`w=${R.w}:h=${2 * R.h}:x=0:y=0`);
    expect(crop.startsWith(`w=${R.w}:h=${R.h}:x=0:y='`)).toBe(true);
    expect([at(y, AT), at(y, AT + SWEEP)]).toEqual([R.h, 0]);
    expect(values(chains, 'overlay').some((v) => v.startsWith(`x=0:y='${y}'`))).toBe(true);
  });

  it('from top uncovers the after from the top edge', () => {
    const chains = comparisonGraph(layout({ from: 'top' }), env());
    const y = quoted(edgeCrop(chains), 'y');

    expect(values(chains, 'pad')).toContain(`w=${R.w}:h=${2 * R.h}:x=0:y=${R.h}`);
    expect([at(y, AT), at(y, AT + SWEEP)]).toEqual([0, R.h]);
    expect(values(chains, 'overlay').some((v) => v.startsWith(`x=0:y='${y}-${R.h}'`))).toBe(true);
  });
});

describe('comparison wipe ease', () => {
  // Progress a quarter of the way through the sweep, as the share of the pane the after covers.
  const quarter = (ease?: string) => {
    const x = quoted(edgeCrop(comparisonGraph(layout(ease ? { ease } : undefined), env())), 'x');

    return 1 - (at(x, AT + SWEEP / 4) ?? 0) / R.w;
  };

  it('in-out (the default) is the cubic ease in and out it always was', () => {
    expect(quarter()).toBeCloseTo(0.0625, 2);
    expect(quarter('in-out')).toBe(quarter());
  });

  it('out starts fast and settles; linear moves evenly', () => {
    expect(quarter('out')).toBeCloseTo(1 - 0.75 ** 3, 2);
    expect(quarter('linear')).toBeCloseTo(0.25, 2);
  });

  it('wipe.duration sets the sweep, at most half the hold', () => {
    const x = quoted(edgeCrop(comparisonGraph(layout({ duration: 0.5 }), env())), 'x');
    const long = quoted(edgeCrop(comparisonGraph(layout({ duration: 5 }), env())), 'x');

    expect(at(x, AT + 0.5)).toBe(0);
    expect(at(x, AT + 0.25)).toBe(R.w / 2);
    expect(at(long, AT + 1.2)).toBe(0);
    expect(at(long, AT + 0.6)).toBe(R.w / 2);
  });
});

describe('comparison wipe divider, shadow and handle', () => {
  const divider = (chains: FilterGraphChain[]) => writer(chains, 'cmp_wd');

  it('the divider fades in over 3 frames and out over the last 4, inside a half-open window', () => {
    const chains = comparisonGraph(layout(), env());
    const fades = divider(chains)
      ?.filters.filter((f) => f.type === 'fade')
      .map((f) => f.value);

    expect(fades).toEqual([`t=in:st=1.5:d=0.1:alpha=1`, `t=out:st=2.166667:d=0.133333:alpha=1`]);
    // The keyline, the divider and the shadow (the handle is off by default).
    expect(values(chains, 'overlay').filter((v) => v.endsWith(`enable='gte(t,1.5)*lt(t,2.3)'`)).length).toBe(3);
  });

  it('a short sweep shares its frames between the fades', () => {
    expect(wipeFades({ duration: 0.1 }, 30)).toEqual({ in: 0.042857, out: 0.057143 });
    expect(wipeFades({ duration: 0.8 }, 30)).toEqual({ in: 0.1, out: 0.133333 });
  });

  it('the divider is white at 0.9, 2 px at 720p and 3 px at 1080p, or the authored colour and width', () => {
    const color = (l: ComparisonLayout, e = env()) =>
      values(comparisonGraph(l, e), 'color').find((v) => v.includes('@0.9:')) ?? '';

    expect(color(layout())).toMatch(new RegExp(`^c=0xFFFFFF@0\\.9:s=2x${R.h}:`));
    expect(wipeLook(layout(), { w: 1920, h: 1080 }).divider?.width).toBe(3);
    expect(color(layout({ divider: { color: '#FF0000', width: 4 } }))).toMatch(/^c=0xFF0000@0\.9:s=4x/);
    expect(color(layout({ from: 'top' }))).toMatch(new RegExp(`^c=0xFFFFFF@0\\.9:s=${R.w}x2:`));
  });

  it('divider false draws no divider', () => {
    const chains = comparisonGraph(layout({ divider: false }), env());

    expect(divider(chains)).toBeUndefined();
    expect(wipeLook(layout({ divider: false }), FRAME).divider).toBeNull();
  });

  it('the shadow is on by default: a soft black band under the after, fading with the sweep', () => {
    const e = env();
    const chains = comparisonGraph(layout(), e);
    const sprite = parseSpriteUrl(e.inputs.cmp_wipe_shadow ?? '');
    const shadow = chains.find((c) => c.inputs?.includes('input:cmp_wipe_shadow'));

    // A thin sprite stretched along the edge: the band is the same all along it.
    expect(sprite).toMatchObject({ kind: 'band', color: '000000', peak: 0.16, tilt: 0, w: 60, h: 2 });
    expect(e.scales.cmp_wipe_shadow).toBe(`60:${R.h}`);
    expect(shadow?.filters.map((f) => f.type)).toEqual(['fps', 'fade', 'fade']);
    // Laid on the before, so the after (overlaid next) covers the half on its side of the edge.
    const under = chains.find((c) => c.inputs?.[1] === shadow?.outputs?.[0]);
    const after = chains.find((c) => c.inputs?.[1] === 'cmp_wa');

    expect(after?.inputs?.[0]).toBe(under?.outputs?.[0]);
  });

  it('a vertical wipe turns the shadow band across the pane', () => {
    const e = env();

    comparisonGraph(layout({ from: 'bottom' }), e);

    expect(parseSpriteUrl(e.inputs.cmp_wipe_shadow ?? '')).toMatchObject({ kind: 'band', tilt: 90, w: 2, h: 60 });
    expect(e.scales.cmp_wipe_shadow).toBe(`${R.w}:60`);
  });

  it('shadow false draws no shadow', () => {
    const e = env();

    comparisonGraph(layout({ shadow: false }), e);

    expect(e.inputs.cmp_wipe_shadow).toBeUndefined();
  });

  it('the handle is off by default in the engine', () => {
    const e = env();

    comparisonGraph(layout(), e);

    expect(Object.keys(e.inputs).filter((key) => key.startsWith('cmp_wipe_handle'))).toEqual([]);
  });

  it('a handle is a white knob centred on the edge with two chevrons pointing along the sweep axis', () => {
    const vertices = (from: string) => {
      const e = env();

      comparisonGraph(layout({ from, handle: true }), e);

      const trace = parseTraceUrl(e.inputs.cmp_wipe_handle_chevrons ?? '');
      const commands = decodeCommands(trace?.path ?? '') ?? [];

      return {
        knob: parseSpriteUrl(e.inputs.cmp_wipe_handle_knob ?? ''),
        size: trace?.w,
        // The second point of each chevron is its tip.
        tips: commands.filter((c, i) => c[0] === 'L' && commands[i - 1]?.[0] === 'M').map((c) => [c[1], c[2]]),
      };
    };
    const across = vertices('right');
    const down = vertices('top');
    const centre = (across.size ?? 0) / 2;

    expect(across.knob).toMatchObject({ kind: 'piece', shape: 'disc', color: 'ffffff' });
    expect(across.tips).toEqual([
      [expect.any(Number), centre],
      [expect.any(Number), centre],
    ]);
    expect(across.tips[0][0]).toBeLessThan(centre);
    expect(across.tips[1][0]).toBeGreaterThan(centre);
    expect(down.tips.map(([x]) => x)).toEqual([centre, centre]);
    expect(down.tips[0][1]).toBeLessThan(centre);
    expect(down.tips[1][1]).toBeGreaterThan(centre);
  });

  it('the handle rides the edge and fades 3 and 4 frames, inside the part of the sweep it stays on the line', () => {
    const e = env();
    const chains = comparisonGraph(layout({ handle: true }), e);
    const handle = writer(chains, 'cmp_wh');
    const ride = chains.find((c) => c.inputs?.[1] === 'cmp_wh');
    const value = String(ride?.filters[0].value ?? '');
    const x = quoted(value, 'x');

    const fades = handle?.filters.filter((f) => f.type === 'fade').map((f) => String(f.value)) ?? [];

    expect(fades[0]).toMatch(/^t=in:st=1\.(\d+):d=0\.1:alpha=1$/);
    expect(fades[1]).toMatch(/^t=out:st=2\.\d+:d=0\.133333:alpha=1$/);
    // Centred on the edge at mid-sweep, a third of the way down the pane.
    const size = parseTraceUrl(e.inputs.cmp_wipe_handle_chevrons ?? '')?.w ?? 0;

    expect((at(x, AT + SWEEP / 2) ?? 0) + size / 2).toBe(R.w / 2);
    expect(value).toContain(`:y=${Math.round(R.h / 3 - size / 2)}:`);
  });
});
