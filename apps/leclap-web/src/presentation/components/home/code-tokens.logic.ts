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

/** What a line of the template excerpt drives on screen: the section's length, a title (a drawtext's `text`, a
 * title card's `headline` or `subtitle`), or its reveal. */
export type ExcerptMark = 'section' | 'text' | 'reveal' | null;

const depthChange = (line: string) => (line.match(/[{[]/g)?.length ?? 0) - (line.match(/[}\]]/g)?.length ?? 0);

/** The mark a line starts: a reveal or a title spans its whole block, a section length is one line. */
const lineMark = (line: string): ExcerptMark => {
  if (line.includes('"reveal"')) return 'reveal';

  if (['"text"', '"headline"', '"subtitle"'].some((key) => line.includes(key))) return 'text';

  if (line.includes('"duration"')) return 'section';

  return null;
};

export const markExcerptLines = (lines: readonly string[]): ExcerptMark[] => {
  let open: ExcerptMark = null;
  let depth = 0;

  return lines.map((line) => {
    if (depth > 0) {
      depth += depthChange(line);

      return open;
    }

    const mark = lineMark(line);

    if (mark === 'reveal' || mark === 'text') depth = depthChange(line);
    open = mark;

    return mark;
  });
};
