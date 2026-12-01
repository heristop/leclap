// The `spin` and `spin-ccw` designed transitions: the outgoing scene turns and zooms in, the cut happens at
// the midpoint under the fastest part of the turn, and the incoming scene keeps turning and settles upright.
//
// One full turn is spread over the transition on the ease: E(t) goes 0 → 1, the outgoing half is rotated by
// 360° · E and the incoming half by 360° · (E − 1). At the cut both sit at the same angle (modulo a turn), and
// the incoming scene ends at 0°. Each half only renders the frames it shows (trim), so a spin costs about one
// scene's worth of filtering, not two.
//
// Corners. A rotated picture exposes the fill behind its corners unless it is bigger than the frame. The zoom
// is the larger of a rise to ×2 at the cut (the "scales up") and the coverage the angle needs at that very
// frame: a w×h picture turned by a covers a same-sized frame when scaled by |cos a| + k·|sin a| (k = the
// longer side over the shorter one), plus a margin for the resampling. Both are known at compile time, per
// frame, so the zoom is a table keyed by the frame number: no sin or cos reaches the filtergraph, and a
// spring that overshoots the angle stays covered too.
//
// Motion blur. Every output frame averages SAMPLES rotations of its source frame, taken at instants spread
// over a shutter of a share of the frame interval (temporal supersampling of the turn itself, on the ease):
// the streak follows the real angular speed, long where it is fast and absent where it settles.
//
// Order: rotate on the frame-sized canvas, average, scale up (`eval=frame`), overlay it centred on the
// frame-sized picture it came from (a crop would read the size it was configured with, not each frame's).
// Filters: setpts, trim, split, rotate, blend, scale, overlay, setsar, settb, concat: all on the on-device
// allowlist.
// Frames sit on a rounded grid (see frameGrid): a truncating stamp lands a tick early and the trims take one
// frame too many.

import type { Curve } from './curves';
import { parseEasing, type EasingSpec } from './easing';
import { easedProgressExpr, fmt } from './hermite';
import { DEFAULT_TRANSITION_EASE } from './transition-names';

/** Rotations averaged into each frame (a power of two: the average is a tree of pairs). */
export const SPIN_SAMPLES = 4;
/** Shutter, as a share of the frame interval: how long the turn is sampled over for each frame. */
const SHUTTER = 0.75;
/** The zoom at the cut, at the least. */
export const SPIN_PEAK_ZOOM = 2;
/** Over-scan on top of the exact coverage, at most (in zoom): the resampling of the turn, the fit of the angle ease, the whole-pixel size of the zoom. */
const COVER_MARGIN = 0.03;
/** …growing from nothing with the need, so a frame that barely turns is barely zoomed. */
const COVER_GAIN = 4;
const TURN = 2 * Math.PI;

// Restamps a branch on the frame grid, rounded to the nearest tick like the demuxers do.
function frameGrid(fps: number): string {
  return `setpts=round(N/(${fps}*TB))`;
}

/** The frame of the transition (0-based) the incoming scene starts on: its midpoint, with a frame on each side. */
function cutFrame(duration: number, fps: number): number {
  return Math.min(frameCount(duration, fps) - 1, Math.max(1, Math.round((duration / 2) * fps)));
}

function frameCount(duration: number, fps: number): number {
  return Math.max(1, Math.round(duration * fps));
}

/** Under two frames there is no turn to show: each half needs a frame of its own. */
function isTurnable(duration: number, fps: number): boolean {
  return frameCount(duration, fps) >= 2;
}

// An ease that sits on 0 or 1 at the cut (a one-step staircase) leaves nothing to divide by: that half reaches
// its peak at once.
const MIN_SPAN = 1e-9;

function reachOf(progress: number, span: number): number {
  return span < MIN_SPAN ? 1 : progress / span;
}

export interface SpinSpec {
  id: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  ease?: EasingSpec;
  /** -1 turns counter-clockwise. */
  direction: 1 | -1;
  tail: string;
  in: string;
  mix: string;
}

/** Longer side over shorter: how much a turn of the frame costs in zoom. */
function aspect(width: number, height: number): number {
  return Math.max(width / height, height / width);
}

/** The zoom a w×h picture turned by `angle` (radians) needs to cover the frame, corners included. */
export function coverZoom(angle: number, width: number, height: number): number {
  return Math.abs(Math.cos(angle)) + aspect(width, height) * Math.abs(Math.sin(angle));
}

/** The instants (seconds into the transition) each of a frame's supersamples turns the picture at. */
function sampleInstants(frame: number, fps: number): number[] {
  return Array.from({ length: SPIN_SAMPLES }, (_, k) => frame / fps + shutterShift(k, fps));
}

function shutterShift(k: number, fps: number): number {
  return ((k + 0.5) / SPIN_SAMPLES - 0.5) * (SHUTTER / fps);
}

function smooth(u: number): number {
  return u * u * (3 - 2 * u);
}

function clamp(u: number): number {
  return Math.min(1, Math.max(0, u));
}

/**
 * The zoom of each frame of the transition: the rise to the peak at the cut and back, never under what the
 * turn needs at that frame, which is the coverage of the most turned of its supersamples. Frames are
 * discrete, so each value is exact (no curve to fit, no sag at a kink).
 */
export function spinZooms(spec: SpinSpec): number[] {
  const { width, height, duration, fps } = spec;
  const ease = parseEasing(spec.ease ?? DEFAULT_TRANSITION_EASE).fn;
  const frames = frameCount(duration, fps);
  const cut = cutFrame(duration, fps);
  const eased = ease(cut / fps / duration);

  return Array.from({ length: frames }, (_, frame) => {
    const outgoing = frame < cut;
    function at(seconds: number): number {
      return ease(clamp(seconds / duration));
    }
    const reach = outgoing ? reachOf(at(frame / fps), eased) : reachOf(1 - at(frame / fps), 1 - eased);
    const rise = 1 + (SPIN_PEAK_ZOOM - 1) * smooth(clamp(reach));
    const need = Math.max(
      ...sampleInstants(frame, fps).map((seconds) =>
        coverZoom(TURN * (outgoing ? at(seconds) : at(seconds) - 1), width, height)
      )
    );

    return Math.max(rise, need + Math.min(COVER_MARGIN, COVER_GAIN * (need - 1)));
  });
}

// A table of constants keyed by the frame's own time, as a balanced tree of ifs (depth log₂ of the frames,
// where a chain would run into FFmpeg's limit on expression nesting). `values[i]` is frame `first + i`, whose
// instant (on the frame grid) is its index over the rate; a bound sits half a frame past it. The frame
// counter `n` is not used: its first value differs between FFmpeg versions.
function lookup(values: number[], first: number, fps: number): string {
  if (values.length === 1) return fmt(values[0]);

  const mid = Math.ceil(values.length / 2);
  const bound = fmt((first + mid - 0.5) / fps);

  return `if(lt(t,${bound}),${lookup(values.slice(0, mid), first, fps)},${lookup(values.slice(mid), first + mid, fps)})`;
}

// One half of the spin: `source` → [out], rotated (supersampled), zoomed, on its own frames of the transition.
function half(spec: SpinSpec, kind: 'tail' | 'in', source: string, out: string, curve: Curve): string {
  const { id, width: w, height: h, fps } = spec;
  const cut = cutFrame(spec.duration, fps);
  const zooms = spinZooms(spec);
  const outgoing = kind === 'tail';
  const label = `${id}${outgoing ? 'a' : 'b'}`;
  const window = outgoing ? `trim=end_frame=${cut}` : `trim=start_frame=${cut}`;
  const zoom = outgoing ? lookup(zooms.slice(0, cut), 0, fps) : lookup(zooms.slice(cut), cut, fps);
  // The incoming half is a turn behind: it ends upright.
  const behind = outgoing ? '' : '-1';
  const sign = spec.direction === 1 ? '' : '-';
  const copies = Array.from({ length: SPIN_SAMPLES }, (_, k) => k);
  const turns = copies.map((k) => {
    const shift = shutterShift(k, fps);
    const time = `(t${shift < 0 ? '-' : '+'}${fmt(Math.abs(shift))})`;
    const progress = easedProgressExpr(curve, { delay: 0, duration: spec.duration }, time);

    return `[${label}s${k}]rotate=a='${sign}${fmt(TURN)}*((${progress})${behind})':ow=${w}:oh=${h}:c=black[${label}r${k}]`;
  });

  return [
    `[${source}]${frameGrid(fps)},${window},split=${SPIN_SAMPLES}${copies.map((k) => `[${label}s${k}]`).join('')}`,
    ...turns,
    `[${label}r0][${label}r1]blend=all_mode=average[${label}p0]`,
    `[${label}r2][${label}r3]blend=all_mode=average[${label}p1]`,
    `[${label}p0][${label}p1]blend=all_mode=average,split[${label}u][${label}z]`,
    `[${label}z]scale=w='trunc(${w}*(${zoom})/2)*2':h='trunc(${h}*(${zoom})/2)*2':eval=frame:flags=bicubic[${label}f]`,
    // The zoomed frame is centred on the frame-sized one beneath it, which it always covers.
    `[${label}u][${label}f]overlay=x='2*trunc((W-w)/4)':y='2*trunc((H-h)/4)':shortest=1,setsar=1,` +
      `setpts=PTS-STARTPTS,settb=AVTB[${out}]`,
  ].join(';');
}

/** The longest side the zoomed frame may reach: past it FFmpeg's scaler (and most encoders) refuse the image. */
export const SPIN_MAX_SIDE = 8192;

/** The longest side the turn's zoom reaches: the worst angle covers at sqrt(1 + k²), k the aspect, plus the margin. */
function zoomedSide(width: number, height: number): number {
  const k = aspect(width, height);

  return Math.max(width, height) * Math.max(SPIN_PEAK_ZOOM, Math.sqrt(1 + k * k) + COVER_MARGIN);
}

/** Whether a spin in a width x height frame crossfades instead of turning (its zoom would pass SPIN_MAX_SIDE). */
export function spinCrossfades(width: number, height: number): boolean {
  return zoomedSide(width, height) > SPIN_MAX_SIDE;
}

// A frame so wide (or tall) that covering its corners would zoom past SPIN_MAX_SIDE: the two halves crossfade
// over the transition instead of turning (a 4:1 frame at 720p would need a 11 900 px wide intermediate).
function crossfade(spec: SpinSpec): string {
  const { id, tail, fps, duration } = spec;
  const mix = `min(1,T/${fmt(duration)})`;

  return [
    `[${tail}]${frameGrid(fps)}[${id}fa]`,
    `[${spec.in}]${frameGrid(fps)}[${id}fb]`,
    `[${id}fa][${id}fb]blend=all_expr='A*(1-${mix})+B*${mix}':shortest=1,setsar=1,setpts=PTS-STARTPTS,settb=AVTB[${spec.mix}]`,
  ].join(';');
}

/** The spin composite: [tail] + [in] → [mix]. */
export function spinGraph(spec: SpinSpec): string {
  if (spinCrossfades(spec.width, spec.height)) return crossfade(spec);

  // Too short to turn: the incoming scene's first frame, in place of the (single frame) transition.
  if (!isTurnable(spec.duration, spec.fps)) {
    return (
      `[${spec.tail}][${spec.in}]overlay=shortest=1,trim=end_frame=1,setsar=1,` +
      `setpts=PTS-STARTPTS,settb=AVTB[${spec.mix}]`
    );
  }

  const curve = parseEasing(spec.ease ?? DEFAULT_TRANSITION_EASE);

  return [
    half(spec, 'tail', spec.tail, `${spec.id}ha`, curve),
    half(spec, 'in', spec.in, `${spec.id}hb`, curve),
    `[${spec.id}ha][${spec.id}hb]concat=n=2:v=1:a=0[${spec.mix}]`,
  ].join(';');
}
