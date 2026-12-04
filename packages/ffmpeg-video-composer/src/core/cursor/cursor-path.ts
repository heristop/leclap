// The cursor's motion, computed at compile time so FFmpeg only sees a short, clean track. Pure.
//
// 1. The recorded events move a target (a pointer stays where it was last moved); a critically damped spring follows
//    it, solved exactly between events, so the cursor glides and never overshoots. `off` follows the recording
//    itself, linearly between events.
// 2. Every press and release is pinned: the cursor eases into the event's position over the PIN window before it
//    (smootherstep, so it arrives at rest instead of snapping) and the spring restarts from there at rest.
// 3. One sample per output frame, then Ramer–Douglas–Peucker in time: the fewest keys whose linear interpolation stays
//    within the tolerance of every sample, the pinned frames always kept.
// 4. Visibility: hidden until just before the first event, faded out after a still spell, back in before the next
//    move. Press windows pair each down with its up.

import type { CursorEvent } from './cursor-track';

export interface CursorSmoothing {
  /** Spring stiffness (s⁻²); critically damped, so its natural frequency is √stiffness. */
  stiffness: number;
}

/** low follows closely, high glides; medium settles in about a third of a second. */
export const CURSOR_SMOOTHING_LEVELS = {
  low: { stiffness: 400 },
  medium: { stiffness: 170 },
  high: { stiffness: 80 },
} as const satisfies Record<string, CursorSmoothing>;

/** Seconds the cursor takes, at least, to ease into a pinned press or release (unless the previous one is closer). */
export const CURSOR_PIN = 0.2;
/** The longest ease into a pin, from the start of the glide that leads to it. */
const CURSOR_PIN_MAX = 0.6;
/** Moves closer than this belong to one glide. */
const MOTION_GAP = 0.1;
/** Seconds the cursor fades back in before the first move after it was hidden. */
export const CURSOR_FADE_IN = 0.15;

export interface CursorSample {
  t: number;
  x: number;
  y: number;
}

export interface PressWindow {
  down: number;
  up: number;
  /** Where the button came up (the end of a drag), where the click ripple grows from. */
  x: number;
  y: number;
}

export interface OpacityKey {
  t: number;
  v: number;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** The events in clip time: `t - from + offset`. */
export function clipEvents(events: readonly CursorEvent[], from: number, offset: number): CursorEvent[] {
  return events.map((event) => ({ ...event, t: round6(event.t - from + offset) }));
}

function smootherstep(p: number): number {
  const q = Math.min(1, Math.max(0, p));

  return q * q * q * (q * (q * 6 - 15) + 10);
}

interface Axis {
  x: number;
  v: number;
}

// The exact critically damped step toward `target` over `dt` seconds.
function springStep(state: Axis, target: number, omega: number, dt: number): Axis {
  const e = state.x - target;
  const decay = Math.exp(-omega * dt);
  const b = state.v + omega * e;

  return { x: target + (e + b * dt) * decay, v: (state.v - omega * b * dt) * decay };
}

interface Pin {
  t: number;
  x: number;
  y: number;
  /** When the ease into it starts. */
  from: number;
}

// When the motion into the event at `index` starts: the first move of the run of moves before it (moves closer than
// MOTION_GAP apart), so the ease is spread over the whole glide instead of its last instant. NaN when no move leads in.
function motionStart(events: readonly CursorEvent[], index: number): number {
  let first = index - 1;

  if (first < 0 || events[first].type !== 'move') return Number.NaN;

  while (first > 0 && events[first - 1].type === 'move' && events[first].t - events[first - 1].t <= MOTION_GAP) {
    first -= 1;
  }

  return events[first].t;
}

function pinsOf(events: readonly CursorEvent[]): Pin[] {
  const pins: Pin[] = [];

  for (const [index, event] of events.entries()) {
    if (event.type === 'move') continue;

    const previous = pins.at(-1)?.t ?? events[0].t;
    const motion = motionStart(events, index);
    const lead = Number.isNaN(motion) ? CURSOR_PIN : Math.min(CURSOR_PIN_MAX, Math.max(CURSOR_PIN, event.t - motion));

    pins.push({ t: event.t, x: event.x, y: event.y, from: Math.max(previous, event.t - lead) });
  }

  return pins;
}

// Linear between events, held before the first and after the last.
function linearAt(events: readonly CursorEvent[], t: number): { x: number; y: number } {
  const next = events.findIndex((event) => event.t > t);

  if (next === -1) return events.at(-1) as CursorEvent;

  if (next === 0) return events[0];

  const [a, b] = [events[next - 1], events[next]];
  const p = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);

  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
}

interface Spring {
  x: Axis;
  y: Axis;
  time: number;
  /** Index of the next event to apply. */
  next: number;
  target: { x: number; y: number };
}

// Advances the spring to `t`, applying every event on the way (a pin restarts it at rest on its position).
function advance(spring: Spring, events: readonly CursorEvent[], t: number, omega: number): void {
  while (spring.time < t) {
    const event: CursorEvent | undefined = spring.next < events.length ? events[spring.next] : undefined;
    const until = event && event.t < t ? Math.max(event.t, spring.time) : t;
    const dt = until - spring.time;

    spring.x = springStep(spring.x, spring.target.x, omega, dt);
    spring.y = springStep(spring.y, spring.target.y, omega, dt);
    spring.time = until;

    if (until === t || !event) break;

    applyEvent(spring, event);
  }

  while (events[spring.next] && events[spring.next].t <= t) applyEvent(spring, events[spring.next]);
}

function applyEvent(spring: Spring, event: CursorEvent): void {
  spring.target = { x: event.x, y: event.y };
  spring.next += 1;

  if (event.type === 'move') return;

  spring.x = { x: event.x, v: 0 };
  spring.y = { x: event.y, v: 0 };
}

// The ease into the next pin after `t`: the share of the pinned position in the output.
function pinned(pins: readonly Pin[], t: number): { pin: Pin; p: number } | null {
  const pin = pins.find((candidate) => candidate.t > t);

  if (!pin || t <= pin.from) return null;

  return { pin, p: smootherstep((t - pin.from) / (pin.t - pin.from)) };
}

export interface SampleOptions {
  fps: number;
  duration: number;
  /** null: follow the recording, linearly between events. */
  smoothing: CursorSmoothing | null;
}

/** One position per output frame, t = n / fps from 0 to the duration, in the events' own units. */
export function cursorSamples(events: readonly CursorEvent[], options: SampleOptions): CursorSample[] {
  const frames = Math.max(0, Math.round(options.duration * options.fps));
  const pins = pinsOf(events);
  const omega = Math.sqrt(options.smoothing?.stiffness ?? 0);
  const first = events[0];
  const spring: Spring = {
    x: { x: first.x, v: 0 },
    y: { x: first.y, v: 0 },
    time: first.t,
    next: 0,
    target: { x: first.x, y: first.y },
  };

  const held = pressWindows(events);

  return Array.from({ length: frames + 1 }, (_, n) => {
    const t = round6(n / options.fps);

    advance(spring, events, t, omega);

    // Without smoothing, and while the button is held (a drag moves the page with the real pointer), the recording.
    if (!options.smoothing || held.some((press) => t >= press.down && t <= press.up)) {
      return { t, ...linearAt(events, t) };
    }

    const raw = { x: spring.x.x, y: spring.y.x };
    const ease = t < first.t ? null : pinned(pins, t);

    if (!ease) return { t, ...raw };

    return { t, x: raw.x + (ease.pin.x - raw.x) * ease.p, y: raw.y + (ease.pin.y - raw.y) * ease.p };
  });
}

/** The position the keys give at `t`: linear between keys, held before the first and after the last. */
export function interpolate(keys: readonly CursorSample[], t: number): { x: number; y: number } {
  return linearAt(
    keys.map((key) => ({ ...key, type: 'move' })),
    t
  );
}

function deviation(samples: readonly CursorSample[], a: number, b: number): { index: number; error: number } {
  const [start, end] = [samples[a], samples[b]];
  let worst = { index: -1, error: 0 };

  for (let i = a + 1; i < b; i++) {
    const p = (samples[i].t - start.t) / (end.t - start.t);
    const error = Math.max(
      Math.abs(start.x + (end.x - start.x) * p - samples[i].x),
      Math.abs(start.y + (end.y - start.y) * p - samples[i].y)
    );

    if (error > worst.error) worst = { index: i, error };
  }

  return worst;
}

// Ramer–Douglas–Peucker between two kept samples, iteratively (no recursion depth on a long clip).
function simplifySpan(samples: readonly CursorSample[], a: number, b: number, tolerance: number): number[] {
  const kept: number[] = [];
  const stack: Array<[number, number]> = [[a, b]];

  while (stack.length > 0) {
    const [from, to] = stack.pop() as [number, number];
    const worst = deviation(samples, from, to);

    if (worst.index === -1 || worst.error <= tolerance) continue;

    kept.push(worst.index);
    stack.push([from, worst.index], [worst.index, to]);
  }

  return kept;
}

/** The fewest samples whose linear interpolation stays within `tolerance` (on x and on y) of every sample. */
export function simplifyTrack(samples: readonly CursorSample[], tolerance: number, keep: readonly number[] = []) {
  if (samples.length <= 2) return [...samples];

  const last = samples.length - 1;
  const forced = samples.flatMap((sample, i) => (keep.some((t) => Math.abs(t - sample.t) < 1e-6) ? [i] : []));
  const anchors = [...new Set([0, ...forced, last])].sort((a, b) => a - b);
  const kept = new Set(anchors);

  for (let i = 1; i < anchors.length; i++) {
    for (const index of simplifySpan(samples, anchors[i - 1], anchors[i], tolerance)) kept.add(index);
  }

  return [...kept].sort((a, b) => a - b).map((index) => samples[index]);
}

export interface KeyBudget {
  tolerance: number;
  /** Keys aimed for: the tolerance loosens (up to 8× its start) while over it. */
  target: number;
  /** Keys never exceeded: the tolerance keeps loosening past 8× until under it. */
  max: number;
  keep?: readonly number[];
}

// The tolerance ladder: start × 1.5^k for k up to LADDER_TOP (about 130×, 65 px from half a pixel). The rung is
// bisected, so a budget costs at most 2 + log2(LADDER_TOP) simplifications however busy the track.
const LADDER_TOP = 12;

function overBudget(count: number, tolerance: number, budget: KeyBudget): boolean {
  return count > budget.max || (count > budget.target && tolerance < budget.tolerance * 8);
}

// Splitting the worst segment until `max` keys: the busiest track keeps its largest moves, never collapsing to its ends.
function worstFirst(samples: readonly CursorSample[], max: number, keep: readonly number[]): CursorSample[] {
  const anchors = simplifyTrack(samples, Number.POSITIVE_INFINITY, keep).map((sample) => samples.indexOf(sample));
  const segments = anchors
    .slice(1)
    .map((to, i) => ({ from: anchors[i], to, worst: deviation(samples, anchors[i], to) }));
  const kept = new Set(anchors);

  while (kept.size < max) {
    const segment = segments.reduce((a, b) => (b.worst.error > a.worst.error ? b : a));

    if (segment.worst.index === -1 || segment.worst.error === 0) break;

    const middle = segment.worst.index;
    kept.add(middle);
    segments.splice(
      segments.indexOf(segment),
      1,
      { from: segment.from, to: middle, worst: deviation(samples, segment.from, middle) },
      { from: middle, to: segment.to, worst: deviation(samples, middle, segment.to) }
    );
  }

  return [...kept].sort((a, b) => a - b).map((index) => samples[index]);
}

// The keys at one tolerance, and whether they fit the budget (or are the forced keys alone).
function atRung(samples: readonly CursorSample[], budget: KeyBudget, tolerance: number, forced: number) {
  const keys = simplifyTrack(samples, tolerance, budget.keep);

  return { keys, fits: !overBudget(keys.length, tolerance, budget) || keys.length <= forced };
}

/**
 * simplifyTrack at the first rung of the tolerance ladder whose keys fit the budget (bisected: the key count falls
 * as the tolerance grows). A track no rung fits keeps `max` keys, its worst errors first. The forced keys (the ends
 * and `keep`) always stay: the caller bounds `keep`, never this function.
 */
export function boundedKeys(samples: readonly CursorSample[], budget: KeyBudget): CursorSample[] {
  const start = Number.isNaN(budget.tolerance) ? 0 : Math.max(0, budget.tolerance);
  const forced = simplifyTrack(samples, Number.POSITIVE_INFINITY, budget.keep).length;
  const first = atRung(samples, budget, start, forced);

  if (first.fits) return first.keys;

  // No ladder above a zero tolerance: straight to the largest moves.
  if (start === 0) return worstFirst(samples, Math.max(budget.max, forced), budget.keep ?? []);

  const top = atRung(samples, budget, start * 1.5 ** LADDER_TOP, forced);

  if (!top.fits) return worstFirst(samples, Math.max(budget.max, forced), budget.keep ?? []);

  let [low, high, best] = [0, LADDER_TOP, top.keys];

  while (high - low > 1) {
    const rung = Math.floor((low + high) / 2);
    const tried = atRung(samples, budget, start * 1.5 ** rung, forced);

    if (tried.fits) [high, best] = [rung, tried.keys];

    if (!tried.fits) low = rung;
  }

  return best;
}

/** Each press with its release (a validated track pairs them). */
export function pressWindows(events: readonly CursorEvent[]): PressWindow[] {
  const windows: PressWindow[] = [];
  let open: CursorEvent | null = null;

  for (const event of events) {
    if (event.type === 'down') open = event;

    if (event.type !== 'up' || !open) continue;

    windows.push({ down: open.t, up: event.t, x: event.x, y: event.y });
    open = null;
  }

  return windows;
}

export interface VisibilityOptions {
  duration: number;
  /** null: visible from the first event to the end. */
  idle: { after: number; fade: number } | null;
  /** Idle cycles (a fade out and back in) kept at most: the last one kept runs to the last event. */
  maxCycles?: number;
}

interface Run {
  start: number;
  last: number;
}

function runsOf(times: readonly number[], idle: VisibilityOptions['idle']): Run[] {
  const runs: Run[] = [];
  const gap = idle ? idle.after + idle.fade + CURSOR_FADE_IN : Infinity;

  for (const t of times) {
    const run = runs.at(-1);

    if (run && t - run.last <= gap) {
      run.last = t;
      continue;
    }

    runs.push({ start: t, last: t });
  }

  return runs;
}

function valueAt(keys: readonly OpacityKey[], t: number): number {
  const next = keys.findIndex((key) => key.t > t);

  if (next === -1) return (keys.at(-1) as OpacityKey).v;

  if (next === 0) return keys[0].v;

  const [a, b] = [keys[next - 1], keys[next]];

  return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
}

// The first `max` runs, the last of them stretched to the end of the rest: past the cap the cursor stays on.
function cappedRuns(runs: Run[], max: number): Run[] {
  if (runs.length <= max) return runs;

  return [...runs.slice(0, max - 1), { start: runs[max - 1].start, last: (runs.at(-1) as Run).last }];
}

/** How many times the cursor would show (once, plus once per idle fade it comes back from). */
export function visibilityCycles(events: readonly CursorEvent[], idle: VisibilityOptions['idle']): number {
  return runsOf(
    events.map((event) => event.t),
    idle
  ).length;
}

/** The cursor's opacity keys from the clip start (linear between keys, the last one held). */
export function visibilityKeys(events: readonly CursorEvent[], options: VisibilityOptions): OpacityKey[] {
  const runs = runsOf(
    events.map((event) => event.t),
    options.idle
  );
  const keys = cappedRuns(runs, options.maxCycles ?? Number.POSITIVE_INFINITY).flatMap((run): OpacityKey[] => {
    const shown = [
      { t: run.start - CURSOR_FADE_IN, v: 0 },
      { t: run.start, v: 1 },
    ];

    if (!options.idle) return shown;

    const hide = run.last + options.idle.after;

    return [...shown, { t: hide, v: 1 }, { t: hide + options.idle.fade, v: 0 }];
  });
  const rounded = keys.map((key) => ({ t: round6(key.t), v: key.v }));
  const start = { t: 0, v: valueAt(rounded, 0) };

  return [start, ...rounded.filter((key) => key.t > 0 && key.t < options.duration + 1)];
}
