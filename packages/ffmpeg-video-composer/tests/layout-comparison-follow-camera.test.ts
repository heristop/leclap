import { describe, expect, it } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import { comparisonGraph, mapCaptureRect } from '@/editor/presets/layout-comparison';
import { SUPERSAMPLE } from '@/editor/presets/layout-comparison-focus';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';

// `focus.follow` on a comparison: each pane's camera follows its own pointer track ("cursor"), or both follow one
// pane's ("before", "after"). The camera never moves during the hold, and shows the whole capture through it.

const SIZE = { w: 1024, h: 768 };
const move = (t: number, x: number, y: number) => ({ t, x, y, type: 'move' });

// The pointer glides to a point, clicks it at 1.6 s and rests there.
function track(x: number, y: number) {
  return {
    version: 1,
    size: [SIZE.w, SIZE.h],
    events: [
      move(0, 300, 300),
      move(1, x, y),
      { t: 1.6, x, y, type: 'down' },
      { t: 1.7, x, y, type: 'up' },
      move(5.9, x, y),
    ],
  };
}

const BEFORE = track(800, 200);
const AFTER = track(200, 600);

function layout(focus: Record<string, unknown> | undefined, overrides: Record<string, unknown> = {}) {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 6,
    panes: [
      { source: 'before.webm', cursor: { track: BEFORE } },
      { source: 'after.webm', cursor: { track: AFTER } },
    ],
    ...(focus && { focus }),
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 6,
    self: 'cmp',
    sections: [],
    sizes: [SIZE, SIZE],
    input: (key) => `input:${key}`,
    color: (c) => c,
    ...overrides,
  };
}

function zoompans(cmp: ReturnType<typeof layout>, environment = env()): string[] {
  const chains: FilterGraphChain[] = comparisonGraph(cmp, environment);

  return [0, 1].map((pane) => {
    const chain = chains.find((c) => c.outputs?.includes(`cmp_p${pane}`));

    return String(chain?.filters.find((filter) => filter.type === 'zoompan')?.value ?? '');
  });
}

// The window zoompan cuts at a section time, in capture px: the zoom clipped to [1, 10], the corner kept inside.
function windowAt(zoompan: string, t: number) {
  const read = (key: string) => new RegExp(`${key}='([^']+)'`).exec(zoompan)?.[1] ?? '';
  const zoom = Math.min(10, Math.max(1, evaluateExpr(read('z'), { on: t * 30 }) as number));
  const corner = (expr: string, side: number) => {
    const value = evaluateExpr(expr, { on: t * 30, zoom }) as number;

    return Math.min(Math.max(value, 0), SUPERSAMPLE * side * (1 - 1 / zoom)) / SUPERSAMPLE;
  };
  const [x, y] = [corner(read('x'), SIZE.w), corner(read('y'), SIZE.h)];

  return { zoom, x, y, w: SIZE.w / zoom, h: SIZE.h / zoom };
}

function holds(window: ReturnType<typeof windowAt>, x: number, y: number): boolean {
  return x >= window.x && x <= window.x + window.w && y >= window.y && y <= window.y + window.h;
}

describe('comparison camera that follows the cursor', () => {
  it('takes follow region, cursor, before or after, and the follow tuning', () => {
    for (const follow of ['region', 'cursor', 'before', 'after']) {
      expect(() => layout({ follow, deadZone: 0.2, idle: 2, minDwell: 0.5, easing: 'spring' })).not.toThrow();
    }

    expect(() => layout({ follow: 'pointer' })).toThrow();
    expect(() => layout({ follow: 'cursor', deadZone: 0.9 })).toThrow();
  });

  it('follow region is the comparison as it was, byte for byte', () => {
    const focus = { rect: [100, 100, 300, 200] };
    const hold = { hold: { at: 2, for: 1 } };

    expect(comparisonGraph(layout({ ...focus, follow: 'region' }, hold), env())).toEqual(
      comparisonGraph(layout(focus, hold), env())
    );
  });

  it('follow cursor: each pane pushes in on its own pointer, without a rect', () => {
    const [before, after] = zoompans(layout({ follow: 'cursor' }));

    expect(windowAt(before, 0.5).zoom).toBe(1);

    const [one, two] = [windowAt(before, 3), windowAt(after, 3)];

    expect(one.zoom).toBeGreaterThan(1.5);
    expect(two.zoom).toBeGreaterThan(1.5);
    expect(holds(one, 800, 200)).toBe(true);
    expect(holds(two, 200, 600)).toBe(true);
    expect(holds(one, 200, 600)).toBe(false);
  });

  it('follow before or after: both panes share that pane’s camera', () => {
    const [before, after] = zoompans(layout({ follow: 'before' }));

    expect(after).toBe(before);
    expect(holds(windowAt(after, 3), 800, 200)).toBe(true);

    const [first, second] = zoompans(layout({ follow: 'after' }));

    expect(first).toBe(second);
    expect(holds(windowAt(first, 3), 200, 600)).toBe(true);
  });

  it('the camera is still, on the whole capture, through the hold, and goes on after it', () => {
    const [before] = zoompans(layout({ follow: 'cursor' }, { hold: { at: 2.5, for: 2 } }));

    expect(windowAt(before, 2.2).zoom).toBeGreaterThan(1.5);

    for (const t of [2.5, 3, 3.5, 4, 4.5]) expect(windowAt(before, t).zoom).toBe(1);

    const [late] = zoompans(layout({ follow: 'cursor' }, { hold: { at: 0.5, for: 2 } }));

    expect(windowAt(late, 2.4).zoom).toBe(1);
    expect(holds(windowAt(late, 5), 800, 200)).toBe(true);
    expect(windowAt(late, 5).zoom).toBeGreaterThan(1.5);
  });

  it('maps a capture rect for the hold through the whole capture', () => {
    const target = { pane: 0 as const, rect: [100, 100, 200, 100] as const };
    const hold = { hold: { at: 2.5, for: 2 } };

    expect(mapCaptureRect(layout({ follow: 'cursor' }, hold), target, env())).toEqual(
      mapCaptureRect(layout(undefined, hold), target, env())
    );
  });

  it('a pane with no pointer to follow says so and keeps the region focus', () => {
    const notes: string[] = [];
    const cmp = ComparisonLayoutSchema.parse({
      type: 'comparison',
      duration: 6,
      panes: [{ source: 'before.webm', cursor: { track: BEFORE } }, { source: 'after.webm' }],
      focus: { follow: 'cursor' },
    });
    const [before, after] = zoompans(cmp, env({ warn: (message) => notes.push(message) }));

    expect(before).not.toBe('');
    expect(after).toBe('');
    expect(notes.some((note) => note.includes('[comparison_follow_unavailable] comparison pane 1'))).toBe(true);
  });
});
