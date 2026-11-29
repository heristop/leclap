// A line-level tokenizer for the landing's code excerpts: enough to colour a JSON template and a shell
// command with the brand's tokens, without shipping a highlighter. It never drops a character: the tokens
// of a line join back into that line, so the excerpt a visitor copies is the one that was written.

export type CodeTokenType = 'key' | 'string' | 'number' | 'literal' | 'punct' | 'space' | 'command' | 'flag' | 'arg';

export interface CodeToken {
  type: CodeTokenType;
  text: string;
}

const JSON_PATTERN =
  /(\s+)|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])|(.)/gy;

/** One line of JSON as keys, strings, numbers, literals, punctuation and the spaces between them. */
export const tokenizeJsonLine = (line: string): CodeToken[] => {
  const tokens: CodeToken[] = [];

  for (const match of line.matchAll(JSON_PATTERN)) {
    const [text, space, string, number, literal] = match;

    if (space) {
      tokens.push({ type: 'space', text });
      continue;
    }

    if (string) {
      const isKey = /^\s*:/.test(line.slice(match.index + text.length));

      tokens.push({ type: isKey ? 'key' : 'string', text });
      continue;
    }

    if (number) {
      tokens.push({ type: 'number', text });
      continue;
    }

    if (literal) {
      tokens.push({ type: 'literal', text });
      continue;
    }
    tokens.push({ type: 'punct', text });
  }

  return tokens;
};

/** One shell line: the command, then `--flags` and plain arguments. */
export const tokenizeShellLine = (line: string): CodeToken[] =>
  (line.match(/\s+|\S+/g) ?? []).map((text, index) => {
    if (/^\s/.test(text)) return { type: 'space', text };

    if (index === 0) return { type: 'command', text };

    if (text.startsWith('-')) return { type: 'flag', text };

    return { type: 'arg', text };
  });

/** The leading spaces of a line, kept apart so a wrapped line hangs under its own indent. */
export const splitIndent = (line: string): { indent: string; content: string } => {
  const indent = /^\s*/.exec(line)?.[0] ?? '';

  return { indent, content: line.slice(indent.length) };
};

/** What a line of the template excerpt drives on screen: the section's length, the title, or its reveal. */
export type ExcerptMark = 'section' | 'text' | 'reveal' | null;

const depthChange = (line: string) => (line.match(/[{[]/g)?.length ?? 0) - (line.match(/[}\]]/g)?.length ?? 0);

export const markExcerptLines = (lines: readonly string[]): ExcerptMark[] => {
  let revealDepth = 0;

  return lines.map((line) => {
    if (revealDepth > 0) {
      revealDepth += depthChange(line);

      return 'reveal';
    }

    if (line.includes('"reveal"')) {
      revealDepth = depthChange(line);

      return 'reveal';
    }

    if (line.includes('"text"')) return 'text';

    if (line.includes('"duration"')) return 'section';

    return null;
  });
};

/** The excerpt's section: 3.2 s long, its title sliding in from 0.04 s for 0.38 s. */
export const EXCERPT_SECTION_END = 3.2;
const REVEAL_END = 0.04 + 0.38;
/** The reveal stays lit a beat past its last frame, long enough to be read alongside the motion. */
const REVEAL_LINGER = 0.33;

export type ExcerptPhase = 'reveal' | 'hold' | 'later';

/** Where the render is, relative to the excerpt: its title arriving, holding, or a later section playing. */
export const excerptPhase = (time: number): ExcerptPhase => {
  if (time < REVEAL_END + REVEAL_LINGER) return 'reveal';

  if (time < EXCERPT_SECTION_END) return 'hold';

  return 'later';
};
