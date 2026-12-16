// The `comparison` section layout as one sub-graph: two captures trimmed to the same window, fitted to their
// pane rectangles and overlaid onto the section's own frame. Every pane runs the same chain, so the panes stay
// in step: trim, slow-motion stretch (a piecewise setpts), constant frame rate, fit, then the hold, which
// freezes one frame with `loop` (`tpad` is not in the device build) and renumbers the stream. A focus zoom and
// the spotlight veils live in layout-comparison-focus.ts.
//
// Capture paths never appear in a filter string: they are registered as extra inputs (`-i`), so punctuation
// such as spaces, commas and brackets in a path is read as a path and nothing else.

import type { Filter, FilterGraphChain } from '@/core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import {
  comparisonOrientation,
  comparisonRects,
  containFit,
  mapSourceRect,
  type Fit,
  type Rect,
  type Size,
} from '@/core/layout/comparison-geometry';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { wipeBox } from '@/core/layout/comparison-wipe-options';
import { classifyLayoutSource } from '@/core/layout/sources';
import { fmt } from '@/core/motion/hermite';
import { cover, type LayoutEnv } from './layout-env';
import { labelFilters, labelFontFile } from './layout-labels';
import {
  coverFit,
  focusPlan,
  spotlightFilters,
  SUPERSAMPLE,
  type FocusPlan,
  type PanePlace,
} from './layout-comparison-focus';
import { followMarks } from './layout-comparison-marks';
import { followPlan, followsPointer } from './layout-comparison-camera-follow';
import { redactedLegs, skippedPane } from './layout-comparison-redact';
import { roundedChains, type PaneBuild } from './layout-comparison-corners';
import { assertWipeable, wipePlaced } from './layout-comparison-wipe';
import { PLAYS_PLAIN, paneCursorLegs, playsAfter } from './layout-comparison-cursor';
import { slowmoFilter } from './layout-comparison-slowmo';

const P = 'cmp_';
const LETTERBOX = '#000000';
const BORDER = '#323337';

type Pane = ComparisonLayout['panes'][number];

/** What the pane geometry reads of the host: the frame, the probed capture sizes and the build's filters. */
export type PlaceEnv = Pick<LayoutEnv, 'width' | 'height' | 'fps' | 'sizes' | 'missing'>;

function knownSize(pane: Pane, index: number, env: PlaceEnv): Size | null {
  const probed = env.sizes?.[index];

  if (probed) return probed;

  if (pane.size === undefined) return null;

  return { w: pane.size[0], h: pane.size[1] };
}

function fitFilters(pane: Pane, size: Size | null, rect: Rect, fit: Fit | null, letterbox: string): Filter[] {
  if (pane.fit === 'cover') return cover(rect.w, rect.h);

  if (!fit || !size) {
    return [
      { type: 'scale', value: `${rect.w}:${rect.h}:force_original_aspect_ratio=decrease:force_divisible_by=2` },
      { type: 'setsar', value: '1' },
      { type: 'pad', value: `${rect.w}:${rect.h}:(ow-iw)/2:(oh-ih)/2:${letterbox}` },
    ];
  }

  return [
    { type: 'scale', value: `${fit.w}:${fit.h}:flags=lanczos` },
    { type: 'setsar', value: '1' },
    { type: 'pad', value: `${rect.w}:${rect.h}:${fit.x}:${fit.y}:${letterbox}` },
  ];
}

function holdFilters(layout: ComparisonLayout, env: LayoutEnv): Filter[] {
  if (!layout.hold) return [];

  const { holdFrames, holdStartFrame } = comparisonTimeline(layout, env.fps);

  if (env.missing?.has('loop')) return [];

  return [
    // start+1: FFmpeg's loop freezes the frame just before `start` (same on 6.0 and 9.0), and hold.at is that frame.
    { type: 'loop', value: `loop=${holdFrames}:size=1:start=${holdStartFrame + 1}` },
    { type: 'setpts', value: `N/(${env.fps}*TB)` },
  ];
}

interface PaneContext {
  layout: ComparisonLayout;
  index: number;
  rect: Rect;
  env: LayoutEnv;
  place: PanePlace;
  plan: FocusPlan | null;
  note: (message: string) => void;
}

function trimFilters({ layout, index }: PaneContext): Filter[] {
  return [
    { type: 'trim', value: `start=${fmt(layout.panes[index].trim?.from ?? 0)}:duration=${fmt(layout.duration)}` },
    { type: 'setpts', value: 'PTS-STARTPTS' },
  ];
}

// The fit at the supersampled size of a pane that zooms whole: scale, then pad with the letterbox.
function supersampledFit(fit: Fit, rect: Rect, letterbox: string): Filter[] {
  const [k, w, h] = [SUPERSAMPLE, fit.w, fit.h];

  return [
    { type: 'scale', value: `${k * w}:${k * h}:flags=lanczos` },
    { type: 'setsar', value: '1' },
    { type: 'pad', value: `${k * rect.w}:${k * rect.h}:${k * fit.x}:${k * fit.y}:${letterbox}` },
  ];
}

// `motion` is the pass with the slow-motion beat, the hold and the focus zoom; the overview pass is plain. `drawn`:
// the cursor's chain already slowed the capture and resampled it to the section rate.
function bodyFilters(ctx: PaneContext, motion: boolean, drawn: boolean): Filter[] {
  const { layout, index, rect, env, place, plan, note } = ctx;
  const letterbox = env.color(layout.geometry?.letterbox ?? LETTERBOX);
  const fps: Filter[] = drawn ? [] : [{ type: 'fps', value: String(env.fps) }];
  const fitted = fitFilters(layout.panes[index], place.size, rect, place.cover ? null : place.fit, letterbox);

  if (!motion) return [...fps, ...fitted];

  const marks = followMarks(layout, place, plan, env, note);
  const slowed = [...(drawn ? [] : slowmoFilter(layout)), ...fps];

  if (!plan) return [...slowed, ...fitted, ...holdFilters(layout, env), ...marks];

  const held = [...slowed, ...holdFilters(layout, env)];

  if (plan.frame === 'pane' && place.fit) {
    return [...held, ...supersampledFit(place.fit, rect, letterbox), ...marks, ...plan.filters];
  }

  // The push reads the section clock, so the hold comes first; the pad puts the zoomed pane back in its box.
  const pad = fitted.at(-1) as Filter;
  const [supersample, ...push] = plan.filters;

  return [...held, supersample, ...marks, ...push, pad];
}

function overviewWanted(ctx: PaneContext): boolean {
  const { layout, env } = ctx;

  if (layout.focus?.mode !== 'overview-then-focus') return false;

  return env.missing?.has('split') !== true && env.missing?.has('concat') !== true;
}

// The pane's redaction (when it has one) is the first node of its chain, before trim, slow motion, fit, zoom and hold.
function paneLegs(ctx: PaneContext, label: string, out: string): FilterGraphChain[] {
  const { layout, index, env } = ctx;

  // A redaction clamps to the probed capture, never to the size an author declared.
  return redactedLegs({ layout, index, size: env.sizes?.[index] ?? null, env }, label, (picture) =>
    bodyLegs(ctx, picture, out)
  );
}

// With a cursor, its chain trims the capture, slows it and draws it first (layout-comparison-cursor.ts); the body then
// reads it already trimmed, slowed and at the section rate.
function bodyLegs(ctx: PaneContext, label: string, out: string): FilterGraphChain[] {
  if (overviewWanted(ctx)) return overviewLegs(ctx, label, out);

  const cursor = paneCursorLegs(ctx.layout, ctx.place, ctx.env, label, { motion: true });

  const filters = cursor ? bodyFilters(ctx, true, true) : [...trimFilters(ctx), ...bodyFilters(ctx, true, false)];

  return [...(cursor?.chains ?? []), { inputs: [cursor?.out ?? label], filters, outputs: [out] }];
}

// Under slow motion an overview's two passes each draw the cursor, since it is drawn after the slow motion only the
// second pass has: the capture is split first, and each pass trims (and the second slows) its own copy.
function slowedPassLegs(ctx: PaneContext, label: string, passes: string[]): FilterGraphChain[] | null {
  const [raw, slow] = [`${P}s${ctx.index}c`, `${P}s${ctx.index}d`];
  const playsAt = playsAfter(ctx.layout.duration);
  const focused = paneCursorLegs(ctx.layout, ctx.place, ctx.env, slow, { motion: true, playsAt });
  const plain =
    focused &&
    paneCursorLegs(ctx.layout, ctx.place, ctx.env, raw, { motion: false, tag: 'o', quiet: true, playsAt: PLAYS_PLAIN });

  if (!focused || !plain) return null;

  return [
    { inputs: [label], filters: [{ type: 'split', value: '2' }], outputs: [raw, slow] },
    ...plain.chains,
    ...focused.chains,
    { inputs: [plain.out], filters: bodyFilters(ctx, false, true), outputs: [passes[0]] },
    { inputs: [focused.out], filters: bodyFilters(ctx, true, true), outputs: [passes[1]] },
  ];
}

// The trimmed capture plays twice: once plain, then once with the slow motion, the hold and the zoom. A cursor is drawn
// once, before the split, or under slow motion once on each pass.
function overviewLegs(ctx: PaneContext, label: string, out: string): FilterGraphChain[] {
  const [one, two, plain, focused] = ['a', 'b', 'o', 'f'].map((tag) => `${P}s${ctx.index}${tag}`);
  const concat: FilterGraphChain = {
    inputs: [plain, focused],
    filters: [{ type: 'concat', value: 'n=2:v=1:a=0' }],
    outputs: [out],
  };
  const slowed = ctx.layout.slowmo ? slowedPassLegs(ctx, label, [plain, focused]) : null;

  if (slowed) return [...slowed, concat];

  // One drawing feeds both passes: the capture plays plain, then again with the hold.
  const playsAt = [...PLAYS_PLAIN, ...playsAfter(ctx.layout.duration)];
  const cursor = ctx.layout.slowmo
    ? null
    : paneCursorLegs(ctx.layout, ctx.place, ctx.env, label, { motion: true, playsAt });
  const drawn = cursor !== null;

  return [
    ...(cursor?.chains ?? []),
    {
      inputs: [cursor?.out ?? label],
      filters: [...(drawn ? [] : trimFilters(ctx)), { type: 'split', value: '2' }],
      outputs: [one, two],
    },
    { inputs: [one], filters: bodyFilters(ctx, false, drawn), outputs: [plain] },
    { inputs: [two], filters: bodyFilters(ctx, true, drawn), outputs: [focused] },
    concat,
  ];
}

// `round` is off on a wipe, which rounds the composed pane once (overlay drops alpha).
function paneChains(ctx: PaneContext, round: boolean): PaneBuild | null {
  const { layout, index, rect, env } = ctx;
  const pane = layout.panes[index];
  const source = classifyLayoutSource(pane.source, env.sections, env.self, env.bindings);
  const label = source?.kind === 'media' ? env.input(`cmp_${index}`, { url: source.url, still: source.still }) : null;

  if (!label) return skippedPane(layout, index);

  const radius = pane.radius ?? 0;

  if (round && radius > 0 && env.missing?.has('alphamerge') !== true) {
    return roundedChains({ radius, rect, tag: index }, paneLegs(ctx, label, `${P}q${index}`), env);
  }

  return { chains: paneLegs(ctx, label, `${P}p${index}`), pad: `${P}p${index}` };
}

function placeOf(layout: ComparisonLayout, index: number, rects: Rect[], env: PlaceEnv): PanePlace {
  const pane = layout.panes[index];
  const size = knownSize(pane, index, env);
  const cover = pane.fit === 'cover';
  const rect = rects[index];
  const fitter = cover ? coverFit : containFit;

  return { index, rect, origin: rects[0], size, fit: size ? fitter(size, rect) : null, cover, accent: pane.accent };
}

function paneContexts(layout: ComparisonLayout, rects: Rect[], env: LayoutEnv, notes: Set<string>): PaneContext[] {
  function note(message: string) {
    notes.add(message);
  }

  return rects.map((rect, index) => {
    const place = placeOf(layout, index, rects, env);

    const plan = followPlan(layout, place, env, note) ?? focusPlan(layout, place, env, note);

    return { layout, index, rect, env, place, plan, note };
  });
}

/** Where each pane sits on the frame and how its capture is fitted into it. */
export function comparisonPlaces(layout: ComparisonLayout, env: PlaceEnv): PanePlace[] {
  const frame = { w: env.width, h: env.height };
  const sizes = layout.panes.map((pane, index) => knownSize(pane, index, env));
  const rects = comparisonRects(layout, frame, comparisonOrientation(layout, sizes, frame));

  return rects.map((_, index) => placeOf(layout, index, rects, env));
}

// A square border just outside each pane, under the labels: `geometry.border` px at 1280 wide, at least 1.
function borderFilters(layout: ComparisonLayout, rects: Rect[], env: LayoutEnv): Filter[] {
  const border = layout.geometry?.border ?? 0;

  if (border <= 0 || env.missing?.has('drawbox')) return [];

  const t = Math.max(1, Math.round((border * Math.max(env.width, env.height)) / 1280));
  const color = env.color(layout.geometry?.borderColor ?? BORDER);
  // A wipe's two panes share one rect: one border.
  const framed = layout.reveal === 'wipe' ? rects.slice(0, 1) : rects;

  return framed.map((rect) => ({
    type: 'drawbox',
    value: `x=${rect.x - t}:y=${rect.y - t}:w=${rect.w + 2 * t}:h=${rect.h + 2 * t}:color=${color}:t=${t}`,
  }));
}

function ignore(note: string): string {
  return note;
}

/** Px a mapped capture rect keeps clear of its pane edge, so a stroke around it is not cut off. */
const GRAPHIC_CLEARANCE = 8;

/**
 * A rectangle of a capture on the output frame: through the pane fit and, when the layout zooms, the zoomed
 * view (a graphic is drawn for the held, zoomed picture). Null when the capture size is unknown.
 */
export function mapCaptureRect(
  layout: ComparisonLayout,
  target: { pane: 0 | 1; rect: readonly [number, number, number, number]; inset?: number; clearance?: number },
  env: PlaceEnv
): Rect | null {
  const places = comparisonPlaces(layout, env);
  const place = places[target.pane];

  if (!place.fit) return null;

  // A camera that follows the pointer shows the whole capture through the hold, where the graphics are drawn.
  const view = followsPointer(layout) ? null : (focusPlan(layout, place, env, ignore)?.view ?? null);
  const [x, y, w, h] = target.rect;

  const mapped = mapSourceRect({ x, y, w, h }, place.fit, place.rect, view, target.inset ?? GRAPHIC_CLEARANCE);

  // `inset` is paneInset + clearance: the frame runs past its pane when paneInset itself is negative.
  const paneInset = target.inset === undefined ? 0 : target.inset - (target.clearance ?? 0);

  return paneInset < 0 ? keepOutOfGap(mapped, place.rect, places[1 - target.pane].rect, target.clearance ?? 0) : mapped;
}

function gapLow(own: number, their: number, theirSize: number, clearance: number): number {
  return their + theirSize <= own ? Math.ceil((own + their + theirSize) / 2) + clearance : -Infinity;
}

function gapHigh(own: number, size: number, their: number, clearance: number): number {
  return their >= own + size ? Math.floor((own + size + their) / 2) - clearance : Infinity;
}

// A frame that runs past its pane stops at the middle of the gap to the other pane (`clearance` is added to the rect).
function keepOutOfGap(rect: Rect, pane: Rect, other: Rect, clearance: number): Rect {
  const left = Math.max(rect.x, gapLow(pane.x, other.x, other.w, clearance));
  const top = Math.max(rect.y, gapLow(pane.y, other.y, other.h, clearance));
  const right = Math.min(rect.x + rect.w, gapHigh(pane.x, pane.w, other.x, clearance));
  const bottom = Math.min(rect.y + rect.h, gapHigh(pane.y, pane.h, other.y, clearance));

  return { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) };
}

// Where a wipe runs: the fitted capture both panes share, or the whole pane when a pane covers it, has no known
// fit, or zooms its letterbox with the capture (focus frame "pane").
function wipeArea(contexts: PaneContext[]): Rect {
  const [first, second] = contexts.map((ctx) => ctx.place);
  const fit = first.fit;
  const shared = fit !== null && JSON.stringify(fit) === JSON.stringify(second.fit);
  const whole = !shared || contexts.some((ctx) => ctx.place.cover || ctx.plan?.frame === 'pane');

  return wipeBox(contexts[0].rect, fit, whole);
}

// Each pane's build at its place; a wipe composes both panes into one, placed once (one spotlight, one border).
function placedPanes(layout: ComparisonLayout, contexts: PaneContext[], env: LayoutEnv) {
  const wipe = layout.reveal === 'wipe';

  if (wipe) assertWipeable(layout, env.sizes);

  const builds = contexts.map((ctx) => paneChains(ctx, !wipe));
  const missingPanes = builds.flatMap((build, index) => (build ? [] : [index]));

  if (missingPanes.length === builds.length) {
    throw new Error('[comparison] neither pane resolves to a capture: name two media paths or --video bindings');
  }

  if (missingPanes.length > 0) {
    env.warn?.(`[comparison_pane_skipped] pane ${missingPanes.join(', ')} has no usable capture input; left empty`);
  }

  if (!wipe) return builds.flatMap((build, index) => (build ? [{ build, ctx: contexts[index] }] : []));

  const letterbox = env.color(layout.geometry?.letterbox ?? LETTERBOX);

  return wipePlaced(builds, contexts, { layout, rect: contexts[0].rect, box: wipeArea(contexts), env, letterbox });
}

/** The comparison layout as a sub-graph: the section frame in, the composed frame out. */
export function comparisonGraph(layout: ComparisonLayout, env: LayoutEnv): FilterGraphChain[] {
  const frame = { w: env.width, h: env.height };
  const notes = new Set<string>();

  if (layout.hold && env.missing?.has('loop')) {
    env.warn?.('[comparison_hold_unavailable] loop is absent from this FFmpeg build; the last frame holds instead');
  }

  const sizes = layout.panes.map((pane, index) => knownSize(pane, index, env));
  const orientation = comparisonOrientation(layout, sizes, frame);
  const rects = comparisonRects(layout, frame, orientation);
  const placed = placedPanes(layout, paneContexts(layout, rects, env, notes), env);
  const veils = spotlightFilters(
    layout,
    placed.map(({ ctx }) => ctx.place),
    placed.map(({ ctx }) => ctx.plan?.view ?? null),
    env,
    (message) => notes.add(message)
  );
  const labels = labelFilters(layout, rects, { ...env, font: (font) => labelFontFile(font, env.fonts) }, orientation);
  const overlays = placed.map(({ build, ctx }, order): FilterGraphChain => {
    const last = order === placed.length - 1;

    return {
      inputs: [order === 0 ? `${P}c` : `${P}o${order - 1}`, build.pad],
      // The veils and the labels are drawn on the composed frame, after both panes.
      filters: [
        { type: 'overlay', value: `${ctx.rect.x}:${ctx.rect.y}:eof_action=repeat` },
        ...(last ? [...veils, ...borderFilters(layout, rects, env), ...labels] : []),
      ],
      ...(last ? {} : { outputs: [`${P}o${order}`] }),
    };
  });

  for (const message of notes) env.warn?.(message);

  return [
    { filters: [{ type: 'null' }], outputs: [`${P}c`] },
    ...placed.flatMap(({ build }) => build.chains),
    ...overlays,
  ];
}
