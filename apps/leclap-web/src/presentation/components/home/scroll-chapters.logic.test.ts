import { describe, expect, it } from 'vitest';
import { READING_LINE, chapterAt, chapterNotches, chapterProgress, chapterScrollTop } from './scroll-chapters.logic';

describe('chapterProgress', () => {
  it('is 0 until the track reaches the reading line', () => {
    expect(chapterProgress({ top: 900, height: 2000 }, 1000)).toBe(0);
    expect(chapterProgress({ top: READING_LINE * 1000, height: 2000 }, 1000)).toBe(0);
  });

  it('is the share of the track that has crossed the reading line', () => {
    expect(chapterProgress({ top: 100, height: 2000 }, 1000)).toBeCloseTo(0.25);
    expect(chapterProgress({ top: -400, height: 2000 }, 1000)).toBeCloseTo(0.5);
  });

  it('is 1 once the whole track has crossed it, and for a track with no height', () => {
    expect(chapterProgress({ top: -1400, height: 2000 }, 1000)).toBe(1);
    expect(chapterProgress({ top: -5000, height: 2000 }, 1000)).toBe(1);
    expect(chapterProgress({ top: 0, height: 0 }, 1000)).toBe(1);
  });
});

describe('chapterAt', () => {
  it('splits the progress into equal chapters and keeps the last one to the end', () => {
    expect(chapterAt(0, 4)).toBe(0);
    expect(chapterAt(0.24, 4)).toBe(0);
    expect(chapterAt(0.25, 4)).toBe(1);
    expect(chapterAt(0.74, 4)).toBe(2);
    expect(chapterAt(1, 4)).toBe(3);
  });

  it('stands on the first chapter for a progress it cannot read', () => {
    expect(chapterAt(Number.NaN, 4)).toBe(0);
    expect(chapterAt(0.5, 0)).toBe(0);
  });
});

describe('chapterScrollTop', () => {
  it('scrolls to where the chapter has just turned active', () => {
    const track = { top: 5000, height: 2000 };

    for (const index of [0, 1, 2, 3]) {
      const top = chapterScrollTop(index, 4, track, 1000);
      const progress = chapterProgress({ top: track.top - top, height: track.height }, 1000);

      expect(chapterAt(progress, 4)).toBe(index);
      expect(progress - index / 4).toBeLessThan(0.05);
    }
  });

  it('never asks for a negative scroll', () => {
    expect(chapterScrollTop(0, 4, { top: 100, height: 2000 }, 1000)).toBe(0);
  });
});

describe('chapterNotches', () => {
  it('starts each chapter at its equal share of the track', () => {
    expect(
      chapterNotches([
        { key: 'a', title: 'A' },
        { key: 'b', title: 'B' },
      ])
    ).toEqual([
      { id: 'a', at: 0, label: 'A' },
      { id: 'b', at: 0.5, label: 'B' },
    ]);
  });
});
