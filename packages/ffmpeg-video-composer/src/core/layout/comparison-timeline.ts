import { ComparisonLayoutSchema, type ComparisonLayout } from '../../schemas/layout.schemas';
import type { PartialFinding } from '../partial-timing';
import type { Size } from './comparison-geometry';
import { comparisonFrame, paneRects, unusedAnchors, withAnchors } from './comparison-anchors';

export { comparisonFrame, paneRects, placeProbedAnchors } from './comparison-anchors';

// Timeline of the `comparison` section layout: the captures play for `duration` seconds, a slow-motion beat
// stretches part of them, a hold freezes the picture, and `overview-then-focus` plays a whole first pass
// before the zoomed one. `hold.at`, `focus.at` and `focus.until` are read on the focus pass AFTER the
// slow-motion stretch (lineage A behaviour). Graphics on the section use section time: the section gets the
// cue `hold` at `overview + hold.at`, so "cue:hold" lands on the zoomed hold of the focus pass, never on the
// overview. Pure: shared by the lowering and validation.

export interface ComparisonTimeline {
  /** Seconds of the unzoomed first pass (0 unless focus.mode is overview-then-focus). */
  overview: number;
  /** Duration + slow-motion stretch + hold. */
  focus: number;
  /** overview + focus: the section duration. */
  total: number;
  /** span * (1 / factor - 1). */
  slowmoExtra: number;
  /** round(hold.at * fps), on the stretched timeline of the focus pass. */
  holdStartFrame: number;
  /** round(hold.for * fps). */
  holdFrames: number;
  /** Focus-pass time. */
  zoom: { at: number; until: number; ramp: number } | null;
}

const DEFAULT_RAMP = 0.4;

function round(value: number): number {
  return Number(value.toFixed(6));
}

// A zoom with a delay stays inside the hold: it ramps in `delay` seconds after the hold starts and is back out
// when the hold ends. Otherwise it is full from `at` (default the hold start) to `until` (default the hold end);
// without a hold it fills the pass: full one ramp in, leaving one ramp before the end.
function zoomWindow(layout: ComparisonLayout, hold: { start: number; end: number } | undefined, focusSeconds: number) {
  const { focus } = layout;

  if (!focus) return null;

  const ramp = focus.ramp ?? DEFAULT_RAMP;

  if (focus.delay !== undefined && hold) return delayedZoom(hold, focus.delay, ramp);

  const fallback = hold
    ? { at: layout.hold?.at ?? 0, until: hold.end }
    : { at: ramp, until: round(focusSeconds - ramp) };

  return heldZoom(focus, fallback, ramp);
}

function heldZoom(focus: { at?: number; until?: number }, fallback: { at: number; until: number }, ramp: number) {
  return { at: focus.at ?? fallback.at, until: focus.until ?? fallback.until, ramp };
}

function delayedZoom(hold: { start: number; end: number }, delay: number, ramp: number) {
  return { at: round(hold.start + delay + ramp), until: round(hold.end - ramp), ramp };
}

// A still is held from the first frame to the last.
function stillTimeline(duration: number, fps: number): ComparisonTimeline {
  return {
    overview: 0,
    focus: duration,
    total: duration,
    slowmoExtra: 0,
    holdStartFrame: 0,
    holdFrames: Math.round(duration * fps),
    zoom: null,
  };
}

function holds(layout: ComparisonLayout): boolean {
  return layout.hold !== undefined || layout.still !== undefined;
}

export function comparisonTimeline(layout: ComparisonLayout, fps: number): ComparisonTimeline {
  const { duration, hold, focus, slowmo } = layout;

  if (layout.still !== undefined) return stillTimeline(duration, fps);

  const slowmoExtra = slowmo ? round(slowmo.span * (1 / slowmo.factor - 1)) : 0;
  const holdStartFrame = hold ? Math.round(hold.at * fps) : 0;
  const holdFrames = hold ? Math.round(hold.for * fps) : 0;
  const focusSeconds = round(duration + slowmoExtra + holdFrames / fps);
  const overview = focus?.mode === 'overview-then-focus' ? duration : 0;
  const holdEnd = hold ? round((holdStartFrame + holdFrames) / fps) : undefined;

  return {
    overview,
    focus: focusSeconds,
    total: round(overview + focusSeconds),
    slowmoExtra,
    holdStartFrame,
    holdFrames,
    zoom: zoomWindow(
      layout,
      holdEnd === undefined ? undefined : { start: round(holdStartFrame / fps), end: holdEnd },
      focusSeconds
    ),
  };
}

// The hold in section time, on the frames the freeze starts and stops on (hold.at and hold.for round to whole
// frames): the one source for the hold span, the hold cues and the wipe start.
function frameHold(layout: ComparisonLayout, fps: number): { from: number; to: number } {
  const { overview, holdStartFrame, holdFrames } = comparisonTimeline(layout, fps);

  return { from: round(overview + holdStartFrame / fps), to: round(overview + (holdStartFrame + holdFrames) / fps) };
}

/**
 * The hold in section time, overview pass included, on the frames the freeze starts and stops on. The poster, the
 * preview and the per-section snapshot all place a hold with it. A still holds throughout. Null without either.
 */
export function comparisonHoldSpan(layout: ComparisonLayout, fps: number): { from: number; to: number } | null {
  if (!holds(layout)) return null;

  return frameHold(layout, fps);
}

/** Seconds the wipe divider takes to cross the pane by default (`wipe.duration`), at most half the hold. */
export const WIPE_SECONDS = 0.8;

/**
 * The wipe sweep in section time: it starts on the hold's first frame (after the overview pass) and lasts
 * `wipe.duration` (default WIPE_SECONDS), at most half the hold and at least one frame; without a hold it is
 * centred in the focus pass, at most half of it. Null unless `reveal` is `wipe`.
 */
export function comparisonWipe(layout: ComparisonLayout, fps: number): { at: number; duration: number } | null {
  if (layout.reveal !== 'wipe') return null;

  const timeline = comparisonTimeline(layout, fps);
  const frame = 1 / fps;
  const asked = layout.wipe?.duration ?? WIPE_SECONDS;

  if (layout.hold) {
    const duration = round(Math.max(frame, Math.min(asked, timeline.holdFrames / fps / 2)));

    return { at: frameHold(layout, fps).from, duration };
  }

  const duration = round(Math.max(frame, Math.min(asked, timeline.focus / 2)));

  return { at: round(timeline.overview + (timeline.focus - duration) / 2), duration };
}

function isBag(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The cues `hold` and `hold-end`: where the hold starts and ends in section time, after the overview pass, on the
// frames the freeze starts and stops on (hold.at rounds to a whole frame). A wipe adds `wipe-end`, where its sweep
// (comparisonWipe, as the lowering draws it) ends. Each one the section names wins.
function holdCue(section: Record<string, unknown>, layout: ComparisonLayout, fps: number): Record<string, unknown> {
  const cues = isBag(section.cues) ? section.cues : {};
  const wipe = comparisonWipe(layout, fps);
  const swept = wipe ? { 'wipe-end': round(wipe.at + wipe.duration) } : {};

  if (!holds(layout)) return wipe ? { ...section, cues: { ...swept, ...cues } } : section;

  const { from, to } = frameHold(layout, fps);

  return { ...section, cues: { hold: from, 'hold-end': to, ...swept, ...cues } };
}

// Geometry that puts a pane past the frame edge (a large top for the fixed portrait panes): the overflow is cut off.
function offFrame(layout: ComparisonLayout, frame: Size, index: number): PartialFinding[] {
  const past = paneRects(layout, frame).some(
    (rect) => rect.x < 0 || rect.y < 0 || rect.x + rect.w > frame.w || rect.y + rect.h > frame.h
  );

  if (!past) return [];

  return [
    {
      path: `sections[${index}].layout.geometry`,
      code: 'comparison_pane_off_frame',
      message: 'the geometry puts a pane past the edge of the frame; what runs past it is cut off',
      hint: 'Lower geometry.top or geometry.bottom (portrait panes are a fixed size), or shrink the panes.',
    },
  ];
}

/**
 * Writes the derived duration on every comparison section, and the cue `hold` when it holds. An authored
 * `options.duration` that differs from it is overwritten and reported as `comparison_duration_conflict`; an
 * unset or equal one is just set.
 */
export function applyComparisonDurations<T extends { sections?: unknown }>(
  descriptor: T,
  fps: number
): { descriptor: T; findings: PartialFinding[] } {
  if (!Array.isArray(descriptor.sections)) return { descriptor, findings: [] };

  const findings: PartialFinding[] = [];
  const frame = comparisonFrame(descriptor);
  const sections = descriptor.sections.map((section: unknown, index: number) => {
    if (!isBag(section) || !isBag(section.layout) || section.layout.type !== 'comparison') {
      findings.push(...unusedAnchors(section, index));

      return section;
    }

    // A layout the schema refuses (a partial's own file, its placeholders unfilled) is the schema's to report.
    if (!ComparisonLayoutSchema.safeParse(section.layout).success) return section;

    const layout = section.layout as unknown as ComparisonLayout;
    const { total } = comparisonTimeline(layout, fps);
    const options = isBag(section.options) ? section.options : {};
    const authored = options.duration;

    if (typeof authored === 'number' && Math.abs(authored - total) > 1e-6) {
      findings.push({
        path: `sections[${index}].options.duration`,
        code: 'comparison_duration_conflict',
        message: `options.duration ${authored}s differs from the comparison timeline (${total}s); the timeline wins`,
        hint: 'Remove options.duration: a comparison section lasts its captures plus slow motion and hold.',
      });
    }

    findings.push(...offFrame(layout, frame, index));
    const placed = withAnchors(section, layout, { frame, index, findings });

    return { ...holdCue(placed, layout, fps), options: { ...options, duration: total } };
  });

  return { descriptor: { ...descriptor, sections }, findings };
}
