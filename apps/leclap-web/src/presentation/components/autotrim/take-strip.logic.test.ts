import { describe, expect, it } from 'vitest';
import { FOLD_RANGE, foldProgress, parseTake, spokenText, waveform } from './take-strip.logic';

describe('parseTake', () => {
  it('splits a line into words and the bracketed hesitations, in order', () => {
    expect(parseTake('So, [um,] the take is [uh] done.').map(({ text, filler }) => [text, filler])).toEqual([
      ['So,', false],
      ['um,', true],
      ['the take is', false],
      ['uh', true],
      ['done.', false],
    ]);
  });

  it('weighs words by their letters and every hesitation alike, so the strip reads like speech', () => {
    const [so, um, rest] = parseTake('So, [um] the take is');

    expect(um.weight).toBe(parseTake('[euhm]')[0].weight);
    expect(rest.weight).toBeGreaterThan(so.weight);
  });

  it('keeps a line with no hesitation whole', () => {
    expect(parseTake('Nothing to cut.')).toEqual([{ text: 'Nothing to cut.', filler: false, weight: 14 }]);
  });
});

describe('spokenText', () => {
  const take = parseTake('So, [um,] the take is [uh] done.');

  it('reads every word before the cut', () => {
    expect(spokenText(take, false)).toBe('So, um, the take is uh done.');
  });

  it('drops the hesitations after it', () => {
    expect(spokenText(take, true)).toBe('So, the take is done.');
  });
});

describe('waveform', () => {
  it('is the same for the same word, so the prerender and the client agree', () => {
    expect(waveform('take', 9)).toEqual(waveform('take', 9));
    expect(waveform('take', 9)).not.toEqual(waveform('done', 9));
  });

  it('dips at both ends, where a cut can land between two words', () => {
    const bars = waveform('the take is', 12);

    expect(bars).toHaveLength(12);
    expect(bars[0]).toBeLessThan(Math.max(...bars.slice(2, -2)));
    expect(bars.at(-1)).toBeLessThan(Math.max(...bars.slice(2, -2)));
    for (const bar of bars) {
      expect(bar).toBeGreaterThan(0);
      expect(bar).toBeLessThanOrEqual(1);
    }
  });
});

describe('foldProgress', () => {
  const viewport = 900;
  const height = 420;

  it('holds the take as filmed until the strip is 30% of the way through the viewport', () => {
    // cover = (viewport - top) / (viewport + height): 0.3 at top = 504.
    expect(foldProgress({ top: 700, height }, viewport)).toBe(0);
    expect(foldProgress({ top: 504, height }, viewport)).toBeCloseTo(0, 5);
  });

  it('folds the hesitations away by halfway, and unfolds them on the way back', () => {
    expect(foldProgress({ top: 372, height }, viewport)).toBeCloseTo(0.5, 5);
    expect(foldProgress({ top: 240, height }, viewport)).toBeCloseTo(1, 5);
    expect(foldProgress({ top: -100, height }, viewport)).toBe(1);
  });

  it('reads the same window as the CSS range', () => {
    expect(FOLD_RANGE).toBe('cover 30% cover 50%');
  });
});
