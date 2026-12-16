// The walkthrough camera with `focus.follow: "cursor"`: its moves come from the pointer the pane draws (a recorded
// track, or the one synthesized from the steps), planned as the cursor is (clip time, clamped, smoothed, pinned on
// each press, looped) but on the capture's own pixels, then turned into camera moves by core/layout/cursor-camera.ts.
// The steps still time the captions: the camera moves with one or after it has been read. The step regions no longer
// place the camera; they only lead a synthesized pointer.

import type { WalkthroughPlace } from '../../core/layout/walkthrough-geometry';
import type { CameraMove } from '../../core/layout/walkthrough-camera-path';
import { FOLLOW_SCALE, cursorCameraMoves } from '../../core/layout/cursor-camera';
import { WALKTHROUGH_ZOOM_RAMP, type WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { withSynthesis } from './layout-walkthrough-cursor-synthesis';
import { checkedTrack, walkthroughCursorEnv } from './layout-walkthrough-cursor';
import { cursorPlan } from './layout-cursor-plan';
import type { CursorCanvas } from './layout-cursor-canvas';
import type { LayoutEnv } from './layout-env';

export const FOLLOW_UNAVAILABLE = '[walkthrough_follow_unavailable]';

// The pointer's path and presses on the capture, as the pane draws it; null when there is none to follow. Planned
// quietly: the cursor's own lowering says what is wrong with it.
function pointerOf(layout: WalkthroughLayout, place: WalkthroughPlace, env: LayoutEnv) {
  const { size, fit } = place;

  if (!size || !fit) return null;

  const host = { ...walkthroughCursorEnv(env), warn: undefined };
  const cursor = withSynthesis(layout, size, host);
  const track = cursor ? checkedTrack(cursor, host) : null;

  if (!cursor || !track) return null;

  const canvas: CursorCanvas = {
    map: { x: 0, y: 0, scale: 1 },
    ratio: 1 / fit.scale,
    fitScale: fit.scale,
    size,
    trimFrom: layout.trim?.from ?? 0,
  };

  return cursorPlan(cursor, track, canvas, host);
}

/**
 * The camera's moves along the pointer, without the pull-back at the clip end; null, with a note, when the pane has no
 * pointer to follow (the camera then follows the steps).
 */
export function followedMoves(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  note: (message: string) => void
): CameraMove[] | null {
  const focus = layout.focus;
  const pointer = focus ? pointerOf(layout, place, env) : null;

  if (!focus || !pointer || place.size === null) {
    note(`${FOLLOW_UNAVAILABLE} walkthrough pane: no cursor to follow, so the camera follows the steps`);

    return null;
  }

  return cursorCameraMoves({
    samples: pointer.keys,
    presses: pointer.presses,
    size: place.size,
    duration: env.duration,
    fps: env.fps,
    ramp: focus.ramp ?? WALKTHROUGH_ZOOM_RAMP,
    scale: focus.scale ?? FOLLOW_SCALE,
    deadZone: focus.deadZone,
    idle: focus.idle,
    minDwell: focus.minDwell,
    cues: focus.steps.map((step) => step.at),
  });
}
