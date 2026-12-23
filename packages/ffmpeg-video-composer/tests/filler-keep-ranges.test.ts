import { describe, expect, it } from 'vitest';
import { closePauses } from '@/core/footage/filler-pauses';
import { computeKeepRanges, resolveTrimSilence, type FillerCuts } from '@/core/footage/keep-ranges';
import { dissolveFrames } from '@/core/footage/soft-joins';
import { footageFilterArgs, type FootageGraphInput } from '@/editor/footage/footage-graph';

const gaps = resolveTrimSilence({ gaps: {} });

describe('resolveTrimSilence fillers', () => {
  it('has no fillers unless the option lists them, and `true` never turns them on', () => {
    expect(resolveTrimSilence(true).fillers).toBeNull();
    expect(resolveTrimSilence({ gaps: {} }).fillers).toBeNull();
  });

  it('resolves the filler request with its defaults', () => {
    expect(resolveTrimSilence({ edges: false, fillers: { language: 'fr' } })).toMatchObject({
      edges: false,
      gaps: false,
      fillers: { language: 'fr', model: 'small', words: [], margin: 0.03 },
    });
  });
});

describe('computeKeepRanges with filler cuts', () => {
  it('is identical to today without cuts', () => {
    const spans = [{ start: 1, end: 2 }];

    expect(computeKeepRanges(spans, 5, gaps, { cuts: [], protect: [] })).toEqual(computeKeepRanges(spans, 5, gaps));
  });

  it('cuts the hesitation out of the take', () => {
    const only = resolveTrimSilence({ edges: false, fillers: { language: 'fr' } });

    expect(computeKeepRanges([], 5, only, { cuts: [[1, 1.4]], protect: [] })).toEqual([
      [0, 0.995],
      [1.405, 5],
    ]);
  });

  it('never drops a real word squeezed between two hesitations for being short', () => {
    const only = resolveTrimSilence({ edges: false, fillers: { language: 'fr' } });
    const cuts: Array<[number, number]> = [
      [1, 1.4],
      [1.55, 1.9],
    ];

    expect(computeKeepRanges([], 5, only, { cuts, protect: [] })).toEqual([
      [0, 0.995],
      [1.905, 5],
    ]);
    expect(computeKeepRanges([], 5, only, { cuts, protect: [[1.42, 1.53]] })).toEqual([
      [0, 0.995],
      [1.405, 1.545],
      [1.905, 5],
    ]);
  });

  it('extends a cut over the pause next to it when gaps are on', () => {
    // A 0.8 s pause from 2.0 to 2.8, a hesitation from 2.8 to 3.2: one cut from 2.15 (pause margin) to 3.2.
    expect(computeKeepRanges([{ start: 2, end: 2.8 }], 6, gaps, { cuts: [[2.8, 3.2]], protect: [] })).toEqual([
      [0, 2.145],
      [3.205, 6],
    ]);
  });

  it('keeps pauses shorter than the minimum when no gaps are asked for', () => {
    const only = resolveTrimSilence({ edges: false, fillers: { language: 'fr' } });

    expect(computeKeepRanges([{ start: 2, end: 2.8 }], 6, only, { cuts: [[2.8, 3.2]], protect: [] })).toEqual([
      [0, 2.795],
      [3.205, 6],
    ]);
  });

  it('still keeps the whole clip when everything is cut', () => {
    const only = resolveTrimSilence({ edges: false, fillers: { language: 'fr' } });

    expect(computeKeepRanges([], 1, only, { cuts: [[0, 1]], protect: [] })).toEqual([[0, 1]]);
  });
});

describe('a hesitation next to a pause', () => {
  const params = resolveTrimSilence({ edges: true, gaps: {}, fillers: { language: 'fr' } });
  const pause = [{ start: 2, end: 3 }];

  it('merges with the pause it touches: one cut, one join', () => {
    expect(computeKeepRanges(pause, 5, params, { cuts: [[1.6, 1.98]], protect: [] })).toEqual([
      [0, 1.595],
      [2.855, 5],
    ]);
  });

  it('keeps a short real word that sits between the two', () => {
    const word: [number, number] = [1.92, 2];
    const keep = computeKeepRanges(pause, 5, params, { cuts: [[1.6, 1.9]], protect: [word] });

    expect(keep.some(([from, to]) => from <= word[0] && word[1] <= to)).toBe(true);
    expect(keep).toEqual([
      [0, 1.595],
      [1.905, 2.15],
      [2.85, 5],
    ]);
  });
});

describe('footage graph joins', () => {
  const base: FootageGraphInput = {
    videoIn: 0,
    audioIn: '0:a',
    keep: [
      [0, 1],
      [1.4, 3],
      [3.5, 5],
    ],
    cutaways: [],
    scale: '1280:720',
    frameFit: 'cover',
    audioFormat: { sampleRate: 44100, channelLayout: 'stereo' },
    audioChain: '',
    padAudio: false,
    filtersList: [],
    filtersMapList: [],
    mapsList: [],
  };

  it('leaves the joins hard without a join fade (byte for byte as today)', () => {
    expect(footageFilterArgs(base)).not.toContain('afade');
  });

  it('crossfades the audio at every internal join, reading half a fade past each cut', () => {
    const graph = footageFilterArgs({ ...base, joinFade: 0.01 });

    expect(graph).toContain('atrim=start=0:end=1.005,asetpts=PTS-STARTPTS[fk0a]');
    expect(graph).toContain('atrim=start=1.395:end=3.005,asetpts=PTS-STARTPTS[fk1a]');
    expect(graph).toContain('[fk0a][fk1a]acrossfade=d=0.01:c1=qsin:c2=qsin[fkx0]');
    expect(graph).toContain('[fkx0][fk2a]acrossfade=d=0.01:c1=qsin:c2=qsin[fka]');
    expect(graph).toContain('concat=n=3:v=1:a=0[fkv]');
  });

  it('keeps the picture on the sound over a hundred joins: each leg holds the frames its audio lasts', () => {
    // Windows of 1.013 s every 1.4 s: rounded leg by leg, every one gains a frame fraction the sound does not have.
    const keep = Array.from({ length: 100 }, (_, i): [number, number] => [i * 1.4, i * 1.4 + 1.013]);
    const graph = footageFilterArgs({ ...base, keep, joinFade: 0.01, fps: 30 });
    const legs = [...graph.matchAll(/\[fsv\d+\]trim=start=([\d.]+):end=([\d.]+)/g)].map(
      ([, from, to]) => Math.ceil(Number(to) * 30) - Math.ceil(Number(from) * 30)
    );

    expect(legs).toHaveLength(100);

    let shown = 0;

    for (const [index, frames] of legs.entries()) {
      shown += frames;
      expect(Math.abs(shown / 30 - (index + 1) * 1.013)).toBeLessThan(1 / 60 + 1e-6);
    }
  });

  function takeOf(windows: number): string {
    const keep = Array.from({ length: windows }, (_, i): [number, number] => [i * 3, i * 3 + 2.5]);

    return footageFilterArgs({ ...base, keep, joinFade: 0.01, fps: 30 });
  }

  it('reads the clip once however many windows are kept', () => {
    for (const windows of [2, 9, 250]) {
      const graph = takeOf(windows);

      expect(graph.split('[0:v]')).toHaveLength(2);
      expect(graph.split('[0:a]')).toHaveLength(2);
      expect(graph.split('fps=30')).toHaveLength(2);
    }
  });

  it('hands a frame to a few legs only, and joins the sound in a tree', () => {
    const windows = 400;
    const graph = takeOf(windows);
    const splits = [...graph.matchAll(/(?<!a)split=(\d+)/g)].map(([, count]) => Number(count));

    // Every output of a split copies its frames: twenty groups of twenty, not one split of four hundred.
    expect(Math.max(...splits)).toBeLessThanOrEqual(Math.ceil(Math.sqrt(windows)));

    const joins = new Map(
      [...graph.matchAll(/\[(\w+)\]\[(\w+)\]acrossfade=[^[]+\[(\w+)\]/g)].map(([, left, right, out]) => [
        out,
        [left, right],
      ])
    );

    function depth(pad: string): number {
      return Math.max(0, ...(joins.get(pad) ?? []).map((leg) => 1 + depth(leg)));
    }

    expect(joins.size).toBe(windows - 1);
    expect(depth('fka')).toBe(Math.ceil(Math.log2(windows)));
  });

  it('cuts the sound on the clock its samples were measured on, not on jittering timestamps', () => {
    expect(footageFilterArgs({ ...base, joinFade: 0.01 })).toContain('[0:a]aresample=async=1:first_pts=0,asplit=3');
  });

  it('blends the picture at the joins that ask for it, and keeps the length', () => {
    const graph = footageFilterArgs({ ...base, joinFade: 0.01, fps: 30, dissolve: [3, 0] });
    const legs = [...graph.matchAll(/\]trim=start=([\d.]+):end=([\d.]+),setpts=PTS-STARTPTS\[(\w+)\]/g)].map(
      ([, from, to, pad]) => [pad, Math.ceil(Number(from) * 30), Math.ceil(Number(to) * 30)]
    );

    // Frames 0-29 then 42-89: three blended frames stand for the last two of one side and the first of the other.
    expect(legs).toEqual([
      ['fk0v', 0, 28],
      ['fl0v', 28, 31],
      ['fr0v', 40, 43],
      ['fk1v', 43, 90],
      ['fk2v', 105, 150],
    ]);
    expect(graph).toContain('[fl0v][fr0v]blend=all_expr=(A*(3-T*30)+B*(T*30+1))/4:shortest=1[fj0v]');
    expect(graph).toContain('[fk0v][fj0v][fk1v][fk2v]concat=n=4:v=1:a=0[fkv]');
  });
});

describe('the pauses around a hesitation when the take keeps its pauses', () => {
  const quiet = -50;

  // One level per 10 ms: speech, pause, "um", pause, speech.
  function take(before: number, after: number): { levels: number[]; cut: [number, number] } {
    const parts: Array<[number, number]> = [
      [100, -20],
      [before, -60],
      [30, -20],
      [after, -60],
      [100, -20],
    ];

    return {
      levels: parts.flatMap(([frames, level]) => Array.from({ length: frames }, () => level)),
      cut: [(100 + before) / 100, (130 + before) / 100],
    };
  }

  it.each([
    [40, 50],
    [50, 40],
  ])('keeps the longer pause of %i and %i frames, not their sum', (before, after) => {
    const { levels, cut } = take(before, after);
    const [[from, to]] = closePauses([cut], levels, quiet);

    expect((before + after) / 100 + 0.3 - (to - from)).toBeCloseTo(0.5);
    // Some of each pause stays: the end of a word fades into it.
    expect(from).toBeGreaterThan(1.04);
    expect(to).toBeLessThan((230 - 100 + before + after - 4) / 100);
  });

  it('leaves the cut alone when a word touches the hesitation', () => {
    const { levels, cut } = take(0, 50);

    expect(closePauses([cut], levels, quiet)).toEqual([cut]);
  });

  it('closes the pauses only when the take keeps them', () => {
    const found = { cuts: [[1.4, 1.7]], closed: [[1.05, 1.75]], protect: [] } as FillerCuts;
    const kept = computeKeepRanges([], 5, resolveTrimSilence({ edges: false, fillers: {} }), found);
    const cut = computeKeepRanges([], 5, resolveTrimSilence({ gaps: {}, fillers: {} }), found);

    expect(kept[0][1]).toBe(1.045);
    expect(cut[0][1]).toBe(1.395);
  });
});

describe('the joins that get a dissolve', () => {
  const legs: Array<[number, number]> = [
    [0, 40],
    [50, 90],
    [100, 140],
    [150, 190],
    [200, 205],
  ];

  it('blends a jump inside a shot; not an invisible step, a change of camera, nor a leg too short to give frames', () => {
    expect(dissolveFrames({ typical: 0.5, steps: [1, 6, 40, 6] }, legs, 30)).toEqual([0, 3, 0, 0]);
  });

  it('lasts a tenth of a second at any frame rate', () => {
    const at = (fps: number): number => dissolveFrames({ typical: 1, steps: [10] }, legs.slice(0, 2), fps)[0];

    expect([24, 25, 30, 60].map(at)).toEqual([2, 3, 3, 6]);
  });

  it('cuts hard in a clip whose picture never moves', () => {
    expect(dissolveFrames({ typical: Infinity, steps: [6] }, legs.slice(0, 2), 30)).toEqual([0]);
  });
});
