// The mosaic on the edit canvas. The canvas cannot read the picture, so it draws the block grid instead: the
// target's cells at the engine's own block size (fx-mosaic.ts), so a tweak moves the cue the way it moves the render.
import { mosaicRuns, type MosaicRun } from 'ffmpeg-video-composer/src/editor/presets/fx-mosaic.ts';
import type { FxContext } from 'ffmpeg-video-composer/src/editor/presets/fx-kit.ts';
import type { FxPainter } from './painter';

/** The block size (px) at section time `t`, or null while the picture is sharp. */
export function blockAt(runs: MosaicRun[], t: number): number | null {
  return runs.find((r) => t >= r.from && t < r.to)?.size ?? null;
}

export function paintMosaic(fx: FxContext<'mosaic'>): NonNullable<FxPainter['paint']> {
  const runs = mosaicRuns(fx);
  const { x, y, w, h } = fx.target;

  return (ctx, t) => {
    const size = blockAt(runs, t);

    if (!size) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();

    for (let gx = x + size; gx < x + w; gx += size) {
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
    }

    for (let gy = y + size; gy < y + h; gy += size) {
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
    }

    ctx.stroke();
    ctx.restore();
  };
}
