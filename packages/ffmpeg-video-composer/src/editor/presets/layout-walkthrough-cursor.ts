// The cursor of a walkthrough, drawn on the pane picture (the fitted capture, before it is laid on the section frame):
// it reads as part of the capture, so the spotlight veils dim it like the rest and the highlight box sits above it,
// and a later transform of the pane (a zoom) carries it along.
//
// - The track is shifted into clip time (trim, offset), clamped to the capture, smoothed, pinned on each press and
//   simplified (core/cursor/cursor-path.ts), mapped through the pane fit, then placed by one overlay whose x/y are
//   piecewise-linear expressions in t over those keys.
// - The skin is one compile-time sprite (cursor-sprite.ts) with its rim and shadow baked in; a press scales it about
//   its hotspot (scale eval=frame), and on the release a fine ring sprite grows and fades where the button came up (layout-walkthrough-ripple.ts).
// - An idle cursor fades: colorchannelmixer steps gated per frame (layer-opacity.ts), for at most 24 rests a clip.
// Filters: format, fps, trim, setpts, split, colorchannelmixer, fade, scale, overlay: all on the device allowlist.

import type { Filter, FilterGraphChain } from '../../core/types';
import type { Size } from '../../core/layout/comparison-geometry';
import type { WalkthroughPlace } from '../../core/layout/walkthrough-geometry';
import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import type { WalkthroughCursor } from '../../schemas/layout-cursor.schemas';
import { cursorEventsProblem, type CursorEvent, type CursorTrack } from '../../core/cursor/cursor-track';
import {
  CURSOR_SMOOTHING_LEVELS,
  boundedKeys,
  clipEvents,
  cursorSamples,
  pressWindows,
  visibilityCycles,
  visibilityKeys,
  type VisibilityOptions,
  type CursorSample,
  type PressWindow,
} from '../../core/cursor/cursor-path';
import { fmt } from '../../core/motion/hermite';
import { BaseError } from '../../core/errors/BaseError';
import {
  CURSOR_SKIN_COLORS,
  cursorHex,
  cursorSpriteLayout,
  cursorSpriteUrl,
  evenSize,
  type CursorSpriteSpec,
} from './cursor-sprite';
import { rippleChains } from './layout-walkthrough-ripple';
import { MAX_FRAMES, linearOpacitySteps } from './layer-opacity';
import type { LayoutEnv } from './layout-env';

const P = 'wlk_';
const DEFAULT_PRESS = 0.85;
/** The ripple's default colour: the brand lavender (graphics-spec.ts BRAND). */
const BRAND = '#7C83FD';

type VisibilityIdle = VisibilityOptions['idle'];
const DEFAULT_IDLE = { after: 1.5, fade: 0.25 };
/** The arrow's height at size 1 on a 1× capture, before the fit scales it: a little over an OS pointer. */
const BASE = 28;
/** The smallest the cursor is drawn on the output, whatever the fit, and the largest (its sprite's scale cap, 8). */
const MIN_HEIGHT = 18;
const MAX_HEIGHT = 192;
/**
 * Presses drawn per clip at most: each pins two keys of the path (2 x 24 + 2 stays under KEY_MAX), adds two terms to
 * the per-frame press expression and one ripple. Later presses still move the cursor, with no press or ripple.
 */
const MAX_PRESSES = 24;
/** Idle fades drawn per clip at most (each adds enable windows to every opacity level of the cursor). */
const MAX_IDLE_CYCLES = 24;
/** The sprites' design height (cursor-sprite.ts: the arrow is about 24 design px with its rim). */
const DESIGN = 24;
/** Seconds of the press (down) and of the release back to full size. */
const PRESS_IN = 0.06;
const PRESS_OUT = 0.16;
/** Simplification: half an output pixel, about 48 keys a clip, never more than 96. */
const TOLERANCE = 0.5;
const KEY_TARGET = 48;
const KEY_MAX = 96;
const SIZE_TOLERANCE = 2;
// The pane is pinned to an opaque format before the RGBA marks land, so the composite is the same bytes however the
// overlay slices it (fx-kit.ts OPAQUE); full chroma (yuv444p, not the segment's yuv420p), so the overlay can place the
// cursor on any whole pixel (on yuv420p it aligns x and y to even ones).
const OPAQUE: Filter = { type: 'format', value: 'yuv444p' };
const NEEDS = ['overlay', 'scale', 'loop'];

export type CursorCode = 'cursor_track_size_mismatch' | 'cursor_track_unreadable';

export class CursorTrackError extends BaseError {
  constructor(
    public readonly code: CursorCode,
    message: string
  ) {
    super(`[${code}] ${message}`);
  }
}

// The track the layout names: inline, or one the host loaded by that name; null (with an advisory) when absent.
function trackOf(cursor: WalkthroughCursor, env: LayoutEnv): CursorTrack | null {
  if (typeof cursor.track !== 'string') return cursor.track;

  const loaded = env.tracks && Object.hasOwn(env.tracks, cursor.track) ? env.tracks[cursor.track] : undefined;

  if (loaded) return loaded;

  env.warn?.(
    `[cursor_unavailable] walkthrough pane: the host loaded no cursor track named "${cursor.track}", so the cursor is not drawn`
  );

  return null;
}

function unavailable(layout: WalkthroughLayout, place: WalkthroughPlace, env: LayoutEnv): string | null {
  // The zoom's camera films the capture before the pad, and the cursor is mapped through the plain fit: it would
  // land off the filmed region. Not supported with the zoom yet.
  if (layout.focus?.style === 'zoom') return 'the zoom focus does not carry a cursor yet';

  const missing = NEEDS.find((filter) => env.missing?.has(filter));

  if (missing) return `this FFmpeg build has no ${missing}`;

  if (!place.fit) return 'the capture size is unknown (the host cannot probe it, and no size is declared)';

  return null;
}

function assertSameSize(track: CursorTrack, size: Size): void {
  const [w, h] = track.size;

  if (Math.abs(w - size.w) <= SIZE_TOLERANCE && Math.abs(h - size.h) <= SIZE_TOLERANCE) return;

  throw new CursorTrackError(
    'cursor_track_size_mismatch',
    `walkthrough pane: the cursor track was recorded at ${w}x${h}, the capture is ${size.w}x${size.h}`
  );
}

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

// The events clamped into the capture, and how many had to be.
function clamped(events: readonly CursorEvent[], size: Size): { events: CursorEvent[]; outside: number } {
  let outside = 0;
  const inside = events.map((event) => {
    const [x, y] = [clamp(event.x, size.w), clamp(event.y, size.h)];

    if (x !== event.x || y !== event.y) outside += 1;

    return { ...event, x, y };
  });

  return { events: inside, outside };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// A piecewise-linear expression in t through the keys: the first value, plus each segment's change as t crosses it.
function linearExpr(keys: readonly CursorSample[], axis: 'x' | 'y', shift: number): string {
  let expr = fmt(round2(keys[0][axis] - shift));

  for (let i = 1; i < keys.length; i++) {
    const delta = round2(keys[i][axis] - keys[i - 1][axis]);
    const span = keys[i].t - keys[i - 1].t;

    if (delta === 0 || span <= 0) continue;

    const sign = delta < 0 ? '-' : '+';
    expr += `${sign}${fmt(Math.abs(delta))}*clip((t-${fmt(keys[i - 1].t)})/${fmt(span)},0,1)`;
  }

  return expr;
}

interface Plan {
  keys: CursorSample[];
  presses: PressWindow[];
  visible: Array<{ t: number; v: number }>;
  sprite: CursorSpriteSpec;
  /** The cursor height on the output (px). */
  height: number;
}

function hexOf(env: LayoutEnv, token: string | undefined, fallback: string): string {
  return cursorHex(env.color(token ?? fallback)) ?? (cursorHex(fallback) as string);
}

function spriteOf(
  cursor: WalkthroughCursor,
  env: LayoutEnv,
  scale: number
): { spec: CursorSpriteSpec; height: number } {
  const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, BASE * (cursor.size ?? 1) * scale));
  const skin = cursor.skin ?? 'arrow';
  // Each skin's own colours (a light arrow is white on a dark rim) unless the layout names its own.
  const colors = CURSOR_SKIN_COLORS[skin];

  return {
    height,
    spec: {
      skin,
      scale: Number((height / DESIGN).toFixed(3)),
      color: hexOf(env, cursor.color, colors.color),
      outline: hexOf(env, cursor.outline, colors.outline),
      shadow: cursor.shadow ?? true,
    },
  };
}

// The track in clip time, clamped into the capture; null (with an advisory) when nothing of it falls in the clip.
function clipTrack(
  layout: WalkthroughLayout,
  cursor: WalkthroughCursor,
  track: CursorTrack,
  size: Size,
  env: LayoutEnv
): CursorEvent[] | null {
  const shifted = clipEvents(track.events, layout.trim?.from ?? 0, cursor.offset ?? 0);
  const { events, outside } = clamped(shifted, size);

  if (outside > 0) {
    env.warn?.(
      `[cursor_point_outside_capture] walkthrough pane: ${outside} points of the cursor track leave the ${size.w}x${size.h} capture, clamped to its edge`
    );
  }

  if (events.some((event) => event.t >= 0 && event.t <= env.duration)) return events;

  env.warn?.(
    '[cursor_track_empty_in_clip] walkthrough pane: no event of the cursor track falls inside the clip, so the cursor is not drawn'
  );

  return null;
}

function planOf(
  layout: WalkthroughLayout,
  cursor: WalkthroughCursor,
  track: CursorTrack,
  place: WalkthroughPlace,
  env: LayoutEnv
): Plan | null {
  const fit = place.fit as NonNullable<WalkthroughPlace['fit']>;
  const idle = cursor.idle === false ? null : { ...DEFAULT_IDLE, ...cursor.idle };
  const span = followedSpan(env.fps, idle);
  const clipped = clipTrack(layout, cursor, track, place.size as Size, env);

  if (!clipped) return null;

  // `events` heads the path; `shown` (none past the span) sets when the cursor is on.
  const { events, shown } = withinSpan(clipped, span, env);

  if (shown.length === 0) return null;

  const covered = Math.min(env.duration, span);
  const smoothing = cursor.smoothing ?? 'medium';
  const samples = cursorSamples(events, {
    fps: env.fps,
    duration: covered,
    smoothing: smoothing === 'off' ? null : CURSOR_SMOOTHING_LEVELS[smoothing],
  }).map((sample) => ({ t: sample.t, x: fit.x + sample.x * fit.scale, y: fit.y + sample.y * fit.scale }));
  const presses = cappedPresses(
    pressWindows(events).filter((press) => press.up >= 0 && press.down <= covered),
    env
  ).map((press) => ({ ...press, x: fit.x + press.x * fit.scale, y: fit.y + press.y * fit.scale }));
  const keep = presses.flatMap((press) => [frameAt(press.down, env.fps), frameAt(press.up, env.fps)]);
  const { spec, height } = spriteOf(cursor, env, fit.scale);

  return {
    keys: boundedKeys(samples, { tolerance: TOLERANCE, target: KEY_TARGET, max: KEY_MAX, keep }),
    presses,
    visible: visibilityKeys(shown, { duration: env.duration, idle, maxCycles: idleCycles(shown, idle, env) }),
    sprite: spec,
    height,
  };
}

// The clip time the cursor follows its track over: as many frames as an opacity track samples (layer-opacity.ts),
// less the idle fade after the last event, so that fade still lands inside them.
function followedSpan(fps: number, idle: VisibilityIdle): number {
  const tail = idle ? idle.after + idle.fade : 0;

  return Math.floor(((MAX_FRAMES - 1) / fps - tail) * fps) / fps;
}

// The events a clip longer than the followed span keeps: those within it, plus the first one past it so the path
// still heads there. Past the span the cursor rests where it stopped (and fades as at any rest when the idle fade is
// on); later events, presses included, are left out, with an advisory. A clip within the span keeps every event.
function withinSpan(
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
function idleCycles(events: readonly CursorEvent[], idle: VisibilityIdle, env: LayoutEnv): number {
  const cycles = visibilityCycles(events, idle);

  if (cycles > MAX_IDLE_CYCLES) {
    env.warn?.(
      `[cursor_idle_capped] walkthrough pane: the cursor rests ${cycles} times in the clip, the first ${MAX_IDLE_CYCLES} fade out; it stays on after them`
    );
  }

  return MAX_IDLE_CYCLES;
}

function cappedPresses(presses: PressWindow[], env: LayoutEnv): PressWindow[] {
  if (presses.length <= MAX_PRESSES) return presses;

  env.warn?.(
    `[cursor_presses_capped] walkthrough pane: ${presses.length} clicks in the clip, the first ${MAX_PRESSES} press and ripple; the cursor still moves through the rest`
  );

  return presses.slice(0, MAX_PRESSES);
}

// The first frame at or after `t`.
function frameAt(t: number, fps: number): number {
  return Math.max(0, Math.ceil(t * fps - 1e-6)) / fps;
}

// 1 at rest, the press scale while the button is down: in over PRESS_IN (two frames: linear reads the same), out over
// PRESS_OUT with a cubic ease-out, so the release springs back. Short on purpose: it is evaluated per frame.
function pressFactor(presses: readonly PressWindow[], depth: number): string {
  const terms = presses.map((press) => {
    const up = Math.max(press.up, press.down + PRESS_IN);
    const release = `pow(1-clip((t-${fmt(up)})/${fmt(PRESS_OUT)},0,1),3)`;

    return `clip((t-${fmt(press.down)})/${fmt(PRESS_IN)},0,1)-1+${release}`;
  });

  return `1-${fmt(1 - depth)}*(${terms.join('+')})`;
}

function cursorLeg(plan: Plan, cursor: WalkthroughCursor, env: LayoutEnv, input: string): FilterGraphChain {
  const layout = cursorSpriteLayout(plan.sprite);
  const depth = cursor.click?.pressScale ?? DEFAULT_PRESS;
  const pressed = depth < 1 && plan.presses.length > 0;
  const factor = pressFactor(plan.presses, depth);
  const scale: Filter[] = pressed
    ? [{ type: 'scale', value: `w='${evenSize(layout.w, factor)}':h='${evenSize(layout.h, factor)}':eval=frame` }]
    : [];
  const opacity = linearOpacitySteps(plan.visible, env.fps).map((step): Filter => {
    const [type, value] = [step.slice(0, step.indexOf('=')), step.slice(step.indexOf('=') + 1)];

    return { type, value };
  });

  return {
    inputs: [input],
    filters: [
      { type: 'format', value: 'rgba' },
      { type: 'fps', value: String(env.fps) },
      { type: 'trim', value: `end=${fmt(env.duration)}` },
      ...opacity,
      ...scale,
    ],
    outputs: [`${P}cur`],
  };
}

// The overlay that puts the hotspot on the track: a pressed sprite is smaller, so its hotspot offset scales with it.
function cursorOverlay(plan: Plan, cursor: WalkthroughCursor): Filter {
  const layout = cursorSpriteLayout(plan.sprite);
  const pressed = (cursor.click?.pressScale ?? DEFAULT_PRESS) < 1 && plan.presses.length > 0;
  const [x, y] = pressed
    ? [
        `${linearExpr(plan.keys, 'x', 0)}-${fmt(layout.hx)}*w/${layout.w}`,
        `${linearExpr(plan.keys, 'y', 0)}-${fmt(layout.hy)}*h/${layout.h}`,
      ]
    : [linearExpr(plan.keys, 'x', layout.hx), linearExpr(plan.keys, 'y', layout.hy)];

  // The overlay truncates: rounded here, so the cursor sits on the nearest pixel (no sub-pixel overlay on the device).
  return { type: 'overlay', value: `x='floor(${x}+0.5)':y='floor(${y}+0.5)':format=yuv444` };
}

function ripplesOf(plan: Plan, cursor: WalkthroughCursor, env: LayoutEnv, picture: string) {
  const click = cursor.click ?? {};

  if (click.effect === 'none') return { chains: [], out: picture };

  const look = { presses: plan.presses, height: plan.height, outline: plan.sprite.outline };

  return rippleChains({ ...look, color: hexOf(env, click.color, BRAND) }, env, picture);
}

/**
 * The chains that draw the cursor on the pane picture `picture`, ending on `out`; null when the layout has no cursor
 * or it cannot be drawn here (an advisory says why, and the pane is left as it is).
 */
export function cursorChains(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  picture: string,
  out: string
): FilterGraphChain[] | null {
  const cursor = layout.cursor;

  if (!cursor) return null;

  const track = trackOf(cursor, env);

  if (!track) return null;

  const problem = cursorEventsProblem(track.events);

  if (problem) throw new CursorTrackError('cursor_track_unreadable', `walkthrough pane: ${problem}`);

  const reason = unavailable(layout, place, env);

  if (reason) {
    env.warn?.(`[cursor_unavailable] walkthrough pane: ${reason}, so the cursor is not drawn`);

    return null;
  }

  assertSameSize(track, place.size as Size);

  const plan = planOf(layout, cursor, track, place, env);
  const sprite = plan ? env.input(`${P}cursor`, { url: cursorSpriteUrl(plan.sprite), still: true, hold: true }) : null;

  if (!plan || !sprite) return null;

  const opaque: FilterGraphChain = { inputs: [picture], filters: [OPAQUE], outputs: [`${P}o`] };
  const rings = ripplesOf(plan, cursor, env, `${P}o`);

  return [
    opaque,
    ...rings.chains,
    cursorLeg(plan, cursor, env, sprite),
    { inputs: [rings.out, `${P}cur`], filters: [cursorOverlay(plan, cursor)], outputs: [out] },
  ];
}
