// Node-only: lists the packets of a clip with FFmpeg, as they are read (core/footage/packet-times.ts).

import type { PacketTaker } from '@/core/footage/clock-jumps';
import { packetListArgs, packetReader } from '@/core/footage/packet-times';
import { streamOutput } from './stream-output-node';

/** Hands every packet of the first picture and sound of `file` to `take`. Nothing is decoded. */
export async function listPacketTimes(file: string, take: PacketTaker, ffmpeg = 'ffmpeg'): Promise<void> {
  const args = ['-hide_banner', '-nostdin', '-v', 'error', ...packetListArgs(file), '-'];
  const read = packetReader(take);

  try {
    // A line per packet, none longer for a longer clip: the file itself bounds the list.
    await streamOutput(args, { ffmpeg, maxBytes: Number.MAX_SAFE_INTEGER, tooMuch: '' }, (chunk) => {
      read(chunk.toString('latin1'));
    });
  } catch (error) {
    throw new Error(`could not read the timestamps of ${file}: ${(error as Error).message}`, { cause: error });
  }
}
