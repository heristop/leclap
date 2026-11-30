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
  { id: 'write', from: 0, to: 0.16 },
  { id: 'compile', from: 0.16, to: 0.28 },
  // The render plays the whole video, so it takes the longest stretch of the scroll.
  { id: 'render', from: 0.28, to: 0.7 },
  { id: 'fan', from: 0.7, to: 0.85 },
  { id: 'verify', from: 0.85, to: 1 },
];

export const stageWindow = (id: ConceptStageId): StageWindow => {
  const stage = CONCEPT_STAGES.find((candidate) => candidate.id === id) ?? CONCEPT_STAGES[0];

  return { from: stage.from, to: stage.to };
};

/** How far through a stage `progress` is: 0 as it begins, 1 as it ends, below 0 before it and above 1 after it. */
export const stageShare = (progress: number, id: ConceptStageId): number => {
  const { from, to } = stageWindow(id);

  return (progress - from) / (to - from);
};

/**
 * The video's cursor as the page reads it (`--clip`): the share played while it plays, -1 before and after, so a
 * still diagram never shows a section as playing.
 */
export const clipCursor = (share: number): number => (share >= 0 && share <= 1 ? share : -1);

/** Each section's place on the video, as a share of its length. */
export const sectionWindows = (sections: readonly { at: number; duration: number }[], length: number): StageWindow[] =>
  sections.map(({ at, duration }) => ({ from: at / length, to: (at + duration) / length }));

const indentOf = (line: string) => line.length - line.trimStart().length;

/** The lines one section of the excerpt spans: from the brace that opens it to the line that closes it. */
const sectionSpan = (lines: readonly string[], name: string): StageWindow | null => {
  const named = lines.findIndex((line) => line.includes(`"name": "${name}"`));

  if (named < 0) return null;

  const from = lines.findLastIndex((line, index) => index <= named && line.trimStart().startsWith('{'));
  const indent = indentOf(lines[from]);
  const close = lines.findIndex((line, index) => index > from && indentOf(line) === indent);

  return { from, to: close < 0 ? lines.length - 1 : close };
};

/** For every line of the excerpt, the index (in `names`) of the section it belongs to, or null. */
export const lineSections = (lines: readonly string[], names: readonly string[]): (number | null)[] => {
  const spans = names.map((name) => sectionSpan(lines, name));

  return lines.map((_, index) => {
    const found = spans.findIndex((span) => span !== null && index >= span.from && index <= span.to);

    return found < 0 ? null : found;
  });
};

/**
 * For every line of the excerpt, the stretch of the video its music plays, as a share of its length, or null. The
 * `music`, `audio` and `musicVolume` lines play the whole video; the automation's keys light with the ramp they draw (the first two
 * while the music fades in, the last two while it fades out).
 */
export const audioLineWindows = (
  lines: readonly string[],
  { length, fadeIn, fadeOut }: { length: number; fadeIn: number; fadeOut: number }
): (StageWindow | null)[] => {
  const whole = { from: 0, to: 1 };
  const ramps = [
    { from: 0, to: fadeIn / length },
    { from: 1 - fadeOut / length, to: 1 },
  ];
  const keysFrom = lines.findIndex((line) => line.includes('"automation"'));
  const keysTo = lines.findIndex((line, index) => index > keysFrom && line.trimStart().startsWith(']'));

  return lines.map((line, index) => {
    if (['"music"', '"audio"', '"musicVolume"'].some((key) => line.includes(key))) return whole;

    if (keysFrom < 0 || index <= keysFrom || index >= keysTo) return null;

    return ramps[Math.floor((index - keysFrom - 1) / 2)] ?? null;
  });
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
