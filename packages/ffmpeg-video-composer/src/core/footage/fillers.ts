// Spoken hesitations ("euh", "um", "äh") in a word-timed transcript. They are as loud as speech, so
// trimSilence keeps them; a transcript can find them, provided the recogniser was prompted to keep them
// (fillerPrompt). Five languages, the caption ones; a language outside them knows no filler, since there is
// no safe union ("er" is a German pronoun). Discourse markers ("du coup", "like") carry meaning: they are
// fillers only when a template lists them in `words`. Pure: no Node imports.

import { CAPTION_LANGUAGES, type CaptionLanguage } from '../captions/function-words';
import type { TranscriptWord } from '../captions/transcript-time';

export const FILLER_LEXICON: Readonly<Record<CaptionLanguage, readonly string[]>> = {
  en: ['um', 'uh', 'uhm', 'erm', 'hmm', 'mm'],
  fr: ['euh', 'heu', 'euhm', 'hum', 'hmm', 'mmh'],
  es: ['eh', 'em', 'mmm'],
  de: ['äh', 'ähm', 'öh', 'hm'],
  it: ['ehm', 'eh', 'mmm'],
};

// A sentence per language that uses every hesitation of its lexicon: as a Whisper prompt, it shows the
// model a transcript that writes them down.
const PROMPTS: Readonly<Record<CaptionLanguage, string>> = {
  en: 'Um, so, uh, I was thinking, hmm, erm, that we could, uhm, mm, maybe try it.',
  fr: "Euh, alors, heu, je pense que, hum, euhm, c'est, mmh, hmm, une bonne idée.",
  es: 'Eh, bueno, em, creo que, mmm, es una buena idea.',
  de: 'Äh, also, ähm, ich denke, öh, hm, das ist eine gute Idee.',
  it: 'Ehm, allora, eh, penso che, mmm, sia una buona idea.',
};

/**
 * Lower case, straight apostrophes, no surrounding punctuation, stretched letters collapsed ("Euuuh…" → "euh"). A
 * held single letter keeps two ("Mmm" → "mm"): one alone is an initial, never a hesitation.
 */
export function normalizeFiller(word: string): string {
  const letters = word
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const collapsed = letters.replace(/(\p{L})\1+/gu, '$1');

  return collapsed.length === 1 && letters.length > 1 ? collapsed.repeat(2) : collapsed;
}

const NORMALIZED: Readonly<Record<CaptionLanguage, ReadonlySet<string>>> = {
  en: new Set(FILLER_LEXICON.en.map(normalizeFiller)),
  fr: new Set(FILLER_LEXICON.fr.map(normalizeFiller)),
  es: new Set(FILLER_LEXICON.es.map(normalizeFiller)),
  de: new Set(FILLER_LEXICON.de.map(normalizeFiller)),
  it: new Set(FILLER_LEXICON.it.map(normalizeFiller)),
};

/** The caption language of a BCP-47 tag ("fr-FR" → "fr"), or null outside the five. */
export function fillerLanguage(language: string | undefined): CaptionLanguage | null {
  const primary = (language ?? '').split(/[-_]/)[0]?.toLowerCase() ?? '';

  return (CAPTION_LANGUAGES as readonly string[]).includes(primary) ? (primary as CaptionLanguage) : null;
}

/** True when `word` is a hesitation of `language` (or one of the `extra` single-word entries). */
export function isFiller(word: string, language: string | undefined, extra: readonly string[] = []): boolean {
  const lang = fillerLanguage(language);

  if (lang === null) return false;

  const key = normalizeFiller(word);

  return NORMALIZED[lang].has(key) || extra.some((entry) => normalizeFiller(entry) === key);
}

/** A short sentence full of the language's hesitations, to prompt Whisper into writing them; none outside the five. */
export function fillerPrompt(language: string | undefined): string | undefined {
  const lang = fillerLanguage(language);

  return lang === null ? undefined : PROMPTS[lang];
}

export interface Filler {
  text: string;
  /** Source seconds. */
  start: number;
  end: number;
  confidence?: number;
}

export interface FindFillersOptions {
  language?: string;
  /** Extra entries, such as discourse markers; a multi-word entry matches consecutive words. */
  words?: readonly string[];
  /** Fillers scored below this are listed in `skipped`, not in `fillers` (default 0.4). */
  minConfidence?: number;
}

const DEFAULT_MIN_CONFIDENCE = 0.4;

// The extra entries as token lists, longest first so "du coup" wins over a single "du".
function phrases(words: readonly string[]): string[][] {
  return words
    .map((entry) => entry.split(/\s+/).map(normalizeFiller).filter(Boolean))
    .filter((tokens) => tokens.length > 0)
    .sort((a, b) => b.length - a.length);
}

function lowest(words: readonly TranscriptWord[]): number | undefined {
  const scores = words.flatMap((word) => (word.confidence === undefined ? [] : [word.confidence]));

  return scores.length === 0 ? undefined : Math.min(...scores);
}

function fillerOf(words: readonly TranscriptWord[]): Filler {
  const confidence = lowest(words);

  return {
    text: words.map((word) => word.text).join(' '),
    start: words[0].start,
    end: Math.max(...words.map((word) => word.end)),
    ...(confidence === undefined ? {} : { confidence }),
  };
}

// How many words from `index` on form a filler: a lexicon word, or the longest extra entry that matches there.
function matchLength(keys: readonly string[], index: number, lang: CaptionLanguage, extra: string[][]): number {
  const entry = extra.find((tokens) => tokens.every((token, offset) => keys[index + offset] === token));

  if (entry) return entry.length;

  return NORMALIZED[lang].has(keys[index]) ? 1 : 0;
}

// A word without a score is trusted.
function isSure(filler: Filler, floor: number): boolean {
  return filler.confidence === undefined || filler.confidence >= floor;
}

/**
 * A transcript split into its hesitations (source seconds) and the real words: every word that is not one of
 * `fillers`, those under the confidence floor (`skipped`) included.
 */
export function splitFillers(
  words: readonly TranscriptWord[],
  options: FindFillersOptions
): { fillers: Filler[]; skipped: Filler[]; real: TranscriptWord[] } {
  const lang = fillerLanguage(options.language);
  const fillers: Filler[] = [];
  const skipped: Filler[] = [];
  const real: TranscriptWord[] = [];

  if (lang === null) return { fillers, skipped, real: [...words] };

  const extra = phrases(options.words ?? []);
  const floor = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const keys = words.map((word) => normalizeFiller(word.text));
  let index = 0;

  while (index < words.length) {
    const length = matchLength(keys, index, lang, extra);
    const span = words.slice(index, index + Math.max(1, length));
    const filler = length > 0 ? fillerOf(span) : null;
    const sure = filler !== null && isSure(filler, floor);

    if (filler) (sure ? fillers : skipped).push(filler);

    if (!sure) real.push(...span);

    index += span.length;
  }

  return { fillers, skipped, real };
}

/** The hesitations of a transcript, in its source seconds; those under the confidence floor go to `skipped`. */
export function findFillers(
  words: readonly TranscriptWord[],
  options: FindFillersOptions
): { fillers: Filler[]; skipped: Filler[] } {
  const { fillers, skipped } = splitFillers(words, options);

  return { fillers, skipped };
}
