// The bounds of a walkthrough cursor, so a long or busy track costs a bounded graph: the span it follows (the frames an
// opacity track samples), the presses it draws and the rests it fades on, each past its cap with an advisory.

import type { CursorEvent } from '../../core/cursor/cursor-track';
import { visibilityCycles, type PressWindow, type VisibilityOptions } from '../../core/cursor/cursor-path';
import { fmt } from '../../core/motion/hermite';
import { MAX_FRAMES } from './layer-opacity';
import type { LayoutEnv } from './layout-env';

type VisibilityIdle = VisibilityOptions['idle'];

/**
 * Presses drawn per clip at most: each pins two keys of the path (2 x 24 + 2 stays under KEY_MAX), adds two terms to
 * the per-frame press expression and one ripple. Later presses still move the cursor, with no press or ripple.
 */
const MAX_PRESSES = 24;
/** Idle fades drawn per clip at most (each adds enable windows to every opacity level of the cursor). */
const MAX_IDLE_CYCLES = 24;

// The clip time the cursor follows its track over: as many frames as an opacity track samples (layer-opacity.ts),
// less the idle fade after the last event, so that fade still lands inside them.
export function followedSpan(fps: number, idle: VisibilityIdle): number {
  const tail = idle ? idle.after + idle.fade : 0;

  return Math.floor(((MAX_FRAMES - 1) / fps - tail) * fps) / fps;
}

// The events a clip longer than the followed span keeps: those within it, plus the first one past it so the path
// still heads there. Past the span the cursor rests where it stopped (and fades as at any rest when the idle fade is
// on); later events, presses included, are left out, with an advisory. A clip within the span keeps every event.
export function withinSpan(
  events: CursorEvent[],
  span: number,
  env: LayoutEnv
): { events: CursorEvent[]; shown: CursorEvent[] } {
  const shown = events.filter((event) => event.t <= span);

  if (env.duration <= span || shown.length === events.length) return { events, shown: events };

  env.warn?.(
    `[cursor_track_capped] walkthrough pane: the cursor follows its track for the first ${fmt(span)} s (${MAX_FRAMES} frames at ${env.fps} fps); ${events.length - shown.length} later events are left out and it rests where it stopped`
  );

  return { events: events.slice(0, shown.length + 1), shown };
}

// The idle fades kept: each is two enable windows per opacity level. Past the cap the cursor stays on.
export function idleCycles(events: readonly CursorEvent[], idle: VisibilityIdle, env: LayoutEnv): number {
  const cycles = visibilityCycles(events, idle);

  if (cycles > MAX_IDLE_CYCLES) {
    env.warn?.(
      `[cursor_idle_capped] walkthrough pane: the cursor rests ${cycles} times in the clip, the first ${MAX_IDLE_CYCLES} fade out; it stays on after them`
    );
  }

  return MAX_IDLE_CYCLES;
}

export function cappedPresses(presses: PressWindow[], env: LayoutEnv): PressWindow[] {
  if (presses.length <= MAX_PRESSES) return presses;

  env.warn?.(
    `[cursor_presses_capped] walkthrough pane: ${presses.length} clicks in the clip, the first ${MAX_PRESSES} press and ripple; the cursor still moves through the rest`
  );

  return presses.slice(0, MAX_PRESSES);
}
