import { describe, expect, it } from 'vitest';
import { computeKeepRanges, resolveTrimSilence } from '@/core/footage/keep-ranges';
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
      fillers: { language: 'fr', model: undefined, words: [], margin: 0.03 },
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

    expect(graph).toContain('[0:a]atrim=start=0:end=1.005,asetpts=PTS-STARTPTS[fk0a]');
    expect(graph).toContain('atrim=start=1.395:end=3.005,asetpts=PTS-STARTPTS[fk1a]');
    expect(graph).toContain('[fk0a][fk1a]acrossfade=d=0.01:c1=qsin:c2=qsin[fkx0]');
    expect(graph).toContain('[fkx0][fk2a]acrossfade=d=0.01:c1=qsin:c2=qsin[fka]');
    expect(graph).toContain('concat=n=3:v=1:a=0[fkv]');
  });
});
