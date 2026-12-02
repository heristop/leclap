export type AnswerPart = { text: string; code: boolean };

type Match = { at: number; literal: string };

// The literal that starts first from `from`; where two start together, the longer one.
const nextMatch = (answer: string, literals: readonly string[], from: number): Match | undefined => {
  const found = literals
    .map((literal) => ({ at: answer.indexOf(literal, from), literal }))
    .filter(({ at, literal }) => at > -1 && literal.length > 0);

  return found.sort((a, b) => a.at - b.at || b.literal.length - a.literal.length)[0];
};

/**
 * Cuts an answer into prose and code runs, in reading order, around the literals it quotes (FAQ_CODE). The runs
 * joined back are the answer, character for character: the visible text stays the text the FAQPage data publishes.
 */
export const splitCode = (answer: string, literals: readonly string[]): AnswerPart[] => {
  const parts: AnswerPart[] = [];
  let from = 0;

  for (let match = nextMatch(answer, literals, from); match; match = nextMatch(answer, literals, from)) {
    if (match.at > from) parts.push({ text: answer.slice(from, match.at), code: false });
    parts.push({ text: match.literal, code: true });
    from = match.at + match.literal.length;
  }

  if (from < answer.length) parts.push({ text: answer.slice(from), code: false });

  return parts;
};
