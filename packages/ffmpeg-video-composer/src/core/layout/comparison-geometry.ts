import type { ComparisonLayout } from '../../schemas/layout.schemas';

// Pane geometry of the `comparison` section layout. Pure: shared by the timeline, the lowering and validation.
// Authored geometry is expressed at a 1280-wide reference and scales with the frame.

export interface Size {
  w: number;
  h: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Fit {
  scale: number;
  w: number;
  h: number;
  x: number;
  y: number;
}
export interface FocusView {
  scale: number;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
}

type Orientation = 'landscape' | 'portrait';

const REFERENCE_WIDTH = 1280;
const EPSILON = 1e-9;

/** The least room, in px at 1280 wide, a copy column at the right of a pane may have: a badge and a few words. */
export const COLUMN_MIN_WIDTH = 120;
export const COLUMN_MIN_HEIGHT = 200;

interface Resolved {
  padding: number;
  gap: number;
  top: number;
  bottom: number;
  pane?: [number, number] | 'fit';
  columns?: 'outer' | 'right';
}

const DEFAULTS: Record<Orientation, Resolved> = {
  landscape: { padding: 32, gap: 32, top: 152, bottom: 124 },
  portrait: { padding: 32, gap: 32, top: 76, bottom: 20, pane: [288, 624] },
};

export function comparisonOrientation(
  layout: ComparisonLayout,
  sources: readonly (Size | null)[],
  frame: Size
): Orientation {
  if (layout.orientation === 'landscape' || layout.orientation === 'portrait') return layout.orientation;
  const known = sources.filter((s): s is Size => s !== null);

  if (known.length === 0) return frame.h > frame.w ? 'portrait' : 'landscape';

  return known.every((s) => s.h > s.w) ? 'portrait' : 'landscape';
}

/** The even side at or below `n`: 4:2:0 video has no odd one (FFmpeg's pad would round it down by itself). */
export function even(n: number): number {
  return 2 * Math.floor(n / 2 + EPSILON);
}

/** Whether the after sits under the before (`geometry.arrange: "stack"`). */
function stacked(layout: ComparisonLayout): boolean {
  return layout.geometry?.arrange === 'stack';
}

// Stacked panes never take the phone panes of a portrait comparison by default: two of them outgrow the frame.
function resolveGeometry(layout: ComparisonLayout, orientation: Orientation): Resolved {
  const geometry = layout.geometry;
  const layers = [
    DEFAULTS[stacked(layout) ? 'landscape' : orientation],
    pickGeometry(geometry),
    pickGeometry(geometry?.[orientation]),
  ];

  return Object.assign({}, ...layers) as Resolved;
}

function pickGeometry(layer: Partial<Resolved> | undefined): Partial<Resolved> {
  if (!layer) return {};
  const { padding, gap, top, bottom, pane, columns } = layer;
  const entries = Object.entries({ padding, gap, top, bottom, pane, columns }).filter(
    ([, value]) => value !== undefined
  );

  return Object.fromEntries(entries);
}

// The most a pane may take in frame px, at least 2: half the width of a row, half the height of a stack.
function paneRoom(layout: ComparisonLayout, resolved: Resolved, frame: Size, k: number): Size {
  const gap = Math.round(resolved.gap * k);
  const width = frame.w - 2 * Math.round(resolved.padding * k);
  const height = frame.h - Math.round(resolved.top * k) - Math.round(resolved.bottom * k);
  const [w, h] = stacked(layout) ? [width, (height - gap) / 2] : [(width - gap) / 2, height];

  return { w: Math.max(2, even(w)), h: Math.max(2, even(h)) };
}

// The fixed pane size in frame px: the authored [w, h] scaled with the frame, or (pane "fit") the room between top and
// bottom at the aspect of the first captured size; the orientation default when no size is known.
function fixedPane(layout: ComparisonLayout, resolved: Resolved, frame: Size, k: number): Size | undefined {
  const { pane } = resolved;

  if (pane === undefined) return undefined;

  if (pane !== 'fit') return { w: even(pane[0] * k), h: even(pane[1] * k) };

  const size = layout.panes.find((entry) => entry.size)?.size;
  const [width, height] = DEFAULTS.portrait.pane as [number, number];

  if (!size) return { w: even(width * k), h: even(height * k) };

  // At least 2 px, so top and bottom that leave no room never give a negative pane (reported as collapsed).
  const { w: widest, h: room } = paneRoom(layout, resolved, frame, k);
  const w = Math.min(widest, Math.max(2, even((room * size[0]) / size[1])));

  // Two panes, the gap and the padding fit the frame: a near-square viewport gives the height up, keeping its aspect.
  return w === widest && even((room * size[0]) / size[1]) > widest
    ? { w, h: Math.max(2, even((w * size[1]) / size[0])) }
    : { w, h: room };
}

/** The one pane of a wipe: the even bounding box of both side-by-side panes. */
export function revealRect(rects: readonly [Rect, Rect]): Rect {
  const x = Math.min(rects[0].x, rects[1].x);
  const y = Math.min(rects[0].y, rects[1].y);
  const right = even(Math.max(rects[0].x + rects[0].w, rects[1].x + rects[1].w));
  const bottom = even(Math.max(rects[0].y + rects[0].h, rects[1].y + rects[1].h));

  return { x, y, w: even(right - x), h: even(bottom - y) };
}

// Side by side, each pane has its own rect; on a wipe both panes share the room of the two.
export function comparisonRects(layout: ComparisonLayout, frame: Size, orientation: Orientation): [Rect, Rect] {
  const rects = sideBySideRects(layout, frame, orientation);

  if (layout.reveal !== 'wipe') return rects;

  const shared = revealRect(rects);

  return [shared, { ...shared }];
}

function stackedRects(pane: Size, at: { top: number; gap: number }, frame: Size): [Rect, Rect] {
  const x = Math.round((frame.w - pane.w) / 2);

  return [
    { x, y: at.top, ...pane },
    { x, y: at.top + pane.h + at.gap, ...pane },
  ];
}

function sideBySideRects(layout: ComparisonLayout, frame: Size, orientation: Orientation): [Rect, Rect] {
  const resolved = resolveGeometry(layout, orientation);
  const k = Math.max(frame.w, frame.h) / REFERENCE_WIDTH;
  const gap = Math.round(resolved.gap * k);
  const top = Math.round(resolved.top * k);
  const padding = Math.round(resolved.padding * k);
  const fixed = fixedPane(layout, resolved, frame, k);

  if (stacked(layout)) return stackedRects(fixed ?? paneRoom(layout, resolved, frame, k), { top, gap }, frame);

  const w = fixed ? fixed.w : even((frame.w - 2 * padding - gap) / 2);
  const h = fixed ? fixed.h : even(frame.h - top - Math.round(resolved.bottom * k));
  const beside = fixed !== undefined && resolved.columns === 'right';

  if (beside) {
    const pitch = Math.round((frame.w - padding) / 2);

    return [
      { x: padding, y: top, w, h },
      { x: padding + pitch, y: top, w, h },
    ];
  }

  const x0 = fixed ? Math.round((frame.w - 2 * w - gap) / 2) : padding;

  return [
    { x: x0, y: top, w, h },
    { x: x0 + w + gap, y: top, w, h },
  ];
}

/**
 * The room for a copy column at the right of each fixed pane (`geometry.columns: 'right'`): from the pane's
 * right edge plus the gap to the next pane, or the frame, less the padding. Null when the panes are not laid
 * out that way.
 */
export function comparisonColumns(
  layout: ComparisonLayout,
  frame: Size,
  orientation: Orientation
): [{ x: number; w: number }, { x: number; w: number }] | null {
  const resolved = resolveGeometry(layout, orientation);

  if (!resolved.pane || resolved.columns !== 'right' || stacked(layout)) return null;

  const k = Math.max(frame.w, frame.h) / REFERENCE_WIDTH;
  const gap = Math.round(resolved.gap * k);
  const padding = Math.round(resolved.padding * k);
  const [before, after] = comparisonRects(layout, frame, orientation);

  return [columnBeside(before, after.x - padding, gap), columnBeside(after, frame.w - padding, gap)];
}

function columnBeside(pane: Rect, end: number, gap: number): { x: number; w: number } {
  const x = pane.x + pane.w + gap;

  return { x, w: Math.max(0, end - x) };
}

export function containFit(source: Size, pane: Size): Fit {
  const scale = Math.min(pane.w / source.w, pane.h / source.h);
  const widthLimited = pane.w / source.w <= pane.h / source.h;
  const w = widthLimited ? pane.w : even(source.w * scale);
  const h = widthLimited ? even(source.h * scale) : pane.h;

  return { scale, w, h, x: Math.floor((pane.w - w) / 2), y: Math.floor((pane.h - h) / 2) };
}

export function focusView(rect: Rect, source: Size, maxScale = 4, scale?: number): FocusView {
  const zoom = scale ?? Math.max(1, Math.min(source.w / rect.w, source.h / rect.h, maxScale));
  const vw = Math.round(source.w / zoom);
  const vh = Math.round(source.h / zoom);
  const vx = Math.round(Math.min(Math.max(rect.x + rect.w / 2 - vw / 2, 0), source.w - vw));
  const vy = Math.round(Math.min(Math.max(rect.y + rect.h / 2 - vh / 2, 0), source.h - vh));

  return { scale: zoom, vx, vy, vw, vh };
}

// A low edge keeps `clearance` px inside the pane; a negative one lets an edge that reaches the pane run past it.
function lowEdge(raw: number, edge: number, clearance: number): number {
  return clearance < 0 && raw <= edge ? edge + clearance : Math.max(edge + clearance, raw);
}

function highEdge(raw: number, edge: number, clearance: number): number {
  return clearance < 0 && raw >= edge ? edge - clearance : Math.min(edge - clearance, raw);
}

export function mapSourceRect(rect: Rect, fit: Fit, pane: Rect, view?: FocusView | null, clearance = 0): Rect {
  const k = fit.scale * (view?.scale ?? 1);
  const ox = pane.x + fit.x - (view?.vx ?? 0) * k;
  const oy = pane.y + fit.y - (view?.vy ?? 0) * k;
  const left = lowEdge(Math.round(ox + rect.x * k), pane.x, clearance);
  const top = lowEdge(Math.round(oy + rect.y * k), pane.y, clearance);
  const right = highEdge(Math.round(ox + (rect.x + rect.w) * k), pane.x + pane.w, clearance);
  const bottom = highEdge(Math.round(oy + (rect.y + rect.h) * k), pane.y + pane.h, clearance);

  return { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) };
}
