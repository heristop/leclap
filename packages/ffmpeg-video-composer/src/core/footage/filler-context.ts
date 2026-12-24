// The second tier of the hesitations: sounds that are also real words of a conversation ("Ah, I see", "Oh, really?").
// They are hesitations only when the transcript shows them as one, inside a sentence; filler-refine.ts then asks the
// audio for a dip on both sides. Pure.

export interface ContextRules {
  apart: ReadonlySet<string>;
  repeat: ReadonlySet<string>;
}

const SENTENCE_END = /[.?!।॥。！？][\s"'»”’)\]」』]*$/;
const SUSPENDED = /(?:\.{2,}|…)$/;
const SET_OFF = /(?:[,;、，；–—-]|\.{2,}|…)$/;

function endsSentence(text: string): boolean {
  return !SUSPENDED.test(text) && SENTENCE_END.test(text);
}

/** Whether the word `text` (`key` once normalised) between two others is a hesitation there. */
export function isContextFiller(
  word: { text: string; key: string },
  around: { before?: { text: string; key: string }; after?: { text: string; key: string } },
  rules: ContextRules
): boolean {
  const { before, after } = around;

  // The start or the end of the speech, a sentence start, a reply of its own.
  if (!before || !after || endsSentence(before.text) || endsSentence(word.text)) return false;

  if (before.key === after.key) return rules.apart.has(word.key) || rules.repeat.has(word.key);

  // After "Well…" an "ah" may as well open a new sentence.
  if (SUSPENDED.test(before.text)) return false;

  return rules.apart.has(word.key) && SET_OFF.test(before.text) && SET_OFF.test(word.text);
}
