import { describe, expect, it } from 'vitest';
import {
  CONCEPT_STAGES,
  audioLineWindows,
  blockProgress,
  blockWindow,
  clipCursor,
  lineSections,
  lineWindow,
  pinnedProgress,
  sectionWindows,
  stageAt,
  stageShare,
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
    expect(stageAt(0.2)).toBe('compile');
    expect(stageAt(0.5)).toBe('render');
    expect(stageAt(0.75)).toBe('fan');
    expect(stageAt(0.9)).toBe('verify');
    expect(stageAt(1)).toBe('verify');
    expect(stageAt(-1)).toBe('write');
    expect(stageAt(2)).toBe('verify');
  });

  it('reads a stage window by id', () => {
    expect(stageWindow('render')).toEqual({ from: 0.28, to: 0.7 });
  });

  it('gives the render, which plays the whole video, the longest stretch of the scroll', () => {
    const span = ({ from, to }: { from: number; to: number }) => to - from;
    const render = span(stageWindow('render'));

    for (const stage of CONCEPT_STAGES.filter(({ id }) => id !== 'render')) expect(render).toBeGreaterThan(span(stage));
  });
});

describe('stageShare', () => {
  it('reads how far through a stage the progress is, unclamped either side', () => {
    expect(stageShare(0.28, 'render')).toBeCloseTo(0);
    expect(stageShare(0.49, 'render')).toBeCloseTo(0.5);
    expect(stageShare(0.7, 'render')).toBeCloseTo(1);
    expect(stageShare(0.07, 'render')).toBeCloseTo(-0.5);
    expect(stageShare(1, 'render')).toBeGreaterThan(1);
  });
});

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

describe('sectionWindows', () => {
  it('places each section on the video as a share of its length', () => {
    const windows = sectionWindows(
      [
        { at: 0, duration: 2 },
        { at: 2, duration: 6 },
      ],
      8
    );

    expect(windows).toEqual([
      { from: 0, to: 0.25 },
      { from: 0.25, to: 1 },
    ]);
  });
});

describe('lineSections', () => {
  const lines = [
    '{',
    '  "sections": [',
    '    { "name": "hook", "kinetic": [',
    '      { "text": { "en": "One" } }',
    '    ] },',
    '    {',
    '      "name": "proof",',
    '      "kinetic": []',
    '    }',
    '  ]',
    '}',
  ];

  it('gives every line of a section the index of that section, from its opening line to its closing one', () => {
    expect(lineSections(lines, ['hook', 'proof'])).toEqual([null, null, 0, 0, 0, 1, 1, 1, 1, null, null]);
  });

  it('leaves out a section the excerpt does not show', () => {
    expect(lineSections(lines, ['proof'])).toEqual([null, null, null, null, null, 0, 0, 0, 0, null, null]);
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

describe('audioLineWindows', () => {
  const lines = [
    '{',
    '  "global": {',
    '    "music": { "name": "lofi-chill.mp3" },',
    '    "audio": { "musicVolume": 0.4, "automation": [',
    '      { "at": 0, "volume": 0 },',
    '      { "at": 1, "volume": 1 },',
    '      { "at": "end - 1.6", "volume": 1 },',
    '      { "at": "end", "volume": 0 }',
    '    ] }',
    '  },',
    '  "sections": []',
    '}',
  ];
  const windows = audioLineWindows(lines, { length: 10, fadeIn: 1, fadeOut: 2 });

  it('lights the music lines for the whole video', () => {
    expect(windows[2]).toEqual({ from: 0, to: 1 });
    expect(windows[3]).toEqual({ from: 0, to: 1 });
  });

  it('lights the first two keys while the music fades in and the last two while it fades out', () => {
    expect(windows[4]).toEqual({ from: 0, to: 0.1 });
    expect(windows[5]).toEqual({ from: 0, to: 0.1 });
    expect(windows[6]).toEqual({ from: 0.8, to: 1 });
    expect(windows[7]).toEqual({ from: 0.8, to: 1 });
  });

  it('leaves every other line alone', () => {
    for (const index of [0, 1, 8, 9, 10, 11]) expect(windows[index]).toBeNull();
  });
});
