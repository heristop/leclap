// The `rgb-split` designed transition: a wipe left to right whose colour planes do not travel together. The
// red plane's edge leads, the green one follows, the blue one trails, so the wipe edge is a fringe of
// colour (cyan ahead of it, red behind it) that closes up as the three planes land on the incoming scene.
//
// Per plane: a mask (a white frame on a black one, slid in by an overlay whose x is the eased progress of
// THAT plane: evaluated once per frame, no per-pixel expression) becomes the alpha of the incoming scene, the
// result is laid over the outgoing one, and the plane is kept with colorchannelmixer. The three planes are
// added back together with blend. Filters: color, format, split, overlay, alphamerge, colorchannelmixer,
// blend, setpts: all on the on-device allowlist.

import { parseEasing, type EasingSpec } from './easing';
import { easedProgressExpr, fmt } from './hermite';
import { cutSwitch, frameCount, frameGrid, frameWindow } from './transition-hit';
import { DEFAULT_TRANSITION_EASE } from './transition-names';

/** Share of the transition the red plane is ahead of the blue one. */
export const RGB_SPLIT_LAG = 0.24;

/** Per plane: which channel it keeps, and when its edge starts (a share of the lag; red first). */
const PLANES = [
  { keep: 'rr=1:gg=0:bb=0', lag: 0 },
  { keep: 'rr=0:gg=1:bb=0', lag: 0.5 },
  { keep: 'rr=0:gg=0:bb=1', lag: 1 },
] as const;

export interface RgbSplitSpec {
  id: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  ease?: EasingSpec;
  tail: string;
  in: string;
  mix: string;
}

// The plane timings: the trailing plane lands one and a half frames before the end (the transition's last
// frame is at duration - 1/fps, and it must already be the clean incoming scene).
function planeTiming(spec: Pick<RgbSplitSpec, 'duration' | 'fps'>) {
  const span = Math.max(spec.duration * 0.5, spec.duration - 1.5 / spec.fps);

  return { span, travel: span * (1 - RGB_SPLIT_LAG) };
}

/**
 * The frames [from, to) of the transition in which an edge is moving: some plane has left the outgoing scene
 * and not all have landed on the incoming one. Before it the frames are the outgoing scene, after it the
 * incoming one, and only the window goes through the RGB path.
 */
export function rgbSplitWindow(spec: Pick<RgbSplitSpec, 'duration' | 'fps' | 'ease'>): { from: number; to: number } {
  const { span, travel } = planeTiming(spec);
  const fn = parseEasing(spec.ease ?? DEFAULT_TRANSITION_EASE).fn;
  const total = frameCount(spec.duration, spec.fps);
  function moving(frame: number): boolean {
    return PLANES.some((plane) => {
      const progress = fn(Math.min(1, Math.max(0, (frame / spec.fps - span * RGB_SPLIT_LAG * plane.lag) / travel)));

      return progress > 1e-6 && progress < 1 - 1e-6;
    });
  }
  const frames = Array.from({ length: total }, (_, i) => i).filter(moving);

  if (frames.length === 0) return { from: 0, to: 0 };

  return { from: Math.max(0, frames[0] - 1), to: Math.min(total, (frames.at(-1) as number) + 2) };
}

// The three branches of a split, `[<id><prefix>0][<id><prefix>1][<id><prefix>2]`.
function labels(id: string, prefix: string): string {
  return PLANES.map((_, i) => `[${id}${prefix}${i}]`).join('');
}

/** The rgb-split composite: [tail] + [in] → [mix]. */
export function rgbSplitGraph(spec: RgbSplitSpec): string {
  const { id, width: w, height: h, fps } = spec;
  const d = fmt(spec.duration);
  const { span, travel } = planeTiming(spec);
  const { from, to } = rgbSplitWindow(spec);
  const curve = parseEasing(spec.ease ?? DEFAULT_TRANSITION_EASE);
  const grid = frameGrid(fps);

  if (to <= from) return cutSwitch({ ...spec, at: to, format: fmt, out: spec.mix });

  const planes = PLANES.map((plane, i) => {
    const delay = span * RGB_SPLIT_LAG * plane.lag;
    const progress = easedProgressExpr(curve, { delay, duration: travel });

    return (
      `[${id}b${i}][${id}w${i}]overlay=x='${w}*(${progress})-${w}':y=0:eof_action=pass,format=gray[${id}m${i}];` +
      `[${id}i${i}][${id}m${i}]alphamerge[${id}a${i}];` +
      `[${id}t${i}][${id}a${i}]overlay=0:0:format=gbrp,colorchannelmixer=${plane.keep}[${id}p${i}]`
    );
  });

  return [
    `[${spec.tail}]split=2[${id}tk][${id}tr]`,
    `[${spec.in}]split=2[${id}ik][${id}ir]`,
    cutSwitch({ ...spec, at: to, format: fmt, tail: `${id}tk`, in: `${id}ik`, out: `${id}k` }),
    `[${id}tr]${grid},format=gbrp,split=3${labels(id, 't')}`,
    `[${id}ir]${grid},format=gbrp,split=3${labels(id, 'i')}`,
    `color=c=black:s=${w}x${h}:r=${fps}:d=${d},format=yuv420p,split=3${labels(id, 'b')}`,
    `color=c=white:s=${w}x${h}:r=${fps}:d=${d},format=yuv420p,split=3${labels(id, 'w')}`,
    ...planes,
    `[${id}p0][${id}p1]blend=all_mode=addition[${id}rg]`,
    `[${id}rg][${id}p2]blend=all_mode=addition,format=yuv420p[${id}rgb]`,
    `[${id}k][${id}rgb]overlay=0:0:enable=${frameWindow(from, to, fps, fmt)}[${spec.mix}]`,
  ].join(';');
}
