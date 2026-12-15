// The comparison camera with `focus.follow`: "cursor" follows each pane's own pointer, "before" and "after" have both
// panes follow that pane's (mapped onto each capture's size, so captures of one size get the same camera). The pointer
// is the one the motion pass draws, on the slowed clock; core/layout/cursor-camera.ts turns it into camera moves, and
// the hold keeps the camera still on the whole capture (heldMoves), so the hold's highlights, spotlight and callout
// land where they are drawn. The overview pass stays plain. Lowered like the walkthrough camera: one zoompan on the
// supersampled capture, then back to its fitted size (the caller pads it into the pane).

import type { Filter } from '@/core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import type { Size } from '@/core/layout/comparison-geometry';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { FOLLOW_SCALE, cursorCameraMoves, heldMoves, type FollowInput } from '@/core/layout/cursor-camera';
import { FOCUS_MOVE, FOCUS_SPRING_DAMPING, focusSpring } from '@/core/motion/focus-easing';
import { WALKTHROUGH_ZOOM_RAMP } from '../../schemas/layout-walkthrough.schemas';
import { cameraTracks, withPullBack } from './layout-walkthrough-camera';
import { panePointer } from './layout-comparison-cursor';
import { SUPERSAMPLE, tooLargeToZoom, type FocusPlan, type Note, type PanePlace } from './layout-comparison-focus';
import type { LayoutEnv } from './layout-env';

export const COMPARISON_FOLLOW_UNAVAILABLE = '[comparison_follow_unavailable]';

type Focus = NonNullable<ComparisonLayout['focus']>;

/** The pane whose pointer pane `index` follows; null when the focus follows its region. */
function leader(focus: Focus | undefined, index: number): number | null {
  if (!focus?.follow || focus.follow === 'region') return null;

  if (focus.follow === 'cursor') return index;

  return focus.follow === 'before' ? 0 : 1;
}

function sizeOf(layout: ComparisonLayout, index: number, env: Pick<LayoutEnv, 'sizes'>): Size | null {
  const declared = layout.panes[index].size;

  return env.sizes?.[index] ?? (declared ? { w: declared[0], h: declared[1] } : null);
}

type Pointer = Pick<FollowInput, 'samples' | 'presses'>;

// The pointer of pane `from`, on the capture of the pane that follows it (each axis scaled to its size).
function pointerOn(layout: ComparisonLayout, from: number, place: PanePlace, env: LayoutEnv): Pointer | null {
  const own = place.size as Size;
  const size = sizeOf(layout, from, env) ?? own;
  const pointer = panePointer(layout, from, { size, fit: place.fit ?? { scale: 1 } }, env);

  if (!pointer) return null;

  const [kx, ky] = [own.w / size.w, own.h / size.h];

  return {
    samples: pointer.keys.map((key) => ({ t: key.t, x: key.x * kx, y: key.y * ky })),
    presses: pointer.presses.map((press) => ({ ...press, x: press.x * kx, y: press.y * ky })),
  };
}

// The capture zoom cannot run here: the caller's focus plan then says why.
function blocked(place: PanePlace, env: Pick<LayoutEnv, 'missing'>): boolean {
  if (env.missing?.has('zoompan') || place.cover || place.size === null || place.fit === null) return true;

  return tooLargeToZoom(place.size) !== null;
}

/** Whether the comparison's focus follows a pointer: its view during the hold is then the whole capture. */
export function followsPointer(layout: ComparisonLayout): boolean {
  return leader(layout.focus, 0) !== null;
}

// The camera's moves along the pointer on the focus pass: on the slowed clock, still on the whole capture through
// the hold, and back out on it at the end.
function followedMoves(layout: ComparisonLayout, focus: Focus, pointer: Pointer, size: Size, fps: number) {
  const timeline = comparisonTimeline(layout, fps);
  const ramp = focus.ramp ?? WALKTHROUGH_ZOOM_RAMP;
  const moves = cursorCameraMoves({
    ...pointer,
    size,
    duration: layout.duration + timeline.slowmoExtra,
    fps,
    ramp,
    scale: focus.scale ?? FOLLOW_SCALE,
    deadZone: focus.deadZone,
    idle: focus.idle,
    minDwell: focus.minDwell,
  });
  const hold = { at: timeline.holdStartFrame / fps, span: timeline.holdFrames / fps };
  const held = layout.hold ? heldMoves(moves, hold, ramp) : moves;

  return withPullBack(held, ramp, (held.at(-1)?.to.scale ?? 1) !== 1, timeline.focus);
}

/**
 * The focus plan of a pane whose camera follows a pointer; null when the focus follows its region, the capture cannot
 * zoom, or there is no pointer to follow (a note says so, and the region focus applies).
 */
export function followPlan(layout: ComparisonLayout, place: PanePlace, env: LayoutEnv, note: Note): FocusPlan | null {
  const focus = layout.focus;
  const from = leader(focus, place.index);

  if (!focus || from === null || blocked(place, env)) return null;

  const pointer = pointerOn(layout, from, place, env);

  if (!pointer) {
    note(
      `${COMPARISON_FOLLOW_UNAVAILABLE} comparison pane ${place.index}: no cursor to follow, so the focus keeps its region`
    );

    return null;
  }

  const [size, fit] = [place.size as Size, place.fit as NonNullable<PanePlace['fit']>];
  const moves = followedMoves(layout, focus, pointer, size, env.fps);
  const ease = focus.easing === 'spring' ? focusSpring(focus.damping ?? FOCUS_SPRING_DAMPING) : FOCUS_MOVE;
  const tracks = cameraTracks(moves, size, `(on/${env.fps})`, ease);
  const filters: Filter[] = [
    { type: 'scale', value: `${SUPERSAMPLE * size.w}:${SUPERSAMPLE * size.h}:flags=lanczos` },
    {
      type: 'zoompan',
      value: `z='${tracks.z}':x='${tracks.x}':y='${tracks.y}':d=1:s=${fit.w}x${fit.h}:fps=${env.fps}`,
    },
    { type: 'setsar', value: '1' },
  ];

  return { view: { scale: 1, vx: 0, vy: 0, vw: size.w, vh: size.h }, frame: 'capture', filters };
}
