// Pure filtergraph builders for the xfade/acrossfade transition assembly. Extracted from VideoEditor
// so the (stateless) timeline math — offsets, capped durations, the xfade/acrossfade chains — is
// testable on its own and VideoEditor stays focused on orchestration. No FFmpeg or IO here.

import { designedTransitionGraph, isDesignedTransition, type FramePoint } from '@/core/motion/transitions';
import type { EasingSpec } from '@/core/motion/easing';
import type { MatteShape } from '@/core/motion/radial-matte';
import type { ThroughMatte } from '@/core/motion/transition-through';
import type { ThroughWindow } from '@/core/motion/transition-mattes';
import { XFADE_TRANSITIONS } from '../../schemas/effects.schemas';

const XFADE_NAMES: ReadonlySet<string> = new Set(XFADE_TRANSITIONS);

/** A boundary transition between two adjacent segments — `type` is an xfade name, `cut` or a designed one. */
export type Transition = {
  type: string;
  duration: number;
  ease?: EasingSpec;
  origin?: FramePoint;
  rim?: string;
  color?: string;
  /** iris: the opening's shape. */
  shape?: MatteShape;
  /** zoom-through: the window the camera flies through. */
  through?: ThroughWindow;
  /** bands. */
  count?: number;
  angle?: number;
  colors?: string[];
  stagger?: number;
};

/** The designed fields a boundary carries over to its graph (each only when set). */
const DESIGNED_FIELDS = ['origin', 'rim', 'color', 'shape', 'count', 'angle', 'colors', 'stagger'] as const;

/** Per-segment probe result the assembly graph is built from. */
export type SegmentProbe = { duration: number; hasAudio: boolean };

// FFmpeg accepts decimals; trim float noise (4.499999) to keep commands clean and assertable.
export function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Output geometry designed transitions need to compose frames (VideoEditor passes the project's), and the
 * matte input of each boundary that reads one (a shaped iris, a zoom-through `through` a window).
 */
export type TransitionFrame = { scale: string; fps: number; mattes?: ReadonlyArray<ThroughMatte | undefined> };

/**
 * xfade requires all inputs to share one resolution/SAR, and segments can disagree (forceAspectRatio
 * sections, mixed sources). Scale-and-pad every segment to the project scale before the xfade chain.
 */
export function buildNormalizeGraph(segmentCount: number, scale: string, commonTimebase = false): string {
  const links: string[] = [];
  // Designed transitions compose through concat/zoompan, which pick their own timebase; every segment
  // then joins on AVTB so the xfade chain never sees a mismatch. Off otherwise: historical commands.
  const timebase = commonTimebase ? ',settb=AVTB' : '';

  for (let k = 0; k < segmentCount; k++) {
    links.push(
      `[${k}:v]scale=${scale}:force_original_aspect_ratio=decrease,pad=${scale}:(ow-iw)/2:(oh-ih)/2,setsar=1${timebase}[vs${k}]`
    );
  }

  return links.join(';');
}

/**
 * Whether the segments join on one timebase (AVTB): a designed transition composes through concat/zoompan, and
 * a cut joins through concat, which both hand their output on in AV_TIME_BASE; an xfade fed by that output
 * refuses the segment's own timebase beside it. An xfade before every cut keeps the historical command.
 */
export function needsCommonTimebase(transitions: Transition[]): boolean {
  const firstCut = transitions.findIndex((transition) => transition.type === 'cut');
  const xfadeAfterCut =
    firstCut >= 0 && transitions.slice(firstCut + 1).some((transition) => transition.type !== 'cut');

  return transitions.some((transition) => isDesignedTransition(transition.type)) || xfadeAfterCut;
}

/**
 * offset_k = (Σ_{i≤k} d_i) − (Σ_{i≤k} effTr_i). The cumulative subtraction of prior transition
 * durations keeps every clip starting where the previous cross-dissolve ends, so later boundaries
 * don't drift.
 */
export function computeOffsets(probes: SegmentProbe[], effectiveDurations: number[]): number[] {
  const offsets: number[] = [];
  let durationSum = 0;
  let transitionSum = 0;

  for (let k = 0; k < effectiveDurations.length; k++) {
    durationSum += probes[k].duration;
    transitionSum += effectiveDurations[k];
    offsets.push(round(durationSum - transitionSum));
  }

  return offsets;
}

/**
 * Per-boundary transition duration fed to xfade/acrossfade. A `cut` has no overlap: it is joined with
 * `concat` (an xfade shorter than one frame ends the output early on FFmpeg 6.x). Every other transition is capped to at most HALF the shorter adjacent segment: an
 * xfade overlaps both neighbours, so a transition as long as a clip collapses the cumulative offset
 * to ≤0 and the whole timeline folds into one clip (the xfade-short-segment-collapse). Capping to half
 * keeps each clip ≥50% non-overlap so offsets stay strictly increasing. Normal multi-second clips pass
 * through unchanged.
 */
export function effectiveDurations(transitions: Transition[], probes: SegmentProbe[]): number[] {
  return transitions.map((transition, k) => {
    if (transition.type === 'cut') {
      return 0;
    }

    return round(Math.min(transition.duration, Math.min(probes[k].duration, probes[k + 1].duration) / 2));
  });
}

function strip(label: string): string {
  return label.replace(/^\[|\]$/g, '');
}

// One boundary: a built-in xfade, or a designed transition's per-frame composite (core/motion/transitions.ts).
function boundaryLink(
  transition: Transition,
  labels: { left: string; right: string; out: string; k: number },
  timing: { offset: number; duration: number },
  frame: TransitionFrame | undefined
): string {
  if (frame && isDesignedTransition(transition.type)) {
    const [width, height] = frame.scale.split(':').map(Number);

    const fields = Object.fromEntries(
      DESIGNED_FIELDS.flatMap((key) => (transition[key] === undefined ? [] : [[key, transition[key]]]))
    );
    const matte = frame.mattes?.[labels.k];

    return designedTransitionGraph({
      type: transition.type,
      ease: transition.ease,
      ...fields,
      ...(matte ? { matte } : {}),
      left: strip(labels.left),
      right: strip(labels.right),
      out: strip(labels.out),
      id: `dt${labels.k}`,
      ...timing,
      width,
      height,
      fps: frame.fps,
    });
  }

  if (transition.type === 'cut') {
    return `${labels.left}${labels.right}concat=n=2:v=1:a=0${labels.out}`;
  }

  // Only a known xfade name reaches the graph: a compile that skipped the schema falls back to a fade.
  const name = XFADE_NAMES.has(transition.type) ? transition.type : 'fade';

  return `${labels.left}${labels.right}xfade=transition=${name}:duration=${timing.duration}:offset=${timing.offset}${labels.out}`;
}

export function buildVideoGraph(
  transitions: Transition[],
  offsets: number[],
  effectiveDurationsList: number[],
  finalLabel = '[vout]',
  frame?: TransitionFrame
): string {
  const links: string[] = [];

  for (let k = 0; k < transitions.length; k++) {
    const left = k === 0 ? '[vs0]' : `[v${k - 1}]`;
    const out = k === transitions.length - 1 ? finalLabel : `[v${k}]`;
    const timing = { offset: offsets[k], duration: effectiveDurationsList[k] };

    links.push(boundaryLink(transitions[k], { left, right: `[vs${k + 1}]`, out, k }, timing, frame));
  }

  return links.join(';');
}

/**
 * Frame 0 replaced by the frame at `at` seconds, every other frame kept: an inline player that shows the first
 * frame before play shows a drawn picture. The frame count and the timestamps do not change.
 */
export function coverGraph(input: string, output: string, at: number, fps: number): string {
  const trim = `[cv0]trim=start=${round(at)},trim=end_frame=1,setpts=PTS-STARTPTS[cvc]`;
  const rest = `[cv1]trim=start_frame=1,setpts=PTS-STARTPTS+1/(${fps}*TB)[cvr]`;

  return `[${input}]split=2[cv0][cv1];${trim};${rest};[cvc][cvr]concat=n=2:v=1:a=0[${output}]`;
}

/**
 * Whether the join goes through the filter assembly: a non-cut boundary needs xfade, and `global.cover` replaces
 * frame 0 inside that graph, so a cover sends cut-only boundaries there too (the stream-copy concat has no graph).
 */
export function needsAssembly(transitions: Transition[], global?: object): boolean {
  const cover: unknown = Reflect.get(global ?? {}, 'cover');

  return transitions.length > 0 && (cover !== undefined || transitions.some((t) => t.type !== 'cut'));
}

/** The cover step of the assembly: the graph and the label the colour pass reads (`vout` when there is no cover). */
export function coverStage(at: number | null, fps: number): { graph: string; out: string } {
  return at === null ? { graph: '', out: 'vout' } : { graph: coverGraph('vout', 'vcover', at, fps), out: 'vcover' };
}

// One audio leg cut (and padded, when the engine has `apad`) to its segment length.
function normalisedLeg(input: number, k: number, length: number, pad: boolean): string {
  const padding = pad ? `,apad=whole_dur=${length}` : '';

  return `[${input}:a]atrim=end=${length}${padding}[al${k}]`;
}

/**
 * The acrossfade/concat joins of the segment audio legs. Each segment's AAC audio decodes up to one frame
 * past its last picture, and the joins place every leg where the previous audio ends, so the excess adds up
 * while xfade places the picture by the probed video lengths. With `legDurations` (one per segment, the
 * probed video durations) every leg is first cut and padded to its segment length; without it the graph
 * joins the raw legs. `padLegs` false only cuts them: the on-device LGPL engine has no `apad`, and the cut
 * alone removes the AAC excess.
 */
export function buildAudioGraph(
  transitions: Transition[],
  audioInputIndex: number[],
  effectiveDurationsList: number[],
  legDurations?: readonly number[],
  padLegs = true
): string {
  const legs = audioInputIndex.map((input, k) => (legDurations ? `[al${k}]` : `[${input}:a]`));
  const links = legDurations
    ? audioInputIndex.map((input, k) => normalisedLeg(input, k, round(legDurations[k]), padLegs))
    : [];

  for (let k = 0; k < transitions.length; k++) {
    const left = k === 0 ? legs[0] : `[a${k - 1}]`;
    const out = k === transitions.length - 1 ? '[aout]' : `[a${k}]`;
    const join =
      transitions[k].type === 'cut' ? 'concat=n=2:v=0:a=1' : `acrossfade=d=${effectiveDurationsList[k]}:c1=tri:c2=tri`;

    links.push(`${left}${legs[k + 1]}${join}${out}`);
  }

  return links.join(';');
}

/**
 * The input carrying each segment's audio leg: its own `[k:a]`, or a silent `aevalsrc` input appended after the
 * segment inputs for a video-only segment (so acrossfade always has two audio inputs).
 */
export function audioInputIndexes(
  segmentFiles: string[],
  probes: SegmentProbe[],
  sampleRate: number
): { silentInputs: string[]; indexes: number[] } {
  const silentInputs: string[] = [];
  const indexes = probes.map((probe, index) => {
    if (probe.hasAudio) return index;

    const inputIndex = segmentFiles.length + silentInputs.length;
    silentInputs.push(` -f lavfi -i aevalsrc=0:d=${probe.duration}:s=${sampleRate} `);

    return inputIndex;
  });

  return { silentInputs, indexes };
}
