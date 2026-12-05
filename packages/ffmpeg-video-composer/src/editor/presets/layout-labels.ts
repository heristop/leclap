// Pane labels and chips of the `comparison` layout: a filled pill above each pane carrying its `label`, and
// the `chip` as one line to the pill's right, both on one baseline. Pills are `drawbox`, copy is `drawtext`.
//
// Copy is untrusted: it is passed with `expansion=none` (no `%{…}` or strftime reading) and escaped for the
// quoted `text='…'` value only, never inlined unescaped in the filter string.

import type { Filter } from '@/core/types';
import { DEFAULT_FONT_ID, findFont, findFontByFamily, type FontInput } from '@/core/fonts';
import { pickTemplateFont, type StagedFace } from '@/core/template-font-pick';
import { typographicText } from '@/core/drawtext-text';
import type { comparisonOrientation, Rect } from '@/core/layout/comparison-geometry';
import { fmt } from '@/core/motion/hermite';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import type { LayoutEnv } from './layout-env';

export type LabelEnv = LayoutEnv & { font: (font: FontInput | undefined) => string };

const REFERENCE_WIDTH = 1280;
const PILL_WIDTH = 96;
const PILL_HEIGHT = 36;
const PILL_MARGIN = 16;
const PILL_PADDING = 14;
// Average glyph width per px of font size, used to widen a pill past its minimum for a long label.
const GLYPH_WIDTH = 0.62;
// Cap height over font size: centres capitals on the pill.
const CAP_RATIO = 0.36;
const DEFAULT_SIZE = 20;
const ACCENTS = ['#f96f99', '#9298fb'] as const;
const LABEL_COLOR = '#14141F';
const CHIP_COLOR = '#FFFFFF';

/** The font file a label asks for: a registry id or file name, else the default font. */
export function labelFont(font: FontInput | undefined): string {
  if (typeof font === 'string') return (findFont(font) ?? findFontByFamily(font))?.file ?? font;

  return findFont(DEFAULT_FONT_ID)?.file ?? 'Rubik.ttf';
}

/** The font file of a label: a face the template declares (`global.fonts`), else the registry's. */
export function labelFontFile(font: FontInput | undefined, faces?: readonly StagedFace[]): string {
  return (faces && pickTemplateFont(font, faces)) ?? labelFont(font);
}

// Inside the quoted option value `:` and `\` are the only characters FFmpeg still reads; `%` is inert under
// `expansion=none`, and quotes are drawn typographically (a straight one would close the value).
function literalText(text: string): string {
  return drawnText(text).replace(/[:\\]/g, (char) => `\\${char}`);
}

/** The string drawtext is given for a label or chip, before FFmpeg escaping: typographic quotes, controls stripped, trimmed. */
export function drawnText(text: string): string {
  return typographicText(text)
    .replace(/\p{Cc}/gu, (char) => (char === '\n' || char === '\t' ? char : ''))
    .trim();
}

export interface PaneLabelGeometry {
  /** Drawn pill width: the minimum, grown from an estimate for a long label; 0 when the pane has no label. */
  width: number;
  /** Space between the pill edge and its text, each side. */
  padding: number;
  /** Space between the pill and the chip. */
  margin: number;
  size: { label: number; chip: number };
  /** Scale of the 1280-wide reference to the frame. */
  k: number;
}

/**
 * The pill of a pane label as the renderer draws it (and as validation checks it fits): the one place
 * its width, padding, margin and font sizes are computed.
 */
export function paneLabelGeometry(
  layout: ComparisonLayout,
  frame: { w: number; h: number },
  label?: string
): PaneLabelGeometry {
  const k = Math.max(frame.w, frame.h) / REFERENCE_WIDTH;
  const size = {
    label: Math.round((layout.labels?.size ?? DEFAULT_SIZE) * k),
    chip: Math.round((layout.labels?.chipSize ?? DEFAULT_SIZE) * k),
  };
  const padding = PILL_PADDING * k;
  const wide = even((label ?? '').length * size.label * GLYPH_WIDTH + 2 * padding);
  const width = label ? Math.max(Math.round(PILL_WIDTH * k), wide) : 0;

  return { width, padding, margin: Math.round(PILL_MARGIN * k), size, k };
}

function even(n: number): number {
  return 2 * Math.round(n / 2);
}

function labelHeight(layout: ComparisonLayout, orientation: ReturnType<typeof comparisonOrientation>): number {
  const { geometry } = layout;

  return geometry?.[orientation]?.labelHeight ?? geometry?.labelHeight ?? PILL_HEIGHT;
}

interface Text {
  text: string;
  x: string;
  baseline: number;
  size: number;
  color: string;
}

function drawText(layout: ComparisonLayout, env: LabelEnv, spec: Text): Filter {
  const values: Record<string, unknown> = {
    fontfile: env.font(layout.labels?.font),
    fontsize: spec.size,
    fontcolor: env.color(spec.color),
    expansion: 'none',
    x: spec.x.includes('text_w') ? `'${spec.x}'` : spec.x,
    y: `'${fmt(spec.baseline)}-max_glyph_a'`,
    textExpr: literalText(spec.text),
  };

  return { type: 'drawtext', values };
}

interface Band {
  frame: { w: number; h: number };
  top: number;
  height: number;
  margin: number;
  size: { label: number; chip: number };
}

// drawbox reads a height under 1 px as the whole frame: labelHeight 0 draws the copy without its pill.
function pill(env: LabelEnv, x: number, band: Band, width: number, color: string): Filter[] {
  if (band.height < 1) return [];

  const values = {
    x: fmt(x),
    y: fmt(band.top),
    w: fmt(width),
    h: fmt(band.height),
    color: env.color(color),
    t: 'fill',
  };

  return [{ type: 'drawbox', values }];
}

// The pane on the side the after of a wipe enters from mirrors its copy: the pill hugs the pane's right edge, the chip ends before it.
function pillX(rect: Rect, width: number, mirrored: boolean): number {
  return mirrored ? rect.x + rect.w - width : rect.x;
}

function chipLeft(chip: string, edge: number, band: Band, mirrored: boolean): number {
  if (!mirrored) return edge;

  // The width of a mirrored chip is estimated from the glyph width.
  return edge - even(drawnText(chip).length * band.size.chip * GLYPH_WIDTH);
}

interface Placed {
  filters: Filter[];
  /** Where the chip is anchored: the pill's far edge, or the pane edge (less the margin) when there is no pill. */
  edge: number;
  /** The right-hand pane of a wipe: its copy is mirrored to the right edge. */
  mirrored: boolean;
  /** One baseline for the label and the chip, set by the label size. */
  baseline: number;
}

// The pane whose copy is mirrored to the right edge of a wipe: the after's, unless the after enters from the left.
function wipeEntrySide(layout: ComparisonLayout): number {
  return layout.wipe?.from === 'left' ? 0 : 1;
}

function labelPart(layout: ComparisonLayout, env: LabelEnv, index: number, rect: Rect, band: Band): Placed {
  const pane = layout.panes[index];
  const mirrored = layout.reveal === 'wipe' && index === wipeEntrySide(layout);
  const baseline = band.top + band.height / 2 + band.size.label * CAP_RATIO;

  if (!pane.label) return { filters: [], edge: mirrored ? rect.x + rect.w - band.margin : rect.x, mirrored, baseline };

  const { width } = paneLabelGeometry(layout, band.frame, pane.label);
  const x = pillX(rect, width, mirrored);
  const filters = [
    ...pill(env, x, band, width, pane.accent ?? ACCENTS[index]),
    drawText(layout, env, {
      text: pane.label,
      x: `${x}+(${width}-text_w)/2`,
      baseline,
      size: band.size.label,
      color: layout.labels?.color ?? LABEL_COLOR,
    }),
  ];

  return { filters, edge: mirrored ? x - band.margin : x + width + band.margin, mirrored, baseline };
}

function paneLabels(layout: ComparisonLayout, env: LabelEnv, index: number, rect: Rect, band: Band): Filter[] {
  const { filters, edge, mirrored, baseline } = labelPart(layout, env, index, rect, band);
  const chip = layout.panes[index].chip;

  if (!chip) return filters;

  const color = layout.labels?.chipColor ?? CHIP_COLOR;
  const x = chipLeft(chip, edge, band, mirrored);

  return [...filters, drawText(layout, env, { text: chip, x: String(x), baseline, size: band.size.chip, color })];
}

function hasCopy(layout: ComparisonLayout): boolean {
  return layout.panes.some((pane) => (pane.label ?? '') !== '' || (pane.chip ?? '') !== '');
}

function bandOf(
  layout: ComparisonLayout,
  env: LabelEnv,
  orientation: ReturnType<typeof comparisonOrientation>
): Omit<Band, 'top'> {
  const frame = { w: env.width, h: env.height };
  const { margin, size, k } = paneLabelGeometry(layout, frame);

  return { frame, height: Math.round(labelHeight(layout, orientation) * k), margin, size };
}

function unavailable(env: LabelEnv): boolean {
  if (env.missing?.has('drawtext') !== true && env.missing?.has('drawbox') !== true) return false;

  env.warn?.('[comparison_labels_unavailable] drawtext or drawbox is absent from this FFmpeg build; no labels');

  return true;
}

/** The pills, labels and chips of both panes, drawn on the composed frame. */
export function labelFilters(
  layout: ComparisonLayout,
  rects: [Rect, Rect],
  env: LabelEnv,
  orientation: ReturnType<typeof comparisonOrientation> = 'landscape'
): Filter[] {
  if (!hasCopy(layout) || unavailable(env)) return [];

  const band = bandOf(layout, env, orientation);

  return rects.flatMap((rect, index) =>
    paneLabels(layout, env, index, rect, { ...band, top: rect.y - band.margin - band.height })
  );
}
