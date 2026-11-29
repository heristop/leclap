// The concept moment's scroll maths, pure so it unit-tests without a page. One progress, 0..1, drives the
// whole gesture: the template is written, compiled into a timeline, rendered, fanned out into its formats and
// verified. The stage windows below are the single source of the choreography: the component hands them to
// the CSS as custom properties, and the CSS turns the shared `--p` into each element's local progress, so the
// scroll-driven timeline and the JavaScript fallback can never disagree about where a stage starts.
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';

export type ConceptStageId = 'write' | 'compile' | 'render' | 'fan' | 'verify';

export interface StageWindow {
  from: number;
  to: number;
}

export const CONCEPT_STAGES: readonly ({ id: ConceptStageId } & StageWindow)[] = [
  { id: 'write', from: 0, to: 0.24 },
  { id: 'compile', from: 0.24, to: 0.44 },
  { id: 'render', from: 0.44, to: 0.62 },
  { id: 'fan', from: 0.62, to: 0.82 },
  { id: 'verify', from: 0.82, to: 1 },
];

export const stageWindow = (id: ConceptStageId): StageWindow => {
  const stage = CONCEPT_STAGES.find((candidate) => candidate.id === id) ?? CONCEPT_STAGES[0];

  return { from: stage.from, to: stage.to };
};

/** The stage a progress falls in; past either end, the nearest one. */
export const stageAt = (progress: number): ConceptStageId => {
  const found = CONCEPT_STAGES.find(({ to }) => progress < to);

  return (found ?? CONCEPT_STAGES.at(-1) ?? CONCEPT_STAGES[0]).id;
};

/**
 * Progress through a pinned track: 0 while its top is below the sticky line, then the share of its extra
 * height scrolled past, 1 once its stage is about to leave. A track no taller than the viewport is complete.
 */
export const pinnedProgress = (
  { top, height }: { top: number; height: number },
  viewport: number,
  stickyTop = 0
): number => {
  const travel = height - (viewport - stickyTop);

  if (travel <= 0) return 1;

  return clamp01((stickyTop - top) / travel);
};

/**
 * A block that scrolls with the page (the stacked layout on a phone) plays its own stage as it enters: its
 * progress runs through `window` from the moment its top crosses the bottom of the viewport until it is
 * fully on screen (or, taller than the viewport, until its top reaches the top). CSS says the same with
 * `animation-range: entry 0% contain 0%`.
 */
export const blockProgress = (
  { top, height }: { top: number; height: number },
  viewport: number,
  window: StageWindow
): number => {
  if (viewport <= 0) return window.to;

  const t = clamp01((viewport - top) / Math.min(height, viewport));

  return window.from + t * (window.to - window.from);
};

/** Each line of the excerpt takes this many line-slots to land, so a few are always arriving at once. */
const LINE_SPAN = 4;

/** The window line `index` of `count` lands in, staggered across the write stage. */
export const lineWindow = (index: number, count: number): StageWindow => {
  const { from, to } = stageWindow('write');
  const slot = (to - from) / (count - 1 + LINE_SPAN);

  return { from: from + index * slot, to: from + (index + LINE_SPAN) * slot };
};

/** The blocks of the stacked layout; the frames block holds both the render and the fan-out. */
export type ConceptBlockId = 'write' | 'compile' | 'frames' | 'verify';

/** The share of the gesture a stacked block plays as it rises. */
export const blockWindow = (id: ConceptBlockId): StageWindow => {
  if (id === 'frames') return { from: stageWindow('render').from, to: stageWindow('fan').to };

  return stageWindow(id);
};
