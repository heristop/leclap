// Shared orientation presentation metadata — one icon per format, reused by the editor's orientation
// toggle, the template detail row, and the template card so they never drift. Labels come from i18n
// (`orientation.<value>`); the union itself is the shared `Orientation` (landscape | portrait | square).
import type { IconName } from '@/src/components/ui/Icon';
import type { Orientation } from '@/src/types';
import { FORMAT_RATIOS, isNamedFormat, ratioOf } from 'ffmpeg-video-composer/src/core/aspect.ts';
import {
  FORMAT_CHOICES,
  baseOrientationFor,
  frameFormatFor,
  selectableResolutions,
  type FrameFormat,
  type FrameKey,
} from './model/templateEditorModel';

export const ORIENTATION_ICON: Record<Orientation, IconName> = {
  landscape: 'smartphone-landscape',
  portrait: 'smartphone',
  square: 'square',
};

// Frame aspect ratio (width / height) per orientation — drives preview/overlay sizing across the app.
export const ASPECT_RATIO: Record<Orientation, number> = {
  landscape: 16 / 9,
  portrait: 9 / 16,
  square: 1,
};

// Coerce a free-form descriptor/route string into the base orientation (portrait, the app's mobile-first
// default, when absent). Every format goes through the engine's fallback table: feed and tall are portrait,
// classic and cinema landscape.
export const parseOrientation = (value: string | undefined): Orientation => baseOrientationFor(value, 'portrait');

// The named format of a descriptor/route string, for labels and frames that show the real ratio.
export const parseFormat = (value: string | undefined): FrameFormat => frameFormatFor(value);

// The device orientation to lock the camera to while recording. A square clip is shot with the phone
// held upright (portrait device); the engine then center-crops the frame to 1:1.
export const toDeviceOrientation = (orientation: Orientation): 'portrait' | 'landscape' =>
  orientation === 'landscape' ? 'landscape' : 'portrait';

// The builder's format picker works in the seven named formats (the base three plus feed, classic, cinema and
// tall). The base orientation above stays the geometry the editor, camera and placeholders use.
export const FORMAT_ICON: Record<FrameFormat, IconName> = {
  landscape: 'smartphone-landscape',
  portrait: 'smartphone',
  square: 'square',
  feed: 'smartphone',
  classic: 'smartphone-landscape',
  cinema: 'smartphone-landscape',
  tall: 'smartphone',
};

// Frame aspect ratio (width / height) per named format, from the engine's own table.
export const FORMAT_RATIO = Object.fromEntries(
  FORMAT_CHOICES.map((format) => [format, FORMAT_RATIOS[format][0] / FORMAT_RATIOS[format][1]])
) as Record<FrameFormat, number>;

/** The ratio to draw a frame at: the named format when there is one, else the base orientation's. */
export const frameRatio = (format: FrameKey | undefined, orientation: Orientation): number => {
  const { width, height } = ratioOf(format ?? orientation);

  return width / height;
};

/** The icon of a frame: its format's, or the nearest base orientation's for a custom ratio. */
export const frameIcon = (key: FrameKey): IconName =>
  isNamedFormat(key) ? FORMAT_ICON[key] : ORIENTATION_ICON[baseOrientationFor(key)];

// What the device renders: 4K is refused on device (resolution_unsupported), so it is not offered.
export const EXPORT_RESOLUTIONS = selectableResolutions('device');

export { FORMAT_CHOICES };
