// Which lines of a template's JSON text hold each of its `sections`, so the video's current section can be lit in
// the source (template-source-screen.tsx). The text shown is the published file itself, so the lines are found by
// scanning it as written rather than by printing the parsed object again.

/** The lines a section spans, first to last, counted from 0. */
export interface LineRange {
  start: number;
  end: number;
}

type Token = { kind: 'open' | 'close' | 'key' | 'value'; line: number; text: string };

const SPACE = new Set([' ', '\n', '\r', '\t']);
const SEPARATORS = new Set([',', ':']);
const BRACKETS = new Set(['{', '}', '[', ']']);

/** The index just past the string that opens at `from`; an escape takes the character after it with it. */
const stringEnd = (text: string, from: number): number => {
  let index = from + 1;

  while (index < text.length && text[index] !== '"') index += text[index] === '\\' ? 2 : 1;

  return index + 1;
};

const nextSolid = (text: string, from: number): number => {
  let index = from;

  while (index < text.length && SPACE.has(text[index])) index += 1;

  return index;
};

/** The index just past a number or literal, which runs to the next space, separator or bracket. */
const scalarEnd = (text: string, from: number): number => {
  let index = from;

  while (index < text.length && !SPACE.has(text[index]) && !SEPARATORS.has(text[index]) && !BRACKETS.has(text[index])) {
    index += 1;
  }

  return index;
};

function* tokens(text: string): Generator<Token> {
  let line = 0;
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (char === '\n') line += 1;

    if (SPACE.has(char) || SEPARATORS.has(char)) {
      index += 1;
      continue;
    }

    if (BRACKETS.has(char)) {
      yield { kind: '{['.includes(char) ? 'open' : 'close', line, text: char };
      index += 1;
      continue;
    }

    const end = char === '"' ? stringEnd(text, index) : scalarEnd(text, index);

    yield {
      kind: char === '"' && text[nextSolid(text, end)] === ':' ? 'key' : 'value',
      line,
      text: text.slice(index, end),
    };
    // A string never holds a raw newline, so the line count above stays true across it.
    index = Math.max(end, index + 1);
  }
}

interface Scan {
  depth: number;
  /** The last key read on the document's own object, to know which of its values opens the sections. */
  rootKeyIsSections: boolean;
  inSections: boolean;
  /** The line the section being read opened on. */
  opened: number | undefined;
  ranges: LineRange[];
}

// Inside the array, a section is a value one level down: a container from its opener to its closer, else one token.
const scanOpen = (scan: Scan, token: Token): void => {
  const opensSections = scan.depth === 1 && token.text === '[' && scan.rootKeyIsSections;

  if (scan.inSections && scan.depth === 2) scan.opened = token.line;

  scan.inSections ||= opensSections;
  scan.depth += 1;
};

const scanClose = (scan: Scan, token: Token): void => {
  scan.depth -= 1;

  if (scan.inSections && scan.depth === 2 && scan.opened !== undefined) {
    scan.ranges.push({ start: scan.opened, end: token.line });
    scan.opened = undefined;
  }
};

const scanValue = (scan: Scan, token: Token): void => {
  if (scan.inSections && scan.depth === 2) scan.ranges.push({ start: token.line, end: token.line });
};

/**
 * One range per element of the document's top-level `sections` array, in order, so a section is known by its
 * position and a partial reused twice keeps two ranges. Nothing for text that is not a template.
 */
export function sectionLineRanges(text: string): LineRange[] {
  const scan: Scan = { depth: 0, rootKeyIsSections: false, inSections: false, opened: undefined, ranges: [] };

  for (const token of tokens(text)) {
    if (token.kind === 'key' && scan.depth === 1) scan.rootKeyIsSections = token.text === '"sections"';

    if (token.kind === 'open') scanOpen(scan, token);

    if (token.kind === 'close') scanClose(scan, token);

    if (token.kind === 'value') scanValue(scan, token);

    // The array closing ends the scan: a later `sections` key would be something else.
    if (scan.inSections && scan.depth === 1) return scan.ranges;
  }

  return [];
}
