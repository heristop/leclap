// Where a cursor is drawn, and for whom: the picture its overlay lands on (the canvas) and how a capture pixel and an
// output pixel read on it. A walkthrough draws on its fitted pane, or, under the zoom, on the supersampled capture the
// camera films; a comparison pane draws on its trimmed and slowed capture before the fit, so the hold, the zoom and
// the wipe carry the cursor as they carry the capture.

import type { Size } from '../../core/layout/comparison-geometry';
import type { CursorPlan } from './layout-cursor-plan';
import type { LayoutEnv } from './layout-env';

/** The host as the cursor reads it: the layout's own, plus who owns the pane (for advisories) and a label prefix. */
export interface CursorEnv extends LayoutEnv {
  /** "walkthrough pane", "comparison pane 1": the advisories name it. */
  owner: string;
  /** Prefixes every filter label and extra input of the cursor, so two panes never share one. */
  prefix: string;
  /** The time of the frame a later hold freezes (a comparison pane's): no motion-blur trail is drawn on it. */
  freezeAt?: number;
}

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
