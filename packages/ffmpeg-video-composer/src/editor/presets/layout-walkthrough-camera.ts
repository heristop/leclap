// The zoom style of a walkthrough focus: a multi-window camera. One zoompan on the supersampled capture, read after
// the redaction (so it magnifies the mosaic, never the source), that moves from one step's view of the capture to
// the next over the step's ramp, on the pane's own frame clock; a step without a region pulls back to the whole
// capture. The path between two views is walkthrough-camera-path.ts (a zoom that reads at one speed and keeps its
// region where it sits, or a flight that pulls out between two regions apart), eased in and out with the motion
// vocabulary's move curve, and lowered per track by walkthrough-camera-tracks.ts. focusView rounds its corner and
// size apart, which can leave a target up to a supersampled pixel past the edge; zoompan's own clip absorbs that.
// zoompan, scale and setsar only: on-device filters.

import type { Filter } from '@/core/types';
import type { Fit, Rect, Size } from '@/core/layout/comparison-geometry';
import type { WalkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WALKTHROUGH_ZOOM_RAMP, type WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { focusView } from '../../core/layout/comparison-geometry';
import { walkthroughFocusTransitions, type FocusTransition } from '../../core/layout/walkthrough-timeline';
import { cameraPath, type CameraView } from '../../core/layout/walkthrough-camera-path';
import { pathTrackExpr } from '../../core/layout/walkthrough-camera-tracks';
import { FOCUS_MOVE } from '../../core/motion/focus-easing';
import { MAX_ZOOM, SUPERSAMPLE, tooLargeToZoom, zoomScale } from './layout-comparison-focus';
import { UNAVAILABLE } from './layout-walkthrough-marks';
import type { LayoutEnv } from './layout-env';

const WHOLE: CameraView = { scale: 1, x: 0, y: 0 };

export interface CameraFocus {
  scale?: number;
  /** Pane px kept around the region, as on a comparison zoom. */
  padding?: number;
  ramp: number;
}

/** One move of the camera: from the view it is on to the step's view, over `span` seconds from `at`. */
export interface CameraMove {
  at: number;
  span: number;
  from: CameraView;
  to: CameraView;
}

// A region's view of the capture; the whole capture without one. Scale and padding read as the comparison zoom's.
function viewOf(rect: Rect | null, size: Size, focus: CameraFocus, fit: Fit): CameraView {
  if (!rect) return WHOLE;

  const view = focusView(rect, size, MAX_ZOOM, zoomScale(focus, rect, size, (focus.padding ?? 0) / fit.scale));

  return { scale: view.scale, x: view.vx, y: view.vy };
}

/**
 * The camera's moves: one per step, from the view the camera is on to the step's own, over its ramp (cut short by
 * the next step). A step that lasts no time is skipped and never moves the camera.
 */
export function cameraMoves(transitions: FocusTransition[], size: Size, focus: CameraFocus, fit: Fit): CameraMove[] {
  let current = WHOLE;

  return transitions.flatMap((transition) => {
    const span = Math.min(focus.ramp, transition.until - transition.at);

    if (span <= 0) return [];

    const move = { at: transition.at, span, from: current, to: viewOf(transition.to, size, focus, fit) };

    current = move.to;

    return [move];
  });
}

/** The zoompan tracks of the moves: the zoom, and the window's corner in supersampled capture px. */
export function cameraTracks(
  moves: readonly CameraMove[],
  size: Size,
  time: string
): { z: string; x: string; y: string } {
  const paths = moves.map((move) => ({ move, path: cameraPath(move.from, move.to, size) }));

  function track(read: (view: CameraView) => number, initial: number): string {
    const segments = paths.map(({ move, path }) => ({
      at: move.at,
      span: move.span,
      value: (p: number) => read(path(FOCUS_MOVE(p))),
    }));

    return pathTrackExpr(initial, segments, time);
  }

  return {
    z: track((view) => view.scale, 1),
    x: track((view) => SUPERSAMPLE * view.x, 0),
    y: track((view) => SUPERSAMPLE * view.y, 0),
  };
}

/** Why the camera cannot run on this build or capture; null when it can. */
function unavailable(place: WalkthroughPlace, env: LayoutEnv): string | null {
  if (env.missing?.has('zoompan')) return 'this FFmpeg build has no zoompan';

  if (place.size === null || place.fit === null) {
    return 'the capture size is unknown (the host cannot probe it, or its source is not a --video binding, and no size is declared)';
  }

  return tooLargeToZoom(place.size);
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
  const moves = cameraMoves(walkthroughFocusTransitions(layout, env.duration), size, { ...focus, ramp }, fit);
  const tracks = cameraTracks(moves, size, `(on/${env.fps})`);

  return [
    { type: 'scale', value: `${SUPERSAMPLE * size.w}:${SUPERSAMPLE * size.h}:flags=lanczos` },
    {
      type: 'zoompan',
      value: `z='${tracks.z}':x='${tracks.x}':y='${tracks.y}':d=1:s=${fit.w}x${fit.h}:fps=${env.fps}`,
    },
    { type: 'setsar', value: '1' },
  ];
}
