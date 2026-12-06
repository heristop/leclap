// Where a cursor is drawn, and for whom: the picture its overlay lands on (the canvas) and how a capture pixel and an
// output pixel read on it. A walkthrough draws on its fitted pane, or, under the zoom, on the supersampled capture the
// camera films; a comparison pane draws on its trimmed and slowed capture before the fit, so the hold, the zoom and
// the wipe carry the cursor as they carry the capture.

import type { Size } from '../../core/layout/comparison-geometry';
import type { CursorSample, PressWindow } from '../../core/cursor/cursor-path';
import type { CursorSpriteSpec } from './cursor-sprite';
import type { SkinSpan } from './layout-walkthrough-cursor-follow';
import type { CursorImage, CursorImageSkin } from './cursor-image-file';

export interface CursorCanvas {
  /** Capture px to canvas px: x' = x + scale * capture x. */
  map: { x: number; y: number; scale: number };
  /** Canvas px per output px, at rest (no zoom). */
  ratio: number;
  /** Output px per capture px: the pane fit's scale, which sizes the cursor like the capture. */
  fitScale: number;
  /** The capture size (the track is clamped into it and must have been recorded at it). */
  size: Size;
  /** Seconds of the capture skipped before the clip. */
  trimFrom: number;
  /**
   * When the picture was retimed before the cursor (a pane's slow motion): the cursor is planned on the capture's own
   * clock, over `duration` clip seconds (the offset, the smoothing, the idle fades and the presses at the capture's
   * pace), then `plan` puts it on the canvas clock.
   */
  retime?: { duration: number; plan: (plan: CursorPlan) => CursorPlan };
}

/** A cursor planned for its canvas: what layout-walkthrough-cursor.ts draws. */
export interface CursorPlan {
  /** The hotspot's path on the canvas. */
  keys: CursorSample[];
  presses: PressWindow[];
  /** The presses that draw a ripple: those that came up before the glide back. */
  rings: PressWindow[];
  visible: Array<{ t: number; v: number }>;
  /** The sprite at its canvas scale (which may pass the drawn cap: layout-cursor-subpixel.ts scales it up). */
  sprite: CursorSpriteSpec;
  /** With `follow: "page"`, the skins in turn; a single span draws the one sprite, with no switching. */
  spans: SkinSpan[];
  /** The cursor height on the canvas (px). */
  height: number;
  /** The project's own image the `image` spans draw (`skin: { image, hotspot }`), as the host loaded it; else null. */
  image: { skin: CursorImageSkin; file: CursorImage } | null;
}
