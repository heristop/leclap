import { describe, expect, it } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { cursorSpriteLayout, parseCursorSpriteUrl } from '@/editor/presets/cursor-sprite';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// A walkthrough cursor with no track and `synthesize: true` is made from the focus steps and drawn by the same plan as
// a recorded one; a recorded track wins; without the key nothing changes.

const SIZE = { w: 1024, h: 768 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const STEPS = [
  { at: 1, rect: { x: 100, y: 100, w: 200, h: 100 } },
  { at: 3, rect: { x: 600, y: 400, w: 200, h: 100 } },
  { at: 5 },
];
const TRACK = {
  version: 1,
  size: [1024, 768],
  events: [
    { t: 0.2, x: 100, y: 100, type: 'move' },
    { t: 1, x: 500, y: 300, type: 'move' },
  ],
};

function layout(cursor: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    focus: { style: 'highlight', steps: STEPS },
    ...(cursor && { cursor }),
    ...extra,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv & { warnings: string[] } {
  const warnings: string[] = [];

  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 8,
    self: 'walkthrough',
    sections: [],
    sizes: [SIZE],
    input: (key) => `input:${key}`,
    color: (c) => c,
    warn: (message: string) => warnings.push(message),
    warnings,
    ...overrides,
  };
}

const drawn = (chains: FilterGraphChain[]) => chains.some((chain) => chain.inputs?.includes('wlk_cur'));
const rings = (chains: FilterGraphChain[]) => JSON.stringify(chains).includes('wlk_rs0');

describe('walkthrough cursor synthesis', () => {
  it('accepts a cursor with no track only when it synthesizes', () => {
    expect(WalkthroughLayoutSchema.safeParse(layout({ synthesize: true })).success).toBe(true);
    expect(WalkthroughLayoutSchema.safeParse({ type: 'walkthrough', source: 'c.webm', cursor: {} }).success).toBe(
      false
    );
    expect(
      WalkthroughLayoutSchema.safeParse({ type: 'walkthrough', source: 'c.webm', cursor: { synthesize: false } })
        .success
    ).toBe(false);
  });

  it('draws a cursor, with its ripple, from the steps alone', () => {
    const chains = walkthroughGraph(layout({ synthesize: true }), env());

    expect(drawn(chains)).toBe(true);
    expect(rings(chains)).toBe(true);
  });

  it('ignores the recorder offset, which lines up a recorded track only', () => {
    const plain = walkthroughGraph(layout({ synthesize: true }), env());

    expect(walkthroughGraph(layout({ synthesize: true, offset: -0.04 }), env())).toEqual(plain);
  });

  it('is deterministic', () => {
    const a = walkthroughGraph(layout({ synthesize: true }), env());
    const b = walkthroughGraph(layout({ synthesize: true }), env());

    expect(a).toEqual(b);
  });

  it('draws under the zoom focus too', () => {
    const zoom = layout({ synthesize: true }, { focus: { style: 'zoom', steps: STEPS } });

    expect(drawn(walkthroughGraph(zoom, env()))).toBe(true);
  });

  it('lets a recorded track win over the synthesis', () => {
    const recorded = walkthroughGraph(layout({ track: TRACK }), env());
    const both = walkthroughGraph(layout({ track: TRACK, synthesize: true }), env());

    expect(both).toEqual(recorded);
  });

  it('changes nothing when the key is absent or false', () => {
    const plain = walkthroughGraph(layout({ track: TRACK }), env());

    expect(walkthroughGraph(layout({ track: TRACK, synthesize: false }), env())).toEqual(plain);
    expect(drawn(walkthroughGraph(layout(undefined), env()))).toBe(false);
  });

  it('draws nothing, and says so, when the capture size is unknown', () => {
    const e = env({ sizes: [] });
    const chains = walkthroughGraph(layout({ synthesize: true }), e);

    expect(drawn(chains)).toBe(false);
    expect(e.warnings.join('\n')).toContain('cursor_unavailable');
  });

  it('draws nothing without a focus step to follow, and says so', () => {
    const e = env();
    const bare = WalkthroughLayoutSchema.parse({
      type: 'walkthrough',
      source: 'capture.webm',
      geometry: GEOMETRY,
      cursor: { synthesize: true },
    });

    expect(drawn(walkthroughGraph(bare, e))).toBe(false);
    expect(e.warnings.join('\n')).toContain('cursor_unavailable');
  });

  it('stays hidden when visible is false', () => {
    expect(drawn(walkthroughGraph(layout({ synthesize: true, visible: false }), env()))).toBe(false);
  });

  it('draws nothing, and says so, when no step has a region', () => {
    const e = env();
    const blank = layout({ synthesize: true }, { focus: { style: 'highlight', steps: [{ at: 1 }, { at: 3 }] } });

    expect(drawn(walkthroughGraph(blank, e))).toBe(false);
    expect(e.warnings.join('\n')).toMatch(/cursor_unavailable.*no focus step with a region/);
  });

  it('lines the glide up with the steps under a layout trim', () => {
    const cursorPart = (chains: FilterGraphChain[]) =>
      JSON.stringify(chains.filter((chain) => /wlk_(cur|rs|rg|gk|k|o)/.test(JSON.stringify(chain))));
    const plain = cursorPart(walkthroughGraph(layout({ synthesize: true }), env()));
    const trimmed = cursorPart(walkthroughGraph(layout({ synthesize: true }, { trim: { from: 2 } }), env()));

    expect(trimmed).toEqual(plain);
  });

  it('takes loop and idle like a recorded cursor', () => {
    const steady = JSON.stringify(walkthroughGraph(layout({ synthesize: true, idle: false }), env()));
    const resting = JSON.stringify(walkthroughGraph(layout({ synthesize: true }), env()));
    const looped = JSON.stringify(walkthroughGraph(layout({ synthesize: true, loop: true }), env()));
    const e = env();

    walkthroughGraph(layout({ synthesize: true, loop: true }), e);
    expect(steady).not.toEqual(resting);
    expect(looped).not.toEqual(resting);
    expect(e.warnings.filter((w) => w.includes('cursor_unavailable'))).toEqual([]);
  });

  it('takes the declared size when the host probes none', () => {
    const e = env({ sizes: [null] });
    const declared = layout({ synthesize: true }, { size: [1024, 768] });

    expect(drawn(walkthroughGraph(declared, e))).toBe(true);
  });

  it('puts the cursor on each region under the zoom, on the supersampled capture', () => {
    const inputs = new Map<string, unknown>();
    const e = env({
      input: (key, source) => {
        inputs.set(key, source);

        return `input:${key}`;
      },
    });
    const zoom = layout({ synthesize: true, idle: false }, { focus: { style: 'zoom', steps: STEPS } });
    const chains = walkthroughGraph(zoom, e);
    const leg = chains.find((c) => c.outputs?.[0] === 'wlk_cur') as FilterGraphChain;
    const crop = String(leg.filters.find((f) => f.type === 'crop')?.value);
    const [, cw, ch, cx, cy] = /^w=(\d+):h=(\d+):x='([^']*)':y='([^']*)'$/.exec(crop) as RegExpExecArray;
    const scale = String(leg.filters.find((f) => f.type === 'scale')?.value);
    const sized = /^(\d+):(\d+):/.exec(scale);
    const [ew, eh] = sized
      ? [sized[1], sized[2]]
      : (/^w='([^']*)':h='([^']*)'/.exec(scale) as RegExpExecArray).slice(1);
    const over = chains.find((c) => c.inputs?.[1] === 'wlk_cur') as FilterGraphChain;
    const [, ox, oy] = /^x='([^']*)':y='([^']*)'/.exec(String(over.filters[0].value)) as RegExpExecArray;
    const spec = parseCursorSpriteUrl((inputs.get('wlk_cursor') as { url: string }).url);
    const sprite = cursorSpriteLayout(spec as NonNullable<typeof spec>);
    const at = (t: number) => {
      const value = (expr: string) => evaluateExpr(expr, { t }) as number;

      return {
        x: value(ox) + (sprite.hx - value(cx)) * (value(ew) / Number(cw)),
        y: value(oy) + (sprite.hy - value(cy)) * (value(eh) / Number(ch)),
      };
    };

    // 2x the capture px: the press of step 1 at 40% / 45% of its region, then of step 2's.
    expect(at(1.3).x).toBeCloseTo(2 * 180, 0);
    expect(at(1.3).y).toBeCloseTo(2 * 145, 0);
    expect(at(3.3).x).toBeCloseTo(2 * 680, 0);
    expect(at(3.3).y).toBeCloseTo(2 * 445, 0);
  });
});
