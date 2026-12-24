// The languages whose hesitations `trimSilence.fillers` knows, apart from their sounds and prompts (filler-lexicon.ts):
// the schemas and the validation name them in every host, and only a transcription needs the rest.

export const FILLER_LANGUAGES = [
  'en',
  'fr',
  'es',
  'de',
  'it',
  'pt',
  'nl',
  'pl',
  'sv',
  'da',
  'nb',
  'ca',
  'ro',
  'cs',
  'tr',
  'ru',
  'uk',
  'ja',
  'zh',
  'hi',
] as const;

export type FillerLanguage = (typeof FILLER_LANGUAGES)[number];

/** The languages, for a message: "en, fr, … or hi". */
export const FILLER_LANGUAGE_LIST = `${FILLER_LANGUAGES.slice(0, -1).join(', ')} or ${FILLER_LANGUAGES.at(-1)}`;

// Whisper says `no` or `nn` for Norwegian.
const ALIASES: ReadonlyMap<string, string> = new Map([
  ['no', 'nb'],
  ['nn', 'nb'],
]);

/** The filler language of a BCP-47 tag ("fr-FR" → "fr"), or null for one without a lexicon. */
export function fillerLanguage(language: string | undefined): FillerLanguage | null {
  const primary = (language ?? '').split(/[-_]/)[0]?.toLowerCase() ?? '';
  const code = ALIASES.get(primary) ?? primary;

  return FILLER_LANGUAGES.find((known) => known === code) ?? null;
}
