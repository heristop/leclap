// What a still, a crop and a stack refuse, shared by the lowering (which throws) and validateLayouts (which reports).
// A still shows one frame and a crop one region: neither has a moment to freeze or slow, nor a region to point at.

import type { ComparisonLayout } from '../../schemas/layout.schemas';

export interface StillRefusal {
  code: 'comparison_still_alone' | 'comparison_crop_alone' | 'comparison_stack_wipe';
  message: string;
  hint: string;
}

const POINTERS = ['focus', 'spotlight', 'outline'] as const;
const TIMERS = ['hold', 'slowmo'] as const;

function drawn(layout: ComparisonLayout, keys: ReadonlyArray<keyof ComparisonLayout>): string[] {
  const cursor = layout.panes.some((pane) => pane.cursor !== undefined) ? ['a pane cursor'] : [];
  const wipe = layout.reveal === 'wipe' ? ['reveal: "wipe"'] : [];

  return [...keys.filter((key) => layout[key] !== undefined), ...cursor, ...wipe];
}

function stillRefusal(layout: ComparisonLayout): StillRefusal | undefined {
  const extra = layout.still === undefined ? [] : drawn(layout, [...TIMERS, ...POINTERS]);

  if (extra.length === 0) return undefined;

  return {
    code: 'comparison_still_alone',
    message: `a still shows one frame for the whole section, which leaves nothing for ${extra.join(', ')}`,
    hint: 'Drop still to play the captures, or drop the other keys. A graphics frame can point at a region of a still.',
  };
}

function cropRefusal(layout: ComparisonLayout): StillRefusal | undefined {
  const extra = layout.panes.some((pane) => pane.crop) ? drawn(layout, POINTERS) : [];

  if (extra.length === 0) return undefined;

  return {
    code: 'comparison_crop_alone',
    message: `a cropped pane is a close-up already, and cannot take ${extra.join(', ')}`,
    hint: 'Drop panes[].crop to use them, or keep the crop and show the whole capture in a section of its own.',
  };
}

function stackRefusal(layout: ComparisonLayout): StillRefusal | undefined {
  if (layout.geometry?.arrange !== 'stack' || layout.reveal !== 'wipe') return undefined;

  return {
    code: 'comparison_stack_wipe',
    message: 'a wipe shows both captures in one pane, and geometry.arrange "stack" lays out two',
    hint: 'Drop geometry.arrange, or drop reveal: "wipe".',
  };
}

/** The first thing a still, a crop or a stack cannot be drawn with, or undefined. */
export function closeUpRefusal(layout: ComparisonLayout): StillRefusal | undefined {
  return stillRefusal(layout) ?? cropRefusal(layout) ?? stackRefusal(layout);
}
