import { describe, expect, it, vi } from 'vitest';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { cameraFilters } from '@/editor/presets/layout-walkthrough-camera';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { SUPERSAMPLE } from '@/editor/presets/layout-comparison-focus';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// `focus.follow: "cursor"`: the walkthrough camera follows the pointer (a recorded track, or one synthesized from the
// steps) instead of the step regions; `focus.easing: "spring"` settles its moves. Left at their defaults, nothing
// changes.

const SIZE = { w: 1280, h: 720 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const A = { x: 100, y: 60, w: 400, h: 225 };
const B = { x: 700, y: 400, w: 400, h: 225 };
const STEPS = [
  { at: 0.5, rect: A },
  { at: 3, rect: B },
];
// The pointer travels to (900, 500), clicks there, rests, then leaves for the top left and rests again.
const TRACK = {
  version: 1,
  size: [SIZE.w, SIZE.h],
  events: [
    { t: 0, x: 200, y: 200, type: 'move' },
    { t: 0.6, x: 900, y: 500, type: 'move' },
    { t: 1, x: 900, y: 500, type: 'down' },
    { t: 1.1, x: 900, y: 500, type: 'up' },
    { t: 3.2, x: 900, y: 500, type: 'move' },
    { t: 3.8, x: 250, y: 180, type: 'move' },
  ],
};

function layout(focus: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    focus: { style: 'zoom', steps: STEPS, ...focus },
    cursor: { track: TRACK },
    ...extra,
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
    sizes: [SIZE],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

function zoompanOf(wlk: ReturnType<typeof layout>, environment = env(), note = () => {}): string {
  const filters = cameraFilters(wlk, walkthroughPlace(wlk, environment), environment, note) ?? [];

  return String(filters.find((filter) => filter.type === 'zoompan')?.value ?? '');
}

function tracksOf(zoompan: string) {
  const read = (key: string) => new RegExp(`${key}='([^']+)'`).exec(zoompan)?.[1] ?? '';

  return { z: read('z'), x: read('x'), y: read('y') };
}

// The window zoompan cuts at a section time, in capture px: the zoom clipped to [1, 10], the corner kept inside.
function windowAt(zoompan: string, t: number) {
  const tracks = tracksOf(zoompan);
  const raw = evaluateExpr(tracks.z, { on: t * 30 }) as number;
  const zoom = Math.min(10, Math.max(1, raw));
  const corner = (expr: string, side: number) => {
    const value = evaluateExpr(expr, { on: t * 30, zoom }) as number;

    return Math.min(Math.max(value, 0), SUPERSAMPLE * side * (1 - 1 / zoom)) / SUPERSAMPLE;
  };
  const [x, y] = [corner(tracks.x, SIZE.w), corner(tracks.y, SIZE.h)];

  return { raw, zoom, x, y, w: SIZE.w / zoom, h: SIZE.h / zoom };
}

describe('walkthrough camera that follows the cursor', () => {
  it('takes follow, deadZone, idle, minDwell, easing and damping within their ranges', () => {
    const parse = (focus: object) =>
      WalkthroughLayoutSchema.safeParse({
        type: 'walkthrough',
        source: 'a.webm',
        focus: { style: 'zoom', steps: STEPS, ...focus },
      }).success;

    expect(parse({ follow: 'cursor', deadZone: 0.3, idle: 1.5, minDwell: 0.4, easing: 'spring', damping: 0.8 })).toBe(
      true
    );
    expect(parse({ follow: 'region', easing: 'ease' })).toBe(true);
    expect(parse({ follow: 'pointer' })).toBe(false);
    expect(parse({ deadZone: 0 })).toBe(false);
    expect(parse({ deadZone: 0.6 })).toBe(false);
    expect(parse({ idle: 0 })).toBe(false);
    expect(parse({ minDwell: 0 })).toBe(false);
    expect(parse({ easing: 'bounce' })).toBe(false);
    // Under 0.75 the spring overshoots past 3 %.
    expect(parse({ damping: 0.7 })).toBe(false);
    expect(parse({ damping: 2.5 })).toBe(false);
  });

  it('follow region and easing ease are the camera as it was, byte for byte', () => {
    const plain = walkthroughGraph(layout(), env());

    expect(walkthroughGraph(layout({ follow: 'region', easing: 'ease' }), env())).toEqual(plain);
    expect(walkthroughGraph(layout({ deadZone: 0.2, idle: 3, minDwell: 0.2 }), env())).toEqual(plain);
  });

  it('pushes in around the pointer where it clicks, not on the step region', () => {
    const zoompan = zoompanOf(layout({ follow: 'cursor', idle: 5 }));
    const before = windowAt(zoompan, 0.2);
    const resting = windowAt(zoompan, 2.5);

    expect(before.zoom).toBe(1);
    expect(resting.zoom).toBeCloseTo(2, 3);
    expect(Math.abs(resting.x + resting.w / 2 - 900)).toBeLessThan(2);
    expect(Math.abs(resting.y + resting.h / 2 - 500)).toBeLessThan(2);
    expect(zoompan).not.toEqual(zoompanOf(layout()));
  });

  it('the window follows the pointer: it holds it whenever the camera has settled', () => {
    const zoompan = zoompanOf(layout({ follow: 'cursor', idle: 5 }));
    const rests = [
      { t: 2.5, x: 900, y: 500 },
      { t: 5.5, x: 250, y: 180 },
    ];

    for (const rest of rests) {
      const view = windowAt(zoompan, rest.t);

      expect(view.zoom, `t ${rest.t}`).toBeGreaterThan(1.5);
      expect(rest.x).toBeGreaterThan(view.x);
      expect(rest.x).toBeLessThan(view.x + view.w);
      expect(rest.y).toBeGreaterThan(view.y);
      expect(rest.y).toBeLessThan(view.y + view.h);
    }
  });

  it('a synthesized pointer leads the camera to each step region', () => {
    const wlk = layout({ follow: 'cursor', idle: 5 }, { cursor: { synthesize: true } });
    const zoompan = zoompanOf(wlk);
    const view = windowAt(zoompan, 4.5);
    // The synthesized pointer rests 40 % across and 45 % down the region.
    const [px, py] = [B.x + B.w * 0.4, B.y + B.h * 0.45];

    expect(view.zoom).toBeGreaterThan(1.5);
    expect(px).toBeGreaterThan(view.x);
    expect(px).toBeLessThan(view.x + view.w);
    expect(py).toBeGreaterThan(view.y);
    expect(py).toBeLessThan(view.y + view.h);
  });

  it('with no cursor to follow, says so and follows the steps', () => {
    const note = vi.fn();
    const region = zoompanOf(layout({}, { cursor: undefined }));

    expect(zoompanOf(layout({ follow: 'cursor' }, { cursor: undefined }), env(), note)).toEqual(region);
    expect(note).toHaveBeenCalledWith(expect.stringMatching(/\[walkthrough_follow_unavailable\]/));
  });

  it('a spring settles the move with a bounded overshoot, inside the capture', () => {
    const ease = zoompanOf(layout({ follow: 'cursor', idle: 5 }));
    const spring = zoompanOf(layout({ follow: 'cursor', idle: 5, easing: 'spring' }));

    expect(spring).not.toEqual(ease);

    let peak = 0;

    for (let frame = 0; frame <= 6 * 30; frame++) {
      const view = windowAt(spring, frame / 30);

      peak = Math.max(peak, view.raw);
      expect(view.raw, `frame ${frame}`).toBeGreaterThan(1 - 0.03 * 2);
      expect(view.x + view.w).toBeLessThanOrEqual(SIZE.w + 1e-6);
      expect(view.y + view.h).toBeLessThanOrEqual(SIZE.h + 1e-6);
    }

    expect(peak).toBeGreaterThan(2);
    expect(peak).toBeLessThan(2 * 1.03);
    expect(windowAt(spring, 2.5).zoom).toBeCloseTo(2, 3);
  });

  it('a spring on the region camera changes only its easing', () => {
    const ease = windowAt(zoompanOf(layout()), 2.5);
    const spring = windowAt(zoompanOf(layout({ easing: 'spring' })), 2.5);

    expect(spring.zoom).toBeCloseTo(ease.zoom, 3);
    expect(spring.x).toBeCloseTo(ease.x, 1);
  });

  it('matches its filter-graph golden', async () => {
    const wlk = layout({ follow: 'cursor', easing: 'spring' });
    const graph = walkthroughGraph(wlk, env())
      .map(
        (chain) =>
          `${chain.inputs?.join(' ') ?? ''} -> ${chain.filters.map((f) => `${f.type}=${f.value ?? ''}`).join(',')} -> ${chain.outputs?.join(' ') ?? ''}`
      )
      .join('\n');

    await expect(graph).toMatchFileSnapshot('__goldens__/follow-camera/walkthrough.txt');
  });
});
