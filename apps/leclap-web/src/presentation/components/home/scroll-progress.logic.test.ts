import { describe, expect, it } from 'vitest';
import { blockProgress, clipCursor, pinnedProgress } from './scroll-progress.logic';

describe('clipCursor', () => {
  it('passes a share of the video through while it plays', () => {
    expect(clipCursor(0)).toBe(0);
    expect(clipCursor(0.42)).toBe(0.42);
    expect(clipCursor(1)).toBe(1);
  });

  it('is -1 before and after, so nothing reads as playing on a still diagram', () => {
    expect(clipCursor(-0.01)).toBe(-1);
    expect(clipCursor(1.2)).toBe(-1);
  });
});

describe('pinnedProgress', () => {
  // A 3000 px track pinned under a 1000 px viewport scrolls 2000 px while its stage stays put.
  const track = { height: 3000 };

  it('is 0 until the track reaches the top, then follows it to 1, both ways', () => {
    expect(pinnedProgress({ ...track, top: 400 }, 1000)).toBe(0);
    expect(pinnedProgress({ ...track, top: 0 }, 1000)).toBe(0);
    expect(pinnedProgress({ ...track, top: -1000 }, 1000)).toBe(0.5);
    expect(pinnedProgress({ ...track, top: -2000 }, 1000)).toBe(1);
    expect(pinnedProgress({ ...track, top: -2600 }, 1000)).toBe(1);
  });

  it('offsets the pin by the sticky top, so the header never hides the start', () => {
    expect(pinnedProgress({ ...track, top: 64 }, 1000, 64)).toBe(0);
    expect(pinnedProgress({ ...track, top: 64 - 1032 }, 1000, 64)).toBe(0.5);
  });

  it('is complete when the track is no taller than the viewport', () => {
    expect(pinnedProgress({ height: 800, top: 300 }, 1000)).toBe(1);
  });
});

describe('blockProgress', () => {
  const window = { from: 0.24, to: 0.44 };

  it('maps a block entering the viewport onto its stage window, complete once it is fully on screen', () => {
    // A 400 px block under a 1000 px viewport: starts as its top crosses the bottom edge, completes at 600.
    expect(blockProgress({ top: 1100, height: 400 }, 1000, window)).toBe(0.24);
    expect(blockProgress({ top: 1000, height: 400 }, 1000, window)).toBe(0.24);
    expect(blockProgress({ top: 800, height: 400 }, 1000, window)).toBeCloseTo(0.34);
    expect(blockProgress({ top: 600, height: 400 }, 1000, window)).toBe(0.44);
    expect(blockProgress({ top: -200, height: 400 }, 1000, window)).toBe(0.44);
  });

  it('completes a block taller than the viewport as its top reaches the top edge', () => {
    expect(blockProgress({ top: 500, height: 1600 }, 1000, window)).toBeCloseTo(0.34);
    expect(blockProgress({ top: 0, height: 1600 }, 1000, window)).toBe(0.44);
  });

  it('is complete on an empty viewport', () => {
    expect(blockProgress({ top: 0, height: 400 }, 0, window)).toBe(0.44);
  });
});
