import { describe, expect, it, vi } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import { comparisonGraph, comparisonPlaces } from '@/editor/presets/layout-comparison';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { cursorSpriteLayout, parseCursorSpriteUrl } from '@/editor/presets/cursor-sprite';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';

// A cursor per comparison pane, drawn on the pane's trimmed capture before the slow motion, the fit, the hold and the
// zoom, so each of them carries it as it carries the capture; in a wipe each side keeps its own, and the reveal shows
// the visible side's.

const SIZE = { w: 1024, h: 768 };
const move = (t: number, x: number, y: number) => ({ t, x, y, type: 'move' });
const TRACK = {
  version: 1,
  size: [1024, 768],
  events: [
    move(0.2, 100, 100),
    move(1, 500, 300),
    { t: 1.6, x: 500, y: 300, type: 'down' },
    { t: 1.7, x: 500, y: 300, type: 'up' },
  ],
};

function layout(cursors: Array<Record<string, unknown> | undefined>, overrides: Record<string, unknown> = {}) {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 4,
    panes: cursors.map((cursor, i) => ({ source: `${i}.webm`, ...(cursor && { cursor }) })),
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv & { inputs: Map<string, { url?: string }> } {
  const inputs = new Map<string, { url?: string }>();

  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 4,
    self: 'cmp',
    sections: [],
    sizes: [SIZE, SIZE],
    input: (key, source) => {
      inputs.set(key, source as { url?: string });

      return `input:${key}`;
    },
    color: (c) => c,
    inputs,
    ...overrides,
  };
}

const json = (chains: FilterGraphChain[]) => JSON.stringify(chains);
const chainTo = (chains: FilterGraphChain[], label: string) =>
  chains.find((c) => c.outputs?.includes(label)) as FilterGraphChain;
const chainFrom = (chains: FilterGraphChain[], label: string) =>
  chains.find((c) => c.inputs?.includes(label)) as FilterGraphChain;

// Where the hotspot shows on the canvas at `t` (layout-walkthrough-cursor.test.ts shownAt, for a pane's prefix).
function shownAt(chains: FilterGraphChain[], e: ReturnType<typeof env>, t: number, pane: number) {
  const P = `cmp_k${pane}_`;
  const leg = chainTo(chains, `${P}cur`);
  const crop = String(leg.filters.find((f) => f.type === 'crop')?.value);
  const [, cw, ch, cx, cy] = /^w=(\d+):h=(\d+):x='([^']*)':y='([^']*)'$/.exec(crop) as RegExpExecArray;
  const scale = String(leg.filters.find((f) => f.type === 'scale')?.value);
  const sized = /^(\d+):(\d+):/.exec(scale);
  const [ew, eh] = sized ? [sized[1], sized[2]] : (/^w='([^']*)':h='([^']*)'/.exec(scale) as RegExpExecArray).slice(1);
  const overlay = chains.find((c) => c.inputs?.[1] === `${P}cur`) as FilterGraphChain;
  const [, ox, oy] = /^x='([^']*)':y='([^']*)'/.exec(String(overlay.filters[0].value)) as RegExpExecArray;
  const spec = parseCursorSpriteUrl(String(e.inputs.get(`${P}cursor`)?.url));
  const sprite = cursorSpriteLayout(spec as NonNullable<typeof spec>);
  const value = (expr: string) => evaluateExpr(expr, { t }) as number;
  const [dx, dy] = [value(ew) / Number(cw), value(eh) / Number(ch)];

  return { x: value(ox) + (sprite.hx - value(cx)) * dx, y: value(oy) + (sprite.hy - value(cy)) * dy };
}

describe('comparison pane cursor', () => {
  it('leaves the graph byte-identical without a cursor', () => {
    const plain = comparisonGraph(layout([undefined, undefined]), env());

    expect(json(plain)).not.toMatch(/cmp_k|cursor/);
    expect(comparisonGraph(layout([undefined, undefined]), env())).toEqual(plain);
  });

  it("draws a pane's cursor on its trimmed capture, at the section rate, before the fit", () => {
    const e = env();
    const chains = comparisonGraph(layout([undefined, { track: TRACK, idle: false }]), e);
    const head = chainTo(chains, 'cmp_u1');
    const body = chainFrom(chains, 'cmp_v1');

    expect(head.filters.map((f) => f.type)).toEqual(['trim', 'setpts', 'fps']);
    expect(chainTo(chains, 'cmp_v1').inputs?.[1]).toBe('cmp_k1_cur');
    // The body no longer trims: the cursor's chain did.
    expect(body.filters.some((f) => f.type === 'trim')).toBe(false);
    expect(body.filters.some((f) => f.type === 'scale' && String(f.value).includes('lanczos'))).toBe(true);
    expect(json(chains)).not.toMatch(/cmp_k0_/);
    // On the capture: the hotspot at the capture pixel the track names.
    expect(shownAt(chains, e, 1.65, 1).x).toBeCloseTo(500, 0);
    expect(shownAt(chains, e, 1.65, 1).y).toBeCloseTo(300, 0);
  });

  it('sizes the sprite so the cursor reads at its pane size once the capture is fitted', () => {
    const e = env();
    const l = layout([{ track: TRACK }, undefined]);

    comparisonGraph(l, e);

    const fit = comparisonPlaces(l, e)[0].fit as NonNullable<ReturnType<typeof comparisonPlaces>[number]['fit']>;
    const spec = parseCursorSpriteUrl(String(e.inputs.get('cmp_k0_cursor')?.url));
    const drawn = Math.max(18, 28 * fit.scale) / fit.scale;

    expect(spec?.grid).toBe(4);
    expect(spec?.scale).toBeCloseTo((Math.min(8, drawn / 24) * 4) as number, 2);
  });

  it('keeps one cursor per pane, each with its own labels and sprite input', () => {
    const e = env();
    const chains = comparisonGraph(layout([{ track: TRACK }, { track: TRACK, skin: 'hand' }]), e);
    const labels = chains.flatMap((c) => c.outputs ?? []);

    expect(new Set(labels).size).toBe(labels.length);
    expect(parseCursorSpriteUrl(String(e.inputs.get('cmp_k0_cursor')?.url))?.skin).toBe('arrow');
    expect(parseCursorSpriteUrl(String(e.inputs.get('cmp_k1_cursor')?.url))?.skin).toBe('hand');
    expect([...e.inputs.keys()]).toEqual(expect.arrayContaining(['cmp_k0_ring', 'cmp_k1_ring']));
  });

  it('draws the cursor before the slow motion and the hold, so both carry it', () => {
    const chains = comparisonGraph(
      layout([{ track: TRACK }, undefined], { slowmo: { at: 1, span: 1, factor: 0.5 }, hold: { at: 2, for: 1 } }),
      env()
    );
    const body = chainFrom(chains, 'cmp_v0');
    const types = body.filters.map((f) => f.type);

    expect(types[0]).toBe('setpts');
    expect(types).toContain('loop');
  });

  it('draws the cursor before the overview split, so both passes show it', () => {
    const chains = comparisonGraph(
      layout([{ track: TRACK }, undefined], {
        focus: {
          mode: 'overview-then-focus',
          rects: [
            [10, 10, 200, 100],
            [10, 10, 200, 100],
          ],
        },
      }),
      env()
    );
    const split = chainFrom(chains, 'cmp_v0');

    expect(split.filters.map((f) => f.type)).toEqual(['split']);
  });

  it('keeps each side its cursor in a wipe, the reveal showing the visible one', () => {
    const e = env();
    const chains = comparisonGraph(layout([{ track: TRACK }, { track: TRACK }], { reveal: 'wipe' }), e);

    expect(chainTo(chains, 'cmp_v0').inputs?.[1]).toBe('cmp_k0_cur');
    expect(chainTo(chains, 'cmp_v1').inputs?.[1]).toBe('cmp_k1_cur');
  });

  it('names the pane in its advisories, and stops on a track recorded at another size', () => {
    const warn = vi.fn();

    comparisonGraph(layout([undefined, { track: TRACK }]), env({ warn, sizes: [SIZE, null] }));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_unavailable\] comparison pane 1: /));
    expect(() =>
      comparisonGraph(layout([{ track: TRACK }, undefined]), env({ sizes: [{ w: 800, h: 600 }, SIZE] }))
    ).toThrow(/\[cursor_track_size_mismatch\] comparison pane 0: /);
  });

  it('draws nothing for a hidden cursor and warns of a track the host never loaded', () => {
    const warn = vi.fn();
    const hidden = comparisonGraph(layout([{ track: TRACK, visible: false }, undefined]), env({ warn }));
    const named = comparisonGraph(layout([{ track: 'raw/a.cursor.json' }, undefined]), env({ warn }));

    expect(json(hidden)).not.toMatch(/cmp_k/);
    expect(json(named)).not.toMatch(/cmp_k/);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_unavailable\] comparison pane 0: .*raw\/a/));
  });

  it('caps every per-pane path like a walkthrough, at the worst the schema allows', () => {
    const clicks = Array.from({ length: 2500 }, (_, i) => [
      { t: i * 0.02, x: (i * 37) % 1024, y: 300, type: 'down' },
      { t: i * 0.02 + 0.01, x: (i * 37) % 1024, y: 300, type: 'up' },
    ]).flat();
    const track = { version: 1, size: [1024, 768], events: clicks };
    const warn = vi.fn();
    const started = performance.now();
    const chains = comparisonGraph(
      layout(
        [
          { track, follow: 'page', motionBlur: { threshold: 2 } },
          { track, follow: 'page', motionBlur: true },
        ],
        {
          duration: 60,
          slowmo: { at: 1, span: 1, factor: 0.25 },
          hold: { at: 2, for: 10 },
        }
      ),
      env({ warn, duration: 72, fps: 60 })
    );

    expect(performance.now() - started).toBeLessThan(3000);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_presses_capped\] comparison pane 0:.*first 24/));
    expect(chains.filter((c) => c.outputs?.some((label) => label.startsWith('cmp_k0_rg')))).toHaveLength(24);
    expect(json(chains).length).toBeLessThan(512 * 1024);
  });
});
