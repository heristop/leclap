import { describe, expect, it } from 'vitest';
import { CLICK_DEFAULT_VOLUME } from '@/core/audio/cursor-click';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { comparisonGraph } from '@/editor/presets/layout-comparison';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';

// The presses a cursor with `click.sound` plans reach the host's `clicks` callback, on the section's clock: a recorded
// track, a synthesized one, a slowed pane, a held one; nothing is recorded without the key, and the graph is the same.

const SIZE = { w: 1024, h: 768 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const press = (t: number) => [
  { t, x: 500, y: 300, type: 'down' },
  { t: t + 0.1, x: 500, y: 300, type: 'up' },
];
const TRACK = {
  version: 1,
  size: [1024, 768],
  events: [
    { t: 0.2, x: 100, y: 100, type: 'move' },
    { t: 1, x: 500, y: 300, type: 'move' },
    ...press(1.6),
    ...press(3),
  ],
};

type Recorded = Record<string, Array<{ at: number; volume: number }>>;

function env(duration: number, overrides: Partial<LayoutEnv> = {}): LayoutEnv & { recorded: Recorded } {
  const recorded: Recorded = {};

  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration,
    self: 's',
    sections: [],
    sizes: [SIZE, SIZE],
    input: (key) => `input:${key}`,
    color: (c) => c,
    clicks: (key, cues) => {
      recorded[key] = cues;
    },
    recorded,
    ...overrides,
  };
}

const walkthrough = (cursor: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    focus: {
      style: 'highlight',
      steps: [
        { at: 1, rect: { x: 100, y: 100, w: 200, h: 100 } },
        { at: 4, rect: { x: 600, y: 400, w: 200, h: 100 } },
        { at: 6 },
      ],
    },
    cursor,
    ...extra,
  });

const comparison = (cursor: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 4,
    panes: [{ source: '0.webm', cursor }, { source: '1.webm' }],
    ...extra,
  });

const times = (recorded: Recorded) =>
  Object.values(recorded)
    .flat()
    .map((cue) => cue.at);

describe('the presses a walkthrough cursor clicks at', () => {
  it('records a recorded track at its press times, at the soft default', () => {
    const e = env(8);

    walkthroughGraph(walkthrough({ track: TRACK, offset: 0, click: { sound: true } }), e);

    expect(e.recorded.wlk_.map((cue) => cue.at)).toEqual([1.6, 3]);
    expect(e.recorded.wlk_[0].volume).toBe(CLICK_DEFAULT_VOLUME);
  });

  it('takes the volume of { volume }, and records nothing for false or without the key', () => {
    const loud = env(8);
    const off = env(8);
    const bare = env(8);

    walkthroughGraph(walkthrough({ track: TRACK, offset: 0, click: { sound: { volume: 0.2 } } }), loud);
    walkthroughGraph(walkthrough({ track: TRACK, offset: 0, click: { sound: false } }), off);
    walkthroughGraph(walkthrough({ track: TRACK, offset: 0 }), bare);

    expect(loud.recorded.wlk_.every((cue) => cue.volume === 0.2)).toBe(true);
    expect(off.recorded).toEqual({});
    expect(bare.recorded).toEqual({});
  });

  it('leaves the graph byte for byte as it was, with the sound on or off', () => {
    const plain = walkthroughGraph(walkthrough({ track: TRACK, offset: 0 }), env(8));
    const sound = walkthroughGraph(walkthrough({ track: TRACK, offset: 0, click: { sound: true } }), env(8));

    expect(JSON.stringify(sound)).toBe(JSON.stringify(plain));
  });

  it('clicks where a synthesized cursor presses, one per focus region', () => {
    const e = env(8);

    walkthroughGraph(walkthrough({ synthesize: true, click: { sound: true } }), e);

    expect(e.recorded.wlk_).toHaveLength(2);
    expect(e.recorded.wlk_[0].at).toBeGreaterThan(0.5);
    expect(e.recorded.wlk_[0].at).toBeLessThan(4);
  });

  it('records nothing for a hidden cursor, and not when no host listens', () => {
    const e = env(8);

    walkthroughGraph(walkthrough({ track: TRACK, visible: false, click: { sound: true } }), e);
    expect(e.recorded).toEqual({});
    expect(() =>
      walkthroughGraph(walkthrough({ track: TRACK, click: { sound: true } }), env(8, { clicks: undefined }))
    ).not.toThrow();
  });

  it('caps the presses of a clip at 24', () => {
    const events = Array.from({ length: 40 }, (_, i) => press(0.5 + i * 0.4)).flat();
    const e = env(30);

    walkthroughGraph(
      walkthrough({
        track: { ...TRACK, events: [{ t: 0.2, x: 1, y: 1, type: 'move' }, ...events] },
        offset: 0,
        click: { sound: true },
      }),
      e
    );

    expect(e.recorded.wlk_).toHaveLength(24);
  });
});

describe('the presses of a comparison pane', () => {
  it('records the presses of a pane on the slowed clock', () => {
    const plain = env(4);
    const slowed = env(4);

    comparisonGraph(comparison({ track: TRACK, offset: 0, click: { sound: true } }), plain);
    comparisonGraph(
      comparison({ track: TRACK, offset: 0, click: { sound: true } }, { slowmo: { at: 1, span: 1, factor: 0.5 } }),
      slowed
    );

    const [a, b] = [times(plain.recorded), times(slowed.recorded)];

    expect(a[0]).toBeCloseTo(1.6, 2);
    // The slow passage stretches its 1 s span to 2: the press 0.6 s into it lands 1.2 s in, the one after it 1 s later.
    expect(b[0]).toBeCloseTo(2.2, 2);
    expect(b[1]).toBeCloseTo(a[1] + 1, 2);
  });

  it('is silent after the hold freezes the pane', () => {
    const e = env(4);

    comparisonGraph(comparison({ track: TRACK, offset: 0, click: { sound: true } }, { hold: { at: 2, for: 1 } }), e);

    expect(times(e.recorded)).toHaveLength(1);
  });

  it('clicks once per play of an overview then focus', () => {
    const e = env(4);

    comparisonGraph(
      comparison(
        { track: TRACK, offset: 0, click: { sound: true } },
        { focus: { mode: 'overview-then-focus', rect: [100, 100, 300, 200], space: 'source' } }
      ),
      e
    );

    expect(times(e.recorded).map((at) => Number(at.toFixed(2)))).toEqual([1.6, 3, 5.6, 7]);
  });
});

describe('the presses of a wipe with a cursor on each side', () => {
  const both = (extra: Record<string, unknown> = {}) =>
    ComparisonLayoutSchema.parse({
      type: 'comparison',
      reveal: 'wipe',
      duration: 8,
      wipe: { duration: 0.8 },
      panes: [
        { source: '0.webm', cursor: { track: pressesAt([1, 6]), offset: 0, click: { sound: true } } },
        { source: '1.webm', cursor: { track: pressesAt([1, 6]), offset: 0, click: { sound: true } } },
      ],
      ...extra,
    });

  function pressesAt(times: number[]) {
    return {
      version: 1,
      size: [1024, 768],
      events: [{ t: 0.2, x: 1, y: 1, type: 'move' }, ...times.flatMap((t) => press(t))],
    };
  }

  it('hears the before pane until the sweep covers it, and the after pane from where the sweep starts', () => {
    const e = env(8);

    comparisonGraph(both(), e);

    const [before, after] = Object.entries(e.recorded).sort(([a], [b]) => a.localeCompare(b));

    // With no hold the sweep is centred in the 8 s clip, 3.6 to 4.4 s: the before press at 1 s plays, its press at 6 s is covered;
    // the after press at 1 s is not yet revealed, its press at 6 s plays.
    expect(before[1].map((cue) => cue.at)).toEqual([1]);
    expect(after[1].map((cue) => cue.at)).toEqual([6]);
  });
});
