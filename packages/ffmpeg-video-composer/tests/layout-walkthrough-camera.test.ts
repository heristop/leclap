import { describe, expect, it, vi } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout';
import { cameraFilters, cameraMoves, cameraTracks } from '@/editor/presets/layout-walkthrough-camera';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { SUPERSAMPLE } from '@/editor/presets/layout-comparison-focus';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { walkthroughFocusTransitions } from '@/core/layout/walkthrough-timeline';
import { cameraPath } from '@/core/layout/walkthrough-camera-path';
import { NAMED_CURVES } from '@/core/motion/curves';
import { containFit, focusView } from '@/core/layout/comparison-geometry';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// The zoom style of a walkthrough focus: one zoompan that films the redacted capture through a camera moving from
// one step's view to the next (walkthrough-camera-path.ts), eased in and out over the step's ramp, on the pane's
// own frame clock.

const FRAME = { w: 1280, h: 720 };
const SIZE = { w: 1280, h: 720 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const A = { x: 100, y: 60, w: 400, h: 225 };
const B = { x: 700, y: 400, w: 400, h: 225 };
const RAMP = 0.4;
const WHOLE = { scale: 1, x: 0, y: 0 };

function layout(steps: Array<{ at: number; rect?: typeof A }>, overrides: Record<string, unknown> = {}) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    focus: { style: 'zoom', steps },
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: FRAME.w,
    height: FRAME.h,
    fps: 30,
    duration: 6,
    self: 'walkthrough',
    sections: [],
    sizes: [SIZE],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

const FIT = containFit(SIZE, { w: FRAME.w - 2 * GEOMETRY.padding, h: FRAME.h - GEOMETRY.top - GEOMETRY.bottom });
const viewOf = (rect: typeof A) => {
  const { scale, vx, vy } = focusView(rect, SIZE);

  return { scale, x: vx, y: vy };
};

function moves(steps: Array<{ at: number; rect?: typeof A }>, focus: object = {}) {
  return cameraMoves(walkthroughFocusTransitions(layout(steps), 6), SIZE, { ramp: RAMP, ...focus }, FIT);
}

// The camera at a section time, read back from the emitted tracks as zoompan reads them: the zoom first, clipped
// to its range, then the corner (which may read `zoom`), clipped to keep the window inside the frame (capture px).
function cameraAt(steps: Array<{ at: number; rect?: typeof A }>, t: number) {
  return trackView(cameraTracks(moves(steps), SIZE, '(on/30)'), t);
}

function trackView(tracks: { z: string; x: string; y: string }, t: number, size = SIZE) {
  const zoom = Math.min(10, Math.max(1, evaluateExpr(tracks.z, { on: t * 30 }) as number));
  const at = (expr: string, side: number) => {
    const value = evaluateExpr(expr, { on: t * 30, zoom }) as number;

    return Math.min(Math.max(value, 0), SUPERSAMPLE * side * (1 - 1 / zoom)) / SUPERSAMPLE;
  };

  return { scale: zoom, x: at(tracks.x, size.w), y: at(tracks.y, size.h) };
}

describe('walkthrough zoom camera', () => {
  it('the camera starts on the whole capture and eases to the region over the ramp', () => {
    const [first] = moves([{ at: 0.5, rect: A }]);

    expect(first).toEqual({ at: 0.5, span: RAMP, from: WHOLE, to: viewOf(A) });
  });

  it('the camera moves from one region to the next', () => {
    const [, second] = moves([
      { at: 0.5, rect: A },
      { at: 2.5, rect: B },
    ]);

    expect(second).toEqual({ at: 2.5, span: RAMP, from: viewOf(A), to: viewOf(B) });
  });

  it('a step without focus pulls back to the whole capture', () => {
    expect(moves([{ at: 0.5, rect: A }, { at: 2.5 }])[1]).toMatchObject({ from: viewOf(A), to: WHOLE });
  });

  it('a step shorter than the ramp settles at the next step', () => {
    const spans = moves([
      { at: 0.5, rect: A },
      { at: 0.7, rect: B },
    ]).map((move) => move.span);

    expect(spans[0]).toBeCloseTo(0.2, 9);
    expect(spans[1]).toBe(RAMP);
  });

  it('a step skipped for sharing its time moves from the view the camera is on', () => {
    const steps = moves([
      { at: 1, rect: A },
      { at: 1, rect: B },
    ]);

    expect(steps).toEqual([{ at: 1, span: RAMP, from: WHOLE, to: viewOf(B) }]);
  });

  it('reads focus.scale and focus.padding as the comparison zoom does', () => {
    expect(moves([{ at: 0.5, rect: A }], { scale: 2 })[0].to.scale).toBe(2);

    const padded = moves([{ at: 0.5, rect: A }], { padding: 100 })[0].to.scale;

    expect(padded).toBeLessThan(focusView(A, SIZE).scale);
    expect(padded).toBeGreaterThan(1);
  });

  it('the tracks follow the eased camera path, frame by frame', () => {
    const ease = NAMED_CURVES['ease-in-out-cubic'];
    const path = cameraPath(viewOf(A), viewOf(B), SIZE);
    const steps = [
      { at: 0.5, rect: A },
      { at: 2.5, rect: B },
    ];

    for (let frame = 0; frame <= 12; frame++) {
      const t = 2.5 + frame / 30;
      const want = path(ease(Math.min(1, (t - 2.5) / RAMP)));
      const got = cameraAt(steps, t);

      expect(got.scale, `frame ${frame}`).toBeCloseTo(want.scale, 2);
      expect(Math.abs(got.x - want.x), `frame ${frame}`).toBeLessThan(1.5);
      expect(Math.abs(got.y - want.y), `frame ${frame}`).toBeLessThan(1.5);
    }
  });

  it('pulls back out to the whole capture before the clip ends, as the marks release', () => {
    const ending = (steps: Array<{ at: number; rect?: typeof A }>) =>
      cameraMoves(walkthroughFocusTransitions(layout(steps), 6), SIZE, { ramp: RAMP }, FIT, 6);
    const release = RAMP * (2 / 3);

    expect(ending([{ at: 0.5, rect: A }]).at(-1)).toEqual({
      at: 6 - release,
      span: release,
      from: viewOf(A),
      to: WHOLE,
    });
    // Squeezed into what is left after the last move, down to 0.2 s; with less room it holds rather than snapping
    // out on the last frames, and none when the last move ends on the clip end.
    expect(ending([{ at: 5.4, rect: A }]).at(-1)?.span).toBeCloseTo(0.2, 9);
    expect(ending([{ at: 5.45, rect: A }])).toHaveLength(1);
    expect(ending([{ at: 5.6, rect: A }])).toHaveLength(1);
    expect(
      cameraMoves(walkthroughFocusTransitions(layout([{ at: 4.55, rect: A }]), 5), SIZE, { ramp: RAMP }, FIT, 5)
    ).toHaveLength(1);
    // A last step without a region is already on the whole capture.
    expect(ending([{ at: 0.5, rect: A }, { at: 3 }])).toHaveLength(2);

    const wlk = layout([{ at: 0.5, rect: A }]);
    const zoompan = cameraFilters(wlk, walkthroughPlace(wlk, env()), env(), () => {})?.find(
      (f) => f.type === 'zoompan'
    );
    const z = /z='([^']+)'/.exec(String(zoompan?.value ?? ''))?.[1] ?? '';

    expect(evaluateExpr(z, { on: 4 * 30 })).toBeCloseTo(viewOf(A).scale, 6);
    expect(evaluateExpr(z, { on: (6 - 1 / 30) * 30 }) as number).toBeLessThan(1.05);
  });

  it('keeps the anchored point within half an output pixel while it zooms in and out', () => {
    const WIDE = { w: 1920, h: 1080 };
    const pane = { w: FRAME.w - 2 * GEOMETRY.padding, h: FRAME.h - GEOMETRY.top - GEOMETRY.bottom };
    const cases = [
      { size: SIZE, rect: A, ramp: RAMP },
      { size: SIZE, rect: { x: 220, y: 125, w: 160, h: 90 }, ramp: RAMP, from: A },
      // A region on the right edge, whose rounded view would end past the capture.
      { size: SIZE, rect: { x: 946.1, y: 121.46, w: 290.96, h: 230.32 }, ramp: 2 },
      // A slow zoom on a larger capture, where tracks fitted apart drift by most of an output pixel.
      { size: WIDE, rect: { x: 1477.93, y: 325.83, w: 343.02, h: 126.15 }, ramp: 2 },
    ];

    for (const { size, rect, ramp, from } of cases) {
      const fit = containFit(size, pane);
      const transitions = walkthroughFocusTransitions(
        layout(
          from
            ? [
                { at: 0.5, rect: from },
                { at: 2.5, rect },
              ]
            : [{ at: 2.5, rect }]
        ),
        6
      );
      const all = cameraMoves(transitions, size, { ramp }, fit);
      const move = all.at(-1) as (typeof all)[number];
      const tracks = cameraTracks(all, size, '(on/30)');
      const [a, b] = [move.from, move.to].map((v) => ({ x: v.x, y: v.y, w: size.w / v.scale, h: size.h / v.scale }));
      // The point both windows share: it sits at the same place in each.
      const anchor = { x: (b.x * a.w - a.x * b.w) / (a.w - b.w), y: (b.y * a.h - a.y * b.h) / (a.h - b.h) };
      const onScreen = (t: number) => {
        const view = trackView(tracks, t, size);
        const k = (view.scale * fit.w) / size.w;

        return { x: (anchor.x - view.x) * k, y: (anchor.y - view.y) * k };
      };
      const rest = onScreen(2.4);

      for (let frame = 0; frame <= ramp * 30 + 2; frame++) {
        const now = onScreen(2.5 + frame / 30);
        const label = `${size.w}x${size.h} ${JSON.stringify(rect)} frame ${frame}`;

        expect(Math.abs(now.x - rest.x), label).toBeLessThan(0.5);
        expect(Math.abs(now.y - rest.y), label).toBeLessThan(0.5);
      }
    }
  });

  it('holds the whole capture before the first step and the region between steps', () => {
    const steps = [{ at: 0.5, rect: A }, { at: 3 }];
    const a = viewOf(A);

    expect(cameraAt(steps, 0.2)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(cameraAt(steps, 2).scale).toBeCloseTo(a.scale, 6);
    expect(cameraAt(steps, 2).x).toBeCloseTo(a.x, 3);
    expect(cameraAt(steps, 5).scale).toBeCloseTo(1, 6);
  });

  it('keeps its expressions bounded with four far-apart steps', () => {
    const corners = [
      { x: 0, y: 0, w: 200, h: 112 },
      { x: 1080, y: 600, w: 200, h: 120 },
      { x: 0, y: 600, w: 200, h: 120 },
      { x: 1080, y: 0, w: 200, h: 112 },
    ];
    const tracks = cameraTracks(
      moves(corners.map((rect, index) => ({ at: 0.5 + index * 1.2, rect }))),
      SIZE,
      '(on/30)'
    );

    expect(tracks.z.length + tracks.x.length + tracks.y.length).toBeLessThan(60_000);
  });

  it('the zoompan reads the frame clock', () => {
    const wlk = layout([{ at: 0.5, rect: A }]);
    const filters = cameraFilters(wlk, walkthroughPlace(wlk, env()), env(), () => {}) ?? [];
    const zoompan = filters.find((f) => f.type === 'zoompan')?.value ?? '';

    expect(filters.map((f) => f.type)).toEqual(['scale', 'zoompan', 'setsar']);
    expect(filters[0].value).toBe(`${SUPERSAMPLE * SIZE.w}:${SUPERSAMPLE * SIZE.h}:flags=lanczos`);
    expect(zoompan).toContain('(on/30)');
    expect(zoompan).toContain(':d=1');
    expect(zoompan).toContain(`:s=${FIT.w}x${FIT.h}`);
    expect(zoompan).toContain(':fps=30');
  });

  it('the zoom reads the redacted capture', () => {
    const wlk = layout([{ at: 0.5, rect: A }], { redact: [{ x: 120, y: 80, w: 100, h: 60 }] });
    const chains = walkthroughGraph(wlk, env());
    const order = (chain: FilterGraphChain) => chain.filters.map((f) => f.type);
    const split = chains.find((chain) => chain.inputs?.includes('input:wlk_0'));
    const body = chains.find((chain) => chain.filters.some((f) => f.type === 'zoompan')) as FilterGraphChain;

    expect(split && order(split)).toEqual(['split']);
    expect(chains.indexOf(split as FilterGraphChain)).toBeLessThan(chains.indexOf(body));
    expect(body.inputs).toEqual(['wlk_r']);
    expect(order(body)).toEqual(['trim', 'setpts', 'fps', 'scale', 'zoompan', 'setsar', 'pad']);
    // The zoom draws no marks on the frame.
    expect(order(chains.at(-1) as FilterGraphChain)).toEqual(['overlay']);
  });

  it('no zoompan in the build keeps the pane unzoomed', () => {
    const note = vi.fn();
    const wlk = layout([{ at: 0.5, rect: A }]);
    const missing = new Set(['zoompan']);

    expect(cameraFilters(wlk, walkthroughPlace(wlk, env()), env({ missing }), note)).toBeNull();
    expect(note).toHaveBeenCalledWith(expect.stringMatching(/walkthrough_focus_unavailable/));
  });

  it('a capture too large to supersample keeps the pane unzoomed, probed or declared', () => {
    const big = { w: 9000, h: 5000 };

    for (const [wlk, environment] of [
      [layout([{ at: 0.5, rect: A }]), env({ sizes: [big] })],
      [layout([{ at: 0.5, rect: A }], { size: [big.w, big.h] }), env({ sizes: undefined })],
    ] as const) {
      const note = vi.fn();

      expect(cameraFilters(wlk, walkthroughPlace(wlk, environment), environment, note)).toBeNull();
      expect(note).toHaveBeenCalledWith(expect.stringMatching(/walkthrough_focus_unavailable.*9000x5000/));
    }
  });

  it('an unknown capture size keeps the pane unzoomed and draws it plain', () => {
    const warn = vi.fn();
    const wlk = layout([{ at: 0.5, rect: A }]);
    const plain = walkthroughGraph(layout([{ at: 0.5, rect: A }], { focus: undefined }), env({ sizes: [null] }));

    expect(walkthroughGraph(wlk, env({ sizes: [null], warn }))).toEqual(plain);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/\[walkthrough_focus_unavailable\]/));
  });

  it('takes a zoom scale from 1 to 4 and a padding from 0 to 400', () => {
    const focus = (extra: object) => ({ style: 'zoom', steps: [{ at: 0.5, rect: A }], ...extra });
    const parse = (extra: object) =>
      WalkthroughLayoutSchema.safeParse({ type: 'walkthrough', source: 'a.webm', focus: focus(extra) }).success;

    expect(parse({ scale: 2, padding: 40 })).toBe(true);
    expect(parse({ scale: 0.5 })).toBe(false);
    expect(parse({ scale: 5 })).toBe(false);
    expect(parse({ padding: 401 })).toBe(false);
    // A ramp of 0 never reaches the camera: the layout refuses it.
    expect(parse({ ramp: 0 })).toBe(false);
  });
});
