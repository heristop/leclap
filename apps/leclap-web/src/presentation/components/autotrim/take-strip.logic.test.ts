import { describe, expect, it } from 'vitest';
import { FOLD_RANGE, foldProgress } from './take-strip.logic';

describe('foldProgress', () => {
  const viewport = 900;
  const height = 420;

  it('holds the take as filmed until the strip is 30% of the way through the viewport', () => {
    // cover = (viewport - top) / (viewport + height): 0.3 at top = 504.
    expect(foldProgress({ top: 700, height }, viewport)).toBe(0);
    expect(foldProgress({ top: 504, height }, viewport)).toBeCloseTo(0, 5);
  });

  it('folds the hesitations away by halfway, and unfolds them on the way back', () => {
    expect(foldProgress({ top: 372, height }, viewport)).toBeCloseTo(0.5, 5);
    expect(foldProgress({ top: 240, height }, viewport)).toBeCloseTo(1, 5);
    expect(foldProgress({ top: -100, height }, viewport)).toBe(1);
  });

  it('reads the same window as the CSS range', () => {
    expect(FOLD_RANGE).toBe('cover 30% cover 50%');
  });
});
