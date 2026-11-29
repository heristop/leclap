import { describe, expect, it } from 'vitest';
import { JOIN_RANGE, joinProgress } from './composite-join.logic';

describe('joinProgress', () => {
  const viewport = 900;
  const height = 600;

  it('is apart while the pane is still below the fold', () => {
    expect(joinProgress({ top: 1200, height }, viewport)).toBe(0);
    expect(joinProgress({ top: viewport, height }, viewport)).toBe(0);
  });

  it('closes linearly across its share of the cover range', () => {
    const halfway = viewport - ((viewport + height) * JOIN_RANGE) / 2;

    expect(joinProgress({ top: halfway, height }, viewport)).toBeCloseTo(0.5, 6);
  });

  it('stays joined once past the range, in both directions of scroll', () => {
    const joined = viewport - (viewport + height) * JOIN_RANGE;

    expect(joinProgress({ top: joined, height }, viewport)).toBeCloseTo(1, 6);
    expect(joinProgress({ top: -2000, height }, viewport)).toBe(1);
  });
});
