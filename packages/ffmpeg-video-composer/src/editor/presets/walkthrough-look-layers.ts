// The layers a spotlight look lays over its backdrop, step by step (layout-walkthrough-looks.ts): the settled
// region, a crop of the pane rounded by a crisp sprite and grown by a zoompan on a damped spring (with the lift's
// rise and shadow), and the ring, a stroke over its glow that follows the hole's glides and the region's settle.
// Each branch is trimmed to the window it draws in.

import type { FilterGraphChain } from '@/core/types';
import type { Rect } from '@/core/layout/comparison-geometry';
import type { LookStep } from '@/core/layout/walkthrough-look-timeline';
import { easedProgressExpr, fmt } from '@/core/motion/hermite';
import { FOCUS_ENTRY, FOCUS_RING_SETTLE, FOCUS_UNSETTLE } from '@/core/motion/focus-easing';
import type { ResolvedFocusLook } from '../../schemas/focus-looks';
import { LIFT_RAMP_SHARE, scaleExpr, trackExpr, until } from './walkthrough-look-sprites';
import type { LayoutEnv } from './layout-env';

export const P = 'wlk_l';
const EPSILON = 1e-9;
/** Seconds a settled region takes to come in over the hole's soft edge. */
const REGION_FADE = 0.1;
/** The share of a glide over which the ring hands over to the next region's ring. */
const RING_HANDOVER = 0.4;

export interface LookContext {
  look: ResolvedFocusLook;
  env: LayoutEnv;
  ramp: number;
  /** The region settles (a spring, a rise or a shadow): it is drawn as a layer of its own. */
  settles: boolean;
  /** Margin of a ring sprite around its region. */
  ringPad: number;
  /** The canvas a settled region is drawn on, in pane px. */
  canvas: (rect: Rect) => Rect;
}

export interface StepSprites {
  hole: string;
  region: string | null;
  shadow: string | null;
  ring: string | null;
  glow: string | null;
}

/** The layers drawn so far, and the picture the next one is laid on. */
export interface Build {
  chains: FilterGraphChain[];
  top: string;
}

/** When a step's region settles: from its arrival, on the frame grid, until it has come back or released. */
export function settleWindow(step: LookStep, fps: number, duration: number): { from: number; to: number } | null {
  const from = Math.ceil(step.arrive * fps - 1e-6) / fps;
  const released = step.exit ? step.exit.at + step.exit.span : step.end;
  const to = Math.min(step.leave ? step.leave.at + FOCUS_UNSETTLE : released, duration);

  return to - from > EPSILON ? { from, to } : null;
}

function fadeOut(step: LookStep, fps: number): string[] {
  if (step.leave) return [`t=out:st=${fmt(step.leave.at + FOCUS_UNSETTLE / 2)}:d=${fmt(FOCUS_UNSETTLE / 2)}:alpha=1`];

  if (!step.exit) return [];

  return [`t=out:st=${fmt(step.exit.at)}:d=${fmt(Math.max(step.exit.span, 1 / fps))}:alpha=1`];
}

// The lift's shadow under the region: its sprite in black at the look's strength, rising with the lift.
function shadowChains(
  ctx: LookContext,
  index: number,
  shadow: string,
  window: { from: number; to: number },
  size: string
) {
  const fps = ctx.env.fps;

  return [
    {
      filters: [
        { type: 'color', value: `c=black:s=${size}:r=${fps}:d=${fmt(window.to)}` },
        { type: 'trim', value: `start=${fmt(window.from)}` },
      ],
      outputs: [`${P}sk${index}`],
    },
    {
      inputs: [`${P}sk${index}`, shadow],
      filters: [
        { type: 'alphamerge' },
        until(window.to),
        { type: 'lutyuv', value: `a=val*${fmt(ctx.look.lift.shadow)}` },
        { type: 'fade', value: `t=in:st=${fmt(window.from)}:d=${fmt(ctx.ramp * LIFT_RAMP_SHARE)}:alpha=1` },
      ],
      outputs: [`${P}s${index}`],
    },
  ];
}

/** The settled region: a crop of the pane, rounded, over the lift's shadow, grown by a zoompan. */
export function regionLayer(
  ctx: LookContext,
  build: Build,
  item: { step: LookStep; index: number; sprites: StepSprites; window: { from: number; to: number } }
): void {
  const { step, index, sprites, window } = item;
  const fps = ctx.env.fps;
  const canvas = ctx.canvas(step.rect);
  const centre = { x: fmt(step.rect.x + step.rect.w / 2 - canvas.x), y: fmt(step.rect.y + step.rect.h / 2 - canvas.y) };
  const size = `${canvas.w}x${canvas.h}`;
  const time = `(${fmt(window.from)}+on/${fps})`;
  const content = `${P}r${index}`;
  const shadow = sprites.shadow ? shadowChains(ctx, index, sprites.shadow, window, size) : [];
  const picture = sprites.shadow ? `${P}sr${index}` : content;
  const fades = [`t=in:st=${fmt(window.from)}:d=${fmt(REGION_FADE)}:alpha=1`, ...fadeOut(step, fps)];

  build.chains.push(
    {
      inputs: [`${P}p${index}`],
      filters: [
        { type: 'trim', value: `start=${fmt(window.from)}:end=${fmt(window.to)}` },
        { type: 'crop', value: `${canvas.w}:${canvas.h}:${canvas.x}:${canvas.y}` },
      ],
      outputs: [`${P}c${index}`],
    },
    {
      inputs: [`${P}c${index}`, sprites.region as string],
      filters: [{ type: 'alphamerge' }, until(window.to)],
      outputs: [content],
    },
    ...shadow,
    ...(sprites.shadow
      ? [{ inputs: [`${P}s${index}`, content], filters: [{ type: 'overlay', value: '0:0' }], outputs: [picture] }]
      : []),
    {
      inputs: [picture],
      filters: [
        {
          type: 'zoompan',
          value:
            `z='${scaleExpr(ctx.look, step, ctx.ramp, time)}':x='${centre.x}-${centre.x}/zoom':` +
            `y='${centre.y}-${centre.y}/zoom':d=1:s=${size}:fps=${fps}`,
        },
        { type: 'setpts', value: `PTS+${fmt(window.from)}/TB` },
        ...fades.map((value) => ({ type: 'fade', value })),
      ],
      outputs: [`${P}q${index}`],
    },
    {
      inputs: [build.top, `${P}q${index}`],
      filters: [{ type: 'overlay', value: `${canvas.x}:${canvas.y}:eof_action=pass` }],
      outputs: [`${P}o${index}`],
    }
  );
  build.top = `${P}o${index}`;
}

// The ring's timing: in after the dim at an entry (from 4 % larger), or over the end of the glide into it; out over
// the start of the glide away from it, or with the release.
function ringTiming(ctx: LookContext, step: LookStep) {
  if (step.entry === null) {
    const handover = step.glide * RING_HANDOVER;

    return {
      start: step.start,
      settle: '',
      fadeIn: `t=in:st=${fmt(step.start + step.glide - handover)}:d=${fmt(handover)}:alpha=1`,
    };
  }

  const start = step.entry + ctx.look.ring.delay;
  const progress = easedProgressExpr({ fn: FOCUS_ENTRY }, { delay: start, duration: ctx.ramp }, 't');

  return {
    start,
    settle: `*(${fmt(FOCUS_RING_SETTLE)}-${fmt(FOCUS_RING_SETTLE - 1)}*(${progress}))`,
    fadeIn: `t=in:st=${fmt(start)}:d=${fmt(ctx.ramp)}:alpha=1`,
  };
}

function ringFadeOut(step: LookStep, end: number, fps: number): string {
  if (step.leave) return `t=out:st=${fmt(step.leave.at)}:d=${fmt(step.leave.span * RING_HANDOVER)}:alpha=1`;

  return `t=out:st=${fmt(step.exit?.at ?? end)}:d=${fmt(Math.max(step.exit?.span ?? 0, 1 / fps))}:alpha=1`;
}

/** The ring: a stroke over its glow, following the hole's glides and the region's settle. */
export function ringLayer(
  ctx: LookContext,
  build: Build,
  item: { step: LookStep; index: number; sprites: StepSprites }
) {
  const { step, index, sprites } = item;
  const { ring } = ctx.look;
  const fps = ctx.env.fps;
  const pad = ctx.ringPad;
  const timing = ringTiming(ctx, step);
  const end = step.leave ? step.leave.at + step.leave.span * RING_HANDOVER : step.end;

  if (end - timing.start <= EPSILON) return;

  const track = trackExpr(step, 't', true);
  const scale = `(${ctx.settles ? scaleExpr(ctx.look, step, ctx.ramp, 't') : '1'})${timing.settle}`;
  const size = `${step.rect.w + 2 * pad}x${step.rect.h + 2 * pad}`;

  build.chains.push(
    {
      filters: [
        { type: 'color', value: `c=${ctx.env.color(ring.color)}:s=${size}:r=${fps}:d=${fmt(end)}` },
        { type: 'trim', value: `start=${fmt(timing.start)}` },
        { type: 'split', value: '2' },
      ],
      outputs: [`${P}gc${index}`, `${P}rc${index}`],
    },
    {
      inputs: [`${P}gc${index}`, sprites.glow as string],
      filters: [{ type: 'alphamerge' }, until(end), { type: 'lutyuv', value: `a=val*${fmt(ring.glow)}` }],
      outputs: [`${P}gg${index}`],
    },
    {
      inputs: [`${P}rc${index}`, sprites.ring as string],
      filters: [{ type: 'alphamerge' }, until(end)],
      outputs: [`${P}rr${index}`],
    },
    {
      inputs: [`${P}gg${index}`, `${P}rr${index}`],
      filters: [
        { type: 'overlay', value: '0:0' },
        {
          type: 'scale',
          value: `w='(${track('w')})*${scale}+${2 * pad}':h='(${track('h')})*${scale}+${2 * pad}':eval=frame`,
        },
        { type: 'fade', value: timing.fadeIn },
        { type: 'fade', value: ringFadeOut(step, end, fps) },
      ],
      outputs: [`${P}ring${index}`],
    },
    {
      inputs: [build.top, `${P}ring${index}`],
      filters: [
        { type: 'overlay', value: `x='${track('cx')}-overlay_w/2':y='${track('cy')}-overlay_h/2':eof_action=pass` },
      ],
      outputs: [`${P}t${index}`],
    }
  );
  build.top = `${P}t${index}`;
}
