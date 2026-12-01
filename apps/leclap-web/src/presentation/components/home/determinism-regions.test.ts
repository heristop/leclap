import { describe, expect, it } from 'vitest';
import { FACES, FOCUS, LOWER_THIRD, REGIONS, visibleWindow, type Region } from './determinism-regions';

const RUNS = [1, 2, 3] as const;
const inside = (inner: Region, outer: Region) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w + 1e-9 &&
  inner.y + inner.h <= outer.y + outer.h + 1e-9;
const FRAME: Region = { x: 0, y: 0, w: 1, h: 1 };

describe('where each input lands on the three renders', () => {
  it('keeps every region inside the frame', () => {
    for (const run of RUNS) for (const region of Object.values(REGIONS[run])) expect(inside(region, FRAME)).toBe(true);
  });

  it('puts the name bars in one place, growing with the name, and keeps run 3’s where run 2’s is', () => {
    expect(REGIONS[2].name.x).toBeCloseTo(REGIONS[1].name.x, 2);
    expect(REGIONS[3].name.y).toBeCloseTo(REGIONS[1].name.y, 2);
    expect(REGIONS[1].name.w).toBeLessThan(REGIONS[2].name.w);
    expect(REGIONS[3].name).toEqual(REGIONS[2].name);
  });

  it('keeps the name and the role inside the name bars’ box at the top-left, the name above the role', () => {
    for (const run of RUNS) {
      expect(inside(REGIONS[run].name, LOWER_THIRD)).toBe(true);
      expect(inside(REGIONS[run].role, LOWER_THIRD)).toBe(true);
      expect(REGIONS[run].name.y + REGIONS[run].name.h).toBeLessThanOrEqual(REGIONS[run].role.y);
    }
  });

  it('brackets the accent on the bar it paints', () => {
    for (const run of RUNS) expect(REGIONS[run].accent).toEqual(REGIONS[run].name);
  });

  it('pushes in a little, keeping both the lower third and the speaker’s face in frame, on every run', () => {
    const view = visibleWindow(FOCUS);

    expect(FOCUS.zoom).toBeGreaterThanOrEqual(1.25);
    expect(inside(view, FRAME)).toBe(true);
    for (const run of RUNS) {
      expect(inside(REGIONS[run].name, view), `run ${run} name`).toBe(true);
      expect(inside(REGIONS[run].role, view), `run ${run} role`).toBe(true);
      expect(inside(FACES[run], view), `run ${run} face`).toBe(true);
    }
  });

  it('brackets the intro and outro cards in the middle of the frame, the outro’s growing with the name', () => {
    for (const run of RUNS) {
      for (const card of [REGIONS[run].intro, REGIONS[run].outro]) {
        expect(inside(card, FRAME)).toBe(true);
        expect(Math.abs(card.x + card.w / 2 - 0.5)).toBeLessThan(0.01);
      }
    }
    expect(REGIONS[1].outro.w).toBeLessThan(REGIONS[2].outro.w);
  });

  it('puts the logo in the top-right corner on every run, clear of the name bars', () => {
    for (const run of RUNS) {
      const { logo } = REGIONS[run];

      expect(inside(logo, FRAME)).toBe(true);
      expect(logo.x).toBeGreaterThan(0.8);
      expect(logo.x).toBeGreaterThan(LOWER_THIRD.x + LOWER_THIRD.w);
      expect(logo).toEqual(REGIONS[1].logo);
    }
  });

  it('shows the whole frame at a zoom of 1, whatever the origin', () => {
    expect(visibleWindow({ zoom: 1, x: 0.3, y: 0.7 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});
