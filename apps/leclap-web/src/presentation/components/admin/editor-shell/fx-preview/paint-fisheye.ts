// The fisheye on the edit canvas. The canvas cannot bend the picture, so it draws what the lens does to a
// square grid: each straight line bowed away from the lens axis, from the engine's own plan (fx-fisheye.ts),
// so a tweak moves the cue the way it moves the render. Drawn during each pass; still under reduced motion.
import { fisheyePlan, lensSource, type FisheyePlan } from 'ffmpeg-video-composer/src/editor/presets/fx-fisheye.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import { passStarts } from './paint-marks';
import type { FxPainter } from './painter';

type Point = [number, number];

/** Grid lines drawn each way across the target. */
const LINES = 5;
/** Points along each line. */
const SAMPLES = 24;

/** Where the picture's pixel (sx, sy) lands in the finished target, found along the ray from the lens axis. */
export function sourceToFinal(plan: FisheyePlan, w: number, h: number, sx: number, sy: number): Point | null {
  const ax = plan.cx * w;
  const ay = plan.cy * h;
  const dist = Math.hypot(sx - ax, sy - ay);

  // The sampling radius grows with the output radius, so bisect the output radius whose source is `dist` away.
  const dir = dist < 1e-6 ? [0, 0] : [(sx - ax) / dist, (sy - ay) / dist];
  const at = (u: number): number => {
    const [px, py] = lensSource(plan, w, h, ax + dir[0] * u, ay + dir[1] * u);

    return Math.hypot(px - ax, py - ay);
  };
  let [low, high] = [0, dist];

  for (let i = 0; i < 28; i++) {
    const mid = (low + high) / 2;

    if (at(mid) < dist) low = mid;

    if (at(mid) >= dist) high = mid;
  }

  const u = (low + high) / 2;
  const fx = ((ax + dir[0] * u - plan.crop.x) * w) / plan.crop.w;
  const fy = ((ay + dir[1] * u - plan.crop.y) * h) / plan.crop.h;

  return fx >= 0 && fx <= w && fy >= 0 && fy <= h ? [fx, fy] : null;
}

/** The bowed grid, as polylines in target px (a line leaving the target ends where it does). */
export function fisheyeGrid(fx: FxContext<'fisheye'>): Point[][] {
  const plan = fisheyePlan(fx);
  const { w, h } = fx.target;
  const along = Array.from({ length: SAMPLES + 1 }, (_, i) => i / SAMPLES);
  const across = Array.from({ length: LINES }, (_, i) => (i + 1) / (LINES + 1));
  const lines = [
    ...across.map((a) => along.map((u): Point => [a * w, u * h])),
    ...across.map((a) => along.map((u): Point => [u * w, a * h])),
  ];

  return lines.map((line) =>
    line.map(([x, y]) => sourceToFinal(plan, w, h, x, y)).filter((p): p is Point => p !== null)
  );
}

export function paintFisheye(fx: FxContext<'fisheye'>): NonNullable<FxPainter['paint']> {
  const grid = fisheyeGrid(fx);
  const starts = passStarts(fx);
  const { x, y } = fx.target;

  return (ctx, t) => {
    if (!starts.some((t0) => t >= t0 && t <= t0 + fx.duration)) return;

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2;

    for (const line of grid) {
      ctx.beginPath();

      for (const [i, [px, py]] of line.entries()) {
        if (i === 0) ctx.moveTo(x + px, y + py);

        if (i > 0) ctx.lineTo(x + px, y + py);
      }

      ctx.stroke();
    }

    ctx.restore();
  };
}
