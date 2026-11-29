import type { VideoConfig } from '@/core/types';
import DefaultConfig from '@/core/default.config';
import { frameFromShortSide, isBaseFormat } from '@/core/aspect';

// Resolve the output orientation ONCE, here — the single point where the descriptor and the project
// config meet. A portrait template swaps the configured W:H, and a square template forces the 1080x1080
// preset, so the recorded clip, the cards, and the final normalize all render to the same scale.
// Pure so TemplateDirector.applyOrientationToScale stays a one-line assignment (line-budget friendly).
export function resolveOrientationScale(
  videoConfig: VideoConfig | undefined,
  orientation: string | undefined,
  scale?: string
): VideoConfig | undefined {
  if (!videoConfig) return videoConfig;

  // `global.resolution` already named the frame (core/resolution.ts); a host scale never reaches here.
  if (scale !== undefined) return { ...videoConfig, scale };

  if (orientation === 'square') {
    return { ...videoConfig, scale: DefaultConfig.SQUARE_SCALE };
  }

  // Feed, classic, cinema, tall and a custom ratio: the frame keeps the host config's short side.
  if (orientation !== undefined && !isBaseFormat(orientation)) return withRatioScale(videoConfig, orientation);

  return orientation === 'portrait' ? transposed(videoConfig) : videoConfig;
}

function transposed(videoConfig: VideoConfig): VideoConfig {
  const parts = videoConfig.scale?.split(':');
  const [width, height] = [parts?.[0], parts?.[1]];

  if (width === undefined || height === undefined) return videoConfig;

  return { ...videoConfig, scale: `${height}:${width}` };
}

function withRatioScale(videoConfig: VideoConfig, orientation: string): VideoConfig {
  const sides = (videoConfig.scale ?? DefaultConfig.SCALE).split(':').map(Number);
  const short = Math.min(...sides.filter((side) => side > 0));

  return { ...videoConfig, scale: frameFromShortSide(orientation, Number.isFinite(short) ? short : 720) };
}

// Resolve the output fps ONCE, mirroring resolveOrientationScale: the descriptor's global.fps wins over
// any host-supplied videoConfig.fps; consumers read videoConfig.fps ?? DefaultConfig.FPS.
export function resolveFps(videoConfig: VideoConfig | undefined, fps: number | undefined): VideoConfig | undefined {
  if (!fps) return videoConfig;

  return { ...videoConfig, fps };
}
