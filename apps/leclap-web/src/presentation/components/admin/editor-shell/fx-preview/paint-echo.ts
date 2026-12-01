// The echo trail on the edit canvas. The canvas cannot read the picture, so it draws the ghosts instead: the
// target outline repeated behind itself (up and to the left, as if the picture were drifting right and down),
// one copy per weighted frame, as bright as the engine's own tmix weights (fx-echo.ts) say, only inside a pass.
// The look is read once from the engine, so a tweak moves the cue the way it moves the render and nothing is
// drawn at random on a paint.
import { echoInPass, echoLook, type EchoLook } from 'ffmpeg-video-composer/src/editor/presets/fx-echo.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import type { FxPainter } from './painter';

/** How far one frame of lag sits behind the picture, as a share of the target's short side. */
const STEP = 0.025;

export interface EchoGhost {
  /** Frames back (1 = the frame before the current one). */
  lag: number;
  /** Share of the mean this frame holds, 0..1 (the weights normalised like tmix does). */
  alpha: number;
}

/** The ghosts the weights describe: every older frame that weighs, as bright as its share of the mean. */
export function echoGhosts(look: EchoLook): EchoGhost[] {
  const total = look.weights.reduce((sum, weight) => sum + weight, 0);
  const newest = look.weights.length - 1;

  return look.weights
    .slice(0, newest)
    .map((weight, i) => ({ lag: newest - i, alpha: weight / total }))
    .filter((ghost) => ghost.alpha > 0)
    .toReversed();
}

export function paintEcho(fx: FxContext<'echo'>): NonNullable<FxPainter['paint']> {
  const { x, y, w, h } = fx.target;
  const ghosts = echoGhosts(echoLook(fx));
  const step = Math.max(2, Math.min(w, h) * STEP);
  const width = Math.max(1, Math.min(w, h) / 140);

  return (ctx, t) => {
    if (!echoInPass(fx, t)) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = width;

    for (const ghost of ghosts) {
      ctx.globalAlpha = Math.min(0.8, ghost.alpha * 2.2);
      ctx.strokeRect(x - step * ghost.lag, y - step * ghost.lag * 0.6, w, h);
    }

    ctx.restore();
  };
}
