// Whether a template's frame at 4K is one the on-device encoder (OpenH264, Android) opens: it refuses frames
// over 9,437,184 pixels, which a 21:9 (cinema) or a 4:1 custom aspect is at 4K. Pure, so the picker and the
// compile service agree. The frame is the engine's own: the aspect when set, else the orientation.
import { aspectOrientation } from 'ffmpeg-video-composer/src/core/aspect.ts';
import { frameFitsOpenH264 } from 'ffmpeg-video-composer/src/core/encoding.ts';
import { resolutionScale } from 'ffmpeg-video-composer/src/core/resolution.ts';

/** `frame`: a format name or a "W:H" aspect (what `frameKeyOf` returns); undefined is landscape. */
export const fourKFits = (frame: string | undefined): boolean => frameFitsOpenH264(resolutionScale(frame, '4k'));

/** The same, for a descriptor's `global`: `aspect` wins over `orientation`, as in the engine. */
export const fourKFitsGlobal = (global: { aspect?: unknown; orientation?: string } | undefined): boolean =>
  fourKFits((global?.aspect === undefined ? undefined : aspectOrientation(global.aspect)) ?? global?.orientation);
