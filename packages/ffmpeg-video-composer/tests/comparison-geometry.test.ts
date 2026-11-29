import { describe, expect, it } from 'vitest';
import {
  comparisonOrientation,
  comparisonRects,
  containFit,
  focusView,
  mapSourceRect,
} from '@/core/layout/comparison-geometry';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';

function layout(overrides: Record<string, unknown>): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    panes: [{ source: 'before.webm' }, { source: 'after.webm' }],
    duration: 6,
    ...overrides,
  });
}

describe('comparison geometry', () => {
  it('lays two landscape panes out with the lineage B defaults', () => {
    expect(comparisonRects(layout({}), { w: 1280, h: 720 }, 'landscape')).toEqual([
      { x: 32, y: 152, w: 592, h: 444 },
      { x: 656, y: 152, w: 592, h: 444 },
    ]);
  });

  it('centres two portrait panes', () => {
    expect(comparisonRects(layout({}), { w: 1280, h: 720 }, 'portrait').map((r) => [r.x, r.y, r.w, r.h])).toEqual([
      [336, 76, 288, 624],
      [656, 76, 288, 624],
    ]);
  });

  it('scales the geometry with the frame width', () => {
    const [a, b] = comparisonRects(layout({}), { w: 1920, h: 1080 }, 'landscape');
    expect([a.x, a.y, a.w, a.h]).toEqual([48, 228, 888, 666]);
    expect(b.x).toBe(984);
  });

  it('applies authored geometry, the orientation override last', () => {
    const l = layout({ geometry: { gap: 16, top: 100, portrait: { top: 50 } } });
    expect(comparisonRects(l, { w: 1280, h: 720 }, 'landscape')[1].x).toBe(32 + 600 + 16);
    expect(comparisonRects(l, { w: 1280, h: 720 }, 'portrait')[0].y).toBe(50);
  });

  it('fits a desktop capture without cropping', () => {
    expect(containFit({ w: 1280, h: 800 }, { w: 608, h: 380 })).toEqual({ scale: 0.475, w: 608, h: 380, x: 0, y: 0 });
  });

  it('fits an odd phone capture to even sizes', () => {
    expect(containFit({ w: 393, h: 851 }, { w: 288, h: 624 })).toMatchObject({ w: 288, h: 622, x: 0, y: 1 });
  });

  it('maps a capture rect into the pane', () => {
    const fit = containFit({ w: 1024, h: 768 }, { w: 592, h: 444 });
    expect(mapSourceRect({ x: 40, y: 600, w: 420, h: 120 }, fit, { x: 32, y: 152, w: 592, h: 444 })).toEqual({
      x: 55,
      y: 499,
      w: 243,
      h: 69,
    });
  });

  it('computes the full-zoom view clamped inside the capture', () => {
    expect(focusView({ x: 40, y: 600, w: 420, h: 120 }, { w: 1024, h: 768 })).toMatchObject({
      vx: 40,
      vy: 453,
      vw: 420,
      vh: 315,
    });
  });

  it('maps a rect at full zoom and clamps it to the pane', () => {
    const pane = { x: 32, y: 152, w: 592, h: 444 };
    const fit = containFit({ w: 1024, h: 768 }, pane);
    const rect = { x: 40, y: 600, w: 420, h: 120 };
    const mapped = mapSourceRect(rect, fit, pane, focusView(rect, { w: 1024, h: 768 }));
    expect(mapped.x).toBeGreaterThanOrEqual(32);
    expect(mapped.y).toBeGreaterThanOrEqual(152);
    expect(mapped.x + mapped.w).toBeLessThanOrEqual(624);
    expect(mapped.y + mapped.h).toBeLessThanOrEqual(596);
    const wide = mapSourceRect({ x: 0, y: 0, w: 1024, h: 768 }, fit, pane, null, 8);
    expect(wide).toEqual({ x: 40, y: 160, w: 576, h: 428 });
  });

  it('clamps a rect at the pane edge by default and past it with a negative inset', () => {
    const pane = { x: 48, y: 120, w: 568, h: 400 };
    const fit = containFit({ w: 1136, h: 800 }, pane);
    const rect = { x: 0, y: 0, w: 1136, h: 100 };

    expect(mapSourceRect(rect, fit, pane, null, 8).x).toBe(56);
    expect(mapSourceRect(rect, fit, pane, null, -6).x).toBe(48);
    expect(mapSourceRect({ ...rect, x: -20 }, fit, pane, null, -6).x).toBe(42);
  });

  it('picks portrait when the sources are taller than wide', () => {
    const frame = { w: 1280, h: 720 };
    expect(
      comparisonOrientation(
        layout({}),
        [
          { w: 393, h: 851 },
          { w: 393, h: 851 },
        ],
        frame
      )
    ).toBe('portrait');
    expect(comparisonOrientation(layout({}), [{ w: 1280, h: 800 }, null], frame)).toBe('landscape');
    expect(comparisonOrientation(layout({}), [null, null], frame)).toBe('landscape');
    expect(comparisonOrientation(layout({}), [null, null], { w: 720, h: 1280 })).toBe('portrait');
    expect(comparisonOrientation(layout({ orientation: 'landscape' }), [{ w: 393, h: 851 }], frame)).toBe('landscape');
  });
});
