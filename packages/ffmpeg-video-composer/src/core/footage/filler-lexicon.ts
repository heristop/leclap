// The spoken hesitations of each language `trimSilence.fillers` knows, apart from the caption languages
// (core/captions/function-words.ts). Two tiers: `sure` sounds are words in no context and are cut wherever they are
// heard; `apart` and `repeat` sounds are also real reactions ("Ah, I see"), cut on context only (filler-context.ts).
// Every `sure` entry must be a non-word in its language: German "er", Catalan "em" and Portuguese "é" are left out, and
// the Spanish tag "¿eh?", the Portuguese "hã?" and the Russian name of the letter M ("эм") need the context.

//
// Japanese and Chinese are written without spaces: their transcript is read by clause (`Transcript.clauses`), so a sound
// is found there only when punctuation sets it off, never inside a phrase.

import type { FillerLanguage } from './filler-languages';

export interface LanguageFillers {
  sure: readonly string[];
  /** Other spellings of the same sounds, Latin ones included: read like `sure`, kept out of the prompt. */
  variants?: readonly string[];
  /** Cut when set off from both neighbours in the middle of a sentence, or before a repeated word. */
  apart: readonly string[];
  /** Cut before a repeated word only. */
  repeat: readonly string[];
  /**
   * A sentence that uses the hesitations: as a Whisper prompt, it shows the model a transcript that writes them down.
   */
  prompt: string;
  /** What comes before a reply, for a language whose "yes" Whisper also writes as one of the `sure` sounds. */
  replyAfter?: RegExp;
  /** What follows a sound that is quoted, not hesitated: "えーと、と言いました" is "said 'er'". */
  quotedBefore?: RegExp;
  /** The sounds may hold a silent stop ("えっと"): the bursts under one hint are one hesitation. */
  bursts?: true;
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
  ja: {
    sure: ['えーと', 'えっと', 'ええと', 'えーっと', 'あのー'],
    variants: [
      'えーとー',
      'えっとー',
      'えーっとー',
      'あのう',
      'あのお',
      'そのー',
      'そのお',
      'んーと',
      'うーんと',
      'etto',
      'uh',
      'um',
    ],
    // "ええ" (yes) comes back as "えー" at the start of a reply; "あの" and "その" are "that" before a noun, where no
    // comma parts them from it.
    apart: ['えー', 'うーん', 'んー', 'あの', 'その'],
    repeat: [],
    quotedBefore: /^(?:と|って)?(?:言|いう|いっ|いわ|いいま)/u,
    bursts: true,
    prompt: 'えーと、今日は、えっと、あのー、うーん、えー、ええと、えーっと、いい考えだと思います。',
  },
  zh: {
    sure: ['呃', '呃呃'],
    variants: ['uh', 'um', 'uhm'],
    // "额" is a forehead or an amount.
    apart: ['额', '額'],
    // Whisper writes a comma before the reply "嗯" (yes): nothing tells it from a hesitation in the middle of a
    // sentence. "那个" and "这个" (that, this) are never cut unless listed: set off by commas, they may be a list.
    repeat: ['嗯'],
    // "嗯嗯" (yes) comes back as "呃": after a sentence or a question, with or without its mark, the sound stays.
    replyAfter: /[.?!。！？吗嗎吧][\s"'”’」』，,]*$/u,
    prompt: '呃，我想，嗯，这个，呃呃，是一个好主意。',
  },
  hi: {
    sure: ['उम', 'उम्म', 'हम्म', 'अम्म'],
    variants: ['ह्म्म', 'um', 'uh', 'uhm', 'hmm'],
    // Also a letter of the alphabet.
    apart: ['अं'],
    repeat: [],
    prompt: 'उम, तो, अं, मुझे लगता है, हम्म, उम्म, अम्म, यह एक अच्छा विचार है।',
  },
} satisfies Record<FillerLanguage, LanguageFillers>;
