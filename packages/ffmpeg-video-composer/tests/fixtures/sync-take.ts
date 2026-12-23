// A take that says where each instant of it went: every frame carries its own number, and the sound is seeded noise,
// which matches itself at one place only. `pieceOffsets` reads both back from a trimmed copy, piece by piece.

import { execFileSync } from 'node:child_process';
import type { KeepRange } from '@/core/types';

const RATE = 48000;
const [WIDTH, HEIGHT] = [96, 54];
const BITS = 12;
const COLUMN = WIDTH / BITS;
const MAX_BUFFER = 1024 * 1024 * 1024;

export interface PieceOffset {
  /** Output second the piece starts at, by the plan. */
  at: number;
  /** Milliseconds the sound, and the picture on average, sit after their place in the plan. */
  sound: number;
  picture: number;
}

function run(binary: string, args: string[], input?: Buffer): Buffer {
  return execFileSync(binary, args, { maxBuffer: MAX_BUFFER, ...(input && { input }) });
}

function numbered(frames: number): Buffer {
  const picture = Buffer.alloc(frames * WIDTH * HEIGHT);

  for (let at = 0; at < picture.length; at++) {
    // Gray code: two frames in a row differ by one column, so a jump stands out from the clip's own movement.
    const count = Math.floor(at / (WIDTH * HEIGHT));
    const frame = count ^ (count >> 1);
    const bit = Math.floor((at % WIDTH) / COLUMN);

    picture[at] = (frame >> bit) & 1 ? 235 : 16;
  }

  return picture;
}

function noise(seconds: number): Buffer {
  const samples = new Float32Array(Math.round(seconds * RATE));
  let seed = 7;

  for (let at = 0; at < samples.length; at++) {
    seed = (seed * 48271) % 2147483647;
    samples[at] = 0.5 * ((2 * seed) / 2147483647 - 1);
  }

  return Buffer.from(samples.buffer);
}

export interface SyncTake {
  seconds: number;
  /** A rate FFmpeg reads. */
  fps: string;
  /** Moves every frame off its grid by up to 40% of a frame. */
  uneven?: boolean;
  /** Seconds the picture, or the sound, starts after the other. */
  pictureStart?: number;
  soundStart?: number;
}

export function writeSyncTake(file: string, take: SyncTake): void {
  const [num, den = 1] = take.fps.split('/').map(Number);
  const raw = `${file}.gray`;
  const size = `${WIDTH}x${HEIGHT}`;
  const picture = ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', size, '-r', take.fps, '-i', '-'];
  const stamps = take.uneven ? ",settb=1/90000,setpts='(N+0.1*mod(N*3,5))*90000/30'" : '';
  const filter = ['-vf', `scale=320:180:flags=neighbor${stamps}`, '-fps_mode', 'passthrough'];
  // The encoder would round uneven stamps back to the frame grid.
  const encode = [...filter, ...(take.uneven ? ['-enc_time_base', '1:90000'] : []), '-c:v', 'libx264'];

  run(
    'ffmpeg',
    ['-v', 'error', '-y', ...picture, ...encode, '-crf', '12', '-pix_fmt', 'yuv420p', `${raw}.mkv`],
    numbered(Math.round((take.seconds * num) / den))
  );
  run(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'f32le',
      '-ar',
      String(RATE),
      '-ac',
      '1',
      '-itsoffset',
      String(take.soundStart ?? 0),
      '-i',
      '-',
      '-itsoffset',
      String(take.pictureStart ?? 0),
      '-i',
      `${raw}.mkv`,
      '-map',
      '1:v',
      '-map',
      '0:a',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      file,
    ],
    noise(take.seconds)
  );
}

function probed(file: string, args: string[]): number[] {
  return run('ffprobe', ['-v', 'error', ...args, '-of', 'csv=p=0', file])
    .toString()
    .split('\n')
    .map((line) => Number.parseFloat(line))
    .filter(Number.isFinite);
}

/** The second a file starts at: what its players, and FFmpeg, call zero. */
function zeroOf(file: string): number {
  return probed(file, ['-show_entries', 'format=start_time'])[0];
}

/** The samples of a file from its zero, silent until its sound starts. */
function placedSamplesOf(file: string): Float32Array {
  const first = ['-select_streams', 'a', '-read_intervals', '%+0.5', '-show_entries', 'frame=pts_time'];
  const late = Math.max(0, Math.round((probed(file, first)[0] - zeroOf(file)) * RATE));
  const heard = samplesOf(file);
  const placed = new Float32Array(late + heard.length);
  placed.set(heard, late);

  return placed;
}

function samplesOf(file: string): Float32Array {
  const raw = run('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']);

  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function numbersOf(file: string): number[] {
  const filter = `scale=${WIDTH}:${HEIGHT}:flags=area,format=gray`;
  const raw = run('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    '-an',
    '-vf',
    filter,
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    '-',
  ]);
  const size = WIDTH * HEIGHT;

  return Array.from({ length: raw.length / size }, (_, frame) => {
    let number = 0;
    let above = 0;

    for (let bit = BITS - 1; bit >= 0; bit--) {
      above ^= Number(raw[frame * size + WIDTH * (HEIGHT / 2) + bit * COLUMN + COLUMN / 2] > 125);
      number += above * 2 ** bit;
    }

    return number;
  });
}

function frameTimes(file: string): number[] {
  const zero = zeroOf(file);

  return probed(file, ['-select_streams', 'v', '-show_entries', 'packet=pts_time'])
    .map((time) => time - zero)
    .sort((a, b) => a - b);
}

/** The numbers of the frames a file shows before `end` seconds. */
export function shownBefore(file: string, end: number): number[] {
  const numbers = numbersOf(file);

  return frameTimes(file).flatMap((time, index) => (time < end ? [numbers[index]] : []));
}

/** Length in seconds of the picture and the sound of a file, decoded. */
export function streamLengths(file: string): { picture: number; sound: number } {
  const times = frameTimes(file);
  const [first, second] = times;

  return { picture: Math.max(...times) - first + (second - first), sound: samplesOf(file).length / RATE };
}

function energy(samples: Float32Array, start: number, length: number): number {
  let sum = 0;

  for (let i = 0; i < length; i++) sum += (samples[start + i] ?? 0) ** 2;

  return sum;
}

// How far (samples) the sound at `from` in the source sits from `at` in `heard`: infinite past 120 ms either way.
function displaced(source: Float32Array, heard: Float32Array, from: number, at: number): number {
  const length = 1200;
  const reach = 5760;
  const own = energy(source, from, length);

  // Nothing is heard there: it must be as quiet in the copy.
  if (own < 1) return energy(heard, at, length) < 1 ? 0 : Number.POSITIVE_INFINITY;

  let best = own / 2;
  let found = Number.POSITIVE_INFINITY;

  for (let shift = -reach; shift <= reach; shift++) {
    let sum = 0;

    for (let i = 0; i < length; i++) sum += source[from + i] * (heard[at + shift + i] ?? 0);

    if (sum > best) [best, found] = [sum, shift];
  }

  return found;
}

/** Where the sound and the picture of each kept piece of `source` really sit in `output`. */
export function pieceOffsets(source: string, output: string, keep: readonly KeepRange[]): PieceOffset[] {
  const [before, after] = [placedSamplesOf(source), placedSamplesOf(output)];
  const [shot, shown] = [frameTimes(source), frameTimes(output)];
  const numbers = numbersOf(output);
  let at = 0;

  return keep.map(([from, to]) => {
    const start = at;
    at += to - from;

    const middle = (to - from) / 2 - 0.025;
    const sound = displaced(before, after, Math.round((from + middle) * RATE), Math.round((start + middle) * RATE));
    // Blended frames carry two numbers: leave those next to a join out.
    const clear = shown.flatMap((time, index) =>
      time > start + 0.09 && time < at - 0.09 && time - start + from > shot[0] + 0.05
        ? [time - start - (shot[numbers[index]] - from)]
        : []
    );

    return {
      at: start,
      sound: (sound / RATE) * 1000,
      picture: (clear.reduce((a, b) => a + b, 0) / clear.length) * 1000,
    };
  });
}
