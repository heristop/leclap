// `global.resolution`: the output's SHORT side, for every orientation. landscape is 16:9, portrait 9:16 and
// square N:N, so 1080p renders 1920x1080, 1080x1920 and 1080x1080. Pure, no imports: the director, the
// time-reference pass and the validator all read it.

export const RESOLUTIONS = ['720p', '1080p', '4k'] as const;

export type Resolution = (typeof RESOLUTIONS)[number];

/**
 * Where the build runs, for what it can render. Node (system FFmpeg or ffmpeg-static) renders every resolution;
 * the browser (WASM, MEMFS-bound) and the device (encoder limits unprobed) refuse `4k`. The browser and React
 * Native entries set theirs on import; the default is Node.
 */
export type ResolutionPlatform = 'node' | 'browser' | 'device';

const PLATFORM_RESOLUTIONS: Record<ResolutionPlatform, readonly Resolution[]> = {
  node: RESOLUTIONS,
  browser: ['720p', '1080p'],
  device: ['720p', '1080p'],
};

let platform: ResolutionPlatform = 'node';

export function setResolutionPlatform(next: ResolutionPlatform): void {
  platform = next;
}

/** The resolutions a platform's build renders (the current one by default); `4k` is accepted by the schema everywhere and refused elsewhere. */
export function supportedResolutions(forPlatform: ResolutionPlatform = platform): readonly Resolution[] {
  return PLATFORM_RESOLUTIONS[forPlatform];
}

const SHORT_SIDE: Record<Resolution, number> = { '720p': 720, '1080p': 1080, '4k': 2160 };

// The short side every bundled and authored template's pixels are written against, per orientation.
const AUTHORING_SHORT_SIDE = { landscape: 720, portrait: 720, square: 1080 } as const;

function isResolution(value: unknown): value is Resolution {
  return typeof value === 'string' && Object.hasOwn(SHORT_SIDE, value);
}

function authoringOrientation(orientation: string | undefined): keyof typeof AUTHORING_SHORT_SIDE {
  return orientation === 'portrait' || orientation === 'square' ? orientation : 'landscape';
}

/** The resolution a template renders at when `global.resolution` is omitted: the size it always had. */
export function defaultResolution(orientation: string | undefined): Resolution {
  return authoringOrientation(orientation) === 'square' ? '1080p' : '720p';
}

function shortSide(orientation: string | undefined, resolution: string | undefined): number {
  return SHORT_SIDE[isResolution(resolution) ? resolution : defaultResolution(orientation)];
}

/** The output frame "W:H" for an orientation and resolution. */
export function resolutionScale(orientation: string | undefined, resolution: string | undefined): string {
  const short = shortSide(orientation, resolution);
  const long = Math.round((short * 16) / 9);
  const kind = authoringOrientation(orientation);

  if (kind === 'square') return `${short}:${short}`;

  return kind === 'portrait' ? `${short}:${long}` : `${long}:${short}`;
}

/** How much authored pixels grow: the output short side over the short side templates are written for. */
export function resolutionFactor(orientation: string | undefined, resolution: string | undefined): number {
  return shortSide(orientation, resolution) / AUTHORING_SHORT_SIDE[authoringOrientation(orientation)];
}

/**
 * What the descriptor's resolution asks of the build: the frame, and the factor for authored pixels. A host
 * that set its own `videoConfig.scale` keeps it (the frame is left to the orientation presets) and authored
 * pixels stay as written.
 */
export function resolveBuildScale(
  orientation: string | undefined,
  resolution: string | undefined,
  hostScale: string | undefined
): { scale: string | undefined; factor: number } {
  if (resolution === undefined || hostScale !== undefined) return { scale: undefined, factor: 1 };

  return { scale: resolutionScale(orientation, resolution), factor: resolutionFactor(orientation, resolution) };
}

/** The resolution, or a `resolution_unsupported` error for one the build cannot render yet. */
export function assertResolutionSupported(resolution: string | undefined): string | undefined {
  if (resolution === undefined || supportedResolutions().includes(resolution as Resolution)) return resolution;

  throw new Error(
    `resolution_unsupported: global.resolution "${resolution}" is not available on this platform; use "720p" or "1080p".`
  );
}

/**
 * Until a platform checks its capacity for larger frames, its entry renders the 720p frame a template asked
 * to see bigger: the descriptor (a copy) with `global.resolution` clamped, and the warning to log, or the
 * same descriptor with no warning when nothing was asked above 720p.
 */
export function clampResolution<T extends { global?: { resolution?: string } }>(
  descriptor: T,
  platform: string
): { descriptor: T; warning?: string } {
  const asked = descriptor.global?.resolution;

  if (asked === undefined || asked === '720p') return { descriptor };

  return {
    descriptor: { ...descriptor, global: { ...descriptor.global, resolution: '720p' } },
    warning: `resolution_downgraded: global.resolution "${asked}" is not available ${platform} yet; rendering at 720p.`,
  };
}
