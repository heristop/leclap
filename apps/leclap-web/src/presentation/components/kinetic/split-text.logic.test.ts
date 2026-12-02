import { describe, expect, it } from 'vitest';
import {
  emphasisWords,
  headingGroups,
  splitWords,
  stripEmphasis,
  splitLines,
  splitPhrases,
  staggerDelay,
  revealDelay,
} from './split-text.logic';

describe('splitWords', () => {
  it('splits on whitespace and drops empties', () => {
    expect(splitWords('Drink and Code')).toEqual(['Drink', 'and', 'Code']);
  });

  it('collapses runs of whitespace and trims', () => {
    expect(splitWords('  Drink   \t Code  ')).toEqual(['Drink', 'Code']);
  });

  it('returns an empty array for a blank string', () => {
    expect(splitWords('   ')).toEqual([]);
  });
});

describe('splitLines', () => {
  it('splits on explicit newlines', () => {
    expect(splitLines('DRINK\n& CODE')).toEqual(['DRINK', '& CODE']);
  });

  it('keeps a single line intact', () => {
    expect(splitLines('DRINK & CODE')).toEqual(['DRINK & CODE']);
  });
});

describe('splitPhrases', () => {
  it('groups the words of each sentence so a line never breaks inside one', () => {
    expect(splitPhrases('Same template. Same video. Every time.')).toEqual([
      ['Same', 'template.'],
      ['Same', 'video.'],
      ['Every', 'time.'],
    ]);
  });

  it('ends a phrase on any closing punctuation, including the inverted and ellipsis forms', () => {
    expect(splitPhrases('¿Lista? Sí: ya… Vamos!')).toEqual([['¿Lista?'], ['Sí:'], ['ya…'], ['Vamos!']]);
  });

  it('keeps a trailing phrase without punctuation', () => {
    expect(splitPhrases('One template. Every screen')).toEqual([
      ['One', 'template.'],
      ['Every', 'screen'],
    ]);
  });

  it('treats a closing quote or bracket after the punctuation as part of the end', () => {
    expect(splitPhrases('Say "cut." Then render')).toEqual([
      ['Say', '"cut."'],
      ['Then', 'render'],
    ]);
  });

  it('returns no phrases for a blank string', () => {
    expect(splitPhrases('  ')).toEqual([]);
  });
});

describe('splitWords and no-break spaces', () => {
  it('keeps words joined by a no-break space as one, so they never part across lines', () => {
    expect(splitWords('Même vidéo, à\u00a0chaque fois.')).toEqual(['Même', 'vidéo,', 'à\u00a0chaque', 'fois.']);
  });
});

describe('headingGroups', () => {
  it('holds each sentence together when asked to wrap by phrase', () => {
    expect(headingGroups('Same template. Same video.', true)).toEqual([
      ['Same', 'template.'],
      ['Same', 'video.'],
    ]);
  });

  it('puts every word in its own group otherwise', () => {
    expect(headingGroups('Same template. Same video.')).toEqual([['Same'], ['template.'], ['Same'], ['video.']]);
  });
});

describe('staggerDelay', () => {
  it('scales linearly with the index', () => {
    expect(staggerDelay(0, 0.06)).toBeCloseTo(0, 5);
    expect(staggerDelay(3, 0.06)).toBeCloseTo(0.18, 5);
  });

  it('never returns a negative delay', () => {
    expect(staggerDelay(-2, 0.06)).toBe(0);
  });
});

describe('revealDelay', () => {
  it('offsets the whole word stagger by the heading delay', () => {
    expect(revealDelay(0, 0.06, 0.4)).toBeCloseTo(0.4, 5);
    expect(revealDelay(2, 0.06, 0.4)).toBeCloseTo(0.52, 5);
  });

  it('treats a negative offset as zero', () => {
    expect(revealDelay(1, 0.06, -1)).toBeCloseTo(0.06, 5);
  });
});

describe('emphasis', () => {
  const headline = '*Same JSON*, same video. *No code.*';

  it('reads the heading without its emphasis marks', () => {
    expect(stripEmphasis(headline)).toBe('Same JSON, same video. No code.');
    expect(stripEmphasis('Plain heading')).toBe('Plain heading');
  });

  it('splits each word into its emphasised and plain parts, punctuation outside the marks staying plain', () => {
    expect(emphasisWords(headline)).toEqual([
      [{ text: 'Same', accent: true }],
      [
        { text: 'JSON', accent: true },
        { text: ',', accent: false },
      ],
      [{ text: 'same', accent: false }],
      [{ text: 'video.', accent: false }],
      [{ text: 'No', accent: true }],
      [{ text: 'code.', accent: true }],
    ]);
  });

  it('keeps a no-break space inside one word, as splitWords does', () => {
    expect(emphasisWords('*à\u00a0chaque* fois')).toEqual([
      [{ text: 'à\u00a0chaque', accent: true }],
      [{ text: 'fois', accent: false }],
    ]);
  });
});
