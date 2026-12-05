import { NAMED_CURVES, type CurveFn } from './curves';

// The motion vocabulary of a walkthrough focus, shared by its three styles (highlight, spotlight, zoom). Pure.
// A move (a mark gliding, the camera travelling) eases in and out; an entry decelerates onto its region as the
// mark settles from slightly larger; an exit is shorter than the entry and front-loaded, so the relief comes at
// once. Nothing overshoots.

/** Glides and camera moves, over the step's ramp. */
export const FOCUS_MOVE: CurveFn = NAMED_CURVES['ease-in-out-cubic'];
/** A mark arriving: its alpha and its settle, over the step's ramp. */
export const FOCUS_ENTRY: CurveFn = NAMED_CURVES['ease-out-cubic'];
/** A mark leaving, over FOCUS_EXIT_SHARE of the ramp. */
export function focusExit(p: number): number {
  return 1 - (1 - p) ** 2;
}
/** An exit takes this share of the step's ramp. */
export const FOCUS_EXIT_SHARE = 2 / 3;
/** How far past its region a mark starts (and ends), on every side, as a share of the region's shorter side. */
export const FOCUS_SETTLE = 0.12;
