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
const KINDS = ['arrow', 'hand', 'ibeam'] as const;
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

  it('draws the cursor after the slow motion and before the hold, so the hold carries it', () => {
    const chains = comparisonGraph(
      layout([{ track: TRACK }, undefined], { slowmo: { at: 1, span: 1, factor: 0.5 }, hold: { at: 2, for: 1 } }),
      env()
    );
    const head = chainTo(chains, 'cmp_u0');
    const body = chainFrom(chains, 'cmp_v0');

    expect(head.filters.map((f) => f.type)).toEqual(['trim', 'setpts', 'setpts', 'fps']);
    expect(body.filters.map((f) => f.type)).toContain('loop');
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
    // Every flick switches the page cursor, so each pane draws all three skins, each with its ghosts.
    const clicks = Array.from({ length: 2500 }, (_, i) => [
      { t: i * 0.02, x: (i * 37) % 1024, y: 300, type: 'down', kind: KINDS[i % 3] },
      { t: i * 0.02 + 0.01, x: (i * 37) % 1024, y: 300, type: 'up', kind: KINDS[i % 3] },
    ]).flat();
    const track = { version: 1, size: [1024, 768], events: clicks };
    const warn = vi.fn();
    const e = env({ warn, duration: 72, fps: 60 });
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
      e
    );

    expect(performance.now() - started).toBeLessThan(4000);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_presses_capped\] comparison pane 0:.*first 24/));
    expect(chains.filter((c) => c.outputs?.some((label) => label.startsWith('cmp_k0_rg')))).toHaveLength(24);
    expect([...e.inputs.keys()]).toEqual(
      expect.arrayContaining(['cmp_k0_cursor', 'cmp_k0_cursor1', 'cmp_k0_cursor2', 'cmp_k1_cursor2'])
    );
    expect(chains.filter((c) => c.inputs?.[1]?.startsWith('cmp_k0_ga'))).toHaveLength(9);
    expect(json(chains).length).toBeLessThan(512 * 1024);
  });

  it('draws the cursor once per pass of a slowed overview, still bounded at the worst the schema allows', () => {
    // The worst the schema allows: 5,000 events, a press in every four, corner-to-corner flicks switching the page
    // cursor through its three kinds; the largest cursor, the deepest press, blur at its lowest threshold, a 59 s slow
    // motion at 0.01 (a 98-minute pass), a hold, an overview and a wipe: two panes, each drawn twice.
    const events = Array.from({ length: 5000 }, (_, i) => {
      const flick = Math.floor(i / 4);
      const type = ['move', 'down', 'up', 'move'][i % 4];

      return {
        t: flick * 0.05 + (i % 4) * 0.005,
        x: flick % 2 ? 1024 : 0,
        y: (flick * 97) % 768,
        type,
        kind: KINDS[flick % 3],
      };
    });
    const track = { version: 1, size: [1024, 768], events };
    const cursor = {
      track,
      follow: 'page',
      motionBlur: { threshold: 2 },
      click: { pressScale: 0.5 },
      size: 4,
      smoothing: 'off',
    };
    const warn = vi.fn();
    const e = env({ warn, duration: 7000, fps: 60 });
    const started = performance.now();
    const chains = comparisonGraph(
      ComparisonLayoutSchema.parse({
        type: 'comparison',
        duration: 60,
        panes: [
          { source: '0.webm', cursor, redact: [{ x: 0, y: 0, w: 50, h: 50 }] },
          { source: '1.webm', cursor },
        ],
        reveal: 'wipe',
        slowmo: { at: 0.5, span: 59, factor: 0.01 },
        hold: { at: 2, for: 10 },
        focus: { mode: 'overview-then-focus', rect: [10, 10, 200, 100] },
      }),
      e
    );
    const elapsed = performance.now() - started;
    const passes = chains.filter((c) => c.filters.some((f) => f.type === 'concat'));
    const overlays = chains.flatMap((c) => c.filters).filter((f) => f.type === 'overlay');
    const cursorWarnings = warn.mock.calls.filter(([message]) => String(message).includes('[cursor_presses_capped]'));

    // Each pane: the plain pass's cursor (cmp_k<i>o_) and the slowed pass's (cmp_k<i>_), the advisory said once.
    expect([...e.inputs.keys()]).toEqual(
      expect.arrayContaining(['cmp_k0_cursor2', 'cmp_k0o_cursor2', 'cmp_k1_cursor2', 'cmp_k1o_cursor2'])
    );
    expect(passes).toHaveLength(2);
    expect(cursorWarnings).toHaveLength(2);
    // Measured: 871 KB and 150 overlays in about 0.4 s; a quarter of headroom over each (the time leaves room for a
    // loaded host).
    expect(elapsed).toBeLessThan(4000);
    expect(overlays.length).toBeLessThanOrEqual(188);
    expect(json(chains).length).toBeLessThan(1090 * 1024);
  });

  // A glide from x 100 at capture 1 s to x 500 at 2 s, slowed four times over the whole clip.
  function glideAt(offset: number, at: number) {
    const track = {
      version: 1,
      size: [1024, 768],
      events: [move(0.1, 100, 300), move(1, 100, 300), move(2, 500, 300), move(3.9, 500, 300)],
    };
    const e = env({ duration: 16 });
    const chains = comparisonGraph(
      layout([{ track, offset, smoothing: 'off', idle: false }, undefined], {
        slowmo: { at: 0, span: 4, factor: 0.25 },
      }),
      e
    );

    return shownAt(chains, e, at, 0).x;
  }

  it.each([
    [-0.2, 380],
    [-0.04, 316],
    [0, 300],
  ])('applies an offset of %f on the capture clock, before the slow motion', (offset, expected) => {
    // Section 6 s is video 1.5 s, which shows the track at 1.5 s less the offset.
    expect(glideAt(offset, 6)).toBeCloseTo(expected, 0);
  });

  it("times the idle fade on the capture's pace on a slowed pane", () => {
    // A 0.6 s rest in the capture (2.4 s once slowed): far under the 1.5 s idle, so the cursor stays on through it.
    const track = {
      version: 1,
      size: [1024, 768],
      events: [move(0.1, 100, 300), move(1, 500, 300), move(1.6, 500, 300), move(2.2, 800, 300), move(3.9, 800, 300)],
    };
    const chains = comparisonGraph(
      layout([{ track, smoothing: 'off' }, undefined], { slowmo: { at: 0, span: 4, factor: 0.25 } }),
      env({ duration: 16 })
    );
    const steps = chainTo(chains, 'cmp_k0_cur').filters.filter((f) => f.type === 'colorchannelmixer');
    const opacity = (t: number) => {
      const on = steps.find((f) => {
        const gate = /enable='([^']*)'/.exec(String(f.value))?.[1];

        return gate === undefined || evaluateExpr(gate, { t }) !== 0;
      });

      return on ? Number(/aa=([0-9.]+)/.exec(String(on.value))?.[1]) : 1;
    };

    for (const t of [4.4, 5, 5.6, 5.8, 6, 6.2]) {
      expect(opacity(t)).toBe(1);
    }
  });

  // Every label `label` is computed from, through the chains' wiring.
  function upstream(chains: FilterGraphChain[], label: string): string[] {
    const seen = new Set<string>();
    const queue = [label];

    while (queue.length > 0) {
      const next = queue.shift() as string;
      const inputs = chains.find((c) => c.outputs?.includes(next))?.inputs ?? [];

      for (const input of inputs) {
        if (seen.has(input)) continue;
        seen.add(input);
        queue.push(input);
      }
    }

    return [...seen];
  }

  it.each([
    ['side by side', {}],
    ['a wipe', { reveal: 'wipe' }],
    [
      'an overview then the focus',
      {
        focus: {
          mode: 'overview-then-focus',
          rects: [
            [10, 10, 200, 100],
            [10, 10, 200, 100],
          ],
        },
      },
    ],
    [
      'an overview then the focus, slowed',
      {
        focus: {
          mode: 'overview-then-focus',
          rects: [
            [10, 10, 200, 100],
            [10, 10, 200, 100],
          ],
        },
        slowmo: { at: 1, span: 1, factor: 0.5 },
      },
    ],
  ])('draws the cursor on the redacted capture, never under the redaction, with %s', (_, overrides) => {
    const panes = [
      { source: '0.webm', redact: [{ x: 0, y: 0, w: 200, h: 200 }], cursor: { track: TRACK } },
      { source: '1.webm' },
    ];
    const chains = comparisonGraph(
      ComparisonLayoutSchema.parse({ type: 'comparison', duration: 4, panes, ...overrides }),
      env()
    );
    const cursors = chains.filter((c) => c.inputs?.[1]?.startsWith('cmp_k0_cur')).flatMap((c) => c.outputs ?? []);

    expect(cursors.length).toBeGreaterThan(0);
    for (const drawn of cursors) {
      expect(upstream(chains, drawn)).toContain('cmp_r0');
    }
    expect(upstream(chains, 'cmp_r0')).not.toEqual(expect.arrayContaining(cursors));
  });

  it('draws the cursor after the slow motion, at the section rate, the track slowed with the capture', () => {
    const e = env();
    const chains = comparisonGraph(
      layout([{ track: TRACK, idle: false, smoothing: 'off' }, undefined], {
        slowmo: { at: 0.4, span: 0.4, factor: 0.5 },
      }),
      e
    );
    const head = chainTo(chains, 'cmp_u0');
    const body = chainFrom(chains, 'cmp_v0');

    // The capture is slowed, then resampled once, so a capture faster than the section keeps its slow frames.
    expect(head.filters.map((f) => f.type)).toEqual(['trim', 'setpts', 'setpts', 'fps']);
    expect(body.filters.some((f) => f.type === 'setpts' && String(f.value).includes('/0.5'))).toBe(false);
    expect(body.filters.some((f) => f.type === 'fps')).toBe(false);
    // Section 1.0 s is capture 0.7 s (0.4 s, then 0.3 s of capture over 0.6 s): 5/8 of the way from 100 to 500.
    expect(shownAt(chains, e, 1.0, 0).x).toBeCloseTo(350, 0);
    // Past the slow motion, everything is 0.4 s later: capture 1.65 s is section 2.05 s.
    expect(shownAt(chains, e, 2.05, 0).x).toBeCloseTo(500, 0);
  });

  it('freezes the cursor sharp on a hold that lands in a fast move', () => {
    const flick = { version: 1, size: [1024, 768], events: [move(0.5, 100, 400), move(0.7, 900, 400)] };
    const chains = comparisonGraph(
      layout([{ track: flick, idle: false, smoothing: 'off', motionBlur: true }, undefined], {
        hold: { at: 0.6, for: 2 },
      }),
      env()
    );
    const ghost = chains.find((c) => c.inputs?.[1]?.startsWith('cmp_k0_ga')) as FilterGraphChain;
    const gate = /enable='([^']*)'/.exec(String(ghost.filters[0].value))?.[1] as string;

    // The frame the hold loops is 0.6 s: no trail on it, a trail either side.
    expect(evaluateExpr(gate, { t: 0.6 })).toBe(0);
    expect(evaluateExpr(gate, { t: 0.55 })).not.toBe(0);
    expect(evaluateExpr(gate, { t: 0.65 })).not.toBe(0);
  });
});

// The frame a hold freezes on never carries a click ripple nor a pressed pointer; `cursor.hold: "fade"` hides the
// pointer over the hold (it is drawn after the hold then, on the frozen picture, not baked in before it).
describe('comparison pane cursor on a hold', () => {
  const rippleOf = (chains: FilterGraphChain[]) =>
    String(
      (chains.find((c) => c.inputs?.[1] === 'cmp_k0_rg0') as FilterGraphChain | undefined)?.filters[0].value ?? ''
    );
  const widthAt = (chains: FilterGraphChain[], t: number) => {
    const scale = String(chainTo(chains, 'cmp_k0_cur').filters.find((f) => f.type === 'scale')?.value);
    const expr = /^w='([^']*)'/.exec(scale)?.[1] as string;

    return evaluateExpr(expr, { t }) as number;
  };
  const opacityAt = (chains: FilterGraphChain[], t: number) => {
    const steps = chainTo(chains, 'cmp_k0_cur').filters.filter((f) => f.type === 'colorchannelmixer');
    const on = steps.find((f) => {
      const gate = /enable='([^']*)'/.exec(String(f.value))?.[1];

      return gate === undefined || evaluateExpr(gate, { t }) !== 0;
    });

    return on ? Number(/aa=([0-9.]+)/.exec(String(on.value))?.[1]) : 1;
  };
  const cursor = (extra: Record<string, unknown> = {}) => ({ track: TRACK, idle: false, smoothing: 'off', ...extra });

  it('cuts the ripple a hold lands in, from the frozen frame on, and leaves the others whole', () => {
    // The press comes up at 1.7 s: its ring lives until 2.2 s.
    const inside = comparisonGraph(layout([cursor(), undefined], { hold: { at: 1.8, for: 1 } }), env());
    const before = comparisonGraph(layout([cursor(), undefined], { hold: { at: 1.5, for: 1 } }), env());
    const after = comparisonGraph(layout([cursor(), undefined], { hold: { at: 3, for: 1 } }), env());

    expect(rippleOf(inside)).toContain("enable='lt(t,1.8)'");
    expect(rippleOf(before)).not.toContain('enable');
    expect(rippleOf(after)).not.toContain('enable');
  });

  it('puts the press scale back to 1 on the frozen frame, and keeps it on the live frames', () => {
    const chains = comparisonGraph(layout([cursor(), undefined], { hold: { at: 1.65, for: 1 } }), env());
    const frozen = 50 / 30;

    expect(widthAt(chains, frozen)).toBe(widthAt(chains, 0.5));
    expect(widthAt(chains, frozen - 1 / 30)).toBeLessThan(widthAt(chains, 0.5));
  });

  it('draws the same graph for hold: keep as for no choice', () => {
    const hold = { hold: { at: 1.8, for: 1 } };

    expect(comparisonGraph(layout([cursor({ hold: 'keep' }), undefined], hold), env())).toEqual(
      comparisonGraph(layout([cursor(), undefined], hold), env())
    );
  });

  it('takes keep or fade on a pane cursor, and nothing else', () => {
    const parse = (hold: unknown) => ComparisonLayoutSchema.safeParse(layout([cursor({ hold }), undefined]));

    expect(parse('fade').success).toBe(true);
    expect(parse('keep').success).toBe(true);
    expect(
      ComparisonLayoutSchema.safeParse({
        ...layout([cursor(), undefined]),
        panes: [{ source: 'a.webm', cursor: { track: TRACK, hold: 'gone' } }, { source: 'b.webm' }],
      }).success
    ).toBe(false);
  });

  describe('hold: fade', () => {
    const held = { hold: { at: 1, for: 2 } };
    const fade = (extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}, e = env()) =>
      comparisonGraph(layout([cursor({ hold: 'fade', ...extra }), undefined], { ...held, ...over }), e);

    it('draws the pointer on the held picture: the hold is made before the cursor, not after it', () => {
      const chains = fade();

      expect(chainTo(chains, 'cmp_u0').filters.map((f) => f.type)).toEqual(['trim', 'setpts', 'fps', 'loop', 'setpts']);
      expect(chainFrom(chains, 'cmp_v0').filters.some((f) => f.type === 'loop')).toBe(false);
    });

    it('fades out over a quarter second at the hold start, stays hidden, and fades back in on resume', () => {
      const chains = fade();

      expect(opacityAt(chains, 0.9)).toBe(1);
      expect(opacityAt(chains, 1.1)).toBeLessThan(1);
      expect(opacityAt(chains, 1.1)).toBeGreaterThan(0);
      expect(opacityAt(chains, 1.5)).toBe(0);
      expect(opacityAt(chains, 2.9)).toBe(0);
      expect(opacityAt(chains, 3.1)).toBeLessThan(1);
      expect(opacityAt(chains, 3.5)).toBe(1);
    });

    it('keeps the pointer where it was while hidden, and plays the track on after the hold', () => {
      const e = env();
      const chains = fade({}, { hold: { at: 0.6, for: 1 } }, e);
      const plain = env();
      const keep = comparisonGraph(layout([cursor(), undefined], { hold: { at: 0.6, for: 1 } }), plain);

      expect(shownAt(chains, e, 1.0, 0).x).toBeCloseTo(shownAt(keep, plain, 0.6, 0).x, 0);
      // 0.2 s into the resumed capture: the track at 0.8 s, 1 s of hold later.
      expect(shownAt(chains, e, 1.8, 0).x).toBeCloseTo(shownAt(keep, plain, 0.8, 0).x, 0);
    });

    it('moves the clicks after the hold to where they land, and keeps a ripple off the frozen frame', () => {
      const cues: Array<{ at: number }> = [];
      const e = env({ clicks: (_key, list) => cues.push(...list) });
      const chains = fade({ click: { sound: true } }, { hold: { at: 1, for: 2 } }, e);

      // The press at 1.6 s of the capture is 3.6 s into the section.
      expect(cues.map((cue) => Number(cue.at.toFixed(2)))).toEqual([3.6]);
      expect(rippleOf(chains)).not.toContain('enable');
    });

    it('draws no cursor and no hold in a build without loop, as before', () => {
      const chains = fade({}, {}, env({ missing: new Set(['loop']), warn: () => undefined }));

      expect(json(chains)).not.toMatch(/cmp_k0_|loop=/);
    });

    it('draws once per pass of an overview then focus, with its own labels', () => {
      const chains = fade({}, { focus: { mode: 'overview-then-focus' } });
      const labels = chains.flatMap((c) => c.outputs ?? []);

      expect(new Set(labels).size).toBe(labels.length);
      expect(chains.filter((c) => c.outputs?.includes('cmp_k0_cur')).length).toBe(1);
      expect(chains.filter((c) => c.outputs?.includes('cmp_k0o_cur')).length).toBe(1);
    });
  });
});
