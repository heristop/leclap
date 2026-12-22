// The evidence page's scroll maths, pure so it unit-tests without a page. One progress, 0..1, drives the pinned
// pull request: the diff lands, both captures arrive, the agent writes the template, LeClap renders it and the
// clip plays in the description. The windows below are the choreography's single source: the component hands
// them to the CSS as custom properties (the landing's --a/--b contract, home/scroll-progress.logic.ts), and the clip's time is read from
// the same progress, so the scroll timeline, the frame-loop fallback and the video never disagree.
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';
import type { StageWindow } from '@/presentation/components/home/scroll-progress.logic';

export type EvidenceStageId = 'diff' | 'capture' | 'template' | 'render' | 'play';

export const EVIDENCE_STAGES: readonly ({ id: EvidenceStageId } & StageWindow)[] = [
  { id: 'diff', from: 0, to: 0.16 },
  { id: 'capture', from: 0.16, to: 0.36 },
  { id: 'template', from: 0.36, to: 0.58 },
  { id: 'render', from: 0.58, to: 0.78 },
  { id: 'play', from: 0.78, to: 1 },
];

export const evidenceStageWindow = (id: EvidenceStageId): StageWindow => {
  const stage = EVIDENCE_STAGES.find((candidate) => candidate.id === id) ?? EVIDENCE_STAGES[0];

  return { from: stage.from, to: stage.to };
};

/** The stage a progress falls in; past either end, the nearest one. */
export const evidenceStageAt = (progress: number): EvidenceStageId => {
  const found = EVIDENCE_STAGES.find(({ to }) => progress < to);

  return (found ?? EVIDENCE_STAGES.at(-1) ?? EVIDENCE_STAGES[0]).id;
};

/** A sub-window: the `start..end` share of a stage. */
export const evidencePart = (id: EvidenceStageId, start: number, end: number): StageWindow => {
  const { from, to } = evidenceStageWindow(id);

  return { from: from + (to - from) * start, to: from + (to - from) * end };
};

/**
 * How far through the review clip a progress is: the first frame until the render starts, then the whole clip
 * across the render and the inline player, so scrolling is the render and the finished state is its last frame.
 */
export const clipShare = (progress: number): number => {
  const { from } = evidenceStageWindow('render');

  return clamp01((progress - from) / (1 - from));
};

/** The blocks of the stacked layout (phones, short windows); the last one holds the render and the player. */
export type EvidenceBlockId = 'diff' | 'capture' | 'template' | 'render';

export const evidenceBlockWindow = (id: EvidenceBlockId): StageWindow => {
  if (id === 'render') return { from: evidenceStageWindow('render').from, to: 1 };

  return evidenceStageWindow(id);
};

/** The recordings the highlights are measured on. */
const CAPTURE = { width: 2048, height: 1536 };
/** A ring keeps this share of the frame clear of each edge, so it never runs into the card's rounded border. */
const RING_MARGIN = 0.05;

const percent = (share: number) => `${Number((share * 100).toFixed(2))}%`;

const clampEdge = (start: number, end: number) => ({
  from: Math.max(start, RING_MARGIN),
  to: Math.min(end, 1 - RING_MARGIN),
});

/**
 * A capture's changed area (content.json's `highlight`, in capture pixels) as a box on its thumbnail, in shares
 * of the frame. A highlight that reaches the frame's edge (the after capture's cart drawer sits 44 px from the
 * top) is pulled a margin inside it.
 */
export const ringBox = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => {
  const across = clampEdge(x / CAPTURE.width, (x + w) / CAPTURE.width);
  const down = clampEdge(y / CAPTURE.height, (y + h) / CAPTURE.height);

  return {
    left: percent(across.from),
    top: percent(down.from),
    width: percent(across.to - across.from),
    height: percent(down.to - down.from),
  };
};
