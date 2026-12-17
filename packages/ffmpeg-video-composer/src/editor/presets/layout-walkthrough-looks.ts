// The spotlight looks past classic (soft, rounded, ring, lift; schemas/focus-looks.ts), drawn on the pane picture
// before it is laid on the section frame. A copy of the pane, darkened toward the dim colour and drained of its
// colour by one lutyuv, is laid over it through a mask: white everywhere, each region a hole in it. A step's hole is
// a pre-rendered rounded, feathered `mask:` sprite (no blur at render time), placed by overlay x/y expressions and,
// while it glides in from the previous region, sized by a per-frame scale. The dim eases in and out by stepping the
// lutyuv's strength, one enable window per frame of a ramp. The region then settles and the ring follows it
// (walkthrough-look-layers.ts). Every branch is trimmed to the window it draws in, so a step costs nothing outside it.
//
// On-device filters only: split, lutyuv, color, alphamerge, overlay, scale, trim, crop, zoompan, setpts, fade, format.

import type { FilterGraphChain } from '@/core/types';
import { mapSourceRect, type Fit, type Rect } from '@/core/layout/comparison-geometry';
import type { WalkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { walkthroughFocusTransitions } from '@/core/layout/walkthrough-timeline';
import { lookTimeline, type DimSample, type LookStep } from '@/core/layout/walkthrough-look-timeline';
import { fmt } from '@/core/motion/hermite';
import { FOCUS_SETTLE_GAIN } from '@/core/motion/focus-easing';
import { WALKTHROUGH_FOCUS_RAMP, type WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { resolveFocusLook, type ResolvedFocusLook } from '../../schemas/focus-looks';
import { featherPad } from './mask-shape';
import {
  backdropLut,
  clip,
  grow,
  rgbOfToken,
  ringPath,
  roundedRect,
  spriteUrl,
  trackExpr,
  until,
  windowsExpr,
} from './walkthrough-look-sprites';
import {
  P,
  regionLayer,
  ringLayer,
  settleWindow,
  type Build,
  type LookContext,
  type StepSprites,
} from './walkthrough-look-layers';
import type { LayoutEnv } from './layout-env';

/** The most samples a second a ramp takes: each one is a lutyuv in the graph. */
const DIM_RATE = 30;
/** A feather is the CSS blur of the approved preview: a gaussian of σ = feather / 2, whose 10-90 % ramp is this. */
const FEATHER_SPREAD = 1.28;
/** The ring's glow: the preview's 14 px shadow blur, as a 10-90 % ramp. */
const GLOW_SPREAD = 18;
/** The lift's shadow: 36 px of blur (46 px of ramp), 14 px below the region. */
const SHADOW_SPREAD = 46;
const SHADOW_DROP = 14;
/** The filters the looks draw with; a build without one falls back to classic. */
const NEEDED = ['split', 'lutyuv', 'color', 'alphamerge', 'overlay', 'scale', 'trim', 'format'];
const LAYERED = ['crop', 'zoompan', 'setpts', 'fade'];

type Note = (message: string) => void;

function settlesOf(look: ResolvedFocusLook): boolean {
  return look.settle > 0 || look.lift.scale > 1 || look.lift.shadow > 0;
}

/** The first filter a look needs that this build lacks; null when it has them all. */
function missingFilter(look: ResolvedFocusLook, env: LayoutEnv): string | null {
  const needed = settlesOf(look) || look.ring.width > 0 ? [...NEEDED, ...LAYERED] : NEEDED;

  return needed.find((filter) => env.missing?.has(filter)) ?? null;
}

interface Hole {
  feather: number;
  pad: number;
}

function contextOf(look: ResolvedFocusLook, env: LayoutEnv, pane: Rect, ramp: number): LookContext {
  // The margin a settled region's canvas keeps around it: its growth plus the hole's feather, and the lift's shadow.
  function margin(rect: Rect): number {
    const growth = FOCUS_SETTLE_GAIN * look.settle * 1.2 + (look.lift.scale - 1);
    const settle = Math.ceil((Math.max(rect.w, rect.h) / 2) * growth) + featherPad(look.feather * FEATHER_SPREAD) + 2;
    const shadow = look.lift.shadow > 0 ? SHADOW_DROP + featherPad(SHADOW_SPREAD) : 0;

    return Math.max(settle, shadow);
  }

  return {
    look,
    env,
    ramp,
    settles: settlesOf(look),
    ringPad: featherPad(GLOW_SPREAD) + Math.ceil(look.ring.width) + 2,
    canvas: (rect) => clip(grow(rect, margin(rect)), pane.w, pane.h),
  };
}

// A step's sprites, registered as held extra inputs; null when the host takes none.
function stepSprites(ctx: LookContext, hole: Hole, step: LookStep, index: number): StepSprites | null {
  const { rect } = step;
  const { radius, ring, lift } = ctx.look;

  function input(key: string, url: string): string | null {
    return ctx.env.input(`${P}_${key}${index}`, { url, still: true, hold: true });
  }

  const holeRect = { ...rect, x: hole.pad, y: hole.pad };
  const holeUrl = spriteUrl(rect.w + 2 * hole.pad, rect.h + 2 * hole.pad, roundedRect(holeRect, radius), hole.feather);
  const holeSprite = input('hole', holeUrl);

  if (!holeSprite) return null;

  const canvas = ctx.canvas(rect);
  const inCanvas = { ...rect, x: rect.x - canvas.x, y: rect.y - canvas.y };
  const dropped = { ...inCanvas, y: inCanvas.y + SHADOW_DROP };
  const [w, h] = [rect.w + 2 * ctx.ringPad, rect.h + 2 * ctx.ringPad];
  const stroke = ringPath({ ...rect, x: ctx.ringPad, y: ctx.ringPad }, ring.width, radius);
  const shadowUrl = spriteUrl(canvas.w, canvas.h, roundedRect(dropped, radius), SHADOW_SPREAD);

  return {
    hole: holeSprite,
    // The settled region fades out with the hole's feather: a crisp mask would cut a hard edge over the soft one.
    region: ctx.settles
      ? input('region', spriteUrl(canvas.w, canvas.h, roundedRect(inCanvas, radius), hole.feather))
      : null,
    shadow: lift.shadow > 0 ? input('shadow', shadowUrl) : null,
    ring: ring.width > 0 ? input('ring', spriteUrl(w, h, stroke, 0)) : null,
    glow: ring.width > 0 ? input('glow', spriteUrl(w, h, stroke, GLOW_SPREAD)) : null,
  };
}

/** A step's hole on the mask: its sprite, sized and placed along the glide into it, gone when it ends. */
function holeChains(
  ctx: LookContext,
  hole: Hole,
  item: { step: LookStep; index: number; sprite: string }
): FilterGraphChain[] {
  const { step, index, sprite } = item;
  const { pad } = hole;
  const glide = step.from ? trackExpr(step, 't') : null;
  const sized = glide
    ? [{ type: 'scale', value: `w='${glide('w')}+${2 * pad}':h='${glide('h')}+${2 * pad}':eval=frame` }]
    : [];
  const place = glide
    ? `x='${glide('cx')}-overlay_w/2':y='${glide('cy')}-overlay_h/2'`
    : `x=${fmt(step.rect.x - pad)}:y=${fmt(step.rect.y - pad)}`;
  const size = `${step.rect.w + 2 * pad}x${step.rect.h + 2 * pad}`;

  return [
    {
      filters: [
        { type: 'color', value: `c=black:s=${size}:r=${ctx.env.fps}:d=${fmt(step.end)}` },
        { type: 'trim', value: `start=${fmt(step.start)}` },
      ],
      outputs: [`${P}k${index}`],
    },
    {
      inputs: [`${P}k${index}`, sprite],
      filters: [{ type: 'alphamerge' }, until(step.end), ...sized],
      outputs: [`${P}h${index}`],
    },
    {
      inputs: [`${P}m${index}`, `${P}h${index}`],
      filters: [{ type: 'overlay', value: `${place}:eof_action=pass` }],
      outputs: [`${P}m${index + 1}`],
    },
  ];
}

// The backdrop's strength over time: one lutyuv at full strength over every full window, one per ramp sample.
function backdropFilters(ctx: LookContext, dim: readonly DimSample[], paint: string) {
  const look = { dim: ctx.look.dim, desaturate: ctx.look.desaturate, color: rgbOfToken(ctx.env.color(paint)) };
  const full = dim.filter((sample) => sample.alpha >= 1);
  const ramps = dim.filter((sample) => sample.alpha < 1);

  return [
    ...(full.length > 0 ? [{ type: 'lutyuv', value: `${backdropLut(look, 1)}:enable=${windowsExpr(full)}` }] : []),
    ...ramps.map((sample) => ({
      type: 'lutyuv',
      value: `${backdropLut(look, sample.alpha)}:enable=${windowsExpr([sample])}`,
    })),
  ];
}

interface GraphIo {
  picture: string;
  out: string;
  pane: Rect;
  /** The dim colour token. */
  paint: string;
  hole: Hole;
}

// The backdrop laid through the mask of every hole, then each step's settled region and ring.
function lookGraph(
  ctx: LookContext,
  timeline: { steps: LookStep[]; dim: DimSample[] },
  sprites: readonly StepSprites[],
  io: GraphIo
): FilterGraphChain[] {
  const { steps, dim } = timeline;
  const { env } = ctx;
  const windows = steps.map((step) => (ctx.settles ? settleWindow(step, env.fps, env.duration) : null));
  const branches = windows.flatMap((window, index) => (window ? [`${P}p${index}`] : []));
  const split = [`${P}base`, `${P}bd`, ...branches];
  const length = env.duration > 0 ? `:d=${fmt(env.duration)}` : '';
  const build: Build = {
    chains: [
      { inputs: [io.picture], filters: [{ type: 'split', value: String(split.length) }], outputs: split },
      { inputs: [`${P}bd`], filters: backdropFilters(ctx, dim, io.paint), outputs: [`${P}dim`] },
      {
        filters: [{ type: 'color', value: `c=white:s=${io.pane.w}x${io.pane.h}:r=${env.fps}${length}` }],
        outputs: [`${P}m0`],
      },
      ...steps.flatMap((step, index) => holeChains(ctx, io.hole, { step, index, sprite: sprites[index].hole })),
      { inputs: [`${P}m${steps.length}`], filters: [{ type: 'format', value: 'gray' }], outputs: [`${P}mask`] },
      { inputs: [`${P}dim`, `${P}mask`], filters: [{ type: 'alphamerge' }], outputs: [`${P}veil`] },
      {
        inputs: [`${P}base`, `${P}veil`],
        filters: [{ type: 'overlay', value: `0:0:enable=${windowsExpr(dim)}` }],
        outputs: [`${P}o`],
      },
    ],
    top: `${P}o`,
  };

  for (const [index, step] of steps.entries()) {
    const window = windows[index];

    if (window) regionLayer(ctx, build, { step, index, sprites: sprites[index], window });

    if (sprites[index].ring) ringLayer(ctx, build, { step, index, sprites: sprites[index] });
  }

  return [...build.chains, { inputs: [build.top], filters: [{ type: 'null' }], outputs: [io.out] }];
}

// The focus transitions with their regions in pane px; a region that maps to less than 2 px of the pane is none.
function paneTransitions(layout: WalkthroughLayout, place: { fit: Fit; pane: Rect }, duration: number) {
  const { fit, pane } = place;

  function local(rect: Rect | null): Rect | null {
    const mapped = rect ? mapSourceRect(rect, fit, pane) : null;

    return mapped && mapped.w >= 2 && mapped.h >= 2 ? { ...mapped, x: mapped.x - pane.x, y: mapped.y - pane.y } : null;
  }

  return walkthroughFocusTransitions(layout, duration).map((transition) => ({
    ...transition,
    from: local(transition.from),
    to: local(transition.to),
  }));
}

/**
 * The look's chains, reading the pane picture `picture` and writing `out`; null when the look cannot be drawn here
 * (the walkthrough then draws classic, which says why when it cannot either).
 */
export function lookChains(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  labels: { picture: string; out: string },
  note: Note
): FilterGraphChain[] | null {
  const { focus } = layout;
  const { fit, rect: pane } = place;

  if (!focus || !fit) return null;

  const look = resolveFocusLook(focus);
  const missing = missingFilter(look, env);

  if (missing) {
    note(
      `[walkthrough_look_unavailable] walkthrough pane: this FFmpeg build has no ${missing}, so the ${look.look} ` +
        'spotlight is drawn classic'
    );

    return null;
  }

  const ramp = focus.ramp ?? WALKTHROUGH_FOCUS_RAMP;
  const transitions = paneTransitions(layout, { fit, pane }, env.duration);
  const timeline = lookTimeline(transitions, {
    ramp,
    glide: look.glide,
    duration: env.duration,
    rate: Math.min(env.fps, DIM_RATE),
  });

  if (timeline.steps.length === 0) {
    return [{ inputs: [labels.picture], filters: [{ type: 'null' }], outputs: [labels.out] }];
  }

  const ctx = contextOf(look, env, pane, ramp);
  const hole = { feather: look.feather * FEATHER_SPREAD, pad: featherPad(look.feather * FEATHER_SPREAD) + 1 };
  const sprites = timeline.steps.map((step, index) => stepSprites(ctx, hole, step, index));

  if (sprites.some((sprite) => sprite === null)) {
    note('[walkthrough_look_unavailable] walkthrough pane: no extra input for its sprites, so it is drawn classic');

    return null;
  }

  return lookGraph(ctx, timeline, sprites as StepSprites[], { ...labels, pane, paint: focus.color ?? '#000000', hole });
}
