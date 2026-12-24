// The facts /autotrim states, kept out of the copy so every language shows the same figures.

import { FILLER_LANGUAGES } from 'ffmpeg-video-composer/src/core/footage/filler-languages.ts';
import { FILLER_TABLE, type LanguageFillers } from 'ffmpeg-video-composer/src/core/footage/filler-lexicon.ts';

/** The three passes, in the order they run. */
export const AUTOTRIM_STEPS = ['spot', 'snap', 'join'] as const;

/** The two jobs `--autotrim` does, and the two together: each with the flags that ask for it. */
export const AUTOTRIM_GOALS = [
  { id: 'silences', flags: '--autotrim' },
  { id: 'both', flags: '--autotrim --fillers' },
  { id: 'hesitations', flags: '--autotrim --fillers --keep-pauses' },
] as const;

/** What each job needs beyond LeClap itself, in the order they are explained. */
export const AUTOTRIM_NEEDS = ['silences', 'hesitations', 'without', 'recorded'] as const;

/** The default Whisper model, in the megabytes the CLI announces before it downloads it. */
export const AUTOTRIM_MODEL_MB = 488;

/**
 * Hesitations only (silences have no such figure): `found` is recall, `precise` precision, on ten English podcast
 * clips (115 hesitations annotated by hand), from the pull request that shipped `trimSilence.fillers`.
 */
export const AUTOTRIM_QUALITY = [
  { model: 'small', found: 0.66, precise: 0.93 },
  { model: 'base', found: 0.53, precise: 0.93 },
] as const;

export interface AutotrimLanguage {
  code: string;
  /** Sounds that are always a hesitation. */
  always: readonly string[];
  /** Sounds that can also be a word or a reaction, cut only when the context says otherwise. */
  inContext: readonly string[];
  /** Whether the figures of `AUTOTRIM_QUALITY` were measured on this language. */
  measured: boolean;
}

const MEASURED: ReadonlySet<string> = new Set(['en']);

/** Read from the engine's lexicon, so the page cannot promise a sound the engine does not know. */
export const AUTOTRIM_LANGUAGES: readonly AutotrimLanguage[] = FILLER_LANGUAGES.map((code) => {
  const { sure, apart, repeat, replyAfter }: LanguageFillers = FILLER_TABLE[code];
  const [always, bySentence] = replyAfter ? [[], sure] : [sure, []];

  return { code, always, inContext: [...bySentence, ...apart, ...repeat], measured: MEASURED.has(code) };
});

/** The CLI reference; the template option is documented in docs/template-configuration.md. */
export const AUTOTRIM_DOCS_URL = '/doc/cli';
export const AUTOTRIM_TEMPLATE_DOCS_URL =
  'https://github.com/heristop/leclap/blob/main/docs/template-configuration.md#cutting-hesitations-trimsilencefillers';
