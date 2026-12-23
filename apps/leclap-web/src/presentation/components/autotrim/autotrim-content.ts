// The facts /autotrim states, kept out of the copy so every language shows the same figures.

/** The three passes, in the order they run. */
export const AUTOTRIM_STEPS = ['spot', 'snap', 'join'] as const;

/** The two jobs `--autotrim` does, and the two together: each with the flags that ask for it. */
export const AUTOTRIM_GOALS = [
  { id: 'silences', flags: '--autotrim' },
  { id: 'both', flags: '--autotrim --fillers en' },
  { id: 'hesitations', flags: '--autotrim --fillers en --keep-pauses' },
] as const;

/**
 * Hesitations only; cutting silences has no such figure. Measured in the pull request that shipped `trimSilence.fillers`: ten English clips with every hesitation marked
 * by hand, cuts refined on the audio. `found` is recall, `precise` is precision. Not a guarantee; the docs say so.
 */
export const AUTOTRIM_QUALITY = [
  { model: 'small', found: 0.65, precise: 0.91 },
  { model: 'base', found: 0.52, precise: 0.87 },
] as const;

/** The CLI reference; the template option is documented in docs/template-configuration.md. */
export const AUTOTRIM_DOCS_URL = '/doc/cli';
export const AUTOTRIM_TEMPLATE_DOCS_URL =
  'https://github.com/heristop/leclap/blob/main/docs/template-configuration.md#cutting-hesitations-trimsilencefillers';
