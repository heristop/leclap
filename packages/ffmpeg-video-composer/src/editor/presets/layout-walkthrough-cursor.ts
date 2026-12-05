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
// - With `follow: "page"`, the page cursor the track recorded (`kind`) picks the sprite: one leg and one overlay per
//   skin, each enabled over its own frames (a cut on the frame of the event), for at most 48 switches a clip.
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
  visibilityKeys,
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
import { enableOf, pageSpans, type SkinSpan } from './layout-walkthrough-cursor-follow';
import { loopOf, loopedPresses, loopedSamples, loopedShown, loopedSpans } from './layout-walkthrough-cursor-loop';
import { linearOpacitySteps } from './layer-opacity';
import { cappedPresses, followedSpan, idleCycles, withinSpan } from './layout-walkthrough-cursor-bounds';
import type { LayoutEnv } from './layout-env';

const P = 'wlk_';
const DEFAULT_PRESS = 0.85;
/** The ripple's default colour: the brand lavender (graphics-spec.ts BRAND). */
const BRAND = '#7C83FD';

const DEFAULT_IDLE = { after: 1.5, fade: 0.25 };
/** The arrow's height at size 1 on a 1× capture, before the fit scales it: a little over an OS pointer. */
const BASE = 28;
/** The smallest the cursor is drawn on the output, whatever the fit, and the largest (its sprite's scale cap, 8). */
const MIN_HEIGHT = 18;
const MAX_HEIGHT = 192;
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
  /** The presses that draw a ripple: those that came up before the glide back. */
  rings: PressWindow[];
  visible: Array<{ t: number; v: number }>;
  sprite: CursorSpriteSpec;
  /** With `follow: "page"`, the skins in turn; a single span draws the one sprite, with no switching. */
  spans: SkinSpan[];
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

function paneOf(press: PressWindow, fit: { x: number; y: number; scale: number }): PressWindow {
  return { ...press, x: fit.x + press.x * fit.scale, y: fit.y + press.y * fit.scale };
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
  const loop = loopOf(cursor, env, span);
  const tracked = cursorSamples(events, {
    fps: env.fps,
    duration: covered,
    smoothing: smoothing === 'off' ? null : CURSOR_SMOOTHING_LEVELS[smoothing],
  }).map((sample) => ({ t: sample.t, x: fit.x + sample.x * fit.scale, y: fit.y + sample.y * fit.scale }));
  const samples = loop ? loopedSamples(tracked, loop, env.duration) : tracked;
  const left = loopedPresses(
    pressWindows(events).filter((press) => press.up >= 0 && press.down <= covered),
    loop
  );
  const presses = cappedPresses(left.presses, env).map((press) => paneOf(press, fit));
  const rings = presses.filter((press) => left.rings.some((ring) => ring.down === press.down && ring.up === press.up));
  const keep = [
    ...presses.flatMap((press) => [frameAt(press.down, env.fps), frameAt(press.up, env.fps)]),
    ...(loop ? [frameAt(loop.start, env.fps)] : []),
  ];
  const { spec, height } = spriteOf(cursor, env, fit.scale);
  const on = loopedShown(shown, loop, env.duration, idle);

  return {
    keys: boundedKeys(samples, { tolerance: TOLERANCE, target: KEY_TARGET, max: KEY_MAX, keep }),
    presses,
    rings,
    visible: visibilityKeys(on, { duration: env.duration, idle, maxCycles: idleCycles(on, idle, env) }),
    sprite: spec,
    spans:
      cursor.follow === 'page'
        ? loopedSpans(pageSpans(shown, spec.skin, env), loop, env.fps)
        : [{ skin: spec.skin, from: 0 }],
    height,
  };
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

interface Leg {
  spec: CursorSpriteSpec;
  label: string;
  out: string;
  enable: string;
}

function cursorLeg(plan: Plan, cursor: WalkthroughCursor, env: LayoutEnv, leg: Leg): FilterGraphChain {
  const layout = cursorSpriteLayout(leg.spec);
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
    inputs: [leg.label],
    filters: [
      { type: 'format', value: 'rgba' },
      { type: 'fps', value: String(env.fps) },
      { type: 'trim', value: `end=${fmt(env.duration)}` },
      ...opacity,
      ...scale,
    ],
    outputs: [leg.out],
  };
}

// The overlay that puts the hotspot on the track: a pressed sprite is smaller, so its hotspot offset scales with it.
function cursorOverlay(plan: Plan, cursor: WalkthroughCursor, sprite: CursorSpriteSpec, enable: string): Filter {
  const layout = cursorSpriteLayout(sprite);
  const pressed = (cursor.click?.pressScale ?? DEFAULT_PRESS) < 1 && plan.presses.length > 0;
  const [x, y] = pressed
    ? [
        `${linearExpr(plan.keys, 'x', 0)}-${fmt(layout.hx)}*w/${layout.w}`,
        `${linearExpr(plan.keys, 'y', 0)}-${fmt(layout.hy)}*h/${layout.h}`,
      ]
    : [linearExpr(plan.keys, 'x', layout.hx), linearExpr(plan.keys, 'y', layout.hy)];

  // The overlay truncates: rounded here, so the cursor sits on the nearest pixel (no sub-pixel overlay on the device).
  const gate = enable ? `:enable='${enable}'` : '';

  return { type: 'overlay', value: `x='floor(${x}+0.5)':y='floor(${y}+0.5)':format=yuv444${gate}` };
}

// One sprite per skin the cursor shows, in order of first appearance (one for a cursor that never switches); null
// when the host cannot load one.
function legsOf(plan: Plan, env: LayoutEnv): Leg[] | null {
  const skins = [...new Set(plan.spans.map((span) => span.skin))];
  const legs = skins.map((skin, i) => {
    const spec = { ...plan.sprite, skin };
    const label = env.input(`${P}cursor${i === 0 ? '' : i}`, { url: cursorSpriteUrl(spec), still: true, hold: true });
    const enable = skins.length > 1 ? enableOf(plan.spans, skin, env.fps) : '';

    return label ? { spec, label, out: `${P}cur${i === 0 ? '' : i}`, enable } : null;
  });

  return legs.every((leg) => leg !== null) ? legs : null;
}

function ripplesOf(plan: Plan, cursor: WalkthroughCursor, env: LayoutEnv, picture: string) {
  const click = cursor.click ?? {};

  if (click.effect === 'none') return { chains: [], out: picture };

  const look = { presses: plan.rings, height: plan.height, outline: plan.sprite.outline };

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

  // Hidden: nothing drawn and nothing said, so a viewport can switch off a house cursor whatever its track.
  if (!cursor || cursor.visible === false) return null;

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

  if (!plan) return null;

  const legs = legsOf(plan, env);

  if (!legs) return null;

  const opaque: FilterGraphChain = { inputs: [picture], filters: [OPAQUE], outputs: [`${P}o`] };
  const rings = ripplesOf(plan, cursor, env, `${P}o`);
  const overlays = legs.map((leg, i): FilterGraphChain => ({
    inputs: [i === 0 ? rings.out : `${P}k${i - 1}`, leg.out],
    filters: [cursorOverlay(plan, cursor, leg.spec, leg.enable)],
    outputs: [i === legs.length - 1 ? out : `${P}k${i}`],
  }));

  return [opaque, ...rings.chains, ...legs.map((leg) => cursorLeg(plan, cursor, env, leg)), ...overlays];
}
