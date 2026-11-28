// The flare on the edit canvas: the engine's own plan (flarePlan: seeded once, when the painter is made, so
// a paint draws nothing at random) laid out with radial gradients: gaussian halo, core and streak, flat
// ghost discs. Position follows the eased pass progress, brightness the engine's pass envelope.
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import {
  flarePlan,
  pulseAt,
  REDUCED_ALPHA,
  type FlarePiece,
} from 'ffmpeg-video-composer/src/editor/presets/fx-flare.ts';
import { inWindow, passProgress, passTime, pulseEnvelope } from './fx-time';
import { clipped, rgba } from './painter';

type Paint = (ctx: CanvasRenderingContext2D, t: number) => void;

const STOPS = 8;

// A unit gaussian falloff (σ = 1/3 of the radius) from `alpha` at the centre to 0 at the rim.
function glow(ctx: CanvasRenderingContext2D, color: string, alpha: number): CanvasGradient {
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);

  for (let i = 0; i < STOPS; i++) {
    const u = i / (STOPS - 1);

    gradient.addColorStop(u, rgba(color, i === STOPS - 1 ? 0 : alpha * Math.exp(-4.5 * u * u)));
  }

  return gradient;
}

function disc(ctx: CanvasRenderingContext2D, color: string, alpha: number, inner: number): CanvasGradient {
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);

  gradient.addColorStop(0, rgba(color, alpha));
  gradient.addColorStop(Math.max(0, inner), rgba(color, alpha));
  gradient.addColorStop(1, rgba(color, 0));

  return gradient;
}

function drawPiece(ctx: CanvasRenderingContext2D, piece: FlarePiece, at: [number, number], alpha: number): void {
  const ghost = piece.kind === 'ghost';
  const [rx, ry] = ghost ? [piece.radius + piece.soft, piece.radius + piece.soft] : [piece.w / 2, piece.h / 2];

  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.rotate((piece.angle * Math.PI) / 180);
  ctx.scale(rx, ry);
  ctx.fillStyle = ghost
    ? disc(ctx, piece.color, alpha, piece.radius / (piece.radius + piece.soft))
    : glow(ctx, piece.color, alpha);
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

export function paintFlare(fx: FxContext<'flare'>): Paint {
  const pieces = flarePlan(fx);
  const core = pieces.at(-1) as FlarePiece;
  const { x, y } = fx.target;

  return (ctx, t) => {
    if (!inWindow(fx, t)) return;

    clipped(ctx, fx.target, () => {
      if (fx.reduced) {
        drawPiece(ctx, core, [x + core.cx, y + core.cy], Math.min(REDUCED_ALPHA, fx.peak) * pulseEnvelope(fx, t));

        return;
      }

      const p = passProgress(fx, t) ?? 0;
      const gain = pulseAt(fx, passTime(fx, t));

      if (gain <= 0) return;

      for (const piece of pieces) {
        drawPiece(ctx, piece, [x + piece.cx + piece.dx * p, y + piece.cy + piece.dy * p], fx.peak * piece.alpha * gain);
      }
    });
  };
}
