import { describe, expect, it } from 'vitest';
import { HERO_RUNNER_START, nextHeroRunner } from './hero-clappy.logic';

const at = (x: number, movedAt = 0) => ({ ...HERO_RUNNER_START, x, movedAt });

describe('nextHeroRunner', () => {
  it('runs forward with the playhead: legs advance, facing the end', () => {
    const next = nextHeroRunner(at(100), 104, 1000, 16);

    expect(next.x).toBe(104);
    expect(next.stride).toBeGreaterThan(0);
    expect(next.facing).toBe(1);
    expect(next.still).toBe(false);
    expect(next.movedAt).toBe(16);
  });

  it('turns round when the playhead is dragged back', () => {
    expect(nextHeroRunner(at(300), 280, 1000, 16).facing).toBe(-1);
  });

  it('stands still once the playhead has not moved for a moment', () => {
    const resting = nextHeroRunner(at(300, 0), 300, 1000, 400);

    expect(resting.still).toBe(true);
    expect(nextHeroRunner(at(300, 0), 300, 1000, 50).still).toBe(false);
  });

  it('takes the loop back to the start as a cut, not a sprint backwards', () => {
    const wrapped = nextHeroRunner({ ...at(990), stride: 3.2 }, 2, 1000, 16);

    expect(wrapped.x).toBe(2);
    expect(wrapped.facing).toBe(1);
    expect(wrapped.stride).toBe(3.2);
  });

  it('returns the same frame when nothing changed, so React skips the render', () => {
    const resting = { ...at(300, 0), still: true };

    expect(nextHeroRunner(resting, 300, 1000, 900)).toBe(resting);
  });
});
