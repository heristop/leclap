// The zoom style of a walkthrough focus: a multi-window camera. One zoompan on the supersampled capture, read after
// the redaction (so it magnifies the mosaic, never the source), whose zoom and top-left corner each ease from one
// step's view of the capture to the next over the step's ramp, on the pane's own frame clock. A step without a
// region pulls back to the whole capture. Zoom and corner ease on one shared progress, so a window inside the
// capture at both ends stays inside in between (1/zoom is convex); focusView rounds its corner and size apart, which
// can leave a target up to a supersampled pixel past the edge, and zoompan's own clip absorbs that rounding.
// zoompan, scale and setsar only: on-device filters.

import type { Filter } from '@/core/types';
import type { Fit, FocusView, Rect, Size } from '@/core/layout/comparison-geometry';
import type { WalkthroughPlace } from '@/core/layout/walkthrough-geometry';
import type { TrackKey } from '@/core/motion/tracks';
import { WALKTHROUGH_ZOOM_RAMP, type WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { focusView } from '../../core/layout/comparison-geometry';
import { walkthroughFocusTransitions, type FocusTransition } from '../../core/layout/walkthrough-timeline';
import { trackExpr } from '../../core/motion/tracks';
import { MAX_ZOOM, SUPERSAMPLE, zoomScale } from './layout-comparison-focus';
import { UNAVAILABLE } from './layout-walkthrough-marks';
import type { LayoutEnv } from './layout-env';

const EASE = 'ease-in-out-cubic';
const WHOLE: Pick<FocusView, 'scale' | 'vx' | 'vy'> = { scale: 1, vx: 0, vy: 0 };

export interface CameraKeys {
  z: TrackKey[];
  /** The window's left edge, in supersampled capture px. */
  x: TrackKey[];
  /** The window's top edge, in supersampled capture px. */
  y: TrackKey[];
}

export interface CameraFocus {
  scale?: number;
  /** Pane px kept around the region, as on a comparison zoom. */
  padding?: number;
  ramp: number;
}

// A region's view of the capture; the whole capture without one. Scale and padding read as the comparison zoom's.
function viewOf(rect: Rect | null, size: Size, focus: CameraFocus, fit: Fit): Pick<FocusView, 'scale' | 'vx' | 'vy'> {
  if (!rect) return WHOLE;

  return focusView(rect, size, MAX_ZOOM, zoomScale(focus, rect, size, (focus.padding ?? 0) / fit.scale));
}

/**
 * The camera's tracks: the whole capture at 0, then per step a key holding the current view at its `at` and one
 * easing into its own view over its ramp (cut short by the next step). Key times strictly increase.
 */
export function cameraKeys(transitions: FocusTransition[], size: Size, focus: CameraFocus, fit: Fit): CameraKeys {
  const keys: CameraKeys = { z: [{ t: 0, v: 1 }], x: [{ t: 0, v: 0 }], y: [{ t: 0, v: 0 }] };

  // The view the camera settled on last: a step skipped for lasting no time never moves it.
  let current = WHOLE;

  function push(t: number, view: Pick<FocusView, 'scale' | 'vx' | 'vy'>, ease?: typeof EASE): void {
    const extra = ease ? { ease } : {};

    current = view;

    keys.z.push({ t, v: view.scale, ...extra });
    keys.x.push({ t, v: SUPERSAMPLE * view.vx, ...extra });
    keys.y.push({ t, v: SUPERSAMPLE * view.vy, ...extra });
  }

  for (const transition of transitions) {
    const span = Math.min(focus.ramp, transition.until - transition.at);
    const last = keys.z.at(-1)?.t as number;

    if (span <= 0) continue;

    if (transition.at > last) push(transition.at, current);

    push(transition.at + span, viewOf(transition.to, size, focus, fit), EASE);
  }

  return keys;
}

/** Why the camera cannot run on this build or capture; null when it can. */
function unavailable(place: WalkthroughPlace, env: LayoutEnv): string | null {
  if (env.missing?.has('zoompan')) return 'this FFmpeg build has no zoompan';

  if (place.size === null || place.fit === null) {
    return 'the capture size is unknown (the host cannot probe it, or its source is not a --video binding, and no size is declared)';
  }

  return null;
}

/**
 * The zoom of the capture inside its fitted box: supersample, the camera's zoompan, back at the fitted size (the
 * caller pads it into the pane). Null, with a note, when the build or the capture cannot have it: the pane then
 * renders plain.
 */
export function cameraFilters(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  note: (message: string) => void
): Filter[] | null {
  const focus = layout.focus;

  if (!focus) return null;

  const reason = unavailable(place, env);

  if (reason) {
    note(`${UNAVAILABLE} walkthrough pane: ${reason}, so the pane stays unzoomed`);

    return null;
  }

  const size = place.size as Size;
  const fit = place.fit as Fit;
  const ramp = focus.ramp ?? WALKTHROUGH_ZOOM_RAMP;
  const keys = cameraKeys(walkthroughFocusTransitions(layout, env.duration), size, { ...focus, ramp }, fit);
  const time = `(on/${env.fps})`;

  function track(axis: TrackKey[]): string {
    return trackExpr(axis, 0, time);
  }

  return [
    { type: 'scale', value: `${SUPERSAMPLE * size.w}:${SUPERSAMPLE * size.h}:flags=lanczos` },
    {
      type: 'zoompan',
      value: `z='${track(keys.z)}':x='${track(keys.x)}':y='${track(keys.y)}':d=1:s=${fit.w}x${fit.h}:fps=${env.fps}`,
    },
    { type: 'setsar', value: '1' },
  ];
}
