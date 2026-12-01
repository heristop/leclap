import type { TemplateDescriptor, VideoConfig } from '@/core/types';
import {
  assertResolutionSupported,
  pixelMap,
  resolveBuildScale,
  type PixelMap,
  type Resolution,
} from '@/core/resolution';
import type { PixelOffset } from '@/core/resolution-pixels';
import { authoredOrientation, effectiveOrientation } from '@/core/platforms';
import { resolveFps, resolveOrientationScale } from './resolve-video-config';

// The frame a build renders: its video config (orientation, `global.resolution`, fps) and how authored pixels
// land in it. Kept out of prepare-build.ts and TemplateDirector for their dependency and line budgets.

/**
 * The build's video config: orientation swap/square preset (the authored orientation, else the
 * `global.platform` default), then the descriptor's fps.
 */
export function resolveBuildVideoConfig(
  videoConfig: VideoConfig | undefined,
  descriptor: Pick<TemplateDescriptor, 'global'>,
  hostScale?: string,
  supported?: readonly Resolution[]
): VideoConfig | undefined {
  const orientation = effectiveOrientation(descriptor.global);
  const { scale } = resolveBuildScale(
    orientation,
    assertResolutionSupported(descriptor.global?.resolution, supported),
    hostScale
  );

  return resolveFps(resolveOrientationScale(videoConfig, orientation, scale), descriptor.global?.fps);
}

/**
 * The factor authored pixels grow by at this build's resolution (1 when `global.resolution` is omitted
 * or the host forced its own scale): text sizes, strokes and positions are written for a 720p frame.
 */
export function buildPixelFactor(descriptor: Pick<TemplateDescriptor, 'global'>, hostScale?: string): number {
  return buildPixelMap(descriptor, hostScale).factor;
}

/**
 * How authored pixels land in this build's frame: sizes by `factor`, absolute positions by `factor` plus the
 * centring offset when the authored frame is fitted inside another one (core/resolution.ts). Nothing moves
 * under a host `videoConfig.scale`.
 */
export function buildPixelMap(descriptor: Pick<TemplateDescriptor, 'global'>, hostScale?: string): PixelMap {
  const { global } = descriptor;

  return pixelMap(effectiveOrientation(global), global?.resolution, authoredOrientation(global), hostScale);
}

/** The build's frame, resolved once in TemplateDirector.config: its video config and how authored pixels land in it. */
export function resolveBuildFrame(
  videoConfig: VideoConfig | undefined,
  descriptor: Pick<TemplateDescriptor, 'global'>,
  hostScale: string | undefined,
  supported?: readonly Resolution[]
): { videoConfig: VideoConfig | undefined; pixelFactor: number; pixelOffset?: PixelOffset } {
  const resolved = resolveBuildVideoConfig(videoConfig, descriptor, hostScale, supported);
  // The engine's own px defaults (strokes, insets, a watermark margin) read the factor from the build's video
  // config; at the default size it is absent, so nothing about that render changes.
  const { factor: pixelFactor, dx, dy } = buildPixelMap(descriptor, hostScale);
  const scaled = pixelFactor === 1 ? resolved : { ...resolved, pixelFactor };

  if (dx === 0 && dy === 0) return { videoConfig: scaled, pixelFactor };

  return { videoConfig: scaled, pixelFactor, pixelOffset: { x: dx, y: dy } };
}
