// A cursor made from a walkthrough's focus steps, for a capture recorded without a pointer track: it glides to each
// step's region, clicks it and rests. Pure and deterministic: the steps, the capture size and the clip length in, a
// track (capture pixels, the capture's own clock) out. Only the endpoints are written: the plan that draws it
// (layout-cursor-plan.ts) already eases the glide into each press, smooths and simplifies it.

import type { CursorEvent, CursorTrack } from './cursor-track';

export interface SynthesisStep {
  /** Section seconds where the step starts. */
  at: number;
  /** The region, in capture pixels; none leaves the cursor where it is. */
  rect?: { x: number; y: number; w: number; h: number };
}

export interface SynthesisInput {
  steps: readonly SynthesisStep[];
  size: { w: number; h: number };
  /** Seconds of the clip the cursor plays over. */
  duration: number;
  /** Seconds of the capture skipped before the clip: the track is on the capture's clock. */
  trimFrom: number;
  /** Name the page cursor (arrow while it glides, hand over a region), for `follow: "page"`. */
  hand: boolean;
}

/** Where in a region the cursor rests: 40% across, 45% down, a little above and left of centre so the label shows. */
export const SYNTH_ACROSS = 0.4;
export const SYNTH_DOWN = 0.45;
/** Seconds a glide lasts, and how long after the step's `at` it lands. */
export const SYNTH_GLIDE = 0.6;
export const SYNTH_LAND = 0.15;
/** The shortest glide worth drawing, and the seconds the button stays down. */
export const SYNTH_MIN_GLIDE = 0.1;
export const SYNTH_PRESS = 0.12;
/** Slack on the time comparisons, so a click that fits exactly is kept despite float rounding. */
const EPSILON = 1e-9;

interface Point {
  x: number;
  y: number;
}

/** One glide to a region: from `start` (held at the previous place until then) to `land`, then a click or not. */
interface Leg {
  start: number;
  land: number;
  to: Point;
  held: boolean;
  press: boolean;
}

type Kind = 'arrow' | 'hand' | undefined;

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

function targetOf(rect: NonNullable<SynthesisStep['rect']>, size: SynthesisInput['size']): Point {
  return { x: clamp(rect.x + rect.w * SYNTH_ACROSS, size.w), y: clamp(rect.y + rect.h * SYNTH_DOWN, size.h) };
}

// The glides the steps allow, in order: a step needs a region, room before the clip ends and a glide of at least
// SYNTH_MIN_GLIDE after the previous click came up; it clicks only when the click fits before the next step.
function legsOf(steps: readonly SynthesisStep[], size: SynthesisInput['size'], duration: number): Leg[] {
  const legs: Leg[] = [];
  let free = 0;

  for (const [index, step] of steps.entries()) {
    const land = step.at + SYNTH_LAND;
    const start = Math.max(land - SYNTH_GLIDE, free);

    if (!step.rect || land > duration + EPSILON || land - start < SYNTH_MIN_GLIDE - EPSILON) continue;

    const press = land + SYNTH_PRESS <= Math.min(duration, steps[index + 1]?.at ?? duration) + EPSILON;

    legs.push({ start, land, to: targetOf(step.rect, size), held: start > free, press });
    free = press ? land + SYNTH_PRESS : land;
  }

  return legs;
}

function eventAt(t: number, at: Point, type: CursorEvent['type'], kind: Kind): CursorEvent {
  const event: CursorEvent = { t, x: round6(at.x), y: round6(at.y), type };

  return kind ? { ...event, kind } : event;
}

function eventsOf(legs: readonly Leg[], begin: Point, hand: boolean): CursorEvent[] {
  const [gliding, over]: [Kind, Kind] = hand ? ['arrow', 'hand'] : [undefined, undefined];
  const events = [eventAt(0, begin, 'move', gliding)];
  let at = begin;

  for (const leg of legs) {
    if (leg.held) events.push(eventAt(leg.start, at, 'move', gliding));

    at = leg.to;

    if (!leg.press) {
      events.push(eventAt(leg.land, at, 'move', over));
      continue;
    }

    events.push(eventAt(leg.land, at, 'down', over), eventAt(leg.land + SYNTH_PRESS, at, 'up', over));
  }

  return events;
}

/** The cursor's track for the focus steps (a step without a region leaves it in place). */
export function synthesizeCursorTrack(input: SynthesisInput): CursorTrack {
  const { size, duration, trimFrom } = input;
  const steps = [...input.steps].sort((a, b) => a.at - b.at);
  const first = steps[0]?.rect;
  const begin = first
    ? { x: clamp(first.x + first.w / 2, size.w), y: clamp(first.y + first.h / 2, size.h) }
    : { x: size.w / 2, y: size.h / 2 };
  const events = eventsOf(legsOf(steps, size, duration), begin, input.hand);

  return {
    version: 1,
    size: [size.w, size.h],
    events: events.map((event) => ({ ...event, t: round6(event.t + trimFrom) })),
  };
}
