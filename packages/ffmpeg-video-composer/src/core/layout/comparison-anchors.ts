import { ComparisonLayoutSchema, type ComparisonLayout } from '../../schemas/layout.schemas';
import { ComparisonAnchorSchema } from '../../schemas/section-media.schemas';
import type { PartialFinding } from '../partial-timing';
import { effectiveOrientation } from '../platforms';
import { timingFrame } from '../timing/context';
import {
  comparisonColumns,
  comparisonOrientation,
  comparisonRects,
  type Rect,
  type Size,
} from './comparison-geometry';

// Inputs of a comparison section anchored to a pane (`options.anchor`): placed above or below the pane rect and
// as wide as it, on the frame the render draws. With `orientation: auto` and a pane whose size is not authored,
// the orientation follows captures only the director probes: the input gets a place from the frame and keeps its
// anchor, and placeProbedAnchors places it again on the probed sizes before anything encodes.

const ANCHOR_GAP = 16;

/** The probed `{ w, h }` of each pane (null: not probed), by section name. */
export type ProbedPanes = Readonly<Record<string, ReadonlyArray<Size | null> | undefined>>;

interface Anchor {
  pane: 0 | 1;
  edge: 'above' | 'below' | 'right';
  gap?: number;
  offset?: number;
}

function isBag(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rawAnchor(input: unknown): unknown {
  return isBag(input) && isBag(input.options) ? input.options.anchor : undefined;
}

// An anchor the schema refuses (pane 2, a misspelt edge, a gap still a placeholder) stays on the input: the
// schema reports it there, and a later pass (after the fields fill) places it once it reads.
function anchorOf(input: unknown): Anchor | undefined {
  const parsed = ComparisonAnchorSchema.safeParse(rawAnchor(input));

  return parsed.success ? parsed.data : undefined;
}

function withoutAnchor(input: Record<string, unknown>): Record<string, unknown> {
  const { anchor: _anchor, ...options } = input.options as Record<string, unknown>;

  return options;
}

type Column = { x: number; w: number };

// An input anchored to a pane: placed above or below the pane rect the geometry gives, and as wide as it; or in the
// column at its right (geometry.columns right), as wide as that column.
function anchored(
  input: Record<string, unknown>,
  anchor: Anchor,
  place: { rects: Rect[]; columns: Column[] | null },
  at: { k: number; keep: boolean }
) {
  const rect = place.rects[anchor.pane];
  const gap = Math.round((anchor.gap ?? ANCHOR_GAP) * at.k);
  const height = typeof input.height === 'number' ? input.height : 0;
  const options = at.keep ? (input.options as Record<string, unknown>) : withoutAnchor(input);
  const column = place.columns?.[anchor.pane];

  if (anchor.edge === 'right') {
    const x = column?.x ?? rect.x + rect.w + gap;
    const y = rect.y + Math.round((anchor.offset ?? 0) * at.k);

    return { ...input, ...(column && { width: column.w }), options: { ...options, position: `${x}:${y}` } };
  }

  const y = anchor.edge === 'above' ? rect.y - gap - height : rect.y + rect.h + gap;

  return { ...input, width: rect.w, options: { ...options, position: `${rect.x}:${y}` } };
}

/** The frame a comparison is laid out on: the output frame, in the platform's orientation when none is authored. */
export function comparisonFrame(descriptor: unknown): Size {
  const global = isBag(descriptor) && isBag(descriptor.global) ? descriptor.global : {};
  const orientation = effectiveOrientation(global);
  const { width, height } = timingFrame({ global: { ...global, orientation } }, {});

  return { w: width, h: height };
}

/**
 * The pane rects the geometry gives on `frame`, in the orientation the captures pick: the probed sizes when given,
 * else the authored `panes[].size`, else the frame.
 */
export function paneRects(layout: ComparisonLayout, frame: Size, probed?: ReadonlyArray<Size | null>): Rect[] {
  return comparisonRects(layout, frame, orientationOf(layout, frame, probed));
}

function orientationOf(layout: ComparisonLayout, frame: Size, probed?: ReadonlyArray<Size | null>): 'landscape' | 'portrait' {
  const sizes = layout.panes.map(
    (pane, index) => probed?.[index] ?? (pane.size === undefined ? null : { w: pane.size[0], h: pane.size[1] })
  );

  return comparisonOrientation(layout, sizes, frame);
}

// `auto` with a pane of unknown size: the orientation is the probed captures', known only to the director.
function awaitsProbe(layout: ComparisonLayout): boolean {
  return (
    layout.orientation !== 'landscape' &&
    layout.orientation !== 'portrait' &&
    layout.panes.some((p) => p.size === undefined)
  );
}

// An html layer has the height the anchor places by; any other input keeps its own place, reported.
function placeable(input: unknown): input is Record<string, unknown> {
  return isBag(input) && input.type === 'html' && typeof input.height === 'number';
}

export function withAnchors(
  section: Record<string, unknown>,
  layout: ComparisonLayout,
  place: { frame: Size; index: number; findings: PartialFinding[]; probed?: ReadonlyArray<Size | null> }
): Record<string, unknown> {
  if (!Array.isArray(section.inputs) || !section.inputs.some((input) => anchorOf(input))) return section;

  const { frame, index, findings, probed } = place;
  const rects = paneRects(layout, frame, probed);
  const columns = comparisonColumns(layout, frame, orientationOf(layout, frame, probed));
  const at = { k: Math.max(frame.w, frame.h) / 1280, keep: probed === undefined && awaitsProbe(layout) };
  const inputs = (section.inputs as unknown[]).map((input, position) => {
    const anchor = anchorOf(input);

    if (!anchor) return input;

    if (placeable(input)) return anchored(input, anchor, { rects, columns }, at);

    findings.push({
      path: `sections[${index}].inputs[${position}].options.anchor`,
      code: 'comparison_anchor_not_html',
      message: 'options.anchor places an html layer by its width and height; this input keeps its own position',
      hint: 'Anchor an html layer, or give this input a position.',
    });

    const plain = input as Record<string, unknown>;

    return { ...plain, options: withoutAnchor(plain) };
  });

  return { ...section, inputs };
}

/**
 * Places every anchor still waiting on the captures (an `auto` comparison) on the sizes the director probed, in
 * place on the sections, and drops it. Its findings were reported when the anchor was first placed.
 */
export function placeProbedAnchors(sections: unknown, probed: ProbedPanes | undefined, frame: Size): void {
  if (!Array.isArray(sections)) return;

  for (const section of sections as unknown[]) {
    if (isBag(section)) placeProbed(section, probed, frame);
  }
}

function placeProbed(section: Record<string, unknown>, probed: ProbedPanes | undefined, frame: Size): void {
  const parsed = ComparisonLayoutSchema.safeParse(section.layout);

  if (!parsed.success || typeof section.name !== 'string') return;

  const sizes = probed?.[section.name] ?? [];
  const placed = withAnchors(section, parsed.data, { frame, index: 0, findings: [], probed: sizes });

  if (placed !== section) section.inputs = placed.inputs;
}

// An anchor only means something beside a comparison: anywhere else it is reported, never silently dropped.
export function unusedAnchors(section: unknown, index: number): PartialFinding[] {
  const inputs = isBag(section) && Array.isArray(section.inputs) ? (section.inputs as unknown[]) : [];

  return inputs.flatMap((input, at) =>
    isBag(rawAnchor(input))
      ? [
          {
            path: `sections[${index}].inputs[${at}].options.anchor`,
            code: 'comparison_anchor_unused',
            message:
              'options.anchor places a layer beside a comparison pane, and this section has no comparison layout',
            hint: 'Give the layer a position instead, or move it into the comparison section.',
          },
        ]
      : []
  );
}
