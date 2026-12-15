// The cursor of a walkthrough or a comparison pane, drawn on its canvas (layout-cursor-canvas.ts): the fitted pane of a
// walkthrough, so the spotlight veils dim it like the rest and the highlight box sits above it; the supersampled
// capture the zoom's camera films, so the camera carries it and it scales with the zoom; a comparison pane's trimmed
// and slowed capture, so the hold and the wipe carry it like the capture.
//
// - The track is shifted into clip time, clamped, smoothed, pinned on each press, simplified and mapped onto the
//   canvas (layout-cursor-plan.ts); one overlay lays the sprite with its hotspot on it, between pixels: a gridded sprite,
//   cropped and scaled down per frame (layout-cursor-subpixel.ts).
// - The skin is one compile-time sprite (cursor-sprite.ts) with its rim and shadow baked in; a press scales it about
//   its hotspot, and on the release a fine ring sprite grows and fades where the button came up
//   (layout-walkthrough-ripple.ts).
// - An idle cursor fades: colorchannelmixer steps gated per frame (layer-opacity.ts), for at most 24 rests a clip.
// - With `follow: "page"`, the page cursor the track recorded (`kind`) picks the sprite: one leg and one overlay per
//   skin, each enabled over its own frames (a cut on the frame of the event), for at most 48 switches a clip.
// - With `motionBlur`, fast moves leave a trail of ghosts (layout-cursor-blur.ts), over at most 24 windows a clip.
// Filters: format, fps, trim, setpts, split, crop, colorchannelmixer, fade, scale, overlay: all on the device allowlist.

import type { Filter, FilterGraphChain } from '../../core/types';
import type { WalkthroughPlace } from '../../core/layout/walkthrough-geometry';
import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import type { WalkthroughCursor } from '../../schemas/layout-cursor.schemas';
import { cursorEventsProblem, type CursorTrack } from '../../core/cursor/cursor-track';
import { fmt } from '../../core/motion/hermite';
import { reversed } from '../../core/array-compat';
import { BaseError } from '../../core/errors/BaseError';
import { clickVolume } from '../../core/audio/cursor-click';
import { cursorSpriteUrl } from './cursor-sprite';
import { withSynthesis } from './layout-walkthrough-cursor-synthesis';
import { rippleChains } from './layout-walkthrough-ripple';
import { enableOf, type SpanSkin } from './layout-walkthrough-cursor-follow';
import { linearOpacitySteps } from './layer-opacity';
import { cursorPlan, hexOf } from './layout-cursor-plan';
import { gridSprite, placement, windowFilters, type GridWindow } from './layout-cursor-subpixel';
import { imageGrid, imageSpriteChains } from './layout-cursor-image';
import {
  CURSOR_GHOSTS,
  blurEnable,
  blurThreshold,
  blurWindows,
  ghostLegs,
  splitOutputs,
  type BlurWindow,
} from './layout-cursor-blur';
import type { CursorCanvas, CursorPlan } from './layout-cursor-canvas';
import type { CursorEnv } from './layout-cursor-env';
import type { LayoutEnv } from './layout-env';

type Size = NonNullable<WalkthroughPlace['size']>;

const DEFAULT_PRESS = 0.85;
/** The ripple's default colour: the brand lavender (graphics-spec.ts BRAND). */
const BRAND = '#7C83FD';
/** Seconds of the press (down) and of the release back to full size. */
const PRESS_IN = 0.06;
const PRESS_OUT = 0.16;
const SIZE_TOLERANCE = 2;
// The canvas is pinned to an opaque format before the RGBA marks land, so the composite is the same bytes however the
// overlay slices it (fx-kit.ts OPAQUE); full chroma (yuv444p, not the segment's yuv420p), so the overlay can place the
// cursor on any whole pixel (on yuv420p it aligns x and y to even ones).
const OPAQUE: Filter = { type: 'format', value: 'yuv444p' };
const NEEDS = ['overlay', 'scale', 'loop', 'crop'];
/** What a motion blur adds: the cursor leg split into its ghosts, each faded. */
const BLUR_NEEDS = ['split', 'colorchannelmixer'];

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
function trackOf(cursor: WalkthroughCursor, env: CursorEnv): CursorTrack | null {
  if (cursor.track === undefined) return null;

  if (typeof cursor.track !== 'string') return cursor.track;

  const loaded = env.tracks && Object.hasOwn(env.tracks, cursor.track) ? env.tracks[cursor.track] : undefined;

  if (loaded) return loaded;

  env.warn?.(
    `[cursor_unavailable] ${env.owner}: the host loaded no cursor track named "${cursor.track}", so the cursor is not drawn`
  );

  return null;
}

/** The track a cursor names, checked (an unreadable one stops the render); null, with an advisory, when absent. */
export function checkedTrack(cursor: WalkthroughCursor, env: CursorEnv): CursorTrack | null {
  const track = trackOf(cursor, env);
  const problem = track ? cursorEventsProblem(track.events) : null;

  if (problem) throw new CursorTrackError('cursor_track_unreadable', `${env.owner}: ${problem}`);

  return track;
}

function assertSameSize(track: CursorTrack, size: Size, env: CursorEnv): void {
  const [w, h] = track.size;

  if (Math.abs(w - size.w) <= SIZE_TOLERANCE && Math.abs(h - size.h) <= SIZE_TOLERANCE) return;

  throw new CursorTrackError(
    'cursor_track_size_mismatch',
    `${env.owner}: the cursor track was recorded at ${w}x${h}, the capture is ${size.w}x${size.h}`
  );
}

// 1 at rest, the press scale while the button is down: in over PRESS_IN (two frames: linear reads the same), out over
// PRESS_OUT with a cubic ease-out, so the release springs back. Short on purpose: it is evaluated per frame. Presses
// that overlap add up, so the sum is capped at one: the factor never falls under the press scale (nor reaches 0).
function pressFactor(presses: CursorPlan['presses'], depth: number, held: string | null): string {
  const terms = presses.map((press) => {
    const up = Math.max(press.up, press.down + PRESS_IN);
    const release = `pow(1-clip((t-${fmt(up)})/${fmt(PRESS_OUT)},0,1),3)`;

    return `clip((t-${fmt(press.down)})/${fmt(PRESS_IN)},0,1)-1+${release}`;
  });
  // The frame a hold freezes on (every frame of the hold, when the pointer is drawn on it) is never a pressed one.
  const gate = held ? `*(1-${held})` : '';

  return `1-${fmt(1 - depth)}*min(1,${terms.join('+')})${gate}`;
}

// The frames a hold freezes on, as a 0/1 expression in t: the one frame, or the whole hold of a pointer drawn on it.
function heldFrames(env: CursorEnv): string | null {
  const at = env.freezeAt;

  if (at === undefined) return null;

  if (env.holdGap !== undefined) return `between(t,${fmt(at)},${fmt(at + env.holdGap)})`;

  const half = 0.5 / env.fps;

  return `between(t,${fmt(at - half)},${fmt(at + half)})`;
}

// The press factor expression, or null when the cursor is not pressed.
function factorOf(plan: CursorPlan, cursor: WalkthroughCursor, env: CursorEnv): string | null {
  const depth = cursor.click?.pressScale ?? DEFAULT_PRESS;

  return depth < 1 && plan.presses.length > 0 ? pressFactor(plan.presses, depth, heldFrames(env)) : null;
}

interface Leg {
  sprite: GridWindow;
  label: string;
  /** The chains that make an image skin's sprite, once, before the leg reads it (none for a built-in one). */
  prep: FilterGraphChain[];
  out: string;
  enable: string;
  /** This leg's own tag in labels ('' for the first). */
  tag: string;
}

interface Draw {
  plan: CursorPlan;
  factor: string | null;
  blur: BlurWindow[];
  env: CursorEnv;
}

function cursorLeg(draw: Draw, leg: Leg): FilterGraphChain[] {
  const { plan, factor, blur, env } = draw;
  const opacity = linearOpacitySteps(plan.visible, env.fps).map((step): Filter => {
    const [type, value] = [step.slice(0, step.indexOf('=')), step.slice(step.indexOf('=') + 1)];

    return { type, value };
  });
  const ghosts = blur.length > 0 ? ghostLegs(leg.tag, env) : null;
  const chain: FilterGraphChain = {
    inputs: [leg.label],
    filters: [
      { type: 'format', value: 'rgba' },
      { type: 'fps', value: String(env.fps) },
      { type: 'trim', value: `end=${fmt(env.duration)}` },
      ...windowFilters(leg.sprite, placement(plan.keys, leg.sprite, factor), factor),
      ...opacity,
      ...(ghosts ? [ghosts.split] : []),
    ],
    outputs: ghosts ? splitOutputs(leg.out, leg.tag, env) : [leg.out],
  };

  return [chain, ...(ghosts?.chains ?? [])];
}

function overlayOf(draw: Draw, leg: Leg, time: string, enable: string): Filter {
  const at = placement(draw.plan.keys, leg.sprite, draw.factor, time);
  const gate = enable ? `:enable='${enable}'` : '';

  return { type: 'overlay', value: `x='${at.x}':y='${at.y}':format=yuv444${gate}` };
}

// The overlays of a leg onto `base`: its ghosts first, farthest first, then the cursor itself.
function legOverlays(draw: Draw, leg: Leg, base: string, out: string): FilterGraphChain[] {
  const P = draw.env.prefix;
  const ghosts = draw.blur.length > 0 ? reversed(CURSOR_GHOSTS.map((ghost, k) => ({ ghost, k }))) : [];
  const layers = [
    ...ghosts.map(({ ghost, k }) => ({
      input: `${P}ga${leg.tag}_${k}`,
      filter: overlayOf(draw, leg, `(t-${fmt(ghost.lag / draw.env.fps)})`, blurEnable(draw.blur, leg.enable)),
    })),
    { input: leg.out, filter: overlayOf(draw, leg, 't', leg.enable) },
  ];

  return layers.map((layer, i) => ({
    inputs: [i === 0 ? base : `${P}gk${leg.tag}_${i - 1}`, layer.input],
    filters: [layer.filter],
    outputs: [i === layers.length - 1 ? out : `${P}gk${leg.tag}_${i}`],
  }));
}

// The sprite of one skin: a built-in one generated at compile time, or the project's image made into a sprite once.
function spriteLeg(plan: CursorPlan, skin: SpanSkin, tag: string, env: CursorEnv) {
  const P = env.prefix;
  const key = `${P}cursor${tag}`;
  const image = skin === 'image' ? plan.image : null;

  if (!image) {
    const sprite = gridSprite({ ...plan.sprite, skin: skin === 'image' ? 'arrow' : skin });
    const label = env.input(key, { url: cursorSpriteUrl(sprite.spec), still: true, hold: true });

    return label ? { sprite, label, prep: [] } : null;
  }

  const sprite = imageGrid(image.file, image.skin.hotspot, plan.height, plan.sprite.shadow);
  const label = env.input(key, { url: image.file.path, still: false, image: image.file.type });
  const out = `${P}skin${tag}`;

  return label ? { sprite, label: out, prep: imageSpriteChains(sprite, image.file, label, out) } : null;
}

// One sprite per skin the cursor shows, in order of first appearance (one for a cursor that never switches); null
// when the host cannot load one.
function legsOf(plan: CursorPlan, env: CursorEnv): Leg[] | null {
  const P = env.prefix;
  const skins = [...new Set(plan.spans.map((span) => span.skin))];
  const legs = skins.map((skin, i) => {
    const tag = i === 0 ? '' : String(i);
    const drawn = spriteLeg(plan, skin, tag, env);
    const enable = skins.length > 1 ? enableOf(plan.spans, skin, env.fps) : '';

    return drawn ? { ...drawn, out: `${P}cur${tag}`, enable, tag } : null;
  });

  return legs.every((leg) => leg !== null) ? legs : null;
}

function ripplesOf(plan: CursorPlan, cursor: WalkthroughCursor, env: CursorEnv, picture: string) {
  const click = cursor.click ?? {};

  if (click.effect === 'none') return { chains: [], out: picture };

  const look = { presses: plan.rings, height: plan.height, outline: plan.sprite.outline };

  return rippleChains({ ...look, color: hexOf(env, click.color, BRAND) }, env, picture);
}

// Why a cursor cannot be drawn with this build or capture, or null.
function blockReason(cursor: WalkthroughCursor, env: LayoutEnv, known: boolean): string | null {
  const needs = blurThreshold(cursor) === null ? NEEDS : [...NEEDS, ...BLUR_NEEDS];
  const missing = needs.find((filter) => env.missing?.has(filter));

  if (missing) return `this FFmpeg build has no ${missing}`;

  return known ? null : 'the capture size is unknown (the host cannot probe it, and no size is declared)';
}

/**
 * Whether the build or the capture cannot take the cursor (`known`: the capture size and fit are known); when so, an
 * advisory says why, once its track is checked (an unreadable one stops the render whatever the build).
 */
export function cursorBlocked(cursor: WalkthroughCursor, host: CursorEnv, known: boolean): boolean {
  const reason = blockReason(cursor, host, known);

  if (!reason) return false;

  if (checkedTrack(cursor, host)) {
    host.warn?.(`[cursor_unavailable] ${host.owner}: ${reason}, so the cursor is not drawn`);
  }

  return true;
}

// The press of each click the cursor makes a sound for, on the section's clock: once per time the clip plays, none from
// the frame a hold freezes it.
function heardPresses(plan: CursorPlan, volume: number, env: CursorEnv) {
  // A pointer drawn on the held picture has its presses on the held clock already: all of them land where they are.
  const frozen = env.holdGap === undefined ? (env.freezeAt ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;

  const { from, until } = env.shownDuring ?? { from: 0, until: Number.POSITIVE_INFINITY };

  return (env.playsAt ?? [{ start: 0, held: true }]).flatMap(({ start, held }) =>
    plan.presses
      .filter((press) => !held || press.down < frozen)
      .map((press) => ({ at: start + press.down, volume }))
      .filter((cue) => cue.at >= from && cue.at < until)
  );
}

// Tells the host where the cursor presses and how loud its click is, when it clicks (`click.sound`).
function recordClicks(cursor: WalkthroughCursor, plan: CursorPlan, env: CursorEnv): void {
  const volume = clickVolume(cursor.click?.sound);

  if (volume !== null) env.clicks?.(env.prefix, heardPresses(plan, volume, env));
}

/**
 * The chains that draw `cursor` on the canvas picture `picture`, ending on `out`; null when it has no track here or
 * nothing of it falls in the clip (an advisory says why, and the picture is left as it is). The caller has checked
 * that the build and the capture can take one.
 */
export function drawCursor(
  cursor: WalkthroughCursor,
  canvas: CursorCanvas,
  env: CursorEnv,
  picture: string,
  out: string
): FilterGraphChain[] | null {
  const track = checkedTrack(cursor, env);

  if (!track) return null;

  assertSameSize(track, canvas.size, env);

  const clock = canvas.retime;
  const made = cursorPlan(cursor, track, canvas, clock ? { ...env, duration: clock.duration } : env);
  const plan = made && clock ? clock.plan(made) : made;
  const legs = plan ? legsOf(plan, env) : null;

  if (!plan || !legs) return null;

  recordClicks(cursor, plan, env);

  const P = env.prefix;
  const draw: Draw = {
    plan,
    factor: factorOf(plan, cursor, env),
    blur: blurWindows(plan.keys, blurThreshold(cursor), canvas.ratio, env),
    env,
  };
  const opaque: FilterGraphChain = { inputs: [picture], filters: [OPAQUE], outputs: [`${P}o`] };
  const rings = ripplesOf(plan, cursor, env, `${P}o`);
  const overlays = legs.flatMap((leg, i) =>
    legOverlays(draw, leg, i === 0 ? rings.out : `${P}k${i - 1}`, i === legs.length - 1 ? out : `${P}k${i}`)
  );

  const prep = legs.flatMap((leg) => leg.prep);

  return [opaque, ...rings.chains, ...prep, ...legs.flatMap((leg) => cursorLeg(draw, leg)), ...overlays];
}

/** The walkthrough's cursor host: its advisories name the pane, its labels start `wlk_`. */
export function walkthroughCursorEnv(env: LayoutEnv): CursorEnv {
  return { ...env, owner: 'walkthrough pane', prefix: 'wlk_' };
}

/**
 * The chains that draw a walkthrough's cursor on the picture `picture`, ending on `out`: on the fitted pane, or with
 * `zoomed`, on the supersampled capture the camera films (`supersample` canvas px per capture px). Null when the
 * layout has no cursor or it cannot be drawn here (an advisory says why, and the picture is left as it is).
 */
export function cursorChains(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  labels: { picture: string; out: string },
  supersample?: number
): FilterGraphChain[] | null {
  const host = walkthroughCursorEnv(env);
  const { fit, size } = place;
  const cursor = withSynthesis(layout, size, host);

  if (!cursor) return null;

  if (cursorBlocked(cursor, host, fit !== null && size !== null) || fit === null || size === null) return null;

  const trimFrom = layout.trim?.from ?? 0;
  const canvas: CursorCanvas = supersample
    ? { map: { x: 0, y: 0, scale: supersample }, ratio: supersample / fit.scale, fitScale: fit.scale, size, trimFrom }
    : { map: fit, ratio: 1, fitScale: fit.scale, size, trimFrom };

  return drawCursor(cursor, canvas, host, labels.picture, labels.out);
}
