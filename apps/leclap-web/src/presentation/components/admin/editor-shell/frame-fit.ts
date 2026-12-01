import type { CSSProperties } from 'react';
import { isNamedFormat, parseAspect } from 'ffmpeg-video-composer/src/core/aspect.ts';
import type { FrameFormat, FrameKey } from '../templateEditorModel';

// The monitor frame at the output's exact aspect, as large as the stage allows on BOTH axes: the stage is a
// size container and the frame's width is min(stage width, stage height × aspect), its height following
// from aspect-ratio. Capping only one axis (w-full + max-h-full) let a short stage squash the height while
// the width stayed full, so the frame came out wider than 16:9 (and rings drawn on it oval).

/** The stage around the frame: centres it and is the size container the frame measures against. */
export const FRAME_STAGE_CLASS = 'grid h-full place-items-center p-4 sm:p-6 [container-type:size]';

/** The frame's size classes per format (aspect + width fitted to the stage). */
export const FRAME_FIT_CLASS: Record<FrameFormat, string> = {
  landscape: 'aspect-video w-[min(100cqw,calc(100cqh*16/9))]',
  portrait: 'aspect-[9/16] w-[min(100cqw,calc(100cqh*9/16))]',
  square: 'aspect-square w-[min(100cqw,100cqh)]',
  feed: 'aspect-[4/5] w-[min(100cqw,calc(100cqh*4/5))]',
  classic: 'aspect-[4/3] w-[min(100cqw,calc(100cqh*4/3))]',
  cinema: 'aspect-[21/9] w-[min(100cqw,calc(100cqh*21/9))]',
  tall: 'aspect-[2/3] w-[min(100cqw,calc(100cqh*2/3))]',
};

/** A custom `global.aspect` as its reduced "W:H" label and the inline size that draws that ratio; undefined for none or a bad one. */
export function customFrame(aspect: string | undefined): { label: string; style: CSSProperties } | undefined {
  if (aspect === undefined) return undefined;

  const parsed = parseAspect(aspect);

  if (!('ratio' in parsed)) return undefined;

  const { width, height } = parsed.ratio;

  return {
    label: `${String(width)}:${String(height)}`,
    style: {
      aspectRatio: `${String(width)} / ${String(height)}`,
      width: `min(100cqw, calc(100cqh * ${String(width)} / ${String(height)}))`,
    },
  };
}

/** Size classes, inline style and monitor label of the frame: a custom aspect when there is one, else the format's. */
export function frameFit(key: FrameKey, aspect: string | undefined) {
  const custom = customFrame(aspect ?? (isNamedFormat(key) ? undefined : key));

  return {
    className: custom || !isNamedFormat(key) ? '' : FRAME_FIT_CLASS[key],
    style: custom?.style,
    label: custom?.label ?? key,
  };
}

/** The inline box of the authored frame inside the output frame, from the engine's own fit (the whole frame when equal). */
export function authoredBoxStyle(box: { left: number; top: number; width: number; height: number }): CSSProperties {
  const pct = (value: number) => `${String(value * 100)}%`;

  return { left: pct(box.left), top: pct(box.top), width: pct(box.width), height: pct(box.height) };
}

/**
 * The padding box of an element from its border box: what its absolutely positioned children are laid out in.
 * The frame has a hairline border, so measuring its border box would put a drag start or a drop up to a pixel
 * off the children it positions.
 */
export function paddingBoxOf(
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  borderLeft: number,
  borderTop: number
): { left: number; top: number; width: number; height: number } {
  return {
    left: rect.left + borderLeft,
    top: rect.top + borderTop,
    width: rect.width - 2 * borderLeft,
    height: rect.height - 2 * borderTop,
  };
}
