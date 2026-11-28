import { describe, it, expect } from 'vitest';
import { cubeFor, LUT_NAMES } from '@/editor/presets/lut-library';

describe('cubeFor', () => {
  it('returns null for an unknown LUT name', () => {
    expect(cubeFor('does-not-exist')).toBeNull();
  });

  it('emits a well-formed .cube header and N^3 data rows', () => {
    const size = 5;
    const cube = cubeFor('teal-orange', size);

    expect(cube).not.toBeNull();
    const lines = cube!.trimEnd().split('\n');
    // header comment + LUT_3D_SIZE + size^3 data rows
    expect(lines[1]).toBe('LUT_3D_SIZE 5');
    const dataRows = lines.filter((l) => /^[0-9]/.test(l));
    expect(dataRows.length).toBe(size ** 3);
  });

  it.each(LUT_NAMES)('%s: every row is three clamped 0..1 floats (no NaN)', (name) => {
    const cube = cubeFor(name, 5)!;
    const dataRows = cube
      .trimEnd()
      .split('\n')
      .filter((l) => /^[0-9]/.test(l));

    expect(dataRows).toHaveLength(125);

    for (const row of dataRows) {
      const parts = row.split(' ').map(Number);
      expect(parts).toHaveLength(3);
      for (const v of parts) {
        expect(Number.isNaN(v)).toBe(false);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('mono maps colour to a neutral grey (r==g==b) on every row', () => {
    const cube = cubeFor('mono', 5)!;
    const dataRows = cube
      .trimEnd()
      .split('\n')
      .filter((l) => /^[0-9]/.test(l));

    for (const row of dataRows) {
      const [r, g, b] = row.split(' ');
      expect(r).toBe(g);
      expect(g).toBe(b);
    }
  });

  it('is deterministic — identical text for identical inputs', () => {
    expect(cubeFor('warm-film', 9)).toBe(cubeFor('warm-film', 9));
  });

  it('exposes the registered LUT names', () => {
    expect(LUT_NAMES).toEqual(expect.arrayContaining(['teal-orange', 'warm-film', 'mono', 'noir', 'vivid']));
  });
});

// Samples a LUT at an exact grid point through the generated .cube text (size 41 → steps of 0.025).
const GRID = 41;
function sample(name: string, r: number, g: number, b: number): [number, number, number] {
  const at = (x: number) => Math.round(x * (GRID - 1));
  const rows = cubeFor(name, GRID)!
    .split('\n')
    .filter((l) => /^[0-9]/.test(l));
  const [or, og, ob] = rows[at(r) + at(g) * GRID + at(b) * GRID * GRID].split(' ').map(Number);

  return [or, og, ob];
}

describe('LUT tone curves', () => {
  it('bleach-bypass keeps highlight detail: at most one flat step at the top of the neutral ramp', () => {
    const ramp = Array.from({ length: GRID }, (_, i) => sample('bleach-bypass', i / 40, i / 40, i / 40)[0]);
    const flat = ramp.slice(1).filter((v, i) => v === ramp[i]).length;

    expect(flat).toBeLessThanOrEqual(1);
    expect(ramp[GRID - 1]).toBeLessThanOrEqual(1);
  });

  it('bleach-bypass keeps mid-grey near 0.5 and stays an S-curve', () => {
    expect(Math.abs(sample('bleach-bypass', 0.5, 0.5, 0.5)[0] - 0.5)).toBeLessThanOrEqual(0.03);
    expect(sample('bleach-bypass', 0.25, 0.25, 0.25)[0]).toBeLessThan(0.25);
    expect(sample('bleach-bypass', 0.75, 0.75, 0.75)[0]).toBeGreaterThan(0.75);
  });

  it('classic-chrome keeps its cool shadow cast near black (b > r)', () => {
    for (const v of [0, 0.025, 0.05, 0.2]) {
      const [r, , b] = sample('classic-chrome', v, v, v);
      expect(b).toBeGreaterThan(r);
    }
  });

  it('classic-chrome keeps whites and light greys neutral and still mutes saturated red', () => {
    for (const v of [1, 0.9]) {
      const rgb = sample('classic-chrome', v, v, v);
      expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(0.01);
    }

    const [r, g, b] = sample('classic-chrome', 1, 0, 0);
    expect(r - Math.min(g, b)).toBeLessThan(0.9);
  });
});
