// The plan of a cursor on its canvas (layout-cursor-canvas.ts): the track in clip time, clamped into the capture,
// smoothed, pinned on each press and simplified (core/cursor/cursor-path.ts), mapped onto the canvas; the presses, the
// rings, the idle visibility, the skins it switches through and the sprite, each within its cap
// (layout-walkthrough-cursor-bounds.ts).

import type { Size } from '../../core/layout/comparison-geometry';
import type { WalkthroughCursor } from '../../schemas/layout-cursor.schemas';
import type { CursorEvent, CursorTrack } from '../../core/cursor/cursor-track';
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
import { CURSOR_SKIN_COLORS, cursorHex, type CursorSpriteSpec } from './cursor-sprite';
import { frameAt, pageSpans, type SkinSpan } from './layout-walkthrough-cursor-follow';
import { loopOf, loopedPresses, loopedSamples, loopedShown, loopedSpans } from './layout-walkthrough-cursor-loop';
import { cappedPresses, followedSpan, idleCycles, withinSpan } from './layout-walkthrough-cursor-bounds';
import { checkHotspot, loadedImage, type CursorImage, type CursorImageSkin } from './layout-cursor-image';
import type { CursorCanvas, CursorEnv } from './layout-cursor-canvas';

const DEFAULT_IDLE = { after: 1.5, fade: 0.25 };
/** The arrow's height at size 1 on a 1× capture, before the fit scales it: a little over an OS pointer. */
const BASE = 28;
/** The smallest the cursor is drawn on the output, whatever the fit, and the largest. */
const MIN_HEIGHT = 18;
const MAX_HEIGHT = 192;
/** The sprites' design height (cursor-sprite.ts: the arrow is about 24 design px with its rim). */
export const CURSOR_DESIGN = 24;
/** Simplification: half an output pixel, about 48 keys a clip, never more than 96. */
const TOLERANCE = 0.5;
const KEY_TARGET = 48;
const KEY_MAX = 96;

export interface CursorPlan {
  /** The hotspot's path on the canvas. */
  keys: CursorSample[];
  presses: PressWindow[];
  /** The presses that draw a ripple: those that came up before the glide back. */
  rings: PressWindow[];
  visible: Array<{ t: number; v: number }>;
  /** The sprite at its canvas scale (which may pass the drawn cap: layout-cursor-subpixel.ts scales it up). */
  sprite: CursorSpriteSpec;
  /** With `follow: "page"`, the skins in turn; a single span draws the one sprite, with no switching. */
  spans: SkinSpan[];
  /** The cursor height on the canvas (px). */
  height: number;
  /** The project's own image the `image` spans draw (`skin: { image, hotspot }`), as the host loaded it; else null. */
  image: { skin: CursorImageSkin; file: CursorImage } | null;
}

export function hexOf(env: CursorEnv, token: string | undefined, fallback: string): string {
  return cursorHex(env.color(token ?? fallback)) ?? (cursorHex(fallback) as string);
}

// The project's own image a skin names, as the host loaded it; null (with an advisory: the arrow is drawn) without one.
function imageOf(cursor: WalkthroughCursor, env: CursorEnv): CursorPlan['image'] {
  const skin = cursor.skin;

  if (typeof skin !== 'object') return null;

  const file = loadedImage(skin, env);

  if (!file) return null;

  checkHotspot(skin, file, env);

  return { skin, file };
}

function spriteOf(cursor: WalkthroughCursor, env: CursorEnv, canvas: CursorCanvas) {
  const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, BASE * (cursor.size ?? 1) * canvas.fitScale)) * canvas.ratio;
  // An image skin draws the arrow's colours for the hand and the I-beam a page cursor switches to.
  const skin = typeof cursor.skin === 'string' ? cursor.skin : 'arrow';
  // Each skin's own colours (a light arrow is white on a dark rim) unless the layout names its own.
  const colors = CURSOR_SKIN_COLORS[skin];
  const spec: CursorSpriteSpec = {
    skin,
    scale: Number((height / CURSOR_DESIGN).toFixed(3)),
    color: hexOf(env, cursor.color, colors.color),
    outline: hexOf(env, cursor.outline, colors.outline),
    shadow: cursor.shadow ?? true,
  };

  const image = imageOf(cursor, env);

  return { spec, height, image, chosen: image ? ('image' as const) : skin };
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

// The track in clip time, clamped into the capture; null (with an advisory) when nothing of it falls in the clip.
function clipTrack(cursor: WalkthroughCursor, track: CursorTrack, canvas: CursorCanvas, env: CursorEnv) {
  const { size } = canvas;
  const shifted = clipEvents(track.events, canvas.trimFrom, cursor.offset ?? 0);
  const { events, outside } = clamped(shifted, size);

  if (outside > 0) {
    env.warn?.(
      `[cursor_point_outside_capture] ${env.owner}: ${outside} points of the cursor track leave the ${size.w}x${size.h} capture, clamped to its edge`
    );
  }

  if (events.some((event) => event.t >= 0 && event.t <= env.duration)) return events;

  env.warn?.(
    `[cursor_track_empty_in_clip] ${env.owner}: no event of the cursor track falls inside the clip, so the cursor is not drawn`
  );

  return null;
}

function onCanvas<T extends { x: number; y: number }>(point: T, canvas: CursorCanvas): T {
  const { map } = canvas;

  return { ...point, x: map.x + point.x * map.scale, y: map.y + point.y * map.scale };
}

/** The cursor's plan on the canvas; null (with an advisory) when nothing of its track falls in the clip. */
export function cursorPlan(
  cursor: WalkthroughCursor,
  track: CursorTrack,
  canvas: CursorCanvas,
  env: CursorEnv
): CursorPlan | null {
  const idle = cursor.idle === false ? null : { ...DEFAULT_IDLE, ...cursor.idle };
  const span = followedSpan(env.fps, idle);
  const clipped = clipTrack(cursor, track, canvas, env);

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
  }).map((sample) => onCanvas(sample, canvas));
  const samples = loop ? loopedSamples(tracked, loop, env.duration) : tracked;
  const left = loopedPresses(
    pressWindows(events).filter((press) => press.up >= 0 && press.down <= covered),
    loop
  );
  const presses = cappedPresses(left.presses, env).map((press) => onCanvas(press, canvas));
  const rings = presses.filter((press) => left.rings.some((ring) => ring.down === press.down && ring.up === press.up));
  const keep = [
    ...presses.flatMap((press) => [frameAt(press.down, env.fps), frameAt(press.up, env.fps)]),
    ...(loop ? [frameAt(loop.start, env.fps)] : []),
  ];
  const { spec, height, image, chosen } = spriteOf(cursor, env, canvas);
  const on = loopedShown(shown, loop, env.duration, idle);
  const budget = { tolerance: TOLERANCE * canvas.ratio, target: KEY_TARGET, max: KEY_MAX, keep };

  return {
    keys: boundedKeys(samples, budget),
    presses,
    rings,
    visible: visibilityKeys(on, { duration: env.duration, idle, maxCycles: idleCycles(on, idle, env) }),
    sprite: spec,
    spans:
      cursor.follow === 'page'
        ? loopedSpans(pageSpans(shown, chosen, env), loop, env.fps)
        : [{ skin: chosen, from: 0 }],
    height,
    image,
  };
}
