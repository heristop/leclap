// The graph of a take whose audio crossfades at its joins. The clip is read once and split, instead of once per
// kept window: every read decodes and walks the whole clip, so a cut-heavy interview cost windows × length.

import type { KeepRange } from '@/core/types';
import { pictureClock, STEADY_CLOCK } from '@/core/audio/steady-clock';
import { pictureFrames } from '@/core/footage/picture-frames';

/** The parts of a take joined with a crossfade. */
export interface JoinInput {
  /** The main clip's video and audio pads (`0:v`, `0:a`). */
  videoIn: string;
  audioIn: string;
  keep: readonly KeepRange[];
  /** Seconds of equal-power crossfade at every join of the audio. */
  fade: number;
  /** The output frame grid the picture is cut on. */
  fps: number;
  /** Frames of the picture blended at each join, 0 (or absent) for a hard cut. */
  dissolve?: readonly number[];
}

// Outputs of one split. A frame is handed to every output of its split, so one flat split of a thousand windows
// would still cost windows × frames: windows go in groups, and a group only sees its own stretch of the clip.
const GROUP_SIZE = 8;

function seconds(value: number): number {
  return Number(value.toFixed(4));
}

export interface Reads {
  nodes: string[];
  /** One pad per window, each carrying at least that window. */
  pads: string[];
}

export interface Kind {
  id: 'v' | 'a';
  split: string;
  /** The trim that cuts a window out, its bounds in the unit of the pad: frames of the grid, or seconds. */
  trim: (from: number, to: number) => string;
}

// After `fps` one unit of time is one frame, and `trim` rounds its bounds to that unit: frames are named by their number,
// for bounds in seconds would fall on either side.
const PICTURE: Kind = { id: 'v', split: 'split', trim: (from, to) => `trim=start_pts=${from}:end_pts=${to}` };
export const SOUND: Kind = { id: 'a', split: 'asplit', trim: (from, to) => `atrim=start=${from}:end=${to}` };

function pads(prefix: string, count: number, from = 0): string[] {
  return Array.from({ length: count }, (_, i) => `[${prefix}${from + i}]`);
}

// Reads `source` once for all the windows: split into groups cut to their own stretch, each split per window.
export function sharedReads(source: string, windows: readonly KeepRange[], kind: Kind): Reads {
  const size = Math.max(GROUP_SIZE, Math.ceil(Math.sqrt(windows.length)));
  const each = pads(`fw${kind.id}`, windows.length);

  if (windows.length <= size) {
    return { nodes: [`${source},${kind.split}=${windows.length}${each.join('')}`], pads: each };
  }

  const count = Math.ceil(windows.length / size);
  const groups = pads(`fg${kind.id}`, count);
  const nodes = groups.map((group, index) => {
    const own = windows.slice(index * size, (index + 1) * size);
    const start = Math.min(...own.map(([from]) => from));
    const end = Math.max(...own.map(([, to]) => to));
    const out = pads(`fw${kind.id}`, own.length, index * size).join('');

    return `${group}${kind.trim(start, end)},${kind.split}=${own.length}${out}`;
  });

  return { nodes: [`${source},${kind.split}=${count}${groups.join('')}`, ...nodes], pads: each };
}

// The window a leg of the sound reads: half a crossfade past each join it takes part in.
function soundWindows({ keep, fade }: JoinInput): KeepRange[] {
  const half = fade / 2;

  return keep.map(([from, to], index): KeepRange => [
    seconds(index > 0 ? from - half : from),
    seconds(index < keep.length - 1 ? to + half : to),
  ]);
}

interface Picture {
  /** The windows read from the clip, as frames [first, end). */
  windows: KeepRange[];
  /** The node of each, `[pad]…[out]`, then those that blend two of them. */
  nodes: (pads: readonly string[]) => string[];
}

// The picture legs, and at each soft join a leg of its own: the last frames of one side, and the ones they would have
// been followed by, blended with the frames around the start of the other. The hard legs give those frames up, so the
// take keeps its length and one concat joins everything.
function pictureLegs({ keep, fps, dissolve = [] }: JoinInput): Picture {
  const legs = pictureFrames(keep, fps);
  const windows: KeepRange[] = [];
  const outs: string[] = [];
  const order: string[] = [];
  const blends: string[] = [];

  function read(frames: KeepRange, out: string): void {
    windows.push(frames);
    outs.push(out);
  }

  for (const [index, [first, end]] of legs.entries()) {
    const after = dissolve[index] ?? 0;
    const given = index > 0 ? Math.floor((dissolve[index - 1] ?? 0) / 2) : 0;

    read([first + given, end - Math.ceil(after / 2)], `fk${index}v`);
    order.push(`[fk${index}v]`);

    if (after === 0) continue;

    const [left, right] = [end, legs[index + 1][0]].map((frame) => frame - Math.ceil(after / 2));

    read([left, left + after], `fl${index}v`);
    read([right, right + after], `fr${index}v`);
    // By time, not by `N`, which counts from 1.
    const at = `T*${fps}`;

    blends.push(
      `[fl${index}v][fr${index}v]blend=all_expr=(A*(${after}-${at})+B*(${at}+1))/${after + 1}:shortest=1[fj${index}v]`
    );
    order.push(`[fj${index}v]`);
  }

  return {
    windows,
    nodes: (pads) => [
      ...windows.map(([from, to], i) => `${pads[i]}${PICTURE.trim(from, to)},setpts=PTS-STARTPTS[${outs[i]}]`),
      ...blends,
      `${order.join('')}concat=n=${order.length}:v=1:a=0[fkv]`,
    ],
  };
}

// Joins the legs two by two, then the pairs, and so on: chained one after the other, every join would copy all the
// sound before it again.
function crossfades(count: number, fade: number): string[] {
  const nodes: string[] = [];
  let legs = Array.from({ length: count }, (_, i) => `fk${i}a`);

  while (legs.length > 1) {
    const joined: string[] = [];

    for (let i = 0; i < legs.length; i += 2) {
      const [left, right] = [legs[i], legs.at(i + 1)];
      const out = legs.length === 2 ? 'fka' : `fkx${nodes.length}`;

      if (i + 1 < legs.length) nodes.push(`[${left}][${right}]acrossfade=d=${fade}:c1=qsin:c2=qsin[${out}]`);

      joined.push(i + 1 < legs.length ? out : left);
    }

    legs = joined;
  }

  return nodes;
}

/** The kept windows of a take, picture on `[fkv]` and sound on `[fka]`, crossfaded at every join. */
export function joinedLegs(input: JoinInput): string[] {
  const { keep, fps, fade } = input;
  const picture = pictureLegs(input);
  const sound = soundWindows(input);
  const frames = sharedReads(`[${input.videoIn}]${pictureClock(fps)}`, picture.windows, PICTURE);
  const samples = sharedReads(`[${input.audioIn}]${STEADY_CLOCK}`, sound, SOUND);

  return [
    ...frames.nodes,
    ...picture.nodes(frames.pads),
    ...samples.nodes,
    ...sound.map(([from, to], i) => `${samples.pads[i]}${SOUND.trim(from, to)},asetpts=PTS-STARTPTS[fk${i}a]`),
    ...crossfades(keep.length, fade),
  ];
}
