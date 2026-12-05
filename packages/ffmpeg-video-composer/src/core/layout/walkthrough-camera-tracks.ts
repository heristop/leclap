import { easedProgressExpr, fmt } from '../motion/hermite';

// One camera track (the zoom, or a corner coordinate) as an FFmpeg expression in time. Pure. Each move is a
// function of its own linear progress, sampled at compile time and lowered by the Hermite fit (motion/hermite.ts),
// so the render evaluates a few multiply-adds per frame and no transcendental call. A move that turns back (the
// zoom of a flight between two regions pulls out, then pushes in) is split at its turning point, so every piece
// runs one way and is lowered as an eased step from its start value to its end value.

export interface TrackMove {
  /** Section seconds where the move starts. */
  at: number;
  /** Seconds the move takes. */
  span: number;
  /** The track's value at linear progress p in [0, 1]. */
  value: (p: number) => number;
}

const PROBES = 64;
const REFINE = 40;
const FLAT = 1e-6;

// The progress of the extremum between two probes around a turning point (golden-free ternary search).
function turningPoint(value: (p: number) => number, lo: number, hi: number, rising: boolean): number {
  let [a, b] = [lo, hi];

  for (let i = 0; i < REFINE; i++) {
    const m1 = a + (b - a) / 3;
    const m2 = b - (b - a) / 3;
    const keepLeft = rising ? value(m1) > value(m2) : value(m1) < value(m2);

    if (keepLeft) b = m2;

    if (!keepLeft) a = m1;
  }

  return (a + b) / 2;
}

/** The progress points where the move turns back, with 0 and 1 at the ends. */
function pieceBounds(value: (p: number) => number, scale: number): number[] {
  const bounds = [0];
  let direction = 0;

  for (let i = 1; i <= PROBES; i++) {
    const [p0, p1] = [(i - 1) / PROBES, i / PROBES];
    const step = value(p1) - value(p0);
    const sign = Math.abs(step) <= FLAT * scale ? 0 : Math.sign(step);

    if (sign !== 0 && direction !== 0 && sign !== direction) {
      bounds.push(turningPoint(value, Math.max(0, p0 - 1 / PROBES), p1, direction > 0));
    }

    if (sign !== 0) direction = sign;
  }

  bounds.push(1);

  return bounds;
}

/** The track: `initial`, then one eased step per piece of each move, in time `time`. */
export function pathTrackExpr(initial: number, moves: readonly TrackMove[], time: string): string {
  const terms = moves.flatMap((move) => {
    const scale = Math.max(1, Math.abs(move.value(0)), Math.abs(move.value(1)));
    const bounds = pieceBounds(move.value, scale);

    return bounds.slice(1).flatMap((end, index) => {
      const start = bounds[index];
      const [from, to] = [move.value(start), move.value(end)];
      const delta = to - from;

      if (Math.abs(delta) <= FLAT * scale) return [];

      function fn(r: number): number {
        return (move.value(start + r * (end - start)) - from) / delta;
      }

      const window = { delay: move.at + start * move.span, duration: (end - start) * move.span };

      return [`${fmt(delta)}*(${easedProgressExpr({ fn }, window, time)})`];
    });
  });

  return [fmt(initial), ...terms].join('+');
}
