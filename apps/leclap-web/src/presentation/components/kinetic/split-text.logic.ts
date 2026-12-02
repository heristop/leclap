// Pure helpers for KineticHeading's staggered reveal — no React, so they unit-test cleanly.

// Split a heading into words, collapsing runs of whitespace and dropping empties. A no-break space (U+00A0,
// U+202F) joins its two words into one, so French typography's "à\u00a0chaque" never parts across lines.
export const splitWords = (text: string): string[] =>
  text
    .trim()
    .split(/[^\S\u00a0\u202f]+/)
    .filter(Boolean);

// Split a heading into explicit lines (author-controlled line breaks).
export const splitLines = (text: string): string[] => text.split('\n');

// The reveal delay for the nth token in the stagger (same unit as `step`).
export const staggerDelay = (index: number, step: number): number => Math.max(0, index) * step;

// The nth token's delay when the whole heading starts `offset` after mount (multi-line heroes:
// line two starts where line one's stagger ends). Negative offsets read as zero.
export const revealDelay = (index: number, step: number, offset: number): number =>
  Math.max(0, offset) + staggerDelay(index, step);

// A word that closes a sentence or clause: it ends on . ! ? ; : or …, optionally followed by a closing quote
// or bracket ("cut." or (sic.)).
const PHRASE_END = /[.!?;:…]["'”’»)\]]*$/;

// Group a heading's words into its sentences, so a wrapping display line breaks between them and never inside
// one: "Same template. / Same video. / Every time." rather than "Same template. Same / video. Every time.".
export const splitPhrases = (text: string): string[][] => {
  const phrases: string[][] = [];
  let current: string[] = [];

  for (const word of splitWords(text)) {
    current.push(word);

    if (PHRASE_END.test(word)) {
      phrases.push(current);
      current = [];
    }
  }

  return current.length > 0 ? [...phrases, current] : phrases;
};

// The groups a heading wraps by: its sentences with `phrases`, otherwise every word on its own.
export const headingGroups = (text: string, phrases = false): string[][] =>
  phrases ? splitPhrases(text) : splitWords(text).map((word) => [word]);

/** One run of a word, emphasised or not. */
export interface EmphasisPart {
  text: string;
  accent: boolean;
}

// A heading marks the words it stresses with asterisks, as copy can carry it through every locale:
// "*Same JSON*, same video. *No code.*". The marks never reach the page.
const EMPHASIS = '*';

/** The heading as it reads, without its emphasis marks. */
export const stripEmphasis = (text: string): string => text.split(EMPHASIS).join('');

/** Appends `char` to the last part when its emphasis matches, or starts a new part. */
const pushChar = (parts: EmphasisPart[], char: string, accent: boolean): void => {
  const last = parts.at(-1);

  if (last?.accent === accent) {
    last.text += char;

    return;
  }

  parts.push({ text: char, accent });
};

/**
 * The heading's words (split as splitWords splits them, so a no-break space keeps two words as one), each as its
 * emphasised and plain parts: in "*JSON*," the word is "JSON" stressed and "," plain.
 */
export const emphasisWords = (text: string): EmphasisPart[][] => {
  const words: EmphasisPart[][] = [];
  let current: EmphasisPart[] = [];
  let accent = false;

  for (const char of text.trim()) {
    if (char === EMPHASIS) {
      accent = !accent;
      continue;
    }

    if (/[^\S  ]/.test(char)) {
      if (current.length > 0) words.push(current);
      current = [];
      continue;
    }

    pushChar(current, char, accent);
  }

  return current.length > 0 ? [...words, current] : words;
};
