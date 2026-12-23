// How far the timestamps of a clip jump ahead. Cutting it on its own clock (core/audio/steady-clock.ts) fills such a hole,
// with silence held in memory or with a frame repeated until the next one, so a few kilobytes could ask for gigabytes or
// for hours of encoding. The packets are listed, not decoded, before a render. Pure.

import { MAX_ANALYSIS_SECONDS, MAX_HOLE_BYTES, spokenLength } from './analysis-limits';

/** Longest a frame may be held: a slide that stays on screen in a recording, not a crafted file. */
const MAX_HELD_SECONDS = 3600;
/** Shorter holes are the ordinary pauses of a recording: they do not add up. */
const COUNTED_SECONDS = 60;

export interface ClockStream {
  kind: 'picture' | 'sound';
  /** What a second of the sound takes in memory, decoded. */
  bytesPerSecond?: number;
}

/** One packet: the seconds it starts and ends at, counted from the start of the file. */
export type PacketTaker = (stream: ClockStream, at: number, end: number) => void;

interface Track {
  stream: ClockStream;
  last: number;
  end: number;
  longest: number;
  total: number;
}

export interface JumpMeter {
  add: PacketTaker;
  /** Why the clip cannot be cut, or null when it can. */
  refusal: () => string | null;
}

function record(track: Track, jump: number): void {
  track.longest = Math.max(track.longest, jump);

  if (jump >= COUNTED_SECONDS) track.total += jump;
}

// The limit as it is told: never more than it is.
function toldLimit(seconds: number): string {
  return spokenLength(seconds < 120 ? Math.floor(seconds) : Math.floor(seconds / 60) * 60);
}

function refusalOf({ stream, longest, total }: Track): string | null {
  const isSound = stream.kind === 'sound';
  const most = isSound ? MAX_HOLE_BYTES / (stream.bytesPerSecond ?? 1) : MAX_HELD_SECONDS;
  const what = isSound ? 'sound jumps ahead by' : 'picture stands still for';

  if (longest > most) {
    return `its ${what} ${spokenLength(longest)}, and at most ${toldLimit(most)} can be filled`;
  }

  if (total <= MAX_ANALYSIS_SECONDS) return null;

  return `its ${what} ${spokenLength(total)} in all, and at most ${spokenLength(MAX_ANALYSIS_SECONDS)} can be filled`;
}

export function jumpMeter(): JumpMeter {
  const tracks: Partial<Record<ClockStream['kind'], Track>> = {};

  return {
    // From one start to the next: MP4 writes a hole as a packet that lasts as long.
    add: (stream, at, end) => {
      const track = (tracks[stream.kind] ??= { stream, last: 0, end: 0, longest: 0, total: 0 });

      record(track, at - track.last);
      track.last = Math.max(track.last, at);
      track.end = Math.max(track.end, end);
    },
    refusal: () => {
      for (const track of [tracks.sound, tracks.picture]) {
        if (!track) continue;

        // The last frame lasts until the end of its stream.
        record(track, track.end - track.last);

        const refusal = refusalOf(track);

        if (refusal) return refusal;
      }

      return null;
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

  if (refusal) throw new Error(`${name}: ${refusal}. Export the clip again, or cut that part out of it`);
}
