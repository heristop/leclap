// `global.resolution`: the output's SHORT side, for every orientation. landscape is 16:9, portrait 9:16 and
// square N:N, so 1080p renders 1920x1080, 1080x1920 and 1080x1080. The other formats (feed 4:5, classic 4:3,
// cinema 21:9, tall 2:3 and any custom `global.aspect`) follow the same rule: the short side is the resolution,
// the long side the ratio's, rounded to even (4:5 at 720p is 720x900, 21:9 at 720p is 1680x720). Authored
// pixels grow by the short side over the short side of the base format the ratio is authored from
// (core/aspect.ts). Pure: the director, the time-reference pass and the validator all read it.

import { frameFitsOpenH264 } from './openh264-limit';
import { aspectOrientation, baseFormatOf, frameFromShortSide, isBaseFormat } from './aspect';

export const RESOLUTIONS = ['720p', '1080p', '4k'] as const;

export type Resolution = (typeof RESOLUTIONS)[number];

/**
 * Where the build runs, for what it can render. Node (system FFmpeg or ffmpeg-static) renders every resolution;
 * the browser (WASM, MEMFS-bound) refuses `4k`, and so does the device until its host declares it (`holdResolutions`). The browser and React
 * Native entries set theirs on import; the default is Node.
 */
export type ResolutionPlatform = 'node' | 'browser' | 'device';

const PLATFORM_RESOLUTIONS: Record<ResolutionPlatform, readonly Resolution[]> = {
  node: RESOLUTIONS,
  browser: ['720p', '1080p'],
  device: ['720p', '1080p'],
};

// What hosts declared on top of the defaults above (the React Native host opts a phone into 4K), newest last:
// the compiles that declared something each hold an entry, so one that ends (or a concurrent compile that
// declared nothing) never takes another's away.
const declared: Record<ResolutionPlatform, Array<readonly Resolution[]>> = { node: [], browser: [], device: [] };

/**
 * A host's own list of the resolutions its build renders, in place of the platform default (the device entry
 * refuses 4K until its host says the phone can carry it). Returns the release for this declaration: call it
 * when the compile ends.
 */
export function holdResolutions(forPlatform: ResolutionPlatform, resolutions: readonly Resolution[]): () => void {
  declared[forPlatform].push(resolutions);

  return () => {
    const at = declared[forPlatform].lastIndexOf(resolutions);

    if (at >= 0) declared[forPlatform].splice(at, 1);
  };
}

/** Replace every declaration of a platform with `resolutions`; none goes back to the platform default. */
export function declareResolutions(forPlatform: ResolutionPlatform, resolutions?: readonly Resolution[]): void {
  declared[forPlatform] = resolutions === undefined ? [] : [resolutions];
}

let platform: ResolutionPlatform = 'node';

export function setResolutionPlatform(next: ResolutionPlatform): void {
  platform = next;
}

/** The resolutions a platform's build renders (the current one by default); `4k` is accepted by the schema everywhere and refused elsewhere. */
export function supportedResolutions(forPlatform: ResolutionPlatform = platform): readonly Resolution[] {
  return declared[forPlatform].at(-1) ?? PLATFORM_RESOLUTIONS[forPlatform];
}

const SHORT_SIDE: Record<Resolution, number> = { '720p': 720, '1080p': 1080, '4k': 2160 };

// The short side every bundled and authored template's pixels are written against, per orientation.
const AUTHORING_SHORT_SIDE = { landscape: 720, portrait: 720, square: 1080 } as const;

const AUTHORING_FRAME = { landscape: [1280, 720], portrait: [720, 1280], square: [1080, 1080] } as const;

/**
 * The frame (width, height) a template's pixels are written for: the preset of landscape, portrait or square,
 * and for a template authored natively in another format (`orientation: "feed"`, a custom aspect) that
 * format's own frame at 720 on the short side.
 */
export function authoredFrame(orientation: string | undefined): readonly [number, number] {
  if (orientation === undefined || isBaseFormat(orientation)) return AUTHORING_FRAME[baseFormatOf(orientation)];

  const [width, height] = frameFromShortSide(orientation, 720).split(':').map(Number);

  return [width, height];
}

function isResolution(value: unknown): value is Resolution {
  return typeof value === 'string' && Object.hasOwn(SHORT_SIDE, value);
}

function authoringOrientation(orientation: string | undefined): keyof typeof AUTHORING_SHORT_SIDE {
  return baseFormatOf(orientation);
}

/** The resolution a template renders at when `global.resolution` is omitted: the size it always had. */
export function defaultResolution(orientation: string | undefined): Resolution {
  return orientation === 'square' ? '1080p' : '720p';
}

function shortSide(orientation: string | undefined, resolution: string | undefined): number {
  return SHORT_SIDE[isResolution(resolution) ? resolution : defaultResolution(orientation)];
}

/** The output frame "W:H" for an orientation and resolution. */
export function resolutionScale(orientation: string | undefined, resolution?: string): string {
  return frameFromShortSide(orientation, shortSide(orientation, resolution));
}

/**
 * How much authored pixels grow: the output short side over the short side templates are written for. In a
 * frame that is not one of the three base frames (feed, classic, cinema, tall, a custom ratio) the authored
 * frame is fitted inside the new one, as a "contain": the smaller of the width and height ratios, so a layout
 * never outgrows the frame on either axis (it is the short side ratio whenever the short side binds, as in
 * cinema from landscape).
 */
export function resolutionFactor(
  orientation: string | undefined,
  resolution: string | undefined,
  authored: string | undefined = orientation
): number {
  return frameMap(orientation, resolution, authored).factor;
}

/** Authored pixels in the output frame: sizes grow by `factor`, absolute positions by `factor` plus (dx, dy). */
export interface PixelMap {
  factor: number;
  dx: number;
  dy: number;
}

// The frame is the authored base frame (the three formats in their own frame): the legacy short side factor.
// Anything else (a new format, an `aspect` that differs from the authored frame) fits the authored frame
// inside the new one, uniformly and centred: s = min(fw/aw, fh/ah), x' = x*s + (fw - aw*s)/2.
export function frameMap(
  orientation: string | undefined,
  resolution: string | undefined,
  authored = orientation
): PixelMap {
  if (
    (orientation === undefined || isBaseFormat(orientation)) &&
    (authored === undefined || authored === orientation)
  ) {
    return {
      factor: shortSide(orientation, resolution) / AUTHORING_SHORT_SIDE[authoringOrientation(authored)],
      dx: 0,
      dy: 0,
    };
  }

  const [width, height] = resolutionScale(orientation, resolution).split(':').map(Number);
  const [authoredWidth, authoredHeight] = authoredFrame(authored);
  const factor = Math.min(width / authoredWidth, height / authoredHeight);

  return { factor, dx: (width - authoredWidth * factor) / 2, dy: (height - authoredHeight * factor) / 2 };
}

/** The pixel map of a build: none under a host `videoConfig.scale` (authored pixels stay as written). */
export function pixelMap(
  orientation: string | undefined,
  resolution: string | undefined,
  authored: string | undefined,
  hostScale?: string
): PixelMap {
  return hostScale === undefined ? frameMap(orientation, resolution, authored) : { factor: 1, dx: 0, dy: 0 };
}

/**
 * What the descriptor's resolution asks of the build: the frame, and the factor for authored pixels. A host
 * that set its own `videoConfig.scale` keeps it (the frame is left to the orientation presets) and authored
 * pixels stay as written.
 */
export function resolveBuildScale(
  orientation: string | undefined,
  resolution: string | undefined,
  hostScale: string | undefined,
  authored: string | undefined = orientation
): { scale: string | undefined; factor: number } {
  if (hostScale !== undefined) return { scale: undefined, factor: 1 };

  return {
    scale: resolution === undefined && isBaseFormat(orientation) ? undefined : resolutionScale(orientation, resolution),
    factor: resolutionFactor(orientation, resolution, authored),
  };
}

/** The output frame "W:H" a descriptor's `global` asks for at `resolution`: `aspect` wins over `orientation`. */
export function globalFrameAt(
  global: { aspect?: unknown; orientation?: string } | undefined,
  resolution: string
): string {
  const orientation =
    (global?.aspect === undefined ? undefined : aspectOrientation(global.aspect)) ?? global?.orientation;

  return resolutionScale(orientation, resolution);
}

/** The "WxH" 4K frame a descriptor asks for when OpenH264 cannot open it (cinema 21:9, a 4:1 aspect), else undefined. */
export function oversizedFourKFrame(
  global: { resolution?: string; aspect?: unknown; orientation?: string } | undefined
): string | undefined {
  if (global?.resolution !== '4k') return undefined;

  const scale = globalFrameAt(global, '4k');

  return frameFitsOpenH264(scale) ? undefined : scale.replace(':', 'x');
}

/** The resolution, or a `resolution_unsupported` error for one the build cannot render yet. */
export function assertResolutionSupported(resolution: string | undefined): string | undefined {
  if (resolution === undefined || supportedResolutions().includes(resolution as Resolution)) return resolution;

  throw new Error(
    `resolution_unsupported: global.resolution "${resolution}" is not available on this platform; use "720p" or "1080p".`
  );
}

/**
 * Until a platform checks its capacity for larger frames, its entry renders a frame it can carry instead of the
 * one a template asked for: the descriptor (a copy) with `global.resolution` lowered to the largest of `renders`
 * (the resolutions the platform renders today, 720p unless it says more), and the warning to log, or the same
 * descriptor with no warning when the asked resolution is one it renders.
 */
export function clampResolution<T extends { global?: { resolution?: string } }>(
  descriptor: T,
  platform: string,
  renders: readonly Resolution[] = ['720p'],
  why?: string
): { descriptor: T; warning?: string } {
  const asked = descriptor.global?.resolution;

  if (asked === undefined || renders.includes(asked as Resolution)) return { descriptor };

  const fallback = renders.at(-1) ?? '720p';

  return {
    descriptor: { ...descriptor, global: { ...descriptor.global, resolution: fallback } },
    warning: `resolution_downgraded: global.resolution "${asked}" ${why ?? `is not available ${platform} yet`}; rendering at ${fallback}.`,
  };
}
