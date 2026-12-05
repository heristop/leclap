// The loop of a walkthrough cursor (`loop`): over the clip's last `duration` seconds the cursor glides back to where it
// began, eased like the smoothing spring settles (a critically damped step), so the last frame is the first and the
// clip loops seamlessly. The cursor stays on at both ends; a press inside the glide is left out. A clip shorter than
// twice the glide, or past the followed span, keeps its path, with an advisory.

import type { CursorEvent } from '../../core/cursor/cursor-track';
import type { CursorSample, PressWindow } from '../../core/cursor/cursor-path';
import type { WalkthroughCursor } from '../../schemas/layout-cursor.schemas';
import { findLast } from '../../core/array-compat';
import { fmt } from '../../core/motion/hermite';
import type { LayoutEnv } from './layout-env';

const DEFAULT_GLIDE = 0.6;
/** The spring's stiffness over the glide: settled (within 0.1 %) at its end. */
const SETTLE = 7;

/** The glide back: when it starts, in clip seconds. */
export interface Loop {
  start: number;
}

/** The loop a cursor asks for, or null (with an advisory when the clip cannot take it). */
export function loopOf(cursor: WalkthroughCursor, env: LayoutEnv, span: number): Loop | null {
  if (!cursor.loop) return null;

  const glide = (typeof cursor.loop === 'object' ? cursor.loop.duration : undefined) ?? DEFAULT_GLIDE;
  const reason = skipReason(env.duration, glide, span);

  if (reason) {
    env.warn?.(`[cursor_loop_skipped] walkthrough pane: ${reason}, so the cursor does not glide back`);

    return null;
  }

  return { start: env.duration - glide };
}

// Why the clip cannot take the glide back, or null when it can.
function skipReason(duration: number, glide: number, span: number): string | null {
  if (duration < 2 * glide) {
    return `the clip (${fmt(duration)} s) is shorter than twice the glide back (${fmt(glide)} s)`;
  }

  if (duration > span) return 'the clip is longer than the span the cursor follows';

  return null;
}

// The unscaled critically damped step at v.
function damped(v: number): number {
  return 1 - (1 + SETTLE * v) * Math.exp(-SETTLE * v);
}

// A critically damped step from 0 to 1 over u in [0, 1], scaled so it lands exactly on 1.
function settle(u: number): number {
  return damped(Math.min(1, Math.max(0, u))) / damped(1);
}

/** The samples with the glide back: from where the path is at the start of it to the first sample, at the last. */
export function loopedSamples(samples: readonly CursorSample[], loop: Loop, duration: number): CursorSample[] {
  const from = findLast(samples, (sample) => sample.t <= loop.start) ?? samples[0];
  const home = samples[0];

  return samples.map((sample) => {
    if (sample.t <= loop.start) return sample;

    const p = settle((sample.t - loop.start) / (duration - loop.start));

    return { t: sample.t, x: from.x + (home.x - from.x) * p, y: from.y + (home.y - from.y) * p };
  });
}

/** The presses the glide leaves: those that start before it. */
export function loopedPresses(presses: PressWindow[], loop: Loop | null): PressWindow[] {
  return loop ? presses.filter((press) => press.down < loop.start) : presses;
}

/** The events the cursor's visibility reads: with a loop, a move at the start and across the glide keep it on. */
export function loopedShown(shown: CursorEvent[], loop: Loop | null, duration: number): CursorEvent[] {
  if (!loop) return shown;

  const [first] = shown;
  const stills = [0, loop.start, duration].map((t): CursorEvent => ({ t, x: first.x, y: first.y, type: 'move' }));

  return [...stills, ...shown.filter((event) => event.t > 0)].sort((a, b) => a.t - b.t);
}
