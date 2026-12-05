import { describe, expect, it, vi } from 'vitest';
import type { Filter } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { glideSamples, highlightMarks, spotlightMarks } from '@/editor/presets/layout-walkthrough-marks';
import { walkthroughFocusTransitions } from '@/core/layout/walkthrough-timeline';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { mapSourceRect } from '@/core/layout/comparison-geometry';
import { veils } from '@/editor/presets/layout-comparison-focus';
import { withAlpha } from '@/editor/presets/graphics-spec';
import { FOCUS_ENTRY, FOCUS_MOVE, focusExit } from '@/core/motion/focus-easing';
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
// What holds from the settle at 0.8 to `until`: the base in one window, the detail once it has come in (two frames).
const SETTLED = "'gte(t,0.866667)";
const heldAt = (drawn: Filter[], until: number) =>
  drawn.filter((f) =>
    [`'gte(t,0.8)*lt(t,${until})'`, `${SETTLED}*lt(t,${until})'`].includes((f.values as Record<string, string>).enable)
  );
const TWO = layout([
  { at: 0.5, rect: A },
  { at: 2.5, rect: B },
]);

describe('walkthrough highlight', () => {
  it('the highlight settles onto its region as it eases in with the caption', () => {
    const [first] = walkthroughFocusTransitions(TWO, 6);
    const samples = glideSamples(first, 0.3, 30);
    const alphas = samples.map((sample) => sample.alpha);
    const widths = samples.map((sample) => sample.rect.w);

    expect(samples[0].from).toBeCloseTo(0.5, 6);
    expect(samples.at(-1)?.to).toBeCloseTo(0.8, 6);
    expect(alphas.every((alpha, i) => i === 0 || alpha > alphas[i - 1])).toBe(true);
    // Decelerating: the first frame is already well past a linear fade.
    expect(alphas[0]).toBeCloseTo(FOCUS_ENTRY(1 / samples.length), 6);
    expect(alphas.at(-1)).toBe(1);
    // From slightly larger onto the region, on its centre.
    expect(widths.every((w, i) => i === 0 || w < widths[i - 1])).toBe(true);
    expect(widths[0]).toBeGreaterThan(A.w);
    expect(samples.at(-1)?.rect).toEqual(A);
    expect(samples.every((sample) => Math.abs(sample.rect.x + sample.rect.w / 2 - (A.x + A.w / 2)) < 1e-9)).toBe(true);

    const place = walkthroughPlace(TWO, env());
    // Half-open: the held box is gone on the frame the glide to the next region starts.
    const held = heldAt(marks(TWO), 2.5);
    const at = mapSourceRect(A, place.fit as NonNullable<typeof place.fit>, place.rect);

    // Four strokes and four corners at a lower alpha, which soften the ring's corners.
    expect(held).toHaveLength(8);
    expect(held.every((f) => f.type === 'drawbox' && values(f).t === 'fill')).toBe(true);
    expect(held.map((f) => [values(f).x, values(f).y, values(f).w, values(f).h])).toContainEqual([
      String(at.x + 3),
      String(at.y),
      String(at.w - 6),
      '3',
    ]);
    expect(held.filter((f) => values(f).w === '3' && values(f).h === '3')).toHaveLength(4);
  });

  it('the highlight glides to the next region', () => {
    const [, second] = walkthroughFocusTransitions(TWO, 6);
    const samples = glideSamples(second, 0.3, 30);

    expect(samples[0].from).toBeCloseTo(2.5, 6);
    expect(samples.at(-1)?.to).toBeCloseTo(2.8, 6);
    expect(samples.every((sample) => sample.alpha === 1)).toBe(true);
    expect(samples.every((sample) => sample.rect.x > A.x && sample.rect.x < B.x)).toBe(true);
    expect(samples.every((sample, i) => i === 0 || sample.rect.x > samples[i - 1].rect.x)).toBe(true);
    // The move curve, sampled mid-frame.
    const middle = samples[4];
    const p = (4 + 0.5) / samples.length;

    expect(middle.rect.x).toBeCloseTo(A.x + (B.x - A.x) * FOCUS_MOVE(p), 6);
  });

  it('a step without focus fades the mark out and back in', () => {
    const three = layout([{ at: 0.5, rect: A }, { at: 2 }, { at: 4, rect: B }]);
    const [, out, back] = walkthroughFocusTransitions(three, 6);
    const leaving = glideSamples(out, 0.3, 30);
    const arriving = glideSamples(back, 0.3, 30);
    const centre = (rect: typeof A) => [rect.x + rect.w / 2, rect.y + rect.h / 2];

    // The exit is shorter than the entry (two thirds of the ramp) and front-loaded; the mark releases on its region,
    // starting on the frame the caption changes (no repeated full-strength frame), and the faded last frame is
    // not drawn.
    expect(leaving[0].from).toBeCloseTo(2, 6);
    expect(leaving[0].alpha).toBeCloseTo(1 - focusExit(1 / (leaving.length + 1)), 6);
    expect(leaving[0].alpha).toBeLessThan(1);
    expect(leaving.at(-1)?.to).toBeCloseTo(2.2 - 1 / 30, 6);
    expect(leaving.at(-1)?.alpha).toBeGreaterThan(0);
    expect(leaving.every((sample, i) => i === 0 || sample.alpha < leaving[i - 1].alpha)).toBe(true);
    expect(leaving[1].alpha).toBeLessThan(1 - 1 / leaving.length);
    expect(leaving.every((sample) => sample.rect.w >= A.w)).toBe(true);
    expect(arriving.every((sample, i) => i === 0 || sample.alpha > arriving[i - 1].alpha)).toBe(true);
    // Each fade stays on its own region: nothing sweeps across the frame.
    expect(leaving.every((sample) => centre(sample.rect).join() === centre(A).join())).toBe(true);
    expect(arriving.every((sample) => centre(sample.rect).join() === centre(B).join())).toBe(true);
    // Nothing holds while the step without focus plays: the whole capture shows.
    expect(marks(three).some((f) => /'gte\(t,2\.[23]\d*\)\*lt\(t,4\)'/.test(values(f).enable))).toBe(false);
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
    const strokes = drawn.filter((f) => values(f).color === '0xff0000@1');

    expect(drawn.length).toBeGreaterThan(1);
    expect(drawn.every((f) => f.type === 'drawbox' && values(f).t === 'fill')).toBe(true);
    expect(values(drawn[0]).color).toMatch(/^0xff0000@0\.\d+$/);
    expect(strokes.length).toBeGreaterThan(0);
    expect(strokes.every((f) => values(f).w === '5' || values(f).h === '5')).toBe(true);
  });

  it('releases the last mark before the section ends, not on the cut', () => {
    const drawn = marks(layout([{ at: 0.5, rect: A }]));
    const ends = drawn.map((f) => Number(/lt\(t,([\d.]+)\)/.exec(values(f).enable)?.[1]));
    const held = heldAt(drawn, 5.8);
    const latest = Math.max(...ends);
    const last = drawn.filter((f) => ends[drawn.indexOf(f)] === latest);

    expect(held.length).toBe(8);
    expect(latest).toBeLessThan(6);
    expect(last.every((f) => Number(/@([\d.]+)$/.exec(values(f).color)?.[1]) < 0.5)).toBe(true);
  });

  it('releases the last mark before the clip ends even when its ramp runs into the end', () => {
    const covering = (drawn: Filter[], t: number) =>
      drawn.filter((f) => {
        const [, from, to] = /gte\(t,([\d.]+)\)\*lt\(t,([\d.]+)\)/.exec(values(f).enable) ?? [];

        return Number(from) <= t && t < Number(to);
      });
    const alpha = (f: Filter) => Number(/@([\d.]+)$/.exec(values(f).color)?.[1]);

    for (const steps of [
      [{ at: 5.8, rect: A }],
      [
        { at: 0.5, rect: A },
        { at: 5.8, rect: B },
      ],
    ]) {
      for (const drawn of [marks(layout(steps)), spots(SPOT(steps))]) {
        const last = covering(drawn, 6 - 0.5 / 30);
        const peak = Math.max(...drawn.map(alpha));

        // The entry is shortened so a release fits: the mark peaks, then is mostly gone on the last frame.
        expect(peak).toBeGreaterThan(0.49);
        expect(last.every((f) => alpha(f) < 0.5 * peak)).toBe(true);
      }
    }
  });

  it('never stacks two marks on one frame, whatever the timing', () => {
    const C = { x: 300, y: 200, w: 220, h: 160 };
    const cases: Array<[Array<{ at: number; rect?: typeof A }>, Partial<LayoutEnv>, Record<string, unknown>?]> = [
      [
        [
          { at: 1, rect: A },
          { at: 5.65, rect: C },
        ],
        {},
      ],
      [
        [
          { at: 1, rect: A },
          { at: 5.62, rect: C },
        ],
        {},
      ],
      [
        [
          { at: 1, rect: A },
          { at: 5.75, rect: C },
        ],
        {},
      ],
      [
        [
          { at: 1, rect: A },
          { at: 5.95, rect: C },
        ],
        {},
      ],
      [[{ at: 5.9, rect: A }], {}],
      [
        [
          { at: 1.01, rect: A },
          { at: 3, rect: C },
        ],
        { fps: 25 },
      ],
      // A short ramp whose sampled entry would overrun the next step's start by a fraction of a sample.
      [
        [
          { at: 1, rect: A },
          { at: 1.26, rect: C },
        ],
        {},
        { ramp: 0.25 },
      ],
      [
        [
          { at: 1, rect: A },
          { at: 1.26, rect: C },
        ],
        { fps: 60 },
        { ramp: 0.25 },
      ],
    ];

    for (const [steps, overrides, focus] of cases) {
      const environment = env(overrides);
      const target = SPOT(steps, focus);
      const { rect } = walkthroughPlace(target, environment);
      // A pixel in the pane's corner, far from every region: only the full dim ever covers it.
      const [px, py] = [rect.x + 1, rect.y + 1];
      const covering = spots(target, environment).filter((f) => {
        const v = Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Number(values(f)[k])]));

        return v.x <= px && px < v.x + v.w && v.y <= py && py < v.y + v.h;
      });

      for (let n = 0; n < environment.duration * environment.fps; n++) {
        // A frame's t is its start, as drawbox reads it against the rounded window bounds.
        const t = n / environment.fps;
        const on = covering.filter((f) => {
          const [, from, to] = /gte\(t,([\d.]+)\)\*lt\(t,([\d.]+)\)/.exec(values(f).enable) ?? [];

          return Number(from) <= t && t < Number(to);
        });
        const through = on.reduce((light, f) => light * (1 - Number(/@([\d.]+)$/.exec(values(f).color)?.[1])), 1);

        expect(on.length, `${JSON.stringify(steps)} frame ${n}`).toBeLessThanOrEqual(1);
        expect(1 - through).toBeLessThanOrEqual(0.5 + 1e-6);
      }
    }
  });

  it('a region too small for its strokes is still drawn, as a filled box', () => {
    const tiny = layout([{ at: 0.5, rect: { x: 100, y: 100, w: 4, h: 4 } }], { thickness: 12 });
    const drawn = marks(tiny);

    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((f) => f.type === 'drawbox' && values(f).t === 'fill')).toBe(true);
    expect(drawn.some((f) => /^'gte\(t,0\.8\)\*lt\(t,5\.\d+\)'$/.test(values(f).enable))).toBe(true);
  });

  it('draws only strokes while the mark moves and adds the corners over the held span', () => {
    const drawn = marks(TWO);
    const moving = drawn.filter(
      (f) => values(f).enable.startsWith("'gte(t,0.5") && !values(f).enable.includes('lt(t,2.5)')
    );

    expect(moving.length).toBeGreaterThan(0);
    expect(moving.some((f) => values(f).w === '3' && values(f).h === '3')).toBe(false);
  });

  it('fades the corners in over a few frames as the mark settles, the strokes held in one box', () => {
    const drawn = marks(TWO);
    const start = (f: Filter) => Number(/gte\(t,([\d.]+)\)/.exec(values(f).enable)?.[1]);
    const alpha = (f: Filter) => Number(/@([\d.]+)$/.exec(values(f).color)?.[1]);
    const corners = drawn
      .filter((f) => values(f).w === '3' && values(f).h === '3' && start(f) >= 0.8 && start(f) < 2.5)
      .sort((a, b) => start(a) - start(b));
    const steps = [...new Set(corners.map(start))];
    const levels = steps.map((at) => alpha(corners.find((f) => start(f) === at) as Filter));

    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps[0]).toBeCloseTo(0.8, 6);
    expect(levels.every((level, i) => i === 0 || level > levels[i - 1])).toBe(true);
    expect(levels[0]).toBeLessThan(levels.at(-1) as number);
    // The strokes do not step: one window from the settle to the next step.
    expect(drawn.filter((f) => values(f).enable === "'gte(t,0.8)*lt(t,2.5)'")).toHaveLength(4);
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
    const held = heldAt(spots(target), 2.5);
    const color = withAlpha('0x000000', 0.5);
    const full = held.filter((f) => values(f).color === color);
    const feather = { x: hole.x - 8, y: hole.y - 8, w: hole.w + 16, h: hole.h + 16 };
    const alphas = new Set(held.map((f) => values(f).color));

    expect(held.every((f) => f.type === 'drawbox' && values(f).t === 'fill')).toBe(true);
    // The full dim stops 8 px from the hole; two lighter bands soften the edge.
    expect(full.map((f) => [values(f).x, values(f).y, values(f).w, values(f).h])).toEqual(
      veils(place.rect, feather)
        .filter((r) => r.w >= 1 && r.h >= 1)
        .map((r) => [String(r.x), String(r.y), String(r.w), String(r.h)])
    );
    expect(alphas.size).toBe(3);
    expect(held).toHaveLength(12);
  });

  it('feathers the hole in steps of equal contrast', () => {
    for (const dim of [0.3, 0.5, 0.8]) {
      const target = SPOT(
        [
          { at: 0.5, rect: A },
          { at: 2.5, rect: B },
        ],
        { dim }
      );
      const held = heldAt(spots(target), 2.5);
      // What each level lets through, from the hole (1) out to the full dim.
      const through = [
        1,
        ...[...new Set(held.map((f) => Number(/@([\d.]+)$/.exec(values(f).color)?.[1])))].sort((a, b) => a - b),
      ].map((alpha) => (alpha === 1 ? 1 : 1 - alpha));
      const ratios = through.slice(1).map((level, i) => level / through[i]);
      const even = (1 - dim) ** (1 / 3);

      // The eye reads a step by its ratio: three equal ones, none harsher than the others.
      expect(through.at(-1)).toBeCloseTo(1 - dim, 6);
      expect(ratios).toHaveLength(3);
      expect(ratios.every((ratio) => Math.abs(ratio - even) < 1e-3)).toBe(true);
    }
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
    const tops = gliding.filter(
      (f) =>
        values(f).x === String(place.rect.x) &&
        values(f).w === String(place.rect.w) &&
        values(f).color === withAlpha('0x000000', 0.5)
    );

    expect(gliding.length).toBeGreaterThan(8);
    // While it glides the veils alone stop 4 px above the hole (the middle of the feather), which moves from A's to B's,
    // easing out of the first and into the second (the end frames round onto them).
    const edges = tops.filter((f) => Number(values(f).y) === place.rect.y).map((f) => Number(values(f).h));
    const [low, high] = [a.y - 4 - place.rect.y, b.y - 4 - place.rect.y];

    expect(edges.every((h, i) => h >= low && h <= high && (i === 0 || h >= edges[i - 1]))).toBe(true);
    expect(edges.filter((h) => h > low && h < high).length).toBeGreaterThan(4);
  });

  it('fades the feather bands in over a few frames as the hole settles', () => {
    const target = SPOT([
      { at: 0.5, rect: A },
      { at: 2.5, rect: B },
    ]);
    const place = walkthroughPlace(target, env());
    const hole = mapSourceRect(A, place.fit as NonNullable<typeof place.fit>, place.rect);
    const start = (f: Filter) => Number(/gte\(t,([\d.]+)\)/.exec(values(f).enable)?.[1]);
    const alpha = (f: Filter) => Number(/@([\d.]+)$/.exec(values(f).color)?.[1]);
    // The top box of the band nearest the hole, and of the band past it, at each start from the settle.
    const band = (offset: number) =>
      spots(target)
        .filter(
          (f) =>
            values(f).x === String(hole.x - offset) &&
            values(f).y === String(hole.y - offset) &&
            start(f) >= 0.8 &&
            start(f) < 2.5
        )
        .sort((a, b) => start(a) - start(b));
    const inner = band(4);
    const outer = band(8);

    expect(inner.length).toBeGreaterThanOrEqual(3);
    expect(start(inner[0])).toBeCloseTo(0.8, 6);
    // The band by the hole darkens from nothing, the one past it lightens from the full dim, frame by frame.
    expect(inner.map(alpha).every((a, i, all) => i === 0 || a > all[i - 1])).toBe(true);
    expect(outer.map(alpha).every((a, i, all) => i === 0 || a < all[i - 1])).toBe(true);
    expect(alpha(outer[0])).toBeLessThan(0.5);
  });

  it('a step without focus lifts the dim', () => {
    const target = SPOT([{ at: 0.5, rect: A }, { at: 2 }, { at: 4, rect: B }]);
    const drawn = spots(target);
    const lifting = drawn.filter((f) => /^'gte\(t,2(\.\d+)?\)/.test(values(f).enable));
    // The full dim of each frame (its feather bands are lighter), in time order.
    const peaks = new Map<string, number>();

    for (const f of lifting) {
      const alpha = Number(/@([\d.]+)$/.exec(values(f).color)?.[1]);

      peaks.set(values(f).enable, Math.max(alpha, peaks.get(values(f).enable) ?? 0));
    }

    const alphas = [...peaks.values()];

    expect(alphas.length).toBeGreaterThan(1);
    // The lift starts on the frame the caption changes, already below the full dim, and front-loads its relief.
    expect(lifting.at(0)?.values?.enable).toMatch(/^'gte\(t,2\)/);
    expect(alphas[0]).toBeCloseTo(0.5 * (1 - focusExit(1 / (alphas.length + 1))), 2);
    expect(alphas.every((alpha, i) => i === 0 || alpha < alphas[i - 1])).toBe(true);
    expect(alphas[1]).toBeLessThan(0.5 * (1 - 2 / (alphas.length + 1)));
    // Nothing holds while the step without focus plays.
    expect(drawn.some((f) => values(f).enable === "'gte(t,2.3)*lt(t,4)'")).toBe(false);
  });

  it('dims by the layout dim, in its colour', () => {
    const drawn = spots(SPOT([{ at: 0.5, rect: A }], { dim: 0.7, color: '#101010' }));

    expect(drawn.some((f) => values(f).color === withAlpha('0x101010', 0.7))).toBe(true);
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

  it('the veils stay inside the pane with a declared size and a region past the capture', () => {
    const declared = (steps: Array<{ at: number; rect?: typeof A }>) =>
      WalkthroughLayoutSchema.parse({ ...SPOT(steps), size: [CAPTURE.w, CAPTURE.h] });
    const unprobed = env({ sizes: undefined });

    for (const target of [
      declared([{ at: 0.5, rect: { x: 900, y: 700, w: 200, h: 100 } }]),
      declared([{ at: 0.5, rect: { x: 560, y: 420, w: 300, h: 200 } }]),
    ]) {
      const { rect } = walkthroughPlace(target, unprobed);
      const drawn = spots(target, unprobed);

      expect(drawn.length).toBeGreaterThan(0);

      for (const f of drawn) {
        const v = Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Number(values(f)[k])]));

        expect(v.x).toBeGreaterThanOrEqual(rect.x);
        expect(v.y).toBeGreaterThanOrEqual(rect.y);
        expect(v.x + v.w).toBeLessThanOrEqual(rect.x + rect.w + 1e-6);
        expect(v.y + v.h).toBeLessThanOrEqual(rect.y + rect.h + 1e-6);
      }
    }
  });

  it('the highlight stays inside the pane with a declared size and a region past the capture', () => {
    const unprobed = env({ sizes: undefined });

    for (const rect of [
      { x: 100, y: 400, w: 300, h: 200 },
      { x: 100, y: 470, w: 100, h: 100 },
    ]) {
      const target = WalkthroughLayoutSchema.parse({ ...layout([{ at: 0.5, rect }]), size: [CAPTURE.w, CAPTURE.h] });
      const pane = walkthroughPlace(target, unprobed).rect;
      const drawn = marks(target, unprobed);

      expect(drawn.length).toBeGreaterThan(0);

      for (const f of drawn) {
        const v = Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Number(values(f)[k])]));

        expect(v.x).toBeGreaterThanOrEqual(pane.x);
        expect(v.y).toBeGreaterThanOrEqual(pane.y);
        expect(v.x + v.w).toBeLessThanOrEqual(pane.x + pane.w + 1e-6);
        expect(v.y + v.h).toBeLessThanOrEqual(pane.y + pane.h + 1e-6);
      }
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
