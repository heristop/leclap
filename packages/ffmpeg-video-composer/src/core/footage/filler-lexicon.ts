// The spoken hesitations of each language `trimSilence.fillers` knows, apart from the caption languages
// (core/captions/function-words.ts). Two tiers: `sure` sounds are words in no context and are cut wherever they are
// heard; `apart` and `repeat` sounds are also real reactions ("Ah, I see"), cut on context only (filler-context.ts).
// Every `sure` entry must be a non-word in its language: German "er", Catalan "em" and Portuguese "é" are left out, and
// the Spanish tag "¿eh?", the Portuguese "hã?" and the Russian name of the letter M ("эм") need the context.
// A language whose words Whisper does not split with spaces (ja, ko, zh) cannot be listed: a cut needs word times.

export interface LanguageFillers {
  sure: readonly string[];
  /** Cut when set off from both neighbours in the middle of a sentence, or before a repeated word. */
  apart: readonly string[];
  /** Cut before a repeated word only. */
  repeat: readonly string[];
  /**
   * A sentence that uses the hesitations: as a Whisper prompt, it shows the model a transcript that writes them down.
   */
  prompt: string;
}

export const FILLER_TABLE = {
  en: {
    sure: ['um', 'uh', 'uhm', 'erm', 'hmm', 'mm'],
    apart: ['ah', 'er', 'eh'],
    repeat: ['oh'],
    prompt: 'Um, so, uh, I was thinking, hmm, erm, that we could, uhm, mm, maybe try it.',
  },
  fr: {
    sure: ['euh', 'heu', 'euhm', 'hum', 'hmm', 'mmh'],
    apart: ['ah', 'eh'],
    repeat: ['oh'],
    prompt: "Euh, alors, heu, je pense que, hum, euhm, c'est, mmh, hmm, une bonne idée.",
  },
  es: {
    sure: ['em', 'mmm'],
    apart: ['eh', 'ah'],
    repeat: ['oh'],
    prompt: 'Eh, bueno, em, creo que, mmm, es una buena idea.',
  },
  de: {
    sure: ['äh', 'ähm', 'öh', 'hm'],
    apart: ['ah', 'eh'],
    repeat: ['oh'],
    prompt: 'Äh, also, ähm, ich denke, öh, hm, das ist eine gute Idee.',
  },
  it: {
    sure: ['ehm', 'mmm'],
    apart: ['eh', 'ah'],
    repeat: ['oh'],
    prompt: 'Ehm, allora, eh, penso che, mmm, sia una buona idea.',
  },
  pt: {
    sure: ['hum', 'hm', 'uhm', 'ehm'],
    apart: ['ahn', 'hã', 'eh', 'ah'],
    repeat: ['oh'],
    prompt: 'Hum, então, ahn, eu acho que, eh, hã, uhm, ehm, é, hm, uma boa ideia.',
  },
  nl: {
    sure: ['uh', 'uhm', 'eh', 'ehm', 'hm'],
    apart: ['ah'],
    repeat: ['oh'],
    prompt: 'Uh, dus, ehm, ik denk dat het, eh, uhm, hm, een goed idee is.',
  },
  pl: {
    sure: ['yyy', 'eee', 'yym', 'hm'],
    apart: [],
    repeat: [],
    prompt: 'Yyy, więc, eee, myślę, że to jest, hm, yym, dobry pomysł.',
  },
  sv: {
    sure: ['eh', 'ehm', 'öh', 'öhm', 'äm', 'hm'],
    apart: ['äh', 'ah'],
    repeat: ['oh'],
    prompt: 'Eh, alltså, öh, jag tror att det, ehm, öhm, äm, hm, är en bra idé.',
  },
  da: {
    sure: ['øh', 'øhm', 'æh', 'æhm', 'hm'],
    apart: ['eh', 'ah'],
    repeat: [],
    prompt: 'Øh, altså, øhm, jeg tror at det, æh, æhm, hm, er en god idé.',
  },
  nb: {
    sure: ['eh', 'ehm', 'øh', 'øhm', 'hm'],
    apart: ['ah'],
    repeat: [],
    prompt: 'Eh, altså, ehm, jeg tror at det, øh, øhm, hm, er en god idé.',
  },
  ca: {
    sure: ['ehm', 'mmm', 'hm'],
    apart: ['eh', 'ah'],
    repeat: ['oh'],
    prompt: 'Ehm, doncs, crec que, mmm, és, hm, una bona idea.',
  },
  ro: {
    sure: ['ăă', 'îî', 'ăm', 'ăh', 'hm', 'mmm'],
    apart: ['ah'],
    repeat: [],
    prompt: 'Ăăă, deci, ăm, cred că, îîî, ăh, este, mmm, hm, o idee bună.',
  },
  cs: {
    sure: ['ehm', 'éé', 'eee', 'hm', 'mmm'],
    apart: ['eh', 'ah'],
    repeat: [],
    prompt: 'Ehm, takže, ééé, myslím, že to je, hm, eee, mmm, dobrý nápad.',
  },
  tr: {
    sure: ['ııı', 'ıh', 'ım', 'hmm'],
    apart: ['eee', 'ah'],
    repeat: [],
    prompt: 'Evet, ııı, yani, ım, bence bu, hmm, ıh, iyi bir fikir.',
  },
  ru: {
    sure: ['ээ', 'хм', 'мм'],
    apart: ['эм', 'эх', 'ах'],
    repeat: [],
    prompt: 'Эм, ну, э-э, я думаю, что это, хм, эээ, ммм, хорошая идея.',
  },
  uk: {
    sure: ['еее', 'хм', 'ммм'],
    apart: ['ем', 'ах'],
    repeat: [],
    prompt: 'Ем, отже, е-е, я думаю, що це, хм, еее, ммм, гарна ідея.',
  },
} as const satisfies Record<string, LanguageFillers>;

export type FillerLanguage = keyof typeof FILLER_TABLE;

export const FILLER_LANGUAGES = Object.keys(FILLER_TABLE) as FillerLanguage[];

/** The languages, for a message: "en, fr, … or uk". */
export const FILLER_LANGUAGE_LIST = `${FILLER_LANGUAGES.slice(0, -1).join(', ')} or ${FILLER_LANGUAGES.at(-1)}`;

// Whisper says `no` or `nn` for Norwegian.
const ALIASES: Readonly<Record<string, FillerLanguage>> = { no: 'nb', nn: 'nb' };

/** The filler language of a BCP-47 tag ("fr-FR" → "fr"), or null for one without a lexicon. */
export function fillerLanguage(language: string | undefined): FillerLanguage | null {
  const primary = (language ?? '').split(/[-_]/)[0]?.toLowerCase() ?? '';
  const code = Object.hasOwn(ALIASES, primary) ? ALIASES[primary] : primary;

  return Object.hasOwn(FILLER_TABLE, code) ? (code as FillerLanguage) : null;
}
