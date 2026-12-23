// The facts /autotrim states, kept out of the copy so every language shows the same figures.

import { FILLER_LEXICON } from 'ffmpeg-video-composer/src/core/footage/fillers.ts';

/** The three passes, in the order they run. */
export const AUTOTRIM_STEPS = ['spot', 'snap', 'join'] as const;

/** The two jobs `--autotrim` does, and the two together: each with the flags that ask for it. */
export const AUTOTRIM_GOALS = [
  { id: 'silences', flags: '--autotrim' },
  { id: 'both', flags: '--autotrim --fillers en' },
  { id: 'hesitations', flags: '--autotrim --fillers en --keep-pauses' },
] as const;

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
export const AUTOTRIM_LANGUAGES: readonly AutotrimLanguage[] = Object.entries(FILLER_LEXICON).map(([code, always]) => ({
  code,
  always,
  inContext: [],
  measured: MEASURED.has(code),
}));

/** The CLI reference; the template option is documented in docs/template-configuration.md. */
export const AUTOTRIM_DOCS_URL = '/doc/cli';
export const AUTOTRIM_TEMPLATE_DOCS_URL =
  'https://github.com/heristop/leclap/blob/main/docs/template-configuration.md#cutting-hesitations-trimsilencefillers';
