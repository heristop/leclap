// Spoken hesitations ("euh", "um", "äh") in a word-timed transcript. They are as loud as speech, so
// trimSilence keeps them; a transcript can find them, provided the recogniser was prompted to keep them
// (fillerPrompt). A language without a lexicon (filler-lexicon.ts) knows no filler, since there is no safe union
// ("er" is a German pronoun). Discourse markers ("du coup", "like") carry meaning: they are fillers only when a
// template lists them in `words`. Pure: no Node imports.

import type { TranscriptWord } from '../captions/transcript-time';
import { isContextFiller, type ContextRules } from './filler-context';
import { FILLER_LANGUAGES, fillerLanguage, type FillerLanguage } from './filler-languages';
import { FILLER_TABLE, type LanguageFillers } from './filler-lexicon';

export { fillerLanguage };

function perLanguage<T>(value: (language: FillerLanguage) => T): Readonly<Record<FillerLanguage, T>> {
  return Object.fromEntries(FILLER_LANGUAGES.map((language) => [language, value(language)])) as Record<
    FillerLanguage,
    T
  >;
}

/** The sounds that are hesitations wherever they are heard, by language. */
export const FILLER_LEXICON: Readonly<Record<FillerLanguage, readonly string[]>> = perLanguage(
  (language) => FILLER_TABLE[language].sure
);

/**
 * Lower case, straight apostrophes, no surrounding punctuation, stretched letters collapsed ("Euuuh…", "э-э-э"). A
 * held single letter keeps two ("Mmm" → "mm"): one alone is an initial, never a hesitation.
 */
export function normalizeFiller(word: string): string {
  const letters = word
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, '')
    .replace(/(\p{L})-(?=\1)/gu, '$1');
  const collapsed = letters.replace(/(\p{L})\1+/gu, '$1');

  return collapsed.length === 1 && letters.length > 1 ? collapsed.repeat(2) : collapsed;
}

const NORMALIZED = perLanguage((language) => new Set(FILLER_TABLE[language].sure.map(normalizeFiller)));
const CONTEXT = perLanguage((language): ContextRules => ({
  apart: new Set(FILLER_TABLE[language].apart.map(normalizeFiller)),
  repeat: new Set(FILLER_TABLE[language].repeat.map(normalizeFiller)),
}));

/** True when `word` alone is a hesitation of `language` (or one of the `extra` single-word entries). */
export function isFiller(word: string, language: string | undefined, extra: readonly string[] = []): boolean {
  const lang = fillerLanguage(language);

  if (lang === null) return false;

  const key = normalizeFiller(word);

  return NORMALIZED[lang].has(key) || extra.some((entry) => normalizeFiller(entry) === key);
}

/** A short sentence full of the language's hesitations, to prompt Whisper into writing them; none without a lexicon. */
export function fillerPrompt(language: string | undefined): string | undefined {
  const lang = fillerLanguage(language);

  return lang === null ? undefined : FILLER_TABLE[lang].prompt;
}

export interface Filler {
  text: string;
  /** Source seconds. */
  start: number;
  end: number;
  confidence?: number;
  /** Set for a sound that is a hesitation by its context only ("from, ah, from"). */
  context?: true;
  /** Set in a language whose hesitations may hold a silent stop. */
  bursts?: true;
  /** The same word heard before and after such a sound. */
  repeated?: readonly [{ start: number; end: number }, { start: number; end: number }];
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

interface Lookup {
  words: readonly TranscriptWord[];
  keys: readonly string[];
  lang: FillerLanguage;
  extra: string[][];
}

// A sound asked back ("Hmm?") is a reply, not a hesitation.
function isAsked(text: string): boolean {
  return /[?？][\s"'»”’)\]]*$/.test(text);
}

function isQuoted(lang: FillerLanguage, next: string | undefined): boolean {
  const { quotedBefore }: LanguageFillers = FILLER_TABLE[lang];

  return next !== undefined && (quotedBefore?.test(next.trimStart()) ?? false);
}

function inContext({ words, keys, lang }: Lookup, index: number): boolean {
  function at(position: number): { text: string; key: string } | undefined {
    const word = words.at(position);

    return position < 0 || word === undefined ? undefined : { text: word.text, key: keys[position] };
  }

  return isContextFiller(
    { text: words[index].text, key: keys[index] },
    { before: at(index - 1), after: at(index + 1) },
    CONTEXT[lang]
  );
}

function contextOf({ words, keys }: Lookup, index: number): Pick<Filler, 'context' | 'repeated'> {
  const [before, after] = [words[index - 1], words[index + 1]].map(({ start, end }) => ({ start, end }));

  return { context: true, ...(keys[index - 1] === keys[index + 1] && { repeated: [before, after] as const }) };
}

// How many words from `index` on form a filler (a lexicon word, or the longest extra entry that matches there), and
// whether only the context says so.
function matchAt(lookup: Lookup, index: number): { length: number; context: boolean } {
  const { keys, lang, extra, words } = lookup;
  const entry = extra.find((tokens) => tokens.every((token, offset) => keys[index + offset] === token));

  if (entry) return { length: entry.length, context: false };

  if (isQuoted(lang, words.at(index + 1)?.text)) return { length: 0, context: false };

  if (NORMALIZED[lang].has(keys[index]) && !isAsked(words[index].text)) return { length: 1, context: false };

  const context = inContext(lookup, index);

  return { length: context ? 1 : 0, context };
}

// A word without a score is trusted.
function isSure(filler: Filler, floor: number): boolean {
  return filler.confidence === undefined || filler.confidence >= floor;
}

// The words read from `index` on, and the filler they form.
function fillerAt(lookup: Lookup, index: number): { span: readonly TranscriptWord[]; filler: Filler | null } {
  const { length, context } = matchAt(lookup, index);
  const span = lookup.words.slice(index, index + Math.max(1, length));

  if (length === 0) return { span, filler: null };

  const { bursts }: LanguageFillers = FILLER_TABLE[lookup.lang];

  return {
    span,
    filler: { ...fillerOf(span), ...(bursts && { bursts }), ...(context && contextOf(lookup, index)) },
  };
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

  const keys = words.map((word) => normalizeFiller(word.text));
  const lookup = { words, keys, lang, extra: phrases(options.words ?? []) };
  const floor = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  let index = 0;

  while (index < words.length) {
    const { span, filler } = fillerAt(lookup, index);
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
