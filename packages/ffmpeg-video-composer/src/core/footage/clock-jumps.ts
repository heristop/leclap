// How far the timestamps of a clip jump ahead. Cutting it on its own clock (core/audio/steady-clock.ts) fills such a hole,
// with silence held in memory or with a frame repeated until the next one, so a few kilobytes could ask for gigabytes or
// for hours of encoding. The packets are listed, not decoded, before a render. Pure.

import { MAX_ANALYSIS_SECONDS, MAX_HOLE_BYTES, spokenLength } from './analysis-limits';

/** Longest a frame may be held: a slide that stays on screen in a recording, not a crafted file. */
const MAX_HELD_SECONDS = 3600;

export interface ClockStream {
  kind: 'picture' | 'sound';
  /** What a second of the sound takes in memory, decoded. */
  bytesPerSecond?: number;
}

/** One packet: the seconds it starts and ends at, counted from the start of the file; NaN when it does not say. */
export type PacketTaker = (stream: ClockStream, at: number, end: number) => void;

interface Track {
  stream: ClockStream;
  /** Whether one packet at least says when it plays. */
  timed: boolean;
  last: number;
  end: number;
  longest: number;
}

export interface JumpMeter {
  add: PacketTaker;
  /** Why the clip cannot be cut, or null when it can. */
  refusal: () => string | null;
}

// The limit as it is told: never more than it is.
function toldLimit(seconds: number): string {
  return spokenLength(seconds < 120 ? Math.floor(seconds) : Math.floor(seconds / 60) * 60);
}

function refusalOf({ stream, timed, last, end, longest }: Track): string | null {
  // Nothing measured is not a clip without a jump: every comparison with NaN is false.
  if (!timed) return `the times of its ${stream.kind} cannot be read`;

  const isSound = stream.kind === 'sound';
  const most = isSound ? MAX_HOLE_BYTES / (stream.bytesPerSecond ?? 1) : MAX_HELD_SECONDS;
  // The last frame lasts until the end of its stream.
  const jump = Math.max(longest, end - last);
  const what = isSound ? 'sound jumps ahead by' : 'picture stands still for';

  if (jump > most) {
    return `its ${what} ${spokenLength(jump)}, and at most ${toldLimit(most)} can be filled`;
  }

  // Many short jumps are as long to fill as a few long ones: the length bounds them all.
  if (end <= MAX_ANALYSIS_SECONDS) return null;

  return `it lasts ${spokenLength(end)}, and at most ${spokenLength(MAX_ANALYSIS_SECONDS)} can be cut`;
}

export function jumpMeter(): JumpMeter {
  const tracks: Partial<Record<ClockStream['kind'], Track>> = {};

  return {
    // From one start to the next: MP4 writes a hole as a packet that lasts as long.
    add: (stream, at, end) => {
      const track = (tracks[stream.kind] ??= { stream, timed: false, last: 0, end: 0, longest: 0 });

      // The next packet with a time shows the jump.
      if (!Number.isFinite(at) || !Number.isFinite(end)) return;

      track.timed = true;
      track.longest = Math.max(track.longest, at - track.last);
      track.last = Math.max(track.last, at);
      track.end = Math.max(track.end, end);
    },
    refusal: () => {
      const found = [tracks.sound, tracks.picture].filter((track) => track !== undefined);

      if (found.length === 0) return 'it holds no packet of picture or sound';

      return found.map(refusalOf).find((refusal) => refusal !== null) ?? null;
    },
  };
}

/** A host that can list the packets of a clip. */
export interface PacketLister {
  packetTimes?: (file: string, take: PacketTaker) => Promise<void>;
}

/** Throws when the timestamps of `file` jump further than a render may fill. */
export async function assertSteadyClip(lister: PacketLister, file: string, name: string): Promise<void> {
  if (!lister.packetTimes) return;

  const meter = jumpMeter();

  await lister.packetTimes(file, meter.add);

  const refusal = meter.refusal();

  if (refusal) throw new Error(`${name}: ${refusal}. Export the clip again`);
}
