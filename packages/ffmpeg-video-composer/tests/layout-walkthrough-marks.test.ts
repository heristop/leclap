import { describe, expect, it, vi } from 'vitest';
import type { Filter } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { glideSamples, highlightMarks, spotlightMarks } from '@/editor/presets/layout-walkthrough-marks';
import { walkthroughFocusTransitions } from '@/core/layout/walkthrough-timeline';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { mapSourceRect } from '@/core/layout/comparison-geometry';
import { veils } from '@/editor/presets/layout-comparison-focus';
import { withAlpha } from '@/editor/presets/graphics-spec';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// The highlight style of a walkthrough focus: a box that eases in with each step's caption, glides between the
// regions of two steps, and fades out and back in around a step that names no region.

const A = { x: 40, y: 40, w: 200, h: 100 };
const B = { x: 300, y: 200, w: 220, h: 160 };
const CAPTURE = { w: 640, h: 480 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124 };

function layout(steps: Array<{ at: number; rect?: typeof A }>, focus: Record<string, unknown> = {}) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    focus: { style: 'highlight', steps, ...focus },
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
    sizes: [CAPTURE],
    ...overrides,
  };
}

function marks(target: ReturnType<typeof layout>, environment = env(), note = vi.fn()): Filter[] {
  return highlightMarks(target, walkthroughPlace(target, environment), environment, note);
}

const values = (filter: Filter) => filter.values as Record<string, string>;
const TWO = layout([
  { at: 0.5, rect: A },
  { at: 2.5, rect: B },
]);

describe('walkthrough highlight', () => {
  it('the highlight eases in with the caption', () => {
    const [first] = walkthroughFocusTransitions(TWO, 6);
    const samples = glideSamples(first, 0.3, 30);
    const alphas = samples.map((sample) => sample.alpha);

    expect(samples[0].from).toBeCloseTo(0.5, 6);
    expect(samples.at(-1)?.to).toBeCloseTo(0.8, 6);
    expect(alphas.every((alpha, i) => i === 0 || alpha > alphas[i - 1])).toBe(true);
    expect(alphas.at(-1)).toBe(1);
    expect(samples.map((sample) => sample.rect)).toEqual(samples.map(() => A));

    const place = walkthroughPlace(TWO, env());
    // Half-open: the held box is gone on the frame the glide to the next region starts.
    const held = marks(TWO).filter((f) => values(f).enable === "'gte(t,0.8)*lt(t,2.5)'");
    const at = mapSourceRect(A, place.fit as NonNullable<typeof place.fit>, place.rect);

    expect(held).toHaveLength(1);
    expect(held[0].type).toBe('drawbox');
    expect(values(held[0])).toMatchObject({
      t: '3',
      x: String(at.x),
      y: String(at.y),
      w: String(at.w),
      h: String(at.h),
    });
  });

  it('the highlight glides to the next region', () => {
    const [, second] = walkthroughFocusTransitions(TWO, 6);
    const samples = glideSamples(second, 0.3, 30);

    expect(samples[0].from).toBeCloseTo(2.5, 6);
    expect(samples.at(-1)?.to).toBeCloseTo(2.8, 6);
    expect(samples.every((sample) => sample.alpha === 1)).toBe(true);
    expect(samples.every((sample) => sample.rect.x > A.x && sample.rect.x < B.x)).toBe(true);
    expect(samples.every((sample, i) => i === 0 || sample.rect.x > samples[i - 1].rect.x)).toBe(true);
  });

  it('a step without focus fades the mark out and back in', () => {
    const three = layout([{ at: 0.5, rect: A }, { at: 2 }, { at: 4, rect: B }]);
    const [, out, back] = walkthroughFocusTransitions(three, 6);
    const leaving = glideSamples(out, 0.3, 30);
    const arriving = glideSamples(back, 0.3, 30);
    const between = (rect: typeof A) => rect.x > A.x && rect.x < B.x;

    expect(leaving.map((sample) => sample.rect)).toEqual(leaving.map(() => A));
    expect(leaving.every((sample, i) => i === 0 || sample.alpha < leaving[i - 1].alpha)).toBe(true);
    expect(arriving.map((sample) => sample.rect)).toEqual(arriving.map(() => B));
    expect(arriving.every((sample, i) => i === 0 || sample.alpha > arriving[i - 1].alpha)).toBe(true);
    expect([...leaving, ...arriving].some((sample) => between(sample.rect))).toBe(false);
    // Nothing holds while the step without focus plays: the whole capture shows.
    expect(marks(three).some((f) => values(f).enable === "'gte(t,2.3)*lt(t,4)'")).toBe(false);
  });

  it('a step skipped for sharing its time leaves no rect to glide from', () => {
    const shared = layout([
      { at: 1, rect: A },
      { at: 1, rect: B },
    ]);

    expect(marks(shared)).toEqual(marks(layout([{ at: 1, rect: B }])));
    expect(spotlightMarks(shared, walkthroughPlace(shared, env()), env(), vi.fn())).toEqual(
      spotlightMarks(layout([{ at: 1, rect: B }]), walkthroughPlace(shared, env()), env(), vi.fn())
    );
  });

  it('draws in the focus colour and thickness, faded through its alpha', () => {
    const drawn = marks(layout([{ at: 0.5, rect: A }], { color: '#ff0000', thickness: 5 }));

    expect(drawn.length).toBeGreaterThan(1);
    expect(drawn.every((f) => f.type === 'drawbox' && values(f).t === '5')).toBe(true);
    expect(values(drawn[0]).color).toMatch(/^0xff0000@0\.\d+$/);
    expect(values(drawn.at(-1) as Filter).color).toBe('0xff0000@1');
  });

  it('focus without a known capture size warns and draws no mark', () => {
    const note = vi.fn();

    expect(marks(TWO, env({ sizes: undefined }), note)).toEqual([]);
    expect(note).toHaveBeenCalledWith(expect.stringMatching(/walkthrough_focus_unavailable/));
  });

  it('no drawbox in the build draws no mark', () => {
    const note = vi.fn();

    expect(marks(TWO, env({ missing: new Set(['drawbox']) }), note)).toEqual([]);
    expect(note).toHaveBeenCalledWith(expect.stringMatching(/walkthrough_focus_unavailable/));
  });
});

// The spotlight style: the pane dimmed around each step's region by four drawbox veils, the hole easing in with the
// caption and gliding from one region to the next, the dim lifting around a step that names no region.

const SPOT = (steps: Array<{ at: number; rect?: typeof A }>, focus: Record<string, unknown> = {}) =>
  layout(steps, { style: 'spotlight', ...focus });

function spots(target: ReturnType<typeof layout>, environment = env(), note = vi.fn()): Filter[] {
  return spotlightMarks(target, walkthroughPlace(target, environment), environment, note);
}

describe('walkthrough spotlight', () => {
  it("the spotlight dims around the step's region inside the pane", () => {
    const target = SPOT([
      { at: 0.5, rect: A },
      { at: 2.5, rect: B },
    ]);
    const place = walkthroughPlace(target, env());
    const hole = mapSourceRect(A, place.fit as NonNullable<typeof place.fit>, place.rect);
    const held = spots(target).filter((f) => values(f).enable === "'gte(t,0.8)*lt(t,2.5)'");
    const color = withAlpha('0x000000', 0.5);

    expect(held).toHaveLength(4);
    expect(held.every((f) => f.type === 'drawbox' && values(f).t === 'fill' && values(f).color === color)).toBe(true);
    expect(held.map((f) => [values(f).x, values(f).y, values(f).w, values(f).h])).toEqual(
      veils(place.rect, hole)
        .filter((r) => r.w >= 1 && r.h >= 1)
        .map((r) => [String(r.x), String(r.y), String(r.w), String(r.h)])
    );
  });

  it('the hole glides between regions', () => {
    const target = SPOT([
      { at: 0.5, rect: A },
      { at: 2.5, rect: B },
    ]);
    const place = walkthroughPlace(target, env());
    const fit = place.fit as NonNullable<typeof place.fit>;
    const a = mapSourceRect(A, fit, place.rect);
    const b = mapSourceRect(B, fit, place.rect);
    const gliding = spots(target).filter((f) => {
      const { enable } = values(f);

      return /^'gte\(t,2\.\d+\)\*lt\(t,2\.\d+\)'$/.test(enable) && Number(/lt\(t,([\d.]+)\)/.exec(enable)?.[1]) <= 2.8;
    });
    const tops = gliding.filter((f) => values(f).x === String(place.rect.x) && values(f).w === String(place.rect.w));

    expect(gliding.length).toBeGreaterThan(8);
    // The top veil ends at the hole's top edge, which moves from A's to B's, never leaving them.
    const edges = tops.filter((f) => Number(values(f).y) === place.rect.y).map((f) => Number(values(f).h));

    expect(edges.every((h) => h > a.y - place.rect.y && h < b.y - place.rect.y)).toBe(true);
    expect(gliding.every((f) => values(f).color === withAlpha('0x000000', 0.5))).toBe(true);
  });

  it('a step without focus lifts the dim', () => {
    const target = SPOT([{ at: 0.5, rect: A }, { at: 2 }, { at: 4, rect: B }]);
    const drawn = spots(target);
    const lifting = drawn.filter((f) => /^'gte\(t,2\.\d+\)/.test(values(f).enable));
    const alphas = [...new Set(lifting.map((f) => Number(/@([\d.]+)$/.exec(values(f).color)?.[1])))];

    expect(alphas.length).toBeGreaterThan(1);
    expect(alphas.every((alpha, i) => i === 0 || alpha < alphas[i - 1])).toBe(true);
    expect(Math.max(...alphas)).toBeLessThan(0.5);
    // Nothing holds while the step without focus plays.
    expect(drawn.some((f) => values(f).enable === "'gte(t,2.3)*lt(t,4)'")).toBe(false);
  });

  it('dims by the layout dim, in its colour', () => {
    const drawn = spots(SPOT([{ at: 0.5, rect: A }], { dim: 0.7, color: '#101010' }));

    expect(values(drawn.at(-1) as Filter).color).toBe(withAlpha('0x101010', 0.7));
  });

  it('the veils stay inside the pane', () => {
    const target = SPOT([
      { at: 0.5, rect: A },
      { at: 2.5, rect: B },
    ]);
    const { rect } = walkthroughPlace(target, env());

    for (const f of spots(target)) {
      const v = Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Number(values(f)[k])]));

      expect(v.x).toBeGreaterThanOrEqual(rect.x);
      expect(v.y).toBeGreaterThanOrEqual(rect.y);
      expect(v.x + v.w).toBeLessThanOrEqual(rect.x + rect.w + 1e-6);
      expect(v.y + v.h).toBeLessThanOrEqual(rect.y + rect.h + 1e-6);
    }
  });

  it('without a known capture size it warns and draws nothing', () => {
    const note = vi.fn();

    expect(spots(SPOT([{ at: 0.5, rect: A }]), env({ sizes: undefined }), note)).toEqual([]);
    expect(note).toHaveBeenCalledWith(expect.stringMatching(/walkthrough_focus_unavailable/));
  });

  it('no drawbox in the build draws nothing', () => {
    const note = vi.fn();

    expect(spots(SPOT([{ at: 0.5, rect: A }]), env({ missing: new Set(['drawbox']) }), note)).toEqual([]);
    expect(note).toHaveBeenCalledWith(expect.stringMatching(/walkthrough_focus_unavailable/));
  });
});
