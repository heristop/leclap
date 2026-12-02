import { describe, expect, it } from 'vitest';
import {
  advanceStride,
  bodyFrame,
  facingAfter,
  hopLift,
  laneFills,
  runtimesReached,
  trackProgress,
} from './render-track.logic';

describe('trackProgress', () => {
  const vh = 1000;

  it('starts once the track rises to 85% of the viewport', () => {
    expect(trackProgress(900, vh)).toBe(0);
    expect(trackProgress(850, vh)).toBe(0);
  });

  it('finishes once it reaches 40%', () => {
    expect(trackProgress(400, vh)).toBe(1);
    expect(trackProgress(-200, vh)).toBe(1);
  });

  it('runs linearly in between', () => {
    expect(trackProgress(625, vh)).toBeCloseTo(0.5);
    expect(trackProgress(760, vh)).toBeCloseTo(0.2);
  });

  it('reads a missing viewport as the start line', () => {
    expect(trackProgress(100, 0)).toBe(0);
  });

  it('finishes while the whole group is still in view, when the group is tall (a phone)', () => {
    // 560 px of lane and rows on an 844 px screen: done once its bottom clears 92% of the viewport.
    const end = 0.92 * 844 - 560;

    expect(trackProgress(end, 844, 560)).toBe(1);
    expect(trackProgress(end + 50, 844, 560)).toBeLessThan(1);
    expect(trackProgress(0.85 * 844, 844, 560)).toBe(0);
  });

  it('never asks the group to climb under the header to finish', () => {
    expect(trackProgress(80, 640, 700)).toBe(1);
    expect(trackProgress(120, 640, 700)).toBeLessThan(1);
  });

  it('leaves a short group on the desktop span', () => {
    expect(trackProgress(400, 1000, 300)).toBe(1);
    expect(trackProgress(625, 1000, 300)).toBeCloseTo(0.5);
  });
});

describe('laneFills', () => {
  const segments = [
    { left: 0, width: 100 },
    { left: 120, width: 100 },
    { left: 240, width: 100 },
  ];

  it('fills each runtime segment as the leading edge crosses it', () => {
    expect(laneFills(0, segments)).toEqual([0, 0, 0]);
    expect(laneFills(50, segments)).toEqual([0.5, 0, 0]);
    expect(laneFills(170, segments)).toEqual([1, 0.5, 0]);
    expect(laneFills(340, segments)).toEqual([1, 1, 1]);
  });

  it('holds between two segments, over the gap', () => {
    expect(laneFills(110, segments)).toEqual([1, 0, 0]);
  });

  it('reads a segment with no width as empty', () => {
    expect(laneFills(50, [{ left: 0, width: 0 }])).toEqual([0]);
  });
});

describe('runtimesReached', () => {
  it('counts the runtimes the render has entered, a third of the way each', () => {
    expect(runtimesReached(0, 3)).toBe(0);
    expect(runtimesReached(0.01, 3)).toBe(1);
    expect(runtimesReached(0.33, 3)).toBe(1);
    expect(runtimesReached(0.34, 3)).toBe(2);
    expect(runtimesReached(0.67, 3)).toBe(3);
    expect(runtimesReached(1, 3)).toBe(3);
  });

  it('never decreases as the render advances', () => {
    const counts = Array.from({ length: 101 }, (_, step) => runtimesReached(step / 100, 3));

    expect(counts.toSorted((a, b) => a - b)).toEqual(counts);
  });
});

describe('advanceStride', () => {
  it('takes one stride per stride length of ground, whichever way he runs', () => {
    expect(advanceStride(0, 4.4, 88)).toBeCloseTo(0.05);
    expect(advanceStride(1, -4.4, 88)).toBeCloseTo(1.05);

    const run = Array.from({ length: 20 }).reduce<number>((stride) => advanceStride(stride, 4.4, 88), 0);
    expect(run).toBeCloseTo(1);
  });

  it('caps a fling so the legs never strobe', () => {
    expect(advanceStride(0, 4000, 88)).toBeCloseTo(0.1);
  });

  it('holds still when he does not move', () => {
    expect(advanceStride(2.25, 0, 88)).toBe(2.25);
  });
});

describe('facingAfter', () => {
  it('turns to face the way he runs', () => {
    expect(facingAfter(1, -12)).toBe(-1);
    expect(facingAfter(-1, 12)).toBe(1);
  });

  it('keeps facing the same way through a sub-pixel jitter', () => {
    expect(facingAfter(-1, 0.2)).toBe(-1);
    expect(facingAfter(1, -0.2)).toBe(1);
  });
});

describe('hopLift', () => {
  // Three stretches 100 px wide with 40 px gaps: gaps at 100..140 and 240..280.
  const segments = [
    { left: 0, width: 100 },
    { left: 140, width: 100 },
    { left: 280, width: 100 },
  ];

  it('keeps him on the ground along a stretch', () => {
    expect(hopLift(50, segments, 20)).toBe(0);
    expect(hopLift(200, segments, 20)).toBe(0);
    expect(hopLift(330, segments, 20)).toBe(0);
  });

  it('takes off `reach` px before a gap and lands `reach` px past it', () => {
    expect(hopLift(80, segments, 20)).toBe(0);
    expect(hopLift(160, segments, 20)).toBe(0);
    expect(hopLift(81, segments, 20)).toBeGreaterThan(0);
    expect(hopLift(159, segments, 20)).toBeGreaterThan(0);
  });

  it('peaks over the middle of each gap', () => {
    expect(hopLift(120, segments, 20)).toBeCloseTo(1);
    expect(hopLift(260, segments, 20)).toBeCloseTo(1);
    expect(hopLift(100, segments, 20)).toBeCloseTo(0.75);
  });

  it('never hops off the ends of the lane', () => {
    expect(hopLift(-10, segments, 20)).toBe(0);
    expect(hopLift(390, segments, 20)).toBe(0);
    expect(hopLift(0, [], 20)).toBe(0);
  });
});

describe('bodyFrame', () => {
  const running = { pose: { stride: 0.25, armL: 44, armR: 44, angle: -22 }, bob: 1, lean: 8 };

  it('runs with the stride bob on the ground', () => {
    const body = bodyFrame(running, 0, 36, 7);

    expect(body.pose).toBe(running.pose);
    expect(body.rise).toBe(7);
    expect(body.lean).toBe(8);
    expect(body.squash).toBeCloseTo(0.03);
  });

  it('leaps with arms up, feet together and stretched tall over a gap', () => {
    const body = bodyFrame(running, 1, 36, 7);

    expect(body.pose.stride).toBeUndefined();
    expect(body.pose.armL).toBeGreaterThan(90);
    expect(body.rise).toBe(36);
    expect(body.lean).toBe(4);
    expect(body.squash).toBeLessThan(0);
  });
});
