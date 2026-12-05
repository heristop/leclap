// Motion blur of a cursor (`motionBlur`): where the cursor moves at or past a threshold (output px per frame), a short
// trail of fading ghost copies follows it, each the cursor a fraction of a frame earlier, drawn under it. The ghosts
// are the cursor leg split and faded once (colorchannelmixer on the sprite, not the picture), each laid by its own
// overlay enabled over the fast windows only. At most MAX_BLUR_WINDOWS windows a clip, each one term of the enable;
// later fast moves are drawn sharp, with an advisory. A frame a later hold freezes gets no trail, so the hold shows
// the cursor sharp.
//
// The speed is read on the canvas at rest: a walkthrough's zoom does not change it (a move fast at rest trails under
// the zoom too), a comparison pane's slow motion does (the cursor is drawn after it).
//
// A ghost shares the cursor's crop, so its quarter-pixel phase is the cursor's, not its own: it can sit up to a pixel
// off its lagged place. A trail only shows on fast moves (12 px a frame by default), where that cannot be seen, and a
// crop per ghost would repeat the whole path expression three more times per skin.

import type { Filter, FilterGraphChain } from '../../core/types';
import type { CursorSample } from '../../core/cursor/cursor-path';
import type { WalkthroughCursor } from '../../schemas/layout-cursor.schemas';
import { fmt } from '../../core/motion/hermite';
import type { CursorEnv } from './layout-cursor-canvas';

/** Output px per frame past which a move leaves a trail. */
export const CURSOR_BLUR_THRESHOLD = 12;
/** Fast windows drawn per clip at most (each adds a term to every ghost's enable). */
const MAX_BLUR_WINDOWS = 24;
/** The ghosts, nearest first: how many frames behind the cursor, and their opacity. */
export const CURSOR_GHOSTS = [
  { lag: 0.25, alpha: 0.45 },
  { lag: 0.5, alpha: 0.25 },
  { lag: 0.75, alpha: 0.12 },
] as const;

export interface BlurWindow {
  from: number;
  to: number;
}

/** The threshold of a cursor's motion blur (output px per frame), or null when it is off. */
export function blurThreshold(cursor: WalkthroughCursor): number | null {
  const blur = cursor.motionBlur;

  if (!blur) return null;

  return (typeof blur === 'object' ? blur.threshold : undefined) ?? CURSOR_BLUR_THRESHOLD;
}

// The segments of the path at or past the threshold, each held until the last ghost has caught up, merged.
function fastWindows(keys: readonly CursorSample[], speed: number, tail: number): BlurWindow[] {
  const windows: BlurWindow[] = [];

  for (let i = 1; i < keys.length; i++) {
    const span = keys[i].t - keys[i - 1].t;
    const distance = Math.hypot(keys[i].x - keys[i - 1].x, keys[i].y - keys[i - 1].y);

    if (span <= 0 || distance / span < speed) continue;

    const last = windows.at(-1);

    if (last && keys[i - 1].t <= last.to) {
      last.to = keys[i].t + tail;
      continue;
    }

    windows.push({ from: keys[i - 1].t, to: keys[i].t + tail });
  }

  return windows;
}

// The windows less the frame a hold freezes (and only that frame), so the held cursor shows no trail.
function unfrozen(windows: BlurWindow[], env: CursorEnv): BlurWindow[] {
  const at = env.freezeAt;

  if (at === undefined) return windows;

  const half = 0.5 / env.fps;

  return windows.flatMap((window) => {
    if (at < window.from || at > window.to) return [window];

    const parts = [
      { from: window.from, to: at - half },
      { from: at + half, to: window.to },
    ];

    return parts.filter((part) => part.to > part.from);
  });
}

/**
 * The fast windows of the path (canvas px, `ratio` canvas px per output px), at most MAX_BLUR_WINDOWS (an advisory
 * past them); none when the blur is off.
 */
export function blurWindows(
  keys: readonly CursorSample[],
  threshold: number | null,
  ratio: number,
  env: CursorEnv
): BlurWindow[] {
  if (threshold === null) return [];

  const tail = (CURSOR_GHOSTS.at(-1)?.lag ?? 0) / env.fps;
  const windows = unfrozen(fastWindows(keys, threshold * ratio * env.fps, tail), env);

  if (windows.length <= MAX_BLUR_WINDOWS) return windows;

  env.warn?.(
    `[cursor_blur_capped] ${env.owner}: the cursor moves fast ${windows.length} times in the clip, the first ${MAX_BLUR_WINDOWS} leave a trail; later fast moves are drawn sharp`
  );

  return windows.slice(0, MAX_BLUR_WINDOWS);
}

/** The enable of the ghosts: on over the fast windows (and the leg's own frames, when it switches). */
export function blurEnable(windows: readonly BlurWindow[], leg: string): string {
  const fast = windows.map((window) => `between(t,${fmt(window.from)},${fmt(window.to)})`).join('+');

  return leg ? `(${leg})*(${fast})` : fast;
}

/** The ghosts' legs: the cursor leg's output split, each copy faded to its ghost's opacity. */
export function ghostLegs(tag: string, env: CursorEnv): { split: Filter; chains: FilterGraphChain[] } {
  const P = env.prefix;

  return {
    split: { type: 'split', value: String(CURSOR_GHOSTS.length + 1) },
    chains: CURSOR_GHOSTS.map((ghost, k) => ({
      inputs: [`${P}g${tag}_${k}`],
      filters: [{ type: 'colorchannelmixer', value: `aa=${fmt(ghost.alpha)}` }],
      outputs: [`${P}ga${tag}_${k}`],
    })),
  };
}

/** The labels the split hands out: the cursor first, then one per ghost. */
export function splitOutputs(cursor: string, tag: string, env: CursorEnv): string[] {
  return [cursor, ...CURSOR_GHOSTS.map((_, k) => `${env.prefix}g${tag}_${k}`)];
}
