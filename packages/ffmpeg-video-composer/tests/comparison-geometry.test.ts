import { describe, expect, it } from 'vitest';
import {
  comparisonColumns,
  comparisonOrientation,
  comparisonRects,
  containFit,
  focusView,
  mapSourceRect,
  revealRect,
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

  it('puts each portrait pane at the left of its half with columns right, and its column at its right', () => {
    const l = layout({ geometry: { padding: 32, gap: 32, pane: [252, 546], columns: 'right' } });
    const frame = { w: 1280, h: 720 };

    expect(comparisonRects(l, frame, 'portrait').map((r) => [r.x, r.w])).toEqual([
      [32, 252],
      [656, 252],
    ]);
    expect(comparisonColumns(l, frame, 'portrait')).toEqual([
      { x: 316, w: 308 },
      { x: 940, w: 308 },
    ]);
  });

  it('maps a highlight on the after capture into the pane at x 656 with columns right', () => {
    const l = layout({ geometry: { padding: 32, gap: 32, pane: [252, 546], columns: 'right' } });
    const pane = comparisonRects(l, { w: 1280, h: 720 }, 'portrait')[1];
    const mapped = mapSourceRect({ x: 0, y: 0, w: 360, h: 780 }, containFit({ w: 360, h: 780 }, pane), pane);

    expect(mapped.x).toBeGreaterThanOrEqual(656);
    expect(mapped.x + mapped.w).toBeLessThanOrEqual(656 + 252);
  });

  it('keeps the centred pair and no column with columns outer, the default, or on landscape panes', () => {
    const frame = { w: 1280, h: 720 };

    expect(comparisonRects(layout({ geometry: { columns: 'outer' } }), frame, 'portrait')).toEqual(
      comparisonRects(layout({}), frame, 'portrait')
    );
    expect(comparisonColumns(layout({}), frame, 'portrait')).toBeNull();
    expect(comparisonColumns(layout({ geometry: { columns: 'right' } }), frame, 'landscape')).toBeNull();
    expect(comparisonRects(layout({ geometry: { columns: 'right' } }), frame, 'landscape')).toEqual(
      comparisonRects(layout({}), frame, 'landscape')
    );
  });

  it('sizes a fit pane to the room between top and bottom, at the aspect of its viewport', () => {
    const frame = { w: 1280, h: 720 };
    const phone = layout({
      panes: [
        { source: 'before.webm', size: [360, 780] },
        { source: 'after.webm', size: [360, 780] },
      ],
      geometry: { top: 120, bottom: 54, pane: 'fit', columns: 'right' },
    });

    expect(comparisonRects(phone, frame, 'portrait').map((r) => [r.x, r.y, r.w, r.h])).toEqual([
      [32, 120, 252, 546],
      [656, 120, 252, 546],
    ]);
    expect(comparisonColumns(phone, frame, 'portrait')?.map((c) => [c.x, c.w])).toEqual([
      [316, 308],
      [940, 308],
    ]);
    // Scaled with the frame, and the default panes stay as they are without it.
    expect(comparisonRects(phone, { w: 1920, h: 1080 }, 'portrait')[0]).toEqual({ x: 48, y: 180, w: 376, h: 818 });
    expect(comparisonRects(layout({ geometry: { top: 120, bottom: 54 } }), frame, 'portrait')[0]).toMatchObject({
      w: 288,
      h: 624,
    });
  });

  it('never gives a fit pane a negative height, and caps its width so both panes fit the frame', () => {
    const frame = { w: 1280, h: 720 };
    const sized = (size: [number, number], geometry: Record<string, unknown>) =>
      layout({
        panes: [
          { source: 'before.webm', size },
          { source: 'after.webm', size },
        ],
        geometry: { pane: 'fit', ...geometry },
      });
    const [collapsed] = comparisonRects(sized([360, 780], { top: 400, bottom: 400 }), frame, 'portrait');
    const [first, second] = comparisonRects(sized([1000, 1100], { top: 0, bottom: 0 }), frame, 'portrait');

    expect(collapsed.h).toBeGreaterThan(0);
    expect(collapsed.w).toBeGreaterThan(0);
    // 1000 x 1100 into the full 720 px would be 654 wide: two panes, the gap and the padding must still fit 1280, so
    // the width stops at 592 and the height follows the aspect.
    expect(first.w).toBe(592);
    expect(second.x + second.w).toBeLessThanOrEqual(frame.w - 32);
    expect(first.h).toBeLessThan(720);
    expect(first.h / first.w).toBeCloseTo(1100 / 1000, 1);
  });

  it('keeps the portrait default pane for a fit pane with no known viewport size', () => {
    const frame = { w: 1280, h: 720 };

    expect(comparisonRects(layout({ geometry: { pane: 'fit' } }), frame, 'portrait')).toEqual(
      comparisonRects(layout({}), frame, 'portrait')
    );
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
    expect(mapSourceRect(rect, fit, pane, null, 0).x).toBe(48);
    expect(mapSourceRect(rect, fit, pane, null, -6).x).toBe(42);
    expect(mapSourceRect({ ...rect, x: -20 }, fit, pane, null, -6).x).toBe(42);
    expect(mapSourceRect(rect, fit, pane, null, -6).x + mapSourceRect(rect, fit, pane, null, -6).w).toBe(622);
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

  it('revealRect is the even bounding box of both panes', () => {
    expect(
      revealRect([
        { x: 32, y: 150, w: 600, h: 400 },
        { x: 648, y: 150, w: 600, h: 400 },
      ])
    ).toEqual({ x: 32, y: 150, w: 1216, h: 400 });
  });

  it('revealRect spans panes of differing y and h and evens an odd far edge', () => {
    expect(
      revealRect([
        { x: 32, y: 150, w: 600, h: 400 },
        { x: 648, y: 120, w: 601, h: 451 },
      ])
    ).toEqual({ x: 32, y: 120, w: 1216, h: 450 });
  });

  it('comparisonRects gives the reveal rect to both panes on a wipe', () => {
    const frame = { w: 1280, h: 720 };
    const rects = comparisonRects(layout({ reveal: 'wipe' }), frame, 'landscape');

    expect(rects[0]).toEqual(rects[1]);
    expect(rects[0]).toEqual(revealRect(comparisonRects(layout({}), frame, 'landscape')));
  });

  it('comparisonRects without reveal is unchanged', () => {
    const frame = { w: 1280, h: 720 };

    for (const orientation of ['landscape', 'portrait'] as const) {
      expect(comparisonRects(layout({ reveal: 'side-by-side' }), frame, orientation)).toEqual(
        comparisonRects(layout({}), frame, orientation)
      );
    }
  });
});
