// The cursor of a comparison pane (`panes[i].cursor`): drawn on the pane's capture right after its trim and its slow
// motion, at the section rate, before the fit, the hold, the zoom and an overview's split. The slow motion comes first
// so the capture is resampled once, after it (a capture faster than the section keeps its slow frames); the track is
// retimed on the same clock. Every later step treats the cursor as part of the capture: the hold freezes it (sharp:
// no motion-blur trail on the held frame), the zoom magnifies it, and in a wipe each side keeps its own, so the reveal
// shows the visible side's. The canvas is the capture itself, so the track needs no mapping, and the sprite is sized
// so that once fitted it reads at the pane size of a walkthrough's.

import type { FilterGraphChain } from '../../core/types';
import type { CursorTrack } from '../../core/cursor/cursor-track';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { comparisonTimeline } from '../../core/layout/comparison-timeline';
import { fmt } from '../../core/motion/hermite';
import { cursorBlocked, drawCursor } from './layout-walkthrough-cursor';
import { slowmoFilter } from './layout-comparison-slowmo';
import type { CursorCanvas, CursorEnv } from './layout-cursor-canvas';
import type { PanePlace } from './layout-comparison-focus';
import type { LayoutEnv } from './layout-env';

type Slowmo = NonNullable<ComparisonLayout['slowmo']>;

/** Which pass of the pane the cursor is drawn for. */
export interface CursorPass {
  /** The pass with the slow motion and the hold (an overview's first pass is plain). */
  motion: boolean;
  /** Tells a second drawing's labels apart ('' for the first). */
  tag?: string;
  /** Leaves the advisories to the other pass, which says the same. */
  quiet?: boolean;
}

// The slow motion's clock (layout-comparison.ts slowmoFilter) at capture time `t`, the clip starting at `from`.
function slowedTime(t: number, from: number, slowmo: Slowmo): number {
  const clip = t - from;

  if (clip < slowmo.at) return t;

  if (clip < slowmo.at + slowmo.span) return from + slowmo.at + (clip - slowmo.at) / slowmo.factor;

  return t + slowmo.span * (1 / slowmo.factor - 1);
}

// The track on the slowed clock: each event retimed, with a move added where the slow motion starts and where it
// ends (two events at most), so the path still bends there.
function slowedTrack(track: CursorTrack, from: number, slowmo: Slowmo): CursorTrack {
  const bounds = [from + slowmo.at, from + slowmo.at + slowmo.span];
  const events = track.events.flatMap((event, i) => {
    if (i + 1 >= track.events.length) return [event];

    const next = track.events[i + 1];
    const added = bounds
      .filter((at) => event.t < at && at < next.t)
      .map((at) => {
        const k = (at - event.t) / (next.t - event.t);

        return {
          t: at,
          x: event.x + k * (next.x - event.x),
          y: event.y + k * (next.y - event.y),
          type: 'move' as const,
          ...(event.kind && { kind: event.kind }),
        };
      });

    return [event, ...added];
  });

  return { ...track, events: events.map((event) => ({ ...event, t: slowedTime(event.t, from, slowmo) })) };
}

/**
 * The pane's cursor host: its clip is the comparison's window (slowed on the motion pass), its labels
 * `cmp_k<pane>[tag]_`, and on the motion pass it knows the frame a hold freezes on.
 */
function paneCursorEnv(layout: ComparisonLayout, index: number, env: LayoutEnv, pass: CursorPass): CursorEnv {
  const timeline = comparisonTimeline(layout, env.fps);
  const host: CursorEnv = {
    ...env,
    duration: pass.motion ? layout.duration + timeline.slowmoExtra : layout.duration,
    owner: `comparison pane ${index}`,
    prefix: `cmp_k${index}${pass.tag ?? ''}_`,
    ...(pass.quiet && { warn: undefined }),
  };

  return pass.motion && layout.hold ? { ...host, freezeAt: timeline.holdStartFrame / env.fps } : host;
}

// The pane's capture as the cursor's canvas: the capture itself, the sprite sized for the fit, and on a slowed pass
// the track retimed with the capture.
function paneCanvas(
  fit: { scale: number },
  size: CursorCanvas['size'],
  trimFrom: number,
  slowmo?: Slowmo
): CursorCanvas {
  const canvas: CursorCanvas = {
    map: { x: 0, y: 0, scale: 1 },
    ratio: 1 / fit.scale,
    fitScale: fit.scale,
    size,
    trimFrom,
  };

  return slowmo ? { ...canvas, retime: (track) => slowedTrack(track, trimFrom, slowmo) } : canvas;
}

// The pane's cursor and its host when it can be drawn here; null when hidden (silently, like a walkthrough's) or
// blocked by the build or an unknown capture size (an advisory says why).
function drawable(layout: ComparisonLayout, place: PanePlace, env: LayoutEnv, pass: CursorPass) {
  const cursor = layout.panes[place.index].cursor;

  if (!cursor || cursor.visible === false) return null;

  const host = paneCursorEnv(layout, place.index, env, pass);
  const { fit, size } = place;

  if (cursorBlocked(cursor, host, fit !== null && size !== null) || fit === null || size === null) return null;

  return { cursor, host, fit, size };
}

/**
 * The chains that trim the pane's capture `label` to the comparison's window (and on the motion pass slow it), at the
 * section rate, and draw its cursor on it, and the label they end on; null when the pane has no cursor or it cannot be
 * drawn (an advisory says why, and the pane keeps its own chain).
 */
export function paneCursorLegs(
  layout: ComparisonLayout,
  place: PanePlace,
  env: LayoutEnv,
  label: string,
  pass: CursorPass
): { chains: FilterGraphChain[]; out: string } | null {
  const index = place.index;
  const ready = drawable(layout, place, env, pass);

  if (!ready) return null;

  const { cursor, host, fit, size } = ready;
  const trimFrom = layout.panes[index].trim?.from ?? 0;
  const slowed = pass.motion ? slowmoFilter(layout) : [];
  const [picture, out] = [`cmp_u${index}${pass.tag ?? ''}`, `cmp_v${index}${pass.tag ?? ''}`];
  const canvas = paneCanvas(fit, size, trimFrom, pass.motion ? layout.slowmo : undefined);
  const drawn = drawCursor(cursor, canvas, host, picture, out);

  if (!drawn) return null;

  const head: FilterGraphChain = {
    inputs: [label],
    filters: [
      { type: 'trim', value: `start=${fmt(trimFrom)}:duration=${fmt(layout.duration)}` },
      { type: 'setpts', value: 'PTS-STARTPTS' },
      ...slowed,
      { type: 'fps', value: String(env.fps) },
    ],
    outputs: [picture],
  };

  return { chains: [head, ...drawn], out };
}
