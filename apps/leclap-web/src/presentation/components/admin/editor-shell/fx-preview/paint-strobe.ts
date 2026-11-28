// The strobe on the edit canvas. The canvas cannot read the picture, so each pulse is a veil of the pulse colour
// over the target at the pulse's strength: the same lerp toward the colour the render does, from the engine's own
// plan (fx-strobe.ts), computed once when the painter is prepared (no seeded draw happens per paint).
import { strobePlan, type StrobePulse } from 'ffmpeg-video-composer/src/editor/presets/fx-strobe.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import type { FxPainter } from './painter';

/** The pulse on at section time `t`, or null between pulses. */
export function pulseAt(plan: StrobePulse[], t: number): StrobePulse | null {
  return plan.find((pulse) => t >= pulse.from && t < pulse.to) ?? null;
}

export function paintStrobe(fx: FxContext<'strobe'>): NonNullable<FxPainter['paint']> {
  const plan = strobePlan(fx);
  const { x, y, w, h, radius } = fx.target;

  return (ctx, t) => {
    const pulse = pulseAt(plan, t);

    if (!pulse) return;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();
    // The render moves the chroma by `chroma` (twice the luma share in rgb mode): the veil takes the colour's share.
    ctx.globalAlpha = pulse.chroma;
    ctx.fillStyle = pulse.color;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  };
}
