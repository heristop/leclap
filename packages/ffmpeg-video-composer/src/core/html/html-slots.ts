import {
  ATTRIBUTE,
  MARKUP_LOOKAHEAD,
  pastSoup,
  RAW_TEXT_TAGS,
  TAG_CLOSE,
  TAG_END,
  TAG_OPEN,
  whitespaceEnd,
} from './html-parse';

// Where each character of the markup of an html layer stands, read exactly as the parser reads it (html-parse.ts,
// same grammar): text, a style element, a quoted attribute value (a `style` one apart), an unquoted attribute
// value, or the markup of a tag itself (its name, an attribute name, a closing tag, a comment, a declaration).
// The content guards (core/partial-variable-guards.ts) pick the sink of a placeholder from it, so a comment
// holding a quote, a bare `<` in text or `<div/style=…>` cannot make a style attribute read as a quoted one.

/** Where a placeholder stands in the markup of an html layer. */
export type HtmlSlot = 'content' | 'quoted' | 'style' | 'stylesheet' | 'unquoted' | 'tag';

const SLOTS: readonly HtmlSlot[] = ['content', 'tag', 'unquoted', 'quoted', 'style', 'stylesheet'];
const CONTENT = 0;
const TAG = 1;
const UNQUOTED = 2;
const QUOTED = 3;
const STYLE = 4;
const STYLESHEET = 5;

interface Reader {
  source: string;
  lower: string;
  kinds: Uint8Array;
  /** The characters the attribute patterns read: a measure of the work, which stays linear in the source. */
  steps: number;
}

interface Span {
  from: number;
  to: number;
  kind: number;
}

function mark(reader: Reader, from: number, to: number, kind: number): number {
  reader.kinds.fill(kind, from, to);

  return to;
}

function skipPast(source: string, marker: string, from: number): number {
  const end = source.indexOf(marker, from);

  return end === -1 ? source.length : end + marker.length;
}

// The value of an attribute the parser matched at `at`: quoted (a style attribute apart) or unquoted.
function valueSpan(at: number, match: RegExpExecArray): Span | null {
  const quoted = match.at(2) ?? match.at(3);
  const value = quoted ?? match.at(4);

  if (value === undefined || value === '') return null;

  const to = at + match[0].length - (quoted === undefined ? 0 : 1);
  const from = to - value.length;

  if (quoted === undefined) return { from, to, kind: UNQUOTED };

  return { from, to, kind: match[1].toLowerCase() === 'style' ? STYLE : QUOTED };
}

// The attributes of an open tag, as the parser's readAttributes reads them: where the tag ends, its values.
function attributes(reader: Reader, from: number): { end: number; selfClosing: boolean; values: Span[] } {
  const { source } = reader;
  const values: Span[] = [];
  let at = from;

  for (;;) {
    reader.steps += whitespaceEnd(source, at) - at + 1;

    const rest = source.slice(at);
    const end = TAG_END.exec(rest);

    if (end) return { end: at + end[0].length, selfClosing: end[1] === '/', values };

    const match = ATTRIBUTE.exec(rest);

    if (!match) {
      at = pastSoup(source, at);

      if (at >= source.length) return { end: at, selfClosing: false, values };

      continue;
    }

    const value = valueSpan(at, match);

    if (value) values.push(value);

    at += match[0].length;
  }
}

// A raw-text element's body (a style element's is a stylesheet) up to its closing tag, which is markup.
function rawText(reader: Reader, tag: string, from: number): number {
  const close = reader.lower.indexOf(`</${tag}`, from);

  if (close === -1) return mark(reader, from, reader.source.length, tag === 'style' ? STYLESHEET : CONTENT);

  mark(reader, from, close, tag === 'style' ? STYLESHEET : CONTENT);

  return mark(reader, close, skipPast(reader.source, '>', close), TAG);
}

function openTag(reader: Reader, at: number, name: string): number {
  const tag = name.toLowerCase();
  const { end, selfClosing, values } = attributes(reader, at + name.length + 1);

  mark(reader, at, end, TAG);

  for (const value of values) mark(reader, value.from, value.to, value.kind);

  return RAW_TEXT_TAGS.has(tag) && !selfClosing ? rawText(reader, tag, end) : end;
}

// One `<…>` construct at `at`, as the parser's readMarkup reads it: where it ends, or -1 when the `<` is text.
function markup(reader: Reader, at: number): number {
  const { source } = reader;
  const rest = source.slice(at, at + MARKUP_LOOKAHEAD);

  if (rest.startsWith('<!--')) return mark(reader, at, skipPast(source, '-->', at + 4), TAG);

  if (rest.startsWith('<!') || rest.startsWith('<?')) return mark(reader, at, skipPast(source, '>', at), TAG);

  const close = TAG_CLOSE.exec(rest);

  if (close) return mark(reader, at, at + close[0].length, TAG);

  const open = TAG_OPEN.exec(rest);

  return open ? openTag(reader, at, open[1]) : -1;
}

const PLACEHOLDER = /\{\{\s*\w+(?:\.\w+)*\s*\}\}/g;

// Where each run of adjacent placeholders starts, by the end of each placeholder in it: what stands before a
// placeholder once the ones before it wrote nothing.
function placeholderRuns(source: string): Map<number, number> {
  const runs = new Map<number, number>();

  for (const match of source.matchAll(PLACEHOLDER)) {
    runs.set(match.index + match[0].length, runs.get(match.index) ?? match.index);
  }

  return runs;
}

// Text right after a bare `<` (or `</`) would make the parser read a tag that is not in the template, also when the
// placeholders between them write nothing (or a tag name).
function afterBareOpen(source: string, offset: number, runs: ReadonlyMap<number, number>): boolean {
  const at = runs.get(offset) ?? offset;

  if (source[at - 1] === '<') return true;

  return source[at - 1] === '/' && source[(runs.get(at - 1) ?? at - 1) - 1] === '<';
}

/**
 * The slot of every offset of the markup, read once (in time linear in its length): `slots(offset)` is where a
 * placeholder starting there stands. Text right after a bare `<` (placeholders between them or not) is markup of a
 * tag.
 */
export function htmlSlots(source: string): (offset: number) => HtmlSlot {
  const reader = read(source);
  const runs = placeholderRuns(source);

  return (offset) => {
    const kind = reader.kinds[offset] ?? CONTENT;

    if ((kind === CONTENT || kind === STYLESHEET) && afterBareOpen(source, offset, runs)) return 'tag';

    return SLOTS[kind];
  };
}

/** The work reading the markup takes (the characters its patterns read), to keep it linear in the source. */
export function slotReadCost(source: string): number {
  return read(source).steps;
}

function read(source: string): Reader {
  const reader: Reader = { source, lower: source.toLowerCase(), kinds: new Uint8Array(source.length), steps: 0 };
  let at = 0;

  while (at < source.length) {
    const next = source.indexOf('<', at);

    if (next === -1) break;

    const end = markup(reader, next);

    at = end === -1 ? next + 1 : end;
  }

  return reader;
}
