// Shared orientation presentation metadata — one icon per format, reused by the editor's orientation
// toggle, the template detail row, and the template card so they never drift. Labels come from i18n
// (`orientation.<value>`); the union itself is the shared `Orientation` (landscape | portrait | square).
import type { IconName } from '@/src/components/ui/Icon';
import type { Orientation } from '@/src/types';
import { FORMAT_CHOICES, selectableResolutions, type FrameFormat } from './model/templateEditorModel';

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

// Coerce a free-form descriptor/route string into the orientation union (defaults to portrait, the
// app's mobile-first default).
export const parseOrientation = (value: string | undefined): Orientation => {
  if (value === 'landscape') return 'landscape';

  if (value === 'square') return 'square';

  return 'portrait';
};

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

// Frame aspect ratio (width / height) per named format.
export const FORMAT_RATIO: Record<FrameFormat, number> = {
  landscape: 16 / 9,
  portrait: 9 / 16,
  square: 1,
  feed: 4 / 5,
  classic: 4 / 3,
  cinema: 21 / 9,
  tall: 2 / 3,
};

// What the device renders: 4K is refused on device (resolution_unsupported), so it is not offered.
export const EXPORT_RESOLUTIONS = selectableResolutions('device');

export { FORMAT_CHOICES };
