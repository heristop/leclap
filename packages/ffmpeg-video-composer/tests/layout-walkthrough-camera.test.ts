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

// The camera at a section time, read back from the emitted tracks (in capture px).
function cameraAt(steps: Array<{ at: number; rect?: typeof A }>, t: number) {
  const tracks = cameraTracks(moves(steps), SIZE, '(on/30)');
  const at = (expr: string) => evaluateExpr(expr, { on: t * 30 }) as number;

  return { scale: at(tracks.z), x: at(tracks.x) / SUPERSAMPLE, y: at(tracks.y) / SUPERSAMPLE };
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
