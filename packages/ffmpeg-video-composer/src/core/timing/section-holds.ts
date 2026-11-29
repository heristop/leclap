// Where each comparison hold sits in output time: the one place the poster, the preview and the per-section
// snapshot read it from. Read the descriptor AFTER repeat expansion and comparison durations, so a repeated
// comparison counts as real sections.
import { comparisonHoldSpan } from '../layout/comparison-timeline';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { videoTimeline, type VideoTimeline } from './video-timeline';

export interface SectionHold {
  /** The section name. */
  section: string;
  /** The section's place in the timeline: two sections may share a name. */
  index: number;
  /** Output seconds of the first and last frame of the hold. */
  from: number;
  to: number;
}

type Bag = Record<string, unknown>;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The output fps of a descriptor: `global.fps`, else 30. */
export function fpsOf(descriptor: unknown): number {
  const fps = isBag(descriptor) && isBag(descriptor.global) ? descriptor.global.fps : undefined;

  return typeof fps === 'number' && fps > 0 ? fps : 30;
}

/** The hold of every comparison section that has one, in video order. */
export function sectionHolds(descriptor: unknown, timeline: VideoTimeline = videoTimeline(descriptor)): SectionHold[] {
  const sections: unknown[] = isBag(descriptor) && Array.isArray(descriptor.sections) ? descriptor.sections : [];
  const fps = fpsOf(descriptor);

  return timeline.sections.flatMap((placed) => {
    const raw = sections[placed.index];
    const layout = isBag(raw) && isBag(raw.layout) ? raw.layout : undefined;
    const span = layout?.type === 'comparison' ? comparisonHoldSpan(layout as unknown as ComparisonLayout, fps) : null;

    if (!span) return [];

    return [{ section: placed.name, index: placed.index, from: placed.start + span.from, to: placed.start + span.to }];
  });
}
