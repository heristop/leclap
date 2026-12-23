import { describe, expect, it } from 'vitest';
import { CAPTION_LANGUAGES } from '@/core/captions/function-words';
import { FILLER_LEXICON, fillerPrompt, findFillers, isFiller, normalizeFiller } from '@/core/footage/fillers';

function word(text: string, start: number, confidence?: number) {
  return { text, start, end: start + 0.3, ...(confidence === undefined ? {} : { confidence }) };
}

describe('normalizeFiller', () => {
  it('lowercases, straightens apostrophes and strips surrounding punctuation', () => {
    expect(normalizeFiller('Euh,')).toBe('euh');
    expect(normalizeFiller('(Hum…)')).toBe('hum');
    expect(normalizeFiller('¿Eh?')).toBe('eh');
    expect(normalizeFiller('l’Euh')).toBe("l'euh");
  });

  it('collapses stretched letters', () => {
    expect(normalizeFiller('Euuuh…')).toBe('euh');
    expect(normalizeFiller('Ähhhm')).toBe('ähm');
    expect(normalizeFiller('mmmh')).toBe('mh');
  });
});

describe('FILLER_LEXICON', () => {
  it('covers the caption languages', () => {
    expect(Object.keys(FILLER_LEXICON).sort()).toEqual([...CAPTION_LANGUAGES].sort());
  });
});

describe('isFiller', () => {
  it.each([
    ['en', ['um', 'Uh,', 'uhm', 'erm', 'Hmm.', 'mm', 'ummm']],
    ['fr', ['euh', 'Heu', 'euhm', 'hum', 'hmm', 'mmh', 'Euuuh…']],
    ['es', ['eh', 'em', 'mmm', 'emm']],
    ['de', ['äh', 'Ähm', 'öh', 'hm']],
    ['it', ['ehm', 'eh', 'mmm']],
  ])('knows the %s hesitations, stretched or not', (language, words) => {
    for (const text of words) expect(isFiller(text, language), text).toBe(true);
  });

  it('reads the primary subtag of a language tag', () => {
    expect(isFiller('euh', 'fr-FR')).toBe(true);
    expect(isFiller('euh', 'FR_ca')).toBe(true);
  });

  it('keeps each language to its own lexicon', () => {
    expect(isFiller('euh', 'en')).toBe(false);
    expect(isFiller('um', 'fr')).toBe(false);
  });

  it('never flags real words or discourse markers by default', () => {
    for (const text of ['bonjour', 'er', 'like', 'genre', 'bah', 'ben', 'du', 'coup', 'so', 'the', 'hum-drum']) {
      expect(isFiller(text, 'en') || isFiller(text, 'fr') || isFiller(text, 'de'), text).toBe(false);
    }
  });

  it('takes the letter M for an initial, and a held "mmm" for a hesitation', () => {
    for (const language of ['en', 'es', 'it']) {
      expect(isFiller('M', language)).toBe(false);
      expect(isFiller('M.', language)).toBe(false);
      expect(isFiller('Mmm,', language)).toBe(true);
    }

    expect(isFiller('Mm', 'en')).toBe(true);
    expect(isFiller('Hmmm', 'en')).toBe(true);
  });

  it('knows nothing without a supported language', () => {
    expect(isFiller('euh', undefined)).toBe(false);
    expect(isFiller('um', 'ja')).toBe(false);
    expect(isFiller('um', '')).toBe(false);
  });

  it('accepts extra single-word entries', () => {
    expect(isFiller('Genre,', 'fr', ['genre'])).toBe(true);
    expect(isFiller('genre', 'fr')).toBe(false);
  });
});

describe('fillerPrompt', () => {
  it.each(CAPTION_LANGUAGES)('is a %s sentence that holds every hesitation of the language', (language) => {
    const prompt = fillerPrompt(language) as string;
    const tokens = prompt.split(/\s+/).map(normalizeFiller);

    expect(prompt.length).toBeGreaterThan(20);
    for (const filler of FILLER_LEXICON[language]) expect(tokens, filler).toContain(normalizeFiller(filler));
  });

  it('takes a language tag, and has nothing for another language', () => {
    expect(fillerPrompt('fr-FR')).toBe(fillerPrompt('fr'));
    expect(fillerPrompt('ja')).toBeUndefined();
    expect(fillerPrompt(undefined)).toBeUndefined();
  });
});

describe('findFillers', () => {
  const take = [
    word('Alors,', 0, 0.9),
    word('euh,', 0.4, 0.8),
    word('je', 0.8, 0.9),
    word('pense', 1.1, 0.95),
    word('du', 1.5, 0.9),
    word('coup', 1.7, 0.9),
    word('Euuuh…', 2.1, 0.2),
    word('oui.', 2.6, 0.9),
  ];

  it('lists the fillers in source seconds, and those under the confidence floor apart', () => {
    expect(findFillers(take, { language: 'fr' })).toEqual({
      fillers: [{ text: 'euh,', start: 0.4, end: 0.7, confidence: 0.8 }],
      skipped: [{ text: 'Euuuh…', start: 2.1, end: 2.4, confidence: 0.2 }],
    });
  });

  it('takes a custom confidence floor', () => {
    expect(findFillers(take, { language: 'fr', minConfidence: 0.1 }).fillers).toHaveLength(2);
  });

  it('cuts a word without a confidence score', () => {
    expect(findFillers([word('um', 1)], { language: 'en' }).fillers).toEqual([{ text: 'um', start: 1, end: 1.3 }]);
  });

  it('matches multi-word entries as consecutive words, never discourse markers by default', () => {
    expect(findFillers(take, { language: 'fr' }).fillers.map((filler) => filler.text)).not.toContain('du coup');

    const { fillers } = findFillers(take, { language: 'fr', words: ['Du coup'] });

    expect(fillers).toEqual([
      { text: 'euh,', start: 0.4, end: 0.7, confidence: 0.8 },
      { text: 'du coup', start: 1.5, end: 2, confidence: 0.9 },
    ]);
  });

  it('does not match a multi-word entry across other words', () => {
    const words = [word('du', 0, 0.9), word('tout', 0.3, 0.9), word('coup', 0.6, 0.9)];

    expect(findFillers(words, { language: 'fr', words: ['du coup'] }).fillers).toEqual([]);
  });

  it('finds nothing without a language or with one outside the five', () => {
    expect(findFillers(take, {})).toEqual({ fillers: [], skipped: [] });
    expect(findFillers(take, { language: 'pt' })).toEqual({ fillers: [], skipped: [] });
  });
});
