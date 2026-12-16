import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { lookTimeline } from '@/core/layout/walkthrough-look-timeline';
import { backdropLut } from '@/editor/presets/walkthrough-look-sprites';
import { walkthroughFocusTransitions } from '@/core/layout/walkthrough-timeline';
import { FOCUS_ENTRY, FOCUS_GLIDE, FOCUS_LOOK_EXIT_SHARE } from '@/core/motion/focus-easing';
import { parseMaskUrl } from '@/editor/presets/mask-raster';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';
import { parseEnabledFilters } from '../scripts/capability-sources';

// The spotlight looks past classic (soft, rounded, ring, lift): a desaturated, darkened copy of the pane laid over
// it through a mask, the region a hole in that mask (a pre-rendered rounded, feathered sprite that glides from one
// region to the next), the region itself settling with a light bounce, and for ring and lift a ring and a shadow.

const here = path.dirname(fileURLToPath(import.meta.url));
const DEVICE = parseEnabledFilters(fs.readFileSync(path.resolve(here, '../../../scripts/ffmpeg/common.sh'), 'utf8'));

const A = { x: 40, y: 40, w: 200, h: 100 };
const B = { x: 300, y: 200, w: 220, h: 160 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124 };

function layout(
  focus: Record<string, unknown> = {},
  steps: unknown[] = [
    { at: 0.5, rect: A },
    { at: 2.5, rect: B },
  ]
) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    focus: { style: 'spotlight', steps, ...focus },
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 6,
    self: 'walkthrough',
    sections: [],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    sizes: [{ w: 640, h: 480 }],
    ...overrides,
  };
}

const filters = (chains: FilterGraphChain[]) => chains.flatMap((chain) => chain.filters);
const types = (chains: FilterGraphChain[]) => new Set(filters(chains).map((f) => f.type));
const valuesOf = (chains: FilterGraphChain[], type: string) =>
  filters(chains)
    .filter((f) => f.type === type)
    .map((f) => String(f.value ?? ''));

function inputs(target = layout({ look: 'rounded' }), environment = env()) {
  const registered = new Map<string, string>();
  const graph = walkthroughGraph(target, {
    ...environment,
    input: (key, source) => {
      registered.set(key, 'url' in source ? source.url : '');

      return `input:${key}`;
    },
  });

  return { graph, registered };
}

describe('walkthrough spotlight looks', () => {
  it('keeps classic the default, drawn exactly as before', () => {
    const plain = walkthroughGraph(layout(), env());
    const classic = walkthroughGraph(layout({ look: 'classic' }), env());

    expect(classic).toEqual(plain);
    expect(types(plain).has('drawbox')).toBe(true);
    expect(types(plain).has('lutyuv')).toBe(false);
  });

  it('says which look keys classic does not draw', () => {
    const warn = vi.fn();

    walkthroughGraph(layout({ radius: 8 }), env({ warn }));

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('radius'));
  });

  it('draws rounded with a desaturated backdrop through a mask, and no drawbox', () => {
    const { graph, registered } = inputs();
    const used = types(graph);

    expect(used.has('drawbox')).toBe(false);
    expect(used.has('lutyuv')).toBe(true);
    expect(used.has('alphamerge')).toBe(true);
    expect(used.has('zoompan')).toBe(true);
    // One rounded, feathered hole per step, and a rounded region for its settle that fades with the same feather,
    // so the settled crop never cuts a hard edge over the soft one.
    const holes = [...registered].filter(([key]) => key.includes('hole'));
    const regions = [...registered].filter(([key]) => key.includes('region'));

    expect(holes).toHaveLength(2);
    expect(regions).toHaveLength(2);
    expect(parseMaskUrl(holes[0][1])?.feather).toBeGreaterThan(0);
    expect(parseMaskUrl(regions[0][1])?.feather).toBe(parseMaskUrl(holes[0][1])?.feather);
    expect(holes[0][1]).toContain('C');
  });

  it('draws only with filters the on-device engine has, never geq nor boxblur', () => {
    for (const look of ['soft', 'rounded', 'ring', 'lift']) {
      const graph = walkthroughGraph(layout({ look }), env());

      for (const type of types(graph)) expect(DEVICE.has(type), `${look} emits ${type}`).toBe(true);
      expect(types(graph).has('geq')).toBe(false);
      expect(types(graph).has('boxblur')).toBe(false);
    }
  });

  it('soft has square, crisp holes and no settle', () => {
    const { graph, registered } = inputs(layout({ look: 'soft' }));
    const hole = [...registered].find(([key]) => key.includes('hole'))?.[1] ?? '';

    expect(types(graph).has('zoompan')).toBe(false);
    expect(parseMaskUrl(hole)?.feather).toBe(0);
    expect(hole).not.toContain('C');
  });

  it('ring adds a stroke and a glow in the ring colour, arriving after the dim', () => {
    const { graph, registered } = inputs(layout({ look: 'ring', ring: { color: '#ff0000' } }));

    expect([...registered.keys()].filter((key) => key.includes('ring'))).toHaveLength(2);
    expect([...registered.keys()].filter((key) => key.includes('glow'))).toHaveLength(2);
    expect(valuesOf(graph, 'color').some((value) => value.startsWith('c=0xff0000'))).toBe(true);
    // The first ring fades in 0.08 s after the dim starts at 0.5.
    expect(valuesOf(graph, 'fade')).toContain('t=in:st=0.58:d=0.3:alpha=1');
  });

  it('lift adds a shadow and raises the region', () => {
    const { graph, registered } = inputs(layout({ look: 'lift' }));
    const zooms = valuesOf(graph, 'zoompan');

    expect([...registered.keys()].filter((key) => key.includes('shadow'))).toHaveLength(2);
    expect(zooms[0]).toContain('0.02*');
  });

  it('falls back to classic, with an advisory, when the build lacks a filter a look needs', () => {
    const warn = vi.fn();
    const graph = walkthroughGraph(layout({ look: 'rounded' }), env({ missing: new Set(['alphamerge']), warn }));

    expect(types(graph).has('lutyuv')).toBe(false);
    expect(types(graph).has('drawbox')).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[walkthrough_look_unavailable]'));
  });
});

describe('walkthrough look timeline', () => {
  const OPTIONS = { ramp: 0.3, glide: true, duration: 6, rate: 30 };

  it('enters, glides over half a second, and releases at 60 % of the ramp before the end', () => {
    const { steps } = lookTimeline(walkthroughFocusTransitions(layout(), 6), OPTIONS);

    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({ start: 0.5, from: null, entry: 0.5, end: 2.5 });
    expect(steps[0].leave).toEqual({ at: 2.5, to: B, span: FOCUS_GLIDE });
    expect(steps[1]).toMatchObject({ start: 2.5, from: A, glide: FOCUS_GLIDE, arrive: 3, entry: null });
    expect(steps[1].exit?.span).toBeCloseTo(0.3 * FOCUS_LOOK_EXIT_SHARE, 9);
    expect(steps[1].exit?.at).toBeCloseTo(6 - 0.18, 9);
  });

  it('eases the dim in over the ramp, holds it, then lets it go', () => {
    const { dim } = lookTimeline(walkthroughFocusTransitions(layout(), 6), OPTIONS);
    const ramp = dim.filter((d) => d.from < 0.8);

    expect(ramp[0].from).toBeCloseTo(0.5, 9);
    expect(ramp[0].alpha).toBeCloseTo(FOCUS_ENTRY(1 / 9), 9);
    // Full from the ramp's last frame until the release, 60 % of the ramp before the end.
    const full = dim.find((d) => d.alpha === 1);

    expect(full?.from).toBeCloseTo(0.5 + 8 / 30, 9);
    expect(full?.to).toBeCloseTo(6 - 0.18, 9);
    expect(dim.at(-1)?.to).toBeLessThanOrEqual(6);
    expect(dim.at(-1)?.alpha).toBeLessThan(0.1);
    expect(dim.every((d) => d.alpha > 0 && d.alpha <= 1)).toBe(true);
  });

  it('releases around a step without a region, and fades instead of gliding when glide is off', () => {
    const gap = layout({}, [{ at: 0.5, rect: A }, { at: 2.5 }, { at: 4, rect: B }]);
    const { steps } = lookTimeline(walkthroughFocusTransitions(gap, 6), OPTIONS);

    expect(steps[0].exit).toMatchObject({ at: 2.5 });
    expect(steps[1]).toMatchObject({ start: 4, entry: 4, from: null });

    const cut = lookTimeline(walkthroughFocusTransitions(layout(), 6), { ...OPTIONS, glide: false }).steps;

    expect(cut[0].exit).toMatchObject({ at: 2.5 });
    expect(cut[1].from).toBeNull();
    expect(cut[1].entry).toBeCloseTo(2.5 + 0.18, 9);
  });
});

describe('walkthrough look backdrop', () => {
  it('darkens toward the dim colour and drains the colour, in proportion to its strength', () => {
    expect(backdropLut({ dim: 0.3, desaturate: 0.85, color: [0, 0, 0] }, 1)).toBe(
      'y=val*0.7+4.8:u=128+(val-128)*0.105:v=128+(val-128)*0.105'
    );
    // At no strength the pane is untouched.
    expect(backdropLut({ dim: 0.3, desaturate: 0.85, color: [0, 0, 0] }, 0)).toBe(
      'y=val*1+0:u=128+(val-128)*1:v=128+(val-128)*1'
    );
  });
});
