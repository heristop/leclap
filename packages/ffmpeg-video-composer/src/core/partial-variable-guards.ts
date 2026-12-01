import { findLastIndex } from './array-compat';
import { hasFiltergraphSyntax, isRawFilterValue } from './fields/filter-values';
import { escapeHtml } from './html/html-entities';
import { htmlSlots, type HtmlSlot } from './html/html-slots';

// The one guard module for content (R22): what a value may not carry where it is written, whatever fills it (a
// repeat item, the pre-fill, a partial, the field pass, the scope fill). A value is copy or a setting (a colour,
// a size, a font name) fed per render, so it must not be able to add a filter, a rule, a declaration, an
// attribute, markup or a section to what it lands in. Each fill maps a refusal to its own code.

export type { HtmlSlot };

const CSS_HAZARDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/[{}]/, 'a brace'],
  [/;/, 'a semicolon'],
  [/[<>]/, 'an angle bracket'],
  [/url\s*\(/i, 'url('],
  [/image-set\s*\(/i, 'image-set('],
  [/expression\s*\(/i, 'expression('],
  [/@import/i, '@import'],
  [/\\/, 'a backslash'],
  [/\/\*/, 'a comment'],
];

/** Where a value would be a section: an item of a `sections` list (the partial's own, or an inline one). */
export function isSectionSlot(path: ReadonlyArray<string | number>): boolean {
  const last = path.at(-1);

  return last === 'sections' || (typeof last === 'number' && (path.length === 1 || path.at(-2) === 'sections'));
}

function holdsStructure(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(holdsStructure);

  if (typeof value !== 'object' || value === null) return false;

  const node = value as Record<string, unknown>;

  return node.type === 'partial' || 'sections' in node || 'repeat' in node || Object.values(node).some(holdsStructure);
}

/**
 * Content never supplies structure (R20, R21): a partial ref, an inline partial or a repeated section anywhere in
 * the value, an object placed where a section goes, or a text that makes a node a partial ref (`type`).
 */
export function isStructure(value: unknown, path: ReadonlyArray<string | number>): boolean {
  if (typeof value === 'string') return path.at(-1) === 'type' && value.trim().toLowerCase() === 'partial';

  return holdsStructure(value) || (typeof value === 'object' && value !== null && isSectionSlot(path));
}

export const STRUCTURE_CODE = 'content_structure';
export const STRUCTURE_HINT =
  'Choose partials and sections in the template, by their ref or variant names, and give the content only values.';

/** What in the text could rewrite a stylesheet (a rule, a declaration, a fetch), or null. */
export function cssHazard(text: string): string | null {
  return CSS_HAZARDS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

/** What in the text could leave an unquoted attribute value (and add another), or null. */
export function attributeHazard(text: string): string | null {
  if (/\s/.test(text)) return 'a space';

  if (/[="'`]/.test(text)) return 'a quote or an equals sign';

  return cssHazard(text);
}

/**
 * Where a placeholder at an offset of the markup stands (core/html/html-slots.ts reads the markup as the parser
 * does). The markup is read once, the first time a slot is asked for, so a fill pays for a text once, and only
 * when a placeholder it owns needs the slot.
 */
export function slotsOf(html: string): (offset: number) => HtmlSlot {
  let slots: ((offset: number) => HtmlSlot) | undefined;

  return (offset) => {
    slots ??= htmlSlots(html);

    return slots(offset);
  };
}

type Path = ReadonlyArray<string | number>;

/** Why a content text may not be written where it lands: it would be structure, or break out of its sink. */
export type ContentRefusal = { structure: true } | { structure: false; where: string; what: string };

const STRUCTURE: ContentRefusal = { structure: true };
const RAW_FILTER = 'a raw filter value';
const SEPARATOR = 'a filtergraph separator';

const MARKUP_SINKS: Partial<Record<HtmlSlot, readonly [string, (text: string) => string | null]>> = {
  style: ['a style attribute', cssHazard],
  stylesheet: ['a style element', cssHazard],
  unquoted: ['an unquoted attribute', attributeHazard],
  tag: ['a tag name, an attribute name or a comment', markupHazard],
};

// Where the markup reads a tag (its name, an attribute name, a comment, the text right after a bare `<`) content
// would choose the markup itself: only an empty text goes there.
function markupHazard(text: string): string | null {
  return text === '' ? null : 'text (only an attribute value or text takes content)';
}

function breakout(where: string, what: string | null): ContentRefusal | null {
  return what === null ? null : { structure: false, where, what };
}

/**
 * The sink table, for a text written at `path` (`slot`: where it stands in the markup of an html layer):
 *   - a `type`: the word `partial` (content never makes a node a partial ref);
 *   - a raw filter value (`filters[].value`, `filters[].type`, `filters[].values.<key>` but the drawn text): a
 *     filtergraph separator;
 *   - `css`, a style attribute or a style element: what could rewrite the styles; an unquoted attribute: also a
 *     space, a quote or `=`; the markup of a tag (its name, an attribute name, a comment): any text;
 *   - html content and quoted attributes take any text once escaped; drawn text keeps every character.
 */
export function contentRefusal(text: string, path: Path, slot?: HtmlSlot): ContentRefusal | null {
  if (isStructure(text, path)) return STRUCTURE;

  if (isRawFilterValue(path)) return breakout(RAW_FILTER, hasFiltergraphSyntax(text) ? SEPARATOR : null);

  if (path.at(-1) === 'css') return breakout('css', cssHazard(text));

  const sink = MARKUP_SINKS[slot ?? 'content'];

  return sink ? breakout(sink[0], sink[1](text)) : null;
}

// What two pieces side by side can spell that neither holds alone (each was checked where it lands).
const JOINED: ReadonlyArray<readonly [RegExp, string]> = [
  [/url\s*\(/gi, 'url('],
  [/image-set\s*\(/gi, 'image-set('],
  [/expression\s*\(/gi, 'expression('],
  [/@import/gi, '@import'],
  [/\/\*/g, 'a comment'],
];
const BLANK = '\u0000';

function occurrences(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

/** A sink that refuses what could rewrite the styles: `css`, a style attribute or element, an unquoted attribute. */
export function isStylesSink(path: Path, slot?: HtmlSlot): boolean {
  return path.at(-1) === 'css' || slot === 'style' || slot === 'stylesheet' || slot === 'unquoted';
}

/** The pieces a fill writes into one text, in order, so what content pieces make together can be checked. */
export interface WrittenPieces {
  /**
   * One placeholder met: what it wrote (the placeholder itself when left), whether content wrote it, whether into
   * styles, and the markup slot its guard read (for a content piece in markup).
   */
  note(written: string, content?: boolean, styles?: boolean, slot?: HtmlSlot): void;
  /**
   * What the content pieces make only once joined in `assembled` (the filled `text`), or null: a fetch or a comment
   * spelled side by side in styles (`ur` + `l(`), or a piece the text around it moved into another markup slot
   * (`<` written before it).
   */
  joined(text: string, assembled: string, pattern: RegExp): string | null;
  /**
   * After `joined` found a moved piece: the template value written before it that moved it (the one without which
   * it keeps its slot: a default writing `<` or a quote), as its placeholder (`{{ open }}`), with the reference of
   * the moved placeholder; null when nothing moved or content did the moving.
   */
  mover(text: string, pattern: RegExp): { by: string; moved: string } | null;
  /** After `joined`: the reference of the placeholder whose piece was moved (`c`), or null. */
  moved(text: string, pattern: RegExp): string | null;
}

interface Piece {
  written: string;
  content: boolean;
  slot?: HtmlSlot;
}

export function writtenPieces(): WrittenPieces {
  const pieces: Piece[] = [];
  let styled = false;
  let moved = -1;

  return {
    note(written, content = false, styles = false, slot?) {
      pieces.push({ written, content, slot });
      styled ||= content && styles;
    },
    joined(text, assembled, pattern) {
      moved = movedAt(text, assembled, pattern, pieces);

      if (moved >= 0) return 'markup that moves it into a tag or an attribute';

      return styled ? spelled(text, assembled, pattern, pieces) : null;
    },
    mover(text, pattern) {
      const matches = [...text.matchAll(pattern)];
      const by = findLastIndex(
        matches.slice(0, Math.max(moved, 0)),
        (_match, k) => !pieces[k].content && pieces[k].written !== '' && restores(k)
      );

      return by < 0 ? null : { by: matches[by][0], moved: matches[moved][1] };

      // Whether the moved piece keeps its slot once piece k writes nothing: k is what moved it.
      function restores(k: number): boolean {
        const without = pieces.map((piece, at) => (at === k ? { ...piece, written: '' } : piece));
        let at = -1;
        const assembled = text.replace(pattern, (match) => without[(at += 1)]?.written ?? match);
        const still = movedAt(text, assembled, pattern, without);

        return still < 0 || still > moved;
      }
    },
    moved: (text, pattern) => (moved < 0 ? null : ([...text.matchAll(pattern)][moved]?.[1] ?? null)),
  };
}

// The first content piece the guard read in one markup slot that stands in another once the text is assembled
// (its index among the placeholders), or -1.
function movedAt(text: string, assembled: string, pattern: RegExp, pieces: readonly Piece[]): number {
  if (!pieces.some((piece) => piece.slot !== undefined && piece.written !== '')) return -1;

  const slots = htmlSlots(assembled);
  let shift = 0;

  return [...text.matchAll(pattern)].findIndex((match, at) => {
    const piece = pieces.at(at) ?? { written: match[0], content: false };
    const where = match.index + shift;

    shift += piece.written.length - match[0].length;

    return piece.slot !== undefined && piece.written !== '' && slots(where) !== piece.slot;
  });
}

function spelled(text: string, assembled: string, pattern: RegExp, pieces: readonly Piece[]): string | null {
  let at = -1;
  // The text with each content piece blanked: what the template wrote around and between them.
  const neutral = text.replace(pattern, () => {
    at += 1;

    const piece = pieces.at(at);

    return piece === undefined ? '' : blanked(piece);
  });

  return JOINED.find(([hazard]) => occurrences(assembled, hazard) > occurrences(neutral, hazard))?.[1] ?? null;
}

function blanked(piece: Piece): string {
  return piece.content && piece.written !== '' ? BLANK : piece.written;
}

/** A text assembled from pieces, one of them content, that makes its node a partial ref. */
export function assemblesStructure(assembled: string, template: string, path: Path): boolean {
  return assembled !== template && isStructure(assembled, path);
}

/**
 * A content text written into the markup of an html layer: escaped, so it is drawn and never parsed, braces
 * included, so no later pass (the poster's `{{ poster.name }}`) fills a placeholder it carries.
 */
export function markupText(text: string): string {
  return escapeHtml(text).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
}

export const REFUSED = Symbol('refused');

/** Checks one text of a placed value at its path: false once it has reported why it may not be written. */
export type TextCheck = (text: string, path: Path) => boolean;

/**
 * A content value placed whole at `path`: refused as structure (`onStructure`), else each text checked where it
 * lands (`check`) and escaped under an `html` key (`escape`: false where the slot is not known yet, the variables
 * of a partial ref, which guards them where they land). REFUSED when anything was refused. `template`: the paths
 * of the value the template itself wrote (a scope default), which go in as written.
 */
export function placedContent(
  value: unknown,
  path: Path,
  check: TextCheck,
  onStructure: (path: Path) => void,
  options: { escape?: boolean; template?: (path: Path) => boolean } = {}
): unknown {
  if (typeof value !== 'string' && isStructure(value, path)) {
    onStructure(path);

    return REFUSED;
  }

  return placedPart(value, path, check, { escape: options.escape ?? true, template: options.template ?? never });
}

function never(): boolean {
  return false;
}

interface Placing {
  escape: boolean;
  template: (path: Path) => boolean;
}

function placedText(text: string, path: Path, check: TextCheck, placing: Placing): unknown {
  if (placing.template(path)) return text;

  if (!check(text, path)) return REFUSED;

  return placing.escape && path.at(-1) === 'html' ? markupText(text) : text;
}

function placedPart(value: unknown, path: Path, check: TextCheck, placing: Placing): unknown {
  if (typeof value === 'string') return placedText(value, path, check, placing);

  if (Array.isArray(value)) {
    const items = value.map((item, at) => placedPart(item, [...path, at], check, placing));

    return items.includes(REFUSED) ? REFUSED : items;
  }

  if (typeof value !== 'object' || value === null) return value;

  const entries = Object.entries(value).map(
    ([key, item]) => [key, placedPart(item, [...path, key], check, placing)] as const
  );

  return entries.some(([, item]) => item === REFUSED) ? REFUSED : Object.fromEntries(entries);
}
