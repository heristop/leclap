import { describe, expect, it } from 'vitest';
import {
  CONCEPT_STAGES,
  blockProgress,
  blockWindow,
  lineWindow,
  pinnedProgress,
  stageAt,
  stageWindow,
} from './concept-scroll.logic';

describe('concept stages', () => {
  it('cover the whole gesture, in order, without gaps or overlaps', () => {
    expect(CONCEPT_STAGES.map(({ id }) => id)).toEqual(['write', 'compile', 'render', 'fan', 'verify']);
    expect(CONCEPT_STAGES[0].from).toBe(0);
    expect(CONCEPT_STAGES.at(-1)?.to).toBe(1);

    for (const [index, stage] of CONCEPT_STAGES.entries()) {
      expect(stage.to).toBeGreaterThan(stage.from);

      if (index > 0) expect(stage.from).toBe(CONCEPT_STAGES[index - 1].to);
    }
  });

  it('names the stage a progress falls in, the last one holding at the end', () => {
    expect(stageAt(0)).toBe('write');
    expect(stageAt(0.3)).toBe('compile');
    expect(stageAt(0.5)).toBe('render');
    expect(stageAt(0.7)).toBe('fan');
    expect(stageAt(0.9)).toBe('verify');
    expect(stageAt(1)).toBe('verify');
    expect(stageAt(-1)).toBe('write');
    expect(stageAt(2)).toBe('verify');
  });

  it('reads a stage window by id', () => {
    expect(stageWindow('render')).toEqual({ from: 0.44, to: 0.62 });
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

describe('lineWindow', () => {
  it('staggers the lines of the excerpt across the write stage, each one landing before the next ends', () => {
    const first = lineWindow(0, 20);
    const last = lineWindow(19, 20);

    expect(first.from).toBe(0);
    expect(last.to).toBeCloseTo(stageWindow('write').to);
    expect(lineWindow(1, 20).from).toBeGreaterThan(first.from);
    expect(lineWindow(1, 20).from).toBeLessThan(first.to);
  });
});

describe('blockWindow', () => {
  it('gives each stacked block the stages it shows, the frames block playing render then fan out', () => {
    expect(blockWindow('write')).toEqual(stageWindow('write'));
    expect(blockWindow('compile')).toEqual(stageWindow('compile'));
    expect(blockWindow('frames')).toEqual({ from: stageWindow('render').from, to: stageWindow('fan').to });
    expect(blockWindow('verify')).toEqual(stageWindow('verify'));
  });
});
