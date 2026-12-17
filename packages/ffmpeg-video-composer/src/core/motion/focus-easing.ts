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

// The spotlight looks (soft, rounded, ring, lift; layout-walkthrough-looks.ts) share the vocabulary above and add
// a longer glide, a shorter release and the settle: a light spring bounce of the region as it arrives.

/** Seconds a spotlight look's hole takes to glide from one region to the next. */
export const FOCUS_GLIDE = 0.5;
/** A look's release takes this share of the step's ramp. */
export const FOCUS_LOOK_EXIT_SHARE = 0.6;
/** Seconds after the dim starts that a region it enters begins to settle. */
export const FOCUS_ARRIVE_DELAY = 0.05;
/** Seconds a settled region takes to come back to its size as the hole glides away. */
export const FOCUS_UNSETTLE = 0.12;
/** The growth of a settled region per unit of `settle`: 1.015 at the rounded look's 0.4. */
export const FOCUS_SETTLE_GAIN = 0.0375;
/** Seconds the settle's spring takes to come to rest. */
export const FOCUS_SETTLE_SPAN = 1;
/** How much larger a ring starts at an entry, before it settles on its region. */
export const FOCUS_RING_SETTLE = 1.04;

// The settle's spring, over FOCUS_SETTLE_SPAN: released with some speed, about 16 % past its rest before it lands (the approved preview's curve).
const SETTLE_DECAY = 7;
const SETTLE_FREQUENCY = 11;
const SETTLE_END = 1 - Math.exp(-SETTLE_DECAY) * Math.cos(SETTLE_FREQUENCY);

/** The settle's progress at p in [0, 1]: from 0, slightly past 1, and exactly 1 at the end. */
export function settleBounce(p: number): number {
  if (p <= 0) return 0;

  if (p >= 1) return 1;

  return (1 - Math.exp(-SETTLE_DECAY * p) * Math.cos(SETTLE_FREQUENCY * p)) / SETTLE_END;
}

/** The scale a region settles to for a look's `settle`. */
export function settleScale(settle: number): number {
  return 1 + FOCUS_SETTLE_GAIN * settle;
}
