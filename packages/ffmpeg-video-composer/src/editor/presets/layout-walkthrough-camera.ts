// The zoom style of a walkthrough focus: a multi-window camera. One zoompan on the supersampled capture, read after
// the redaction (so it magnifies the mosaic, never the source), that moves from one step's view of the capture to
// the next over the step's ramp, on the pane's own frame clock; a step without a region pulls back to the whole
// capture. The path between two views is walkthrough-camera-path.ts (a zoom that reads at one speed and keeps its
// region where it sits, or a flight that pulls out between two regions apart), eased in and out with the motion
// vocabulary's move curve (or its spring, `easing: "spring"`), and lowered by walkthrough-camera-tracks.ts: the zoom
// on its own, the corner on the zoom zoompan computed, so a zoom keeps its anchor in place within zoompan's own pixel
// rounding. With `follow: "cursor"` the moves come from the pointer instead of the steps
// (layout-walkthrough-camera-follow.ts).
// zoompan, scale and setsar only: on-device filters.

import type { Filter } from '@/core/types';
import type { Fit, Rect, Size } from '@/core/layout/comparison-geometry';
import type { WalkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WALKTHROUGH_ZOOM_RAMP, type WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { focusView } from '../../core/layout/comparison-geometry';
import { walkthroughFocusTransitions, type FocusTransition } from '../../core/layout/walkthrough-timeline';
import { cameraAnchor, cameraPath, type CameraMove, type CameraView } from '../../core/layout/walkthrough-camera-path';
import { pathTrackExpr } from '../../core/layout/walkthrough-camera-tracks';
import { fmt } from '../../core/motion/hermite';
import { FOCUS_EXIT_SHARE, FOCUS_MOVE, FOCUS_SPRING_DAMPING, focusSpring } from '../../core/motion/focus-easing';
import type { CurveFn } from '../../core/motion/curves';
import { followedMoves } from './layout-walkthrough-camera-follow';
import { MAX_ZOOM, SUPERSAMPLE, tooLargeToZoom, zoomScale } from './layout-comparison-focus';
import { UNAVAILABLE } from './layout-walkthrough-marks';
import type { LayoutEnv } from './layout-env';

const WHOLE: CameraView = { scale: 1, x: 0, y: 0 };
const EPSILON = 1e-9;
/** The shortest pull-back out to the whole capture at the clip end: less room, and the camera holds. */
const PULL_BACK_MIN = 0.2;

export interface CameraFocus {
  scale?: number;
  /** Pane px kept around the region, as on a comparison zoom. */
  padding?: number;
  ramp: number;
}

export type { CameraMove };

// A region's view of the capture; the whole capture without one. Scale and padding read as the comparison zoom's.
function viewOf(rect: Rect | null, size: Size, focus: CameraFocus, fit: Fit): CameraView {
  if (!rect) return WHOLE;

  const view = focusView(rect, size, MAX_ZOOM, zoomScale(focus, rect, size, (focus.padding ?? 0) / fit.scale));

  // focusView rounds the corner and the size apart: brought back inside the capture, so zoompan never clips the
  // window and moves the anchor of the zoom.
  const [w, h] = [size.w / view.scale, size.h / view.scale];

  return {
    scale: view.scale,
    x: Math.min(Math.max(view.vx, 0), size.w - w),
    y: Math.min(Math.max(view.vy, 0), size.h - h),
  };
}

/**
 * The camera's moves: one per step, from the view the camera is on to the step's own, over its ramp (cut short by
 * the next step). A step that lasts no time is skipped and never moves the camera. With the clip's `end`, a camera
 * left on a region pulls back out to the whole capture over the marks' release span, squeezed into what the last
 * move leaves down to PULL_BACK_MIN, so the clip never cuts at full magnification; with less room it holds.
 */
export function cameraMoves(
  transitions: FocusTransition[],
  size: Size,
  focus: CameraFocus,
  fit: Fit,
  end?: number
): CameraMove[] {
  let current = WHOLE;

  const moves = transitions.flatMap((transition) => {
    const span = Math.min(focus.ramp, transition.until - transition.at);

    if (span <= 0) return [];

    const move = { at: transition.at, span, from: current, to: viewOf(transition.to, size, focus, fit) };

    current = move.to;

    return [move];
  });

  return withPullBack(moves, focus.ramp, current !== WHOLE, end);
}

/**
 * The moves with the pull-back out to the whole capture at the clip's `end`, when the camera is left `zoomed`: over
 * the marks' release span, squeezed into what the last move leaves down to PULL_BACK_MIN, so the clip never cuts at
 * full magnification; with less room it holds.
 */
export function withPullBack(moves: CameraMove[], ramp: number, zoomed: boolean, end?: number): CameraMove[] {
  const last = moves.at(-1);

  if (end === undefined || !last || !zoomed) return moves;

  const exit = ramp * FOCUS_EXIT_SHARE;
  const span = Math.min(exit, end - (last.at + last.span));

  // Shorter than PULL_BACK_MIN (or its full span, when that is shorter), it would snap out on the last frames.
  if (span < Math.min(exit, PULL_BACK_MIN) - EPSILON) return moves;

  return [...moves, { at: end - span, span, from: last.to, to: WHOLE }];
}

/**
 * The zoompan tracks of the moves: the zoom, and the window's corner in supersampled capture px. The corner is
 * fitted on the zoom zoompan has just computed (`zoom`), not on its own: a zoom in or out keeps its anchor where it
 * sits whatever the zoom track's fit error (zoompan still cuts its window on even supersampled pixels), and a flight keeps its window centred on the path.
 */
export function cameraTracks(
  moves: readonly CameraMove[],
  size: Size,
  time: string,
  ease: CurveFn = FOCUS_MOVE
): { z: string; x: string; y: string } {
  const paths = moves.map((move) => ({
    move,
    path: cameraPath(move.from, move.to, size),
    anchor: cameraAnchor(move.from, move.to, size),
  }));
  const z = pathTrackExpr(
    1,
    paths.map(({ move, path }) => ({ at: move.at, span: move.span, value: (p: number) => path(ease(p)).scale })),
    time
  );

  // One axis of the corner during a move: on the anchor (x = P − (P − x0)·z0 / zoom), else the path's centre less
  // half the window zoompan cuts at `zoom`.
  function during(index: number, axis: 'x' | 'y', side: number): string {
    const { move, path, anchor } = paths[index];

    if (anchor) {
      return `${fmt(SUPERSAMPLE * anchor[axis])}-${fmt(SUPERSAMPLE * (anchor[axis] - move.from[axis]) * move.from.scale)}/zoom`;
    }

    function centre(p: number): number {
      const view = path(ease(p));

      return SUPERSAMPLE * (view[axis] + side / (2 * view.scale));
    }

    const track = pathTrackExpr(centre(0), [{ at: move.at, span: move.span, value: centre }], time);

    return `${track}-${fmt((SUPERSAMPLE * side) / 2)}/zoom`;
  }

  // Held views between the moves, each move in its own window.
  function corner(axis: 'x' | 'y', side: number): string {
    function held(view: CameraView): string {
      return fmt(SUPERSAMPLE * view[axis]);
    }

    const last = paths.at(-1);
    let body = last ? held(last.move.to) : '0';

    for (let index = paths.length - 1; index >= 0; index--) {
      const { move } = paths[index];
      const before = index === 0 ? '0' : held(paths[index - 1].move.to);

      body =
        `if(lt(${time},${fmt(move.at)}),${before},` +
        `if(lt(${time},${fmt(move.at + move.span)}),${during(index, axis, side)},${body}))`;
    }

    return body;
  }

  return { z, x: corner('x', size.w), y: corner('y', size.h) };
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
  const followed = focus.follow === 'cursor' ? followedMoves(layout, place, env, note) : null;
  const moves = followed
    ? withPullBack(followed, ramp, (followed.at(-1)?.to.scale ?? 1) !== 1, env.duration)
    : cameraMoves(walkthroughFocusTransitions(layout, env.duration), size, { ...focus, ramp }, fit, env.duration);
  const ease = focus.easing === 'spring' ? focusSpring(focus.damping ?? FOCUS_SPRING_DAMPING) : FOCUS_MOVE;
  const tracks = cameraTracks(moves, size, `(on/${env.fps})`, ease);

  return [
    { type: 'scale', value: `${SUPERSAMPLE * size.w}:${SUPERSAMPLE * size.h}:flags=lanczos` },
    {
      type: 'zoompan',
      value: `z='${tracks.z}':x='${tracks.x}':y='${tracks.y}':d=1:s=${fit.w}x${fit.h}:fps=${env.fps}`,
    },
    { type: 'setsar', value: '1' },
  ];
}
