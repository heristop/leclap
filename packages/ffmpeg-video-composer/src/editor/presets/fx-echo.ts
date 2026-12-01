// fx "echo": a ghost trail of the target's own picture (schemas/fx-surface.schemas.ts for the fields).
//
// A copy of the target region (a kit tap) goes through a `tmix` that averages its last `window` frames with
// weights listed oldest first: the newest weighs 1, each older frame `decay` × the one after it, all older ones
// scaled by `intensity`. `trail` weights consecutive frames (a smooth smear behind whatever moves); `ghost`
// weights every other frame and leaves the ones between at 0 (separated, semi-transparent delayed copies, and
// twice the reach for the same `frames`). Still pixels average to themselves, so only the movers trail.
//
// The tmix runs UNGATED over the whole window: it is always fed, so a pass never averages in stale frames
// across a gap (the bug the zoom-blur smear had), and it is fed from `window - 1` frames before the first pass,
// so the first ghost of that pass already has its history. Only the composite is gated: the trail goes over the
// plain picture inside each pass's frames (one mod() gate for every pass), so rest and gap frames are the
// untouched picture, chroma included.
//
// Cost: one tmix of `window` frames per frame of the window (the whole window, not only the passes: it is
// always fed), whatever `repeat` is; see docs/template-configuration.md for the measured per-frame figure.
// Absent under reduced motion; skipped without tmix or overlay (both on the on-device allowlist).

import { reversed } from '@/core/array-compat';
import type { FilterGraphChain } from '@/core/types';
import { fmt } from '@/core/motion/hermite';
import { ECHO_MAX_FRAMES } from '../../schemas/fx-surface.schemas';
import type { FxContext, FxEffect, FxLayer } from './fx-kit';

const DEFAULT_FRAMES = 4;
const DEFAULT_DECAY = 0.6;
/** A ghost takes every GHOST_STEP-th frame. */
const GHOST_STEP = 2;
/** Seconds the history's first frame is allowed to sit before the cut: far above print rounding, far below a frame. */
const TRIM_MARGIN = 1e-5;
/** The widest tmix window: a ghost of ECHO_MAX_FRAMES frames. */
export const ECHO_MAX_WINDOW = GHOST_STEP * (ECHO_MAX_FRAMES - 1) + 1;

export interface EchoLook {
  frames: number;
  decay: number;
  mode: 'trail' | 'ghost';
  intensity: number;
  /** The tmix weights, oldest frame first (the newest is last, at 1). */
  weights: number[];
}

/** The look, a pure function of the fields: nothing is drawn from the seed. */
export function echoLook(fx: Pick<FxContext<'echo'>, 'graphic'>): EchoLook {
  const g = fx.graphic;
  const frames = Math.min(ECHO_MAX_FRAMES, Math.max(2, Math.round(g.frames ?? DEFAULT_FRAMES)));
  const decay = g.decay ?? DEFAULT_DECAY;
  const mode = g.mode ?? 'trail';
  const intensity = Math.max(0, g.intensity ?? 1);
  const step = mode === 'ghost' ? GHOST_STEP : 1;
  const window = step * (frames - 1) + 1;
  // Index i counts frames back from the newest; only every `step`-th one weighs.
  const weights = reversed(
    Array.from({ length: window }, (_, back) => {
      if (back === 0) return 1;

      return back % step === 0 ? intensity * decay ** (back / step) : 0;
    })
  );

  return { frames, decay, mode, intensity, weights };
}

/** The pass gate as a number at section time `t`, the same test the overlay's `enable` writes (the preview reads it). */
export function echoInPass(
  fx: Pick<FxContext<'echo'>, 'at' | 'end' | 'every' | 'passes' | 'duration'>,
  t: number
): boolean {
  if (t < fx.at || t >= fx.end) return false;

  const local = fx.passes > 1 ? (t - fx.at) % fx.every : t - fx.at;

  return local < fx.duration;
}

/**
 * The overlay `enable` that shows the trail only inside each pass's frames. `offset` is where the first pass
 * starts on the layer's own clock (its history comes first). Mid-frame-safe: a frame's timestamp never sits on
 * the rounded edge.
 */
function inPass(fx: FxContext<'echo'>, offset: number): string {
  const half = fmt(0.5 / fx.frame.fps);
  const local = `(t-${fmt(offset)}+${half})`;
  const within = fx.passes > 1 ? `mod(${local},${fmt(fx.every)})` : local;

  return `gte(${local},0)*lt(${within},${fmt(fx.duration)})`;
}

function lower(fx: FxContext<'echo'>): FxLayer[] | null {
  if (fx.reduced) return [];

  if (!fx.has('tmix') || !fx.has('overlay')) return null;

  const look = echoLook(fx);

  if (look.intensity <= 0) return [];

  const p = fx.prefix;
  const fps = fx.frame.fps;
  // History: the frames before the first pass the window reaches back over, on the frame grid, from 0 at least.
  const lead = Math.min(fx.at, (look.weights.length - 1) / fps);
  const start = fx.at - lead;
  const weights = look.weights.map((weight) => fmt(weight)).join(' ');
  const source: FilterGraphChain = {
    inputs: [`${p}tap`],
    filters: [
      // A hair early, not half a frame (trim keeps a frame whose END passes the cut, so half a frame lets the
      // previous one in): `start` is printed rounded to 6 decimals and its frame must never fall just before the cut.
      { type: 'trim', value: `start=${fmt(Math.max(0, start - TRIM_MARGIN))}` },
      { type: 'setpts', value: `N/(${fps}*TB)` },
      { type: 'split', value: '2' },
    ],
    outputs: [`${p}pl`, `${p}mx`],
  };
  const trail: FilterGraphChain = {
    inputs: [`${p}mx`],
    filters: [
      { type: 'tmix', value: `frames=${look.weights.length}:weights='${weights}'` },
      { type: 'settb', value: `1/${fps}` },
    ],
    outputs: [`${p}tm`],
  };
  const plain: FilterGraphChain = {
    inputs: [`${p}pl`],
    filters: [{ type: 'settb', value: `1/${fps}` }],
    outputs: [`${p}pn`],
  };
  const finish: FilterGraphChain = {
    inputs: [`${p}pn`, `${p}tm`],
    filters: [
      { type: 'overlay', value: `x=0:y=0:shortest=1:enable='${inPass(fx, lead)}'` },
      { type: 'setpts', value: `PTS+${fmt(start)}/TB` },
    ],
    outputs: [`${p}ec`],
  };

  return [{ chains: [source, trail, plain, finish], label: `${p}ec`, x: '0', y: '0', taps: [`${p}tap`] }];
}

export const ECHO: FxEffect<'echo'> = { lower };
