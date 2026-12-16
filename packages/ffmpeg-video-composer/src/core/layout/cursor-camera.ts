import type { Size } from './comparison-geometry';
import type { CameraMove, CameraView } from './walkthrough-camera-path';

// A camera that follows the pointer. Pure and deterministic: the cursor's path (clip seconds, capture px) and its
// presses in, the camera's moves out, in the shape the walkthrough camera lowers (layout-walkthrough-camera.ts).
//
// 1. The path is read on the frame grid. The pointer rests where it moves slower than STILL_SPEED, or while a button
//    is down. A rest of minDwell seconds after the pointer has moved, or one with a click, is a dwell: the camera
//    pushes in to `scale` around it (around the click, when it clicks) from when it starts.
// 2. Zoomed in, a dwell inside the dead zone (deadZone of the window from its centre, on each axis) holds the view.
//    Out of it, the camera leaves when the pointer leaves the dead zone: it pans at the same zoom when the whole
//    travel fits in the window, else it pulls out to the whole capture and pushes back in where the pointer stops.
//    A pointer that leaves after its last dwell is let go: the camera pulls out.
// 3. After `idle` seconds without a move or a click, the camera pulls back to the whole capture.
// 4. Moves wanted closer together than the ramp merge (the camera goes straight to the later view), and at most
//    CAMERA_MAX_MOVES are kept, the closest dropped first: each costs zoompan expression length.
// 5. Readability: a view the camera lands on is held CAMERA_HOLD seconds at least; a move wanted within the ramp after
//    a caption arrives (a `cue`) starts with it, and none runs in the CAMERA_HOLD seconds after that, while it is read.
//
// Every view is the window of `scale` centred on the pointer, slid inside the capture: the camera never shows past it.

export interface PointerSample {
  t: number;
  x: number;
  y: number;
}

export interface PointerPress {
  down: number;
  up: number;
  x: number;
  y: number;
}

export interface FollowInput {
  /** The pointer's path: clip seconds, capture px; linear between samples, held before the first and after the last. */
  samples: readonly PointerSample[];
  presses?: readonly PointerPress[];
  size: Size;
  /** Seconds of the clip. */
  duration: number;
  fps: number;
  /** Seconds of each move. */
  ramp: number;
  /** Zoom of a push-in (default FOLLOW_SCALE). */
  scale?: number;
  deadZone?: number;
  idle?: number;
  minDwell?: number;
  /** Section seconds where a caption arrives. */
  cues?: readonly number[];
}

export const FOLLOW_DEFAULTS = { deadZone: 0.3, idle: 1.5, minDwell: 0.4 } as const;
/** The zoom of a push-in when the layout names no scale. */
export const FOLLOW_SCALE = 2;
/** The most moves one camera makes (the precedent of the twelve walkthrough steps): each lengthens the zoompan. */
export const CAMERA_MAX_MOVES = 12;
/** Seconds a view is held at least, and a caption read before the camera moves. */
export const CAMERA_HOLD = 1;
/** The pointer rests under this speed: a share of the capture width per second. */
const STILL_SPEED = 0.05;
const EPSILON = 1e-9;
const WHOLE: CameraView = { scale: 1, x: 0, y: 0 };

interface Point {
  x: number;
  y: number;
}

interface Rest {
  start: number;
  end: number;
  /** When the pointer last acted in it: its start, or the release of its last click. */
  active: number;
  at: Point;
}

interface Intent {
  at: number;
  to: CameraView;
}

interface Grid {
  times: number[];
  points: Point[];
  step: number;
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max);
}

function pointAt(samples: readonly PointerSample[], t: number): Point {
  const next = samples.findIndex((sample) => sample.t > t);

  if (next === -1) return samples.at(-1) as PointerSample;

  if (next === 0) return samples[0];

  const [a, b] = [samples[next - 1], samples[next]];
  const p = (t - a.t) / (b.t - a.t);

  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
}

function gridOf(input: FollowInput): Grid {
  const step = 1 / input.fps;
  const count = Math.floor(input.duration * input.fps + EPSILON);
  const times = Array.from({ length: count + 1 }, (_, k) => k / input.fps);
  const points = times.map((t) => {
    const point = pointAt(input.samples, t);

    return { x: clamp(point.x, input.size.w), y: clamp(point.y, input.size.h) };
  });

  return { times, points, step };
}

function pressAt(presses: readonly PointerPress[], t: number): PointerPress | undefined {
  return presses.find((press) => press.down <= t + EPSILON && t <= press.up + EPSILON);
}

function meanOf(points: readonly Point[]): Point {
  const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 });

  return { x: sum.x / points.length, y: sum.y / points.length };
}

// Whether the pointer rests on each frame: slower than STILL_SPEED, or with a button down.
function stillFrames(grid: Grid, input: FollowInput): boolean[] {
  const presses = input.presses ?? [];
  const limit = STILL_SPEED * input.size.w * grid.step;
  const last = grid.points.length - 1;

  return grid.points.map((point, k) => {
    const next = grid.points[Math.min(k + 1, last)];

    return Math.hypot(next.x - point.x, next.y - point.y) < limit || pressAt(presses, grid.times[k]) !== undefined;
  });
}

// The rest over frames first..until (exclusive) when it is a dwell: it follows a move and lasts minDwell, or clicks.
function dwellOf(grid: Grid, input: FollowInput, frames: [number, number], moved: boolean, minDwell: number) {
  const [first, until] = frames;
  const [start, end] = [grid.times[first], Math.min(input.duration, grid.times[until - 1] + grid.step)];
  const clicks = (input.presses ?? []).filter((press) => press.down < end + EPSILON && press.up > start - EPSILON);

  if (clicks.length === 0 && !(moved && end - start >= minDwell - EPSILON)) return null;

  const at = clicks.length > 0 ? clicks[0] : meanOf(grid.points.slice(first, until));
  const active = Math.max(start, ...clicks.map((press) => press.up));

  return { start, end, active, at: { x: clamp(at.x, input.size.w), y: clamp(at.y, input.size.h) } };
}

// The dwells: runs of frames at rest that follow a move and last minDwell, or hold a click.
function restsOf(grid: Grid, input: FollowInput, minDwell: number): Rest[] {
  const still = stillFrames(grid, input);
  const rests: Rest[] = [];
  let k = 0;

  while (k < still.length) {
    const first = k;

    while (k < still.length && still[k] === still[first]) k += 1;

    const rest = still[first]
      ? dwellOf(grid, input, [first, k], still.slice(0, first).includes(false), minDwell)
      : null;

    if (rest) rests.push(rest);
  }

  return rests;
}

function around(point: Point, scale: number, size: Size): CameraView {
  const [w, h] = [size.w / scale, size.h / scale];

  return { scale, x: clamp(point.x - w / 2, size.w - w), y: clamp(point.y - h / 2, size.h - h) };
}

function isWhole(view: CameraView): boolean {
  return view.scale === 1;
}

function same(a: CameraView, b: CameraView): boolean {
  return Math.abs(a.scale - b.scale) < EPSILON && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
}

function inDeadZone(point: Point, view: CameraView, size: Size, deadZone: number): boolean {
  const [w, h] = [size.w / view.scale, size.h / view.scale];

  return Math.abs(point.x - (view.x + w / 2)) <= deadZone * w && Math.abs(point.y - (view.y + h / 2)) <= deadZone * h;
}

// The frames from `from` to `until`, inclusive.
function framesBetween(grid: Grid, from: number, until: number): number[] {
  return grid.times.flatMap((t, k) => (t >= from - EPSILON && t <= until + EPSILON ? [k] : []));
}

// When the pointer leaves the view's dead zone between two times; null when it does not.
function departure(grid: Grid, view: CameraView, span: [number, number], size: Size, deadZone: number): number | null {
  const k = framesBetween(grid, ...span).find((frame) => !inDeadZone(grid.points[frame], view, size, deadZone));

  return k === undefined ? null : grid.times[k];
}

// Whether the pointer's travel between two times, and where it lands, fits in one window of the view.
function fitsInWindow(grid: Grid, span: [number, number], to: Point, view: CameraView, size: Size): boolean {
  const points = [...framesBetween(grid, ...span).map((k) => grid.points[k]), to];
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  return (
    Math.max(...xs) - Math.min(...xs) <= size.w / view.scale && Math.max(...ys) - Math.min(...ys) <= size.h / view.scale
  );
}

interface Follow {
  grid: Grid;
  input: FollowInput;
  scale: number;
  deadZone: number;
  idle: number;
}

// The moves a dwell asks for, from the view the camera is on, the pointer having travelled since `free`.
function dwellIntents(follow: Follow, view: CameraView, free: number, rest: Rest): Intent[] {
  const { grid, input, deadZone } = follow;
  const target = around(rest.at, follow.scale, input.size);

  if (isWhole(view)) return [{ at: rest.start, to: target }];

  if (inDeadZone(rest.at, view, input.size, deadZone)) return [];

  const travel: [number, number] = [free, rest.start];
  const at = departure(grid, view, travel, input.size, deadZone) ?? rest.start;

  if (fitsInWindow(grid, travel, rest.at, view, input.size)) return [{ at, to: target }];

  return [
    { at, to: WHOLE },
    { at: rest.start, to: target },
  ];
}

// The pull-back once the pointer has done nothing for `idle` seconds in a dwell, before the clip ends; null otherwise.
function idleIntent(follow: Follow, rest: Rest): Intent | null {
  const at = rest.active + follow.idle;

  return rest.end - rest.active >= follow.idle - EPSILON && at < follow.input.duration ? { at, to: WHOLE } : null;
}

// What the camera wants to do, dwell by dwell, before the merge, the cap and the readability rules.
function intentsOf(follow: Follow, rests: readonly Rest[]): Intent[] {
  const intents: Intent[] = [];
  let view = WHOLE;
  let free = 0;

  for (const rest of rests) {
    const wanted = dwellIntents(follow, view, free, rest);
    const idle = idleIntent(follow, rest);

    intents.push(...wanted, ...(idle ? [idle] : []));
    view = idle ? WHOLE : (wanted.at(-1)?.to ?? view);
    free = rest.end;
  }

  const { grid, input, deadZone } = follow;
  const gone = isWhole(view) ? null : departure(grid, view, [free, input.duration], input.size, deadZone);

  return gone === null ? intents : [...intents, { at: gone, to: WHOLE }];
}

// Moves wanted closer together than the ramp merge into the later one; past the cap, the closest pairs merge first.
function merged(intents: readonly Intent[], ramp: number): Intent[] {
  const kept = intents.reduce<Intent[]>((list, intent) => {
    const last = list.at(-1);

    return last && intent.at - last.at < ramp - EPSILON ? [...list.slice(0, -1), intent] : [...list, intent];
  }, []);

  while (kept.length > CAMERA_MAX_MOVES) {
    const gaps = kept.slice(0, -1).map((intent, k) => kept[k + 1].at - intent.at);

    kept.splice(gaps.indexOf(Math.min(...gaps)), 1);
  }

  return kept;
}

// The start of a move wanted at `at`, no earlier than `free`: with a caption that arrived less than a ramp ago, on its
// arrival; while one is read, once it has been.
function startOf(at: number, free: number, cues: readonly number[], ramp: number): number {
  let start = Math.max(at, free);

  for (const cue of cues) {
    if (start >= cue - EPSILON && start < cue + ramp && cue >= free - EPSILON) start = cue;

    const [read, done] = [cue + ramp, cue + ramp + CAMERA_HOLD];

    if (start < done - EPSILON && start + ramp > read + EPSILON) start = done;
  }

  return start;
}

// Whether a wanted move is dropped: a later one is due before it can start, it would not end in the clip, or the
// camera is already there.
function dropped(start: number, next: Intent | undefined, input: FollowInput, view: CameraView, to: CameraView) {
  return (next !== undefined && start >= next.at) || start + input.ramp > input.duration + EPSILON || same(view, to);
}

// The moves, one after the other, each view held CAMERA_HOLD at least, under the readability rules.
function scheduled(intents: readonly Intent[], input: FollowInput): CameraMove[] {
  const cues = [...(input.cues ?? [])].sort((a, b) => a - b);
  const moves: CameraMove[] = [];
  let view = WHOLE;
  let free = 0;

  for (const [k, intent] of intents.entries()) {
    const start = startOf(intent.at, free, cues, input.ramp);

    if (dropped(start, intents.at(k + 1), input, view, intent.to)) continue;

    moves.push({ at: start, span: input.ramp, from: view, to: intent.to });
    view = intent.to;
    free = start + input.ramp + (isWhole(intent.to) ? 0 : CAMERA_HOLD);
  }

  return moves;
}

/** The camera's moves along the pointer's path (see the header). */
export function cursorCameraMoves(input: FollowInput): CameraMove[] {
  if (input.samples.length === 0) return [];

  const grid = gridOf(input);
  const follow: Follow = {
    grid,
    input,
    scale: input.scale ?? FOLLOW_SCALE,
    deadZone: input.deadZone ?? FOLLOW_DEFAULTS.deadZone,
    idle: input.idle ?? FOLLOW_DEFAULTS.idle,
  };
  const rests = restsOf(grid, input, input.minDwell ?? FOLLOW_DEFAULTS.minDwell);

  return scheduled(merged(intentsOf(follow, rests), input.ramp), input);
}

/**
 * The moves of a picture that a hold freezes for `hold.span` seconds from `hold.at` (a comparison pane's): the camera
 * is back on the whole capture when the hold starts (a pull-out of one ramp, when it was zoomed) and stays still through
 * it, so what the hold draws on the capture lands where it is drawn; the moves after it play one hold later, the first
 * from the whole capture. A move the hold, or the pull-out, would cut through is dropped.
 */
export function heldMoves(
  moves: readonly CameraMove[],
  hold: { at: number; span: number },
  ramp: number
): CameraMove[] {
  const out = Math.max(0, hold.at - ramp);
  const before = moves.filter((move) => move.at + move.span <= out + EPSILON);
  const last = before.at(-1);
  const pullOut = last && last.to.scale !== 1 ? [{ at: out, span: hold.at - out, from: last.to, to: WHOLE }] : [];
  const after = moves.filter((move) => move.at >= hold.at - EPSILON);
  const shifted = after.map((move, index) => ({
    ...move,
    at: move.at + hold.span,
    from: index === 0 ? WHOLE : move.from,
  }));

  return [...before, ...pullOut.filter((move) => move.span > EPSILON), ...shifted];
}
