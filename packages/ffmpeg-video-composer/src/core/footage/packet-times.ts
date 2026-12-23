// The two listings of a clip's packets: FFmpeg's `framecrc` output of a stream copy, whose times are those a render sees
// (it closes the jumps of MPEG-TS itself), and ffprobe's, for the on-device engine, which has no such output. Pure.

import type { ClockStream, PacketTaker } from './clock-jumps';

const SAMPLE_BYTES = 4;
const CHANNELS: Partial<Record<string, number>> = { mono: 1, stereo: 2 };
/** For a layout not named above: more than most, so its limit is on the safe side. */
const MANY_CHANNELS = 8;
const HIGH_RATE = 192_000;

/** How FFmpeg writes the time of a packet that has none. */
const NO_TIME = '-9223372036854775808';

/** FFmpeg's arguments to list the packets of the first picture and sound of `file`; the output's name follows. */
export function packetListArgs(file: string): string[] {
  return ['-i', file, '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy', '-copyinkf', '-f', 'framecrc'];
}

function streamOf(type: string | undefined, rate: number, channels: number): ClockStream {
  if (type !== 'audio') return { kind: 'picture' };

  return { kind: 'sound', bytesPerSecond: (rate || HIGH_RATE) * (channels || MANY_CHANNELS) * SAMPLE_BYTES };
}

/** Reads a `framecrc` listing, handed over in pieces of any size, and gives each packet to `take`. */
export function packetReader(take: PacketTaker): (text: string) => void {
  const headers = new Map<string, Partial<Record<string, string>>>();
  const streams = new Map<string, { stream: ClockStream; unit: number }>();
  let rest = '';

  function known(index: string): { stream: ClockStream; unit: number } {
    const found = streams.get(index);

    if (found) return found;

    const header = headers.get(index) ?? {};
    const [num, den] = (header.tb ?? '').split('/').map(Number);
    const channels = CHANNELS[header.channel_layout_name ?? ''] ?? MANY_CHANNELS;
    const fresh = {
      stream: streamOf(header.media_type, Number(header.sample_rate), channels),
      unit: num > 0 && den > 0 ? num / den : Number.NaN,
    };

    streams.set(index, fresh);

    return fresh;
  }

  function read(line: string): void {
    const header = /^#(\w+) (\d+): (\S+)/.exec(line);

    if (header) {
      headers.set(header[2], { ...headers.get(header[2]), [header[1]]: header[3] });

      return;
    }

    // stream, dts, pts, duration, size, checksum
    const packet = /^(\d+),\s*(-?\d+),\s*(-?\d+),\s*(\d+),/.exec(line);

    if (!packet) return;

    const { stream, unit } = known(packet[1]);
    const at = Number([packet[3], packet[2]].find((time) => time !== NO_TIME) ?? Number.NaN) * unit;

    take(stream, at, at + Number(packet[4]) * unit);
  }

  return (text) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop() ?? '';

    for (const line of lines) read(line);
  };
}

const PROBED = 'packet=stream_index,pts_time,dts_time,duration_time:stream=index,codec_type,sample_rate,channels';

/** ffprobe's arguments for the same list. */
export function probedPacketArgs(file: string): string[] {
  return ['-hide_banner', '-v', 'quiet', '-show_entries', PROBED, '-of', 'compact', file];
}

function fieldsOf(line: string): Partial<Record<string, string>> {
  return Object.fromEntries(line.split('|').map((part) => part.split('=', 2))) as Partial<Record<string, string>>;
}

function numberOf(value: string | undefined): number {
  return Number.parseFloat(value ?? '');
}

/** Gives the packets of an ffprobe listing to `take`, from the start of the file. Lines of another kind are skipped. */
export function readProbedPackets(output: string, take: PacketTaker): void {
  const lines = output.split('\n').map((line) => line.trim());
  const streams = new Map<string, ClockStream>();

  for (const line of lines.filter((text) => text.startsWith('stream|'))) {
    const { index = '', codec_type: type, sample_rate: rate, channels } = fieldsOf(line);
    const stream = streamOf(type, numberOf(rate), numberOf(channels));
    const isFirst = ![...streams.values()].some(({ kind }) => kind === stream.kind);

    if (isFirst && (type === 'audio' || type === 'video')) streams.set(index, stream);
  }

  const packets = lines
    .filter((line) => line.startsWith('packet|'))
    .map(fieldsOf)
    .map((packet) => ({
      stream: streams.get(packet.stream_index ?? ''),
      at: [numberOf(packet.pts_time), numberOf(packet.dts_time)].find(Number.isFinite) ?? Number.NaN,
      lasts: numberOf(packet.duration_time) || 0,
    }));
  const zero = packets.reduce((least, { at }) => (at < least ? at : least), Number.POSITIVE_INFINITY);

  for (const { stream, at, lasts } of packets) {
    if (stream) take(stream, Number((at - zero).toFixed(6)), Number((at - zero + lasts).toFixed(6)));
  }
}
