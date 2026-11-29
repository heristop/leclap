// The `zoom-blur` designed transition: zoom-through with a radial zoom blur on top (transitions.ts composes
// the two: the fly-through first, this pass on its crossfade).
//
// The blur is the fx primitive's recipe (editor/presets/fx-zoom-blur.ts) on the mixed frame: SAMPLES copies of
// it are zoomed about the frame centre by 1 + STRENGTH × k / SAMPLES × hit(t) (an exact sub-pixel zoom,
// zoom-exact.ts) and blended onto it one by one (a running mean, weights in zoom-blur-blend.ts: the
// sharp frame weighs most, the copies fade with their zoom). Blurring the mix
// rather than each side blurs the outgoing tail and the incoming head at once, for N zooms instead of 2N.
// hit(t) = sin(PI × e(t))^SHOULDER on the transition's eased progress e: 0 on the first and last frames of the transition (the
// last is at t = duration - 1 / fps, so the eased progress is stretched to reach 1 there: plain frames, as the neighbouring sections show), 1 where the scenes cross. Filters: split, setpts, scale, format,
// zoompan, settb, blend (all on the on-device allowlist).

import { parseEasing, type EasingSpec } from './easing';
import { easedProgressExpr, fmt } from './hermite';
import { exactZoomFilters, ZOOM_TIME } from './zoom-exact';
import { zoomBlurOpacities } from './zoom-blur-blend';

/** Copies blended on top of the picture (each costs one exact zoom per frame: measured: docs/template-configuration.md). */
export const ZOOM_BLUR_SAMPLES = 3;
/** Extra scale of the outermost copy at the peak: edges streak by this share of their distance from the centre. */
export const ZOOM_BLUR_STRENGTH = 0.16;
/** Exponent of the hit's sine: below 1 it flattens the peak, so the streak holds a few frames around the cut. */
export const ZOOM_BLUR_SHOULDER = 0.6;

export interface ZoomBlurPass {
  id: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  ease?: EasingSpec;
  /** The frames to blur (label without brackets) and the blurred result. */
  from: string;
  out: string;
}

/** The time of the transition's last frame: with n frames at fps its timestamps stop one frame short of the duration. */
function lastFrameTime(pass: Pick<ZoomBlurPass, 'duration' | 'fps'>): number {
  return Math.max(1 / pass.fps, pass.duration - 1 / pass.fps);
}

/** The blur's hit as an expression in ZOOM_TIME: 0 on the first and last frame of the transition, 1 where it peaks. */
export function hitExpr(pass: Pick<ZoomBlurPass, 'duration' | 'ease' | 'fps'>, defaultEase: string): string {
  const progress = easedProgressExpr(
    parseEasing(pass.ease ?? defaultEase),
    { delay: 0, duration: lastFrameTime(pass) },
    `(${ZOOM_TIME})`
  );

  return `pow(max(0,sin(PI*(${progress}))),${ZOOM_BLUR_SHOULDER})`;
}

// Both streams of a blend carry the frame clock as their timebase (pts = N): AVTB rounds the base's stamps and
// the copies' differently, and the blend then pairs every third frame with its neighbour's copy.
/** [from] → [out]: the frame with its zoomed copies blended over it. */
export function zoomBlurPass(pass: ZoomBlurPass, defaultEase: string): string {
  const { id, width, height, fps } = pass;
  const hit = hitExpr(pass, defaultEase);
  const copies = Array.from({ length: ZOOM_BLUR_SAMPLES }, (_, i) => i + 1);
  const forks = [0, ...copies].map((k) => `${id}zf${k}`);
  const zoomed = copies.map((k) => {
    const zoom = `1+${fmt((ZOOM_BLUR_STRENGTH * k) / ZOOM_BLUR_SAMPLES)}*(${hit})`;
    const chain = exactZoomFilters({ zoom }, { width, height, fps, identityAtRest: true }).join(',');

    return `[${id}zf${k}]${chain},settb=1/${fps}[${id}zz${k}]`;
  });
  // A running mean at the opacities of zoom-blur-blend.ts: the sharp frame weighs most, the copies fade with k.
  const opacities = zoomBlurOpacities(ZOOM_BLUR_SAMPLES);
  const blends = copies.map((k) => {
    const opacity = opacities[k - 1];
    const under = k === 1 ? `${id}za0` : `${id}zb${k - 1}`;
    const out = k === ZOOM_BLUR_SAMPLES ? pass.out : `${id}zb${k}`;

    return `[${under}][${id}zz${k}]blend=all_mode=normal:all_opacity=${opacity}:shortest=1[${out}]`;
  });

  return [
    `[${pass.from}]split=${forks.length}${forks.map((fork) => `[${fork}]`).join('')}`,
    `[${id}zf0]setpts=N/(${fps}*TB),settb=1/${fps}[${id}za0]`,
    ...zoomed,
    ...blends,
  ].join(';');
}
