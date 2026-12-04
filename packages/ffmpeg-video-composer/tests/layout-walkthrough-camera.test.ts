import { describe, expect, it, vi } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout';
import { cameraFilters, cameraKeys } from '@/editor/presets/layout-walkthrough-camera';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { SUPERSAMPLE } from '@/editor/presets/layout-comparison-focus';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { walkthroughFocusTransitions } from '@/core/layout/walkthrough-timeline';
import { containFit, focusView } from '@/core/layout/comparison-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// The zoom style of a walkthrough focus: one zoompan whose zoom and top-left corner each ease from one step's
// view of the capture to the next, on the pane's own frame clock, read after the redaction.

const FRAME = { w: 1280, h: 720 };
const SIZE = { w: 1280, h: 720 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const A = { x: 100, y: 60, w: 400, h: 225 };
const B = { x: 700, y: 400, w: 400, h: 225 };
const RAMP = 0.4;
const EASE = 'ease-in-out-cubic';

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

function keys(steps: Array<{ at: number; rect?: typeof A }>) {
  return cameraKeys(walkthroughFocusTransitions(layout(steps), 6), SIZE, { ramp: RAMP }, FIT);
}

describe('walkthrough zoom camera', () => {
  it('the camera starts on the whole capture', () => {
    const { z, x, y } = keys([{ at: 0.5, rect: A }]);

    expect(z[0]).toEqual({ t: 0, v: 1 });
    expect(x[0]).toEqual({ t: 0, v: 0 });
    expect(y[0]).toEqual({ t: 0, v: 0 });
  });

  it("each step eases to its region's view", () => {
    const view = focusView(A, SIZE);
    const { z, x, y } = keys([{ at: 0.5, rect: A }]);

    expect(z).toContainEqual({ t: 0.5, v: 1 });
    expect(z).toContainEqual({ t: 0.9, v: view.scale, ease: EASE });
    expect(x).toContainEqual({ t: 0.9, v: SUPERSAMPLE * view.vx, ease: EASE });
    expect(y).toContainEqual({ t: 0.9, v: SUPERSAMPLE * view.vy, ease: EASE });
  });

  it('the camera moves from one region to the next', () => {
    const [a, b] = [focusView(A, SIZE), focusView(B, SIZE)];
    const { x, z } = keys([
      { at: 0.5, rect: A },
      { at: 2.5, rect: B },
    ]);

    expect(x).toContainEqual({ t: 2.5, v: SUPERSAMPLE * a.vx });
    expect(x).toContainEqual({ t: 2.9, v: SUPERSAMPLE * b.vx, ease: EASE });
    expect(z).toContainEqual({ t: 2.5, v: a.scale });
    expect(z).toContainEqual({ t: 2.9, v: b.scale, ease: EASE });
  });

  it('a step without focus pulls back to the whole capture', () => {
    const { z, x, y } = keys([{ at: 0.5, rect: A }, { at: 2.5 }]);

    expect(z.at(-1)).toEqual({ t: 2.9, v: 1, ease: EASE });
    expect(x.at(-1)).toEqual({ t: 2.9, v: 0, ease: EASE });
    expect(y.at(-1)).toEqual({ t: 2.9, v: 0, ease: EASE });
  });

  it('a first step at 0 keeps its key times strictly increasing', () => {
    const { z } = keys([{ at: 0, rect: A }]);

    expect(z.map((key) => key.t)).toEqual([0, RAMP]);
  });

  it('a step shorter than the ramp settles at the next step', () => {
    const { z } = keys([
      { at: 0.5, rect: A },
      { at: 0.7, rect: B },
    ]);

    expect(z.map((key) => key.t)).toEqual([0, 0.5, 0.7, 0.7 + RAMP]);
  });

  it('a step skipped for sharing its time holds the view the camera is on', () => {
    const b = focusView(B, SIZE);
    const { x, y } = keys([
      { at: 1, rect: A },
      { at: 1, rect: B },
    ]);

    expect(x).toEqual([
      { t: 0, v: 0 },
      { t: 1, v: 0 },
      { t: 1 + RAMP, v: SUPERSAMPLE * b.vx, ease: EASE },
    ]);
    expect(y[1]).toEqual({ t: 1, v: 0 });
  });

  it('reads focus.scale and focus.padding as the comparison zoom does', () => {
    const scaled = cameraKeys(
      walkthroughFocusTransitions(layout([{ at: 0.5, rect: A }]), 6),
      SIZE,
      {
        ramp: RAMP,
        scale: 2,
      },
      FIT
    );

    expect(scaled.z.at(-1)?.v).toBe(2);

    const padded = cameraKeys(
      walkthroughFocusTransitions(layout([{ at: 0.5, rect: A }]), 6),
      SIZE,
      {
        ramp: RAMP,
        padding: 100,
      },
      FIT
    );

    expect(padded.z.at(-1)?.v).toBeLessThan(focusView(A, SIZE).scale);
    expect(padded.z.at(-1)?.v).toBeGreaterThan(1);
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
