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
