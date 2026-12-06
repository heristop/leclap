// html_text_overflow, measured (Node only): every HTML layer of the template as it renders (repeats, partials,
// merged scopes and the render's values expanded, in the format the render selects) laid out by Satori in its
// box with the faces the render draws it with. Each run of copy (a paragraph, a span) is then laid out again on its
// own at the width it was given, which is the height its copy needs. More than its room (its box, within the layer
// and every element with a set height that holds it) and the copy is cut at the layer's edge or runs over what lies
// beside it: refused, naming the content field it came from, the lines it wraps onto and the lines the room holds.
// Both counts come from the layout (that height over the height of its first word alone), never from a character
// count. A layer whose face cannot be loaded is not judged.

import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFields } from '@/core/fields';
import { resolveFormat } from '@/core/formats/resolve';
import { defaultHtmlFamily } from '@/core/html/html-fonts';
import type { LayerElement } from '@/core/html/html-element';
import { fillHtmlPlaceholders, inlineImages, prepareHtmlLayer } from '@/core/html/html-layer';
import type { RasterFont } from '@/core/html/html-rasteriser';
import type { HtmlNodeBox } from '@/core/html/satori-raster';
import { declaredFontFaces, templateFontSpecs } from '@/core/html/template-fonts';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { withFieldDefaults } from '../field-advisories';
import { templateFaces, type Faces, type LabelFitOptions } from '../geometry/label-fit';
import type { ValidationError } from '../validation/types';
import { layoutHtmlBoxes, measureHtmlContent } from './html-rasteriser-node';

type Bag = Record<string, unknown>;

// Below this, copy past an edge is inside the rounding of the layout (half a pixel each side).
const TOLERANCE_PX = 1;

export type TextFitOptions = Omit<LabelFitOptions, 'loadFont'> & { loadFont: LabelFitOptions['loadFont'] };

/** One run of copy of a layer (a paragraph, a span) that does not fit the room it is drawn in. */
export interface TextFit {
  /** The copy, its words joined. */
  text: string;
  /** The lines it wraps onto. */
  lines: number;
  /** The whole lines the room it is drawn in holds. */
  holds: number;
  /** The room, in output pixels. */
  room: { width: number; height: number };
  /** It runs past the side of the room (a word too long for its width), not only past its bottom or top. */
  wide: boolean;
}

interface Run {
  /** The element holding the copy, keyed as satori-raster keys the elements ("0" the root, "0.1" its second child). */
  key: string;
  text: string;
  /** The keys of the run itself and of its ancestors that have a set height: the edges it must stay in. */
  edges: string[];
}

function bag(value: unknown): Bag {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : {};
}

function hasHeight(element: LayerElement): boolean {
  const height = element.props.style.height;

  return typeof height === 'string' && height !== 'auto' && height !== '';
}

function ownText(element: LayerElement): string {
  return (element.props.children ?? []).filter((child): child is string => typeof child === 'string').join('');
}

function hasCopy(element: LayerElement): boolean {
  return element.type !== 'img' && ownText(element).trim() !== '';
}

// The span the layout splits a paragraph's copy into, one per word (white-space: pre).
function isSplitWord(element: LayerElement): boolean {
  return element.type === 'span' && element.props.style.whiteSpace === 'pre';
}

function childAt(element: LayerElement, index: number): LayerElement | null {
  const child = element.props.children?.[index];

  return child !== undefined && typeof child !== 'string' ? child : null;
}

// The runs of copy of a layer: a paragraph whose words the layout split, or an element holding copy of its own.
function runsOf(root: LayerElement): Run[] {
  const runs = new Map<string, Run>();

  function visit(element: LayerElement, key: string, edges: string[], parent: Run | null) {
    const own = hasHeight(element) ? [...edges, key] : edges;
    const here: Run = { key, text: '', edges: own };

    if (hasCopy(element)) {
      const run = isSplitWord(element) && parent ? parent : here;

      run.text += ownText(element);
      runs.set(run.key, runs.get(run.key) ?? run);
    }

    for (const [index, child] of (element.props.children ?? []).entries()) {
      if (typeof child !== 'string') visit(child, `${key}.${index}`, own, runs.get(key) ?? here);
    }
  }

  visit(root, '0', [], null);

  return [...runs.values()].map((run) => ({ ...run, text: run.text.replace(/\s+/g, ' ').trim() }));
}

/** Whether a layer holds any copy (one without needs no layout). */
export function hasRuns(root: LayerElement): boolean {
  return runsOf(root).length > 0;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function rectOf(box: HtmlNodeBox): Rect {
  return { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height };
}

function intersect(a: Rect, b: Rect): Rect {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
}

/** A run of copy as laid out in its layer, and the room it may draw in. */
export interface PlacedRun {
  key: string;
  text: string;
  /** Its own box. */
  box: HtmlNodeBox;
  /**
   * What its copy may cover: its own box, within the layer and every ancestor with a set height. Copy past it either
   * is cut (at the layer) or runs over what lies beside it.
   */
  room: Rect;
}

/** The runs of copy of a laid-out layer, each with its box and its room. Pure: `boxes` come from layoutHtmlBoxes. */
export function placedRuns(
  element: LayerElement,
  boxes: ReadonlyMap<string, HtmlNodeBox>,
  layer: { width: number; height: number }
): PlacedRun[] {
  const frame: Rect = { left: 0, top: 0, right: layer.width, bottom: layer.height };

  return runsOf(element).flatMap((run) => {
    const box = boxes.get(run.key);

    if (!box || box.width <= 0) return [];

    const room = [...run.edges, run.key].reduce((within, key) => {
      const edge = boxes.get(key);

      return edge ? intersect(within, rectOf(edge)) : within;
    }, frame);

    return [{ key: run.key, text: run.text, box, room }];
  });
}

// What a run takes from its ancestors when it is laid out on its own: the text properties CSS inherits.
const INHERITED = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'lineHeight',
  'letterSpacing',
  'textTransform',
  'textAlign',
  'whiteSpace',
  'wordBreak',
  'overflowWrap',
  'textIndent',
];

// Dropped when a run is laid out on its own at its own width: what sized or placed it among its siblings.
const PLACEMENT =
  /^(?:height|minHeight|maxHeight|width|minWidth|maxWidth|margin.*|flex|flexGrow|flexShrink|flexBasis|alignSelf|position|top|left|right|bottom)$/;

/**
 * The run alone, as the root of a layer `width` wide with no height: its own styles (less its placement among its
 * siblings) over what it inherits. Laid out, its height is what its copy needs at that width. `firstWord` keeps only
 * its first word, for the height of one of its lines.
 */
export function isolatedRun(root: LayerElement, key: string, width: number, firstWord = false): LayerElement | null {
  const path = key.split('.').slice(1).map(Number);
  const inherited: Record<string, string> = {};
  let element: LayerElement | null = root;

  for (const index of path) {
    for (const name of INHERITED) {
      const value = element.props.style[name];

      if (typeof value === 'string') inherited[name] = value;
    }

    element = childAt(element, index);

    if (!element) return null;
  }

  const own = Object.fromEntries(Object.entries(element.props.style).filter(([name]) => !PLACEMENT.test(name)));
  const children = element.props.children ?? [];
  const first = children.find((child) => (typeof child === 'string' ? child.trim() !== '' : hasCopy(child)));
  const word = typeof first === 'string' ? first.trim().split(/\s+/)[0] : first;
  const kept = word === undefined ? [] : [word];

  const run: LayerElement = {
    ...element,
    props: {
      ...element.props,
      style: { ...inherited, ...own, margin: '0', width: `${width}px` },
      children: firstWord ? kept : children,
    },
  };

  // Under a column root, the one html-element.ts lays every layer out under.
  return {
    type: 'div',
    props: { style: { display: 'flex', flexDirection: 'column', width: `${width}px` }, children: [run] },
  };
}

/**
 * The fit of a run whose copy needs `natural` px of height at its width, one line taking `line` px and its glyphs
 * `size` px; null when it fits its room. A line box is taller than its glyphs by the leading, half above and half
 * below: a run may pass its room by that half before a glyph is cut.
 */
export function fitOf(run: PlacedRun, natural: number, line: number, size: number): TextFit | null {
  const height = Math.max(0, run.room.bottom - run.room.top);
  const width = Math.max(0, run.room.right - run.room.left);
  const step = Math.max(1, line);
  const slack = Math.max(TOLERANCE_PX, (step - size) / 2);
  const wide = run.box.width > width + TOLERANCE_PX;

  if (natural <= height + slack && !wide) return null;

  return {
    text: run.text,
    lines: Math.max(1, Math.round(natural / step)),
    holds: Math.floor((height + slack) / step),
    room: { width: Math.round(width), height: Math.round(height) },
    wide,
  };
}

// The run's font size in px (its own, else inherited), 0 when it is not set in px.
export function fontSizeOf(isolated: LayerElement | null): number {
  const run = isolated?.props.children?.[0];
  const size = typeof run === 'object' ? run.props.style.fontSize : undefined;

  return typeof size === 'string' && size.endsWith('px') ? Number.parseFloat(size) : 0;
}

// The content fields, as the paths a content file writes them (`summary`, `outro.subtitle`, `viewports[0].steps[1].text`).
function fieldPaths(value: unknown, at: string, out: Map<string, string>): Map<string, string> {
  if (typeof value === 'string') {
    const text = value.replace(/\s+/g, ' ').trim();

    if (text && !out.has(text)) out.set(text, at);

    return out;
  }

  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) fieldPaths(item, `${at}[${index}]`, out);

    return out;
  }

  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) fieldPaths(item, at ? `${at}.${key}` : key, out);
  }

  return out;
}

// The field a run's copy came from: the one whose value it is, else the longest one it holds.
function fieldOf(text: string, fields: ReadonlyMap<string, string>): string | undefined {
  const exact = fields.get(text);

  if (exact) return exact;

  const held = [...fields.entries()].filter(([value]) => value.length >= 3 && text.includes(value));

  return held.sort(([a], [b]) => b.length - a.length)[0]?.[1];
}

function variablesOf(global: unknown): Record<string, string> {
  const variables = bag(bag(global).variables);

  return Object.fromEntries(
    Object.entries(variables).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value)])
  );
}

function quoted(text: string): string {
  return text.length > 48 ? `"${text.slice(0, 45)}…"` : `"${text}"`;
}

function lines(count: number): string {
  return `${count} line${count === 1 ? '' : 's'}`;
}

function overflowError(fit: TextFit, where: { field?: string; path: string; layer: string }): ValidationError {
  const subject = where.field ?? `${where.path}.html`;
  const of = where.field ? '' : ` ${quoted(fit.text)}`;
  const room = `${fit.room.width}×${fit.room.height} px`;
  const message = fit.wide
    ? `the copy${of} is wider than its ${room} box in ${where.layer}: it is cut at the side`
    : `the copy${of} wraps onto ${lines(fit.lines)} in ${where.layer}, its ${room} box holds ${fit.holds}: it is cut at the box edge`;

  return {
    path: subject,
    code: 'html_text_overflow',
    message,
    hint: fit.wide
      ? 'Shorten the word or break it, or give the layer a wider box.'
      : `Shorten the copy to ${lines(Math.max(1, fit.holds))}, or give the layer room for ${lines(fit.lines)}.`,
    kind: 'judgement',
  };
}

interface Context {
  family: string;
  variables: Record<string, string>;
  custom: ReturnType<typeof declaredFontFaces>;
  faces: Faces;
  fields: Map<string, string>;
}

async function fontsOf(faces: { family: string; file: string; weights: number[] }[], context: Context) {
  const loaded = await Promise.all(faces.map(async (face) => ({ ...face, data: await context.faces.load(face.file) })));

  return loaded.every((face) => face.data !== null) ? (loaded as RasterFont[]) : null;
}

async function layerErrors(input: Bag, at: { path: string; layer: string }, context: Context) {
  const width = typeof input.width === 'number' ? input.width : 0;
  const height = typeof input.height === 'number' ? input.height : 0;
  const html = fillHtmlPlaceholders(
    typeof input.html === 'string' ? input.html : '',
    (name) => context.variables[name]
  );
  const css = typeof input.css === 'string' ? input.css : '';

  if (width <= 0 || height <= 0) return [];

  const prepared = prepareHtmlLayer({ html: html.html, css, width, height }, context.family, context.custom);
  // Images are left out (not read here): the copy keeps at least the room it has in the render.
  const element = inlineImages(prepared.element, new Map());

  if (!hasRuns(element)) return [];

  const fonts = await fontsOf(prepared.faces, context);

  if (!fonts) return [];

  const faces: RasterFont[] = fonts;
  const boxes = await layoutHtmlBoxes({ element, width, height, fonts: faces });

  function measure(run: LayerElement | null, at: number): Promise<number> {
    return run ? measureHtmlContent({ element: run, width: at, height, fonts: faces }) : Promise.resolve(0);
  }

  const found = await Promise.all(
    placedRuns(element, boxes, { width, height }).map(async (run) => {
      const isolated = isolatedRun(element, run.key, run.box.width);
      const natural = await measure(isolated, run.box.width);
      const line = await measure(isolatedRun(element, run.key, run.box.width, true), run.box.width);
      const fit = fitOf(run, natural, line || natural, fontSizeOf(isolated));

      return fit ? [overflowError(fit, { ...at, field: fieldOf(fit.text, context.fields) })] : [];
    })
  );

  return found.flat();
}

// A layer the layout cannot take is the render's to report: this check skips it, and says so on stderr (stdout carries
// `--json` and the MCP protocol).
async function checkedLayer(input: Bag, at: { path: string; layer: string }, context: Context) {
  try {
    return await layerErrors(input, at, context);
  } catch (error) {
    process.stderr.write(`copy fit of ${at.path} skipped: ${error instanceof Error ? error.message : String(error)}\n`);

    return [];
  }
}

function htmlLayers(descriptor: Bag): { input: Bag; path: string; layer: string }[] {
  const sections = Array.isArray(descriptor.sections) ? (descriptor.sections as unknown[]) : [];

  return sections.flatMap((section, i) => {
    const { inputs, name } = bag(section);

    return (Array.isArray(inputs) ? inputs : []).flatMap((input: unknown, j) => {
      const layer = bag(input);

      if (layer.type !== 'html') return [];

      const label = typeof layer.name === 'string' ? `the ${layer.name} layer` : `inputs[${j}]`;
      const of = typeof name === 'string' ? ` of ${name}` : ` of sections[${i}]`;

      return [{ input: layer, path: `sections[${i}].inputs[${j}]`, layer: `${label}${of}` }];
    });
  });
}

/**
 * html_text_overflow for every run of copy an HTML layer would cut at a box edge, read as the render reads the
 * template: its values (`fields`, `project`) expanded and the format it selects applied.
 */
export async function nodeTextFitErrors(template: unknown, options: TextFitOptions): Promise<ValidationError[]> {
  const expansion = expandSectionsSafe(template, options.fields, { project: options.project });

  if (!expansion.ok) return [];

  const filled = resolveFields(expansion.data, options.fields, { probe: true }).descriptor;
  const formatted = resolveFormat(filled, options.format).descriptor;
  const resolved = resolveThemeDescriptor<Bag>(withFieldDefaults(formatted as never) as Bag);
  const layers = htmlLayers(resolved);

  if (layers.length === 0) return [];

  const context: Context = {
    family: defaultHtmlFamily(resolved.global),
    variables: variablesOf(resolved.global),
    custom: declaredFontFaces(templateFontSpecs(resolved.global)),
    faces: await templateFaces(resolved.global, options),
    fields: fieldPaths(options.fields ?? {}, '', new Map()),
  };
  const found = await Promise.all(layers.map(({ input, ...at }) => checkedLayer(input, at, context)));

  return found.flat();
}
