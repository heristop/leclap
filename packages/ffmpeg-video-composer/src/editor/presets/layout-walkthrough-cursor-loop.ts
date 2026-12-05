// The loop of a walkthrough cursor (`loop`): over the clip's last `duration` seconds the cursor glides back to where it
// began, eased like the smoothing spring settles (a critically damped step), so the last frame is the first and the
// clip loops seamlessly. The cursor stays on through the whole glide, and with the page cursor the sprite at the
// seam is the first one again; a press still held when the glide starts is cut there, and one that starts in it is
// left out. A clip shorter than twice the glide, or longer than the span the cursor follows, keeps its path, with an
// advisory.

import type { CursorEvent } from '../../core/cursor/cursor-track';
import type { CursorSample, PressWindow } from '../../core/cursor/cursor-path';
import type { WalkthroughCursor } from '../../schemas/layout-cursor.schemas';
import { findLast } from '../../core/array-compat';
import { fmt } from '../../core/motion/hermite';
import { frameAt, type SkinSpan } from './layout-walkthrough-cursor-follow';
import type { CursorEnv } from './layout-cursor-canvas';

const DEFAULT_GLIDE = 0.6;
/** The spring's stiffness over the glide: settled (within 0.1 %) at its end. */
const SETTLE = 7;

/** The glide back: when it starts, in clip seconds. */
export interface Loop {
  start: number;
}

/** The loop a cursor asks for, or null (with an advisory when the clip cannot take it). */
export function loopOf(cursor: WalkthroughCursor, env: CursorEnv, span: number): Loop | null {
  if (!cursor.loop) return null;

  const glide = (typeof cursor.loop === 'object' ? cursor.loop.duration : undefined) ?? DEFAULT_GLIDE;
  const reason = skipReason(env.duration, glide, span);

  if (reason) {
    env.warn?.(`[cursor_loop_skipped] ${env.owner}: ${reason}, so the cursor does not glide back`);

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

/**
 * The presses the glide leaves: those that start before it, a press still held when it starts cut there. `rings`
 * are the presses that came up before it: a cut one draws no ripple, the cursor is gliding away from it.
 */
export function loopedPresses(
  presses: PressWindow[],
  loop: Loop | null
): { presses: PressWindow[]; rings: PressWindow[] } {
  if (!loop) return { presses, rings: presses };

  const kept = presses
    .filter((press) => press.down < loop.start)
    .map((press) => (press.up < loop.start ? press : { ...press, up: loop.start }));

  return { presses: kept, rings: kept.filter((press) => press.up < loop.start) };
}

/** The skins of the page cursor with the loop: from the glide start, the first skin again, so the seam is clean. */
export function loopedSpans(spans: SkinSpan[], loop: Loop | null, fps: number): SkinSpan[] {
  if (!loop) return spans;

  const from = frameAt(loop.start, fps);
  const kept = spans.filter((span) => span.from < from);
  const first = spans[0].skin;

  return (kept.at(-1) as SkinSpan).skin === first ? kept : [...kept, { skin: first, from }];
}

/**
 * The events the cursor's visibility reads: with a loop, a move at the start keeps it on, and the glide is one
 * active stretch, a move at every idle delay across it, so it never rests and fades before the clip ends.
 */
export function loopedShown(
  shown: CursorEvent[],
  loop: Loop | null,
  duration: number,
  idle: { after: number } | null
): CursorEvent[] {
  if (!loop) return shown;

  const [first] = shown;
  const step = idle ? idle.after : duration - loop.start;
  const count = Math.ceil((duration - loop.start) / step - 1e-9);
  const times = [0, ...Array.from({ length: count }, (_, i) => loop.start + i * step), duration];

  return [
    ...times.map((t): CursorEvent => ({ t, x: first.x, y: first.y, type: 'move' })),
    ...shown.filter((event) => event.t > 0),
  ].sort((a, b) => a.t - b.t);
}
