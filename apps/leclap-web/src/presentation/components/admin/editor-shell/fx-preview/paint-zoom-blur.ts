// The zoom blur hit on the edit canvas. The canvas cannot read the picture, so it draws the streaks instead:
// rays running outward from the blur's centre, as long as the outermost copy's zoom (strength × hit) from the
// engine's own look and curve (fx-zoom-blur.ts), so a tweak moves the cue the way it moves the render.
import { zoomBlurHit, zoomBlurLook, type ZoomBlurLook } from 'ffmpeg-video-composer/src/editor/presets/fx-zoom-blur.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import type { FxPainter } from './painter';

const RAYS = 28;
/** Where the streaks start, as a share of the target's half diagonal: the centre stays clear, as it does in the render. */
const INNER = 0.35;

/** The blur at section time `t`: its centre (frame px) and the outermost copy's extra zoom, or null between hits. */
export function streakAt(
  fx: FxContext<'zoom-blur'>,
  t: number,
  look: ZoomBlurLook = zoomBlurLook(fx)
): { x: number; y: number; reach: number } | null {
  const hit = zoomBlurHit(fx, t);

  if (hit <= 0) return null;

  return { x: fx.target.x + look.centre.x, y: fx.target.y + look.centre.y, reach: look.strength * hit };
}

export function paintZoomBlur(fx: FxContext<'zoom-blur'>): NonNullable<FxPainter['paint']> {
  const { x, y, w, h } = fx.target;
  const half = Math.hypot(w, h) / 2;
  // Drawn once: an untuned strength comes from fx.random, a stateful stream, so a look per paint would flicker.
  const look = zoomBlurLook(fx);

  return (ctx, t) => {
    const streak = streakAt(fx, t, look);

    if (!streak) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.globalAlpha = Math.min(0.7, 3 * streak.reach);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, half / 140);

    for (let i = 0; i < RAYS; i++) {
      const angle = (2 * Math.PI * i) / RAYS;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const from = half * INNER;
      const to = from + half * (1 - INNER) * Math.min(1, 4 * streak.reach);

      ctx.beginPath();
      ctx.moveTo(streak.x + c * from, streak.y + s * from);
      ctx.lineTo(streak.x + c * to, streak.y + s * to);
      ctx.stroke();
    }

    ctx.restore();
  };
}
