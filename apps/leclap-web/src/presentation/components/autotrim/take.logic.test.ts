import { describe, expect, it } from 'vitest';
import { joinWindows, keptParts, levelPath, spokenWords, trimmedTime, type TakeCut, type TakeWord } from './take.logic';

const cuts: TakeCut[] = [
  { word: 'um', from: 3, to: 3.5 },
  { word: 'uh', from: 6, to: 6.25 },
];

const words: TakeWord[] = [0, 1, 1.9, 3.4, 4, 4.8, 5.5, 6.25, 7, 7.5, 8].map((start) => ({ text: `w${start}`, start }));

describe('trimmedTime', () => {
  it('takes off every cut that came before, and lands a time inside a cut on its join', () => {
    expect(trimmedTime(2, cuts)).toBe(2);
    expect(trimmedTime(3.2, cuts)).toBe(3);
    expect(trimmedTime(3.5, cuts)).toBe(3);
    expect(trimmedTime(8, cuts)).toBeCloseTo(7.25, 5);
  });
});

describe('keptParts', () => {
  it('splits the take into what stays and what goes, without a hole or an empty part', () => {
    expect(keptParts(cuts, 9)).toEqual([
      { from: 0, to: 3 },
      { from: 3, to: 3.5, cut: 0 },
      { from: 3.5, to: 6 },
      { from: 6, to: 6.25, cut: 1 },
      { from: 6.25, to: 9 },
    ]);
    expect(keptParts([{ word: 'um', from: 0, to: 1 }], 1)).toEqual([{ from: 0, to: 1, cut: 0 }]);
  });
});

describe('joinWindows', () => {
  it('opens on a word, closes on a word, and never reaches into the next cut', () => {
    expect(joinWindows(words, cuts, 9)).toEqual([
      { from: 1, to: 4.8 },
      { from: 4.8, to: 7.5 },
    ]);
  });

  it('stops at a neighbouring cut rather than play two joins at once', () => {
    const close: TakeCut[] = [cuts[0], { word: 'uh', from: 4.2, to: 4.5 }];
    const [first, second] = joinWindows(words, close, 9);

    expect(first.to).toBeLessThanOrEqual(4.2);
    expect(second.from).toBeGreaterThanOrEqual(3.5);
  });
});

describe('spokenWords', () => {
  it('puts each hesitation back where it was said', () => {
    expect(spokenWords(words.slice(2, 5), [cuts[0]])).toEqual([
      { text: 'w1.9' },
      { text: 'um', cut: 0 },
      { text: 'w3.4' },
      { text: 'w4' },
    ]);
  });
});

describe('levelPath', () => {
  it('draws one bar per level, centred on the middle line, in seconds across', () => {
    expect(levelPath([50, 100], 10, 0, 0.2).match(/M/g)).toHaveLength(2);
    expect(levelPath([100], 10, 0, 0.1)).toBe('M0.02 0h0.06v100h-0.06z');
  });

  it('keeps silence visible as a hairline, and draws only the part asked for', () => {
    expect(levelPath([0], 10, 0, 0.1)).toBe('M0.02 48.5h0.06v3h-0.06z');
    expect(levelPath([10, 20, 30, 40], 10, 0.1, 0.3).match(/M/g)).toHaveLength(2);
  });
});
