import { NAMED_CURVES, springPosition, type CurveFn } from './curves';

// The motion vocabulary of a walkthrough focus, shared by its three styles (highlight, spotlight, zoom). Pure.
// A move (a mark gliding, the camera travelling) eases in and out; an entry decelerates onto its region as the
// mark settles from slightly larger; an exit is shorter than the entry and front-loaded, so the relief comes at
// once. Nothing overshoots, but the camera's optional spring (focusSpring), held under 3 %.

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

/** The camera's spring: the damping ratio of the gentlest one (under 3 % overshoot), and the default (about 1.5 %). */
export const FOCUS_SPRING_MIN_DAMPING = 0.75;
export const FOCUS_SPRING_DAMPING = 0.8;
/** The spring settles to 0.1 % of its travel by the end of the move. */
const SPRING_DECAY = Math.log(1000);

/**
 * A camera move that settles like a spring released at rest: the damped cosine 1 − e^(−ζω0·p)(cos ωd·p + …), with
 * ω0 chosen so its slowest mode decays to 0.1 % over the move, scaled to end exactly on 1. Its overshoot is
 * e^(−πζ/√(1−ζ²)): under 3 % from ζ = 0.75; none from ζ = 1, where it is monotonic.
 */
export function focusSpring(damping: number): CurveFn {
  const rate = damping < 1 ? damping : damping - Math.sqrt(damping * damping - 1);
  const params = { stiffness: (SPRING_DECAY / rate) ** 2, damping: (2 * damping * SPRING_DECAY) / rate };
  const end = springPosition(params, 1);

  return (p) => {
    if (p <= 0) return 0;

    return p >= 1 ? 1 : springPosition(params, p) / end;
  };
}
