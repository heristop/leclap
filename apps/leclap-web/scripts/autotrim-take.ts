// Writes what the autotrim page draws and plays from a real autotrim run:
//   src/presentation/components/autotrim/autotrim-take.json   levels, cuts, words, and where each join is in the sound
//   public/videos/autotrim/joins.m4a                          every join, before and after, in one file
// Run it again whenever the take changes, then look at the page:
//   node scripts/autotrim-take.ts --take <dir> --words <data.json>
// <dir> holds excerpt.mp4 (as filmed), excerpt.trimmed.mp4 (the engine's untouched output) and cuts.json (the cuts it
// printed, in seconds of excerpt.mp4). <data.json> is the film's own (leclap-brand-motion, src/autotrim/data.json): the
// timed words and where the passage ends. Both sides get the same gain and nothing else, except a short fade at the
// outer ends of each extract: a join is never touched.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  joinWindows,
  trimmedTime,
  type TakeCut,
  type TakeWord,
} from '../src/presentation/components/autotrim/take.logic.ts';

interface FilmData {
  passage: { end: number };
  cards: { lines: TakeWord[][] }[];
}

const RATE = 48_000;
/** Levels per second. */
const LEVELS = 30;
/** Quiet around every extract, so one never runs into the next. */
const GAP = 0.35;
const FADE = 0.02;
/** Each join takes this much more on both sides than the printed cut, for its crossfade. */
const JOIN = 0.005;
/** The same on both sides, and short of clipping. */
const GAIN_DB = 3;

const argument = (flag: string): string => {
  const value = process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined;

  if (!value) throw new Error(`${flag} is needed`);

  return value;
};

const pcmOf = (input: string): Float32Array => {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', input, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 28 }
  );

  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
};

/** One level per window: RMS from -52 to -12 dB, as 0 to 100. */
const levelsOf = (samples: Float32Array, duration: number): number[] =>
  Array.from({ length: Math.round(duration * LEVELS) }, (_, index) => {
    const window = samples.subarray((index * RATE) / LEVELS, ((index + 1) * RATE) / LEVELS);
    const rms = Math.sqrt(window.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, window.length));

    return Math.round(Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-9) + 52) / 40)) * 100);
  });

const round = (value: number): number => Math.round(value * 1000) / 1000;

const take = argument('--take');
const { passage, cards } = JSON.parse(readFileSync(argument('--words'), 'utf8')) as FilmData;
const words = cards.flatMap(({ lines }) => lines.flat()).map(({ text, start }) => ({ text, start }));
const cuts = (JSON.parse(readFileSync(path.join(take, 'cuts.json'), 'utf8')) as TakeCut[])
  .filter((cut) => cut.to <= passage.end)
  .map((cut) => ({ ...cut, from: round(cut.from - JOIN), to: round(cut.to + JOIN) }));
const filmed = pcmOf(path.join(take, 'excerpt.mp4'));
const trimmed = pcmOf(path.join(take, 'excerpt.trimmed.mp4'));

const pieces: Float32Array[] = [];
let written = 0;

const write = (samples: Float32Array) => {
  pieces.push(samples);
  written += samples.length;
};

/** Adds an extract to the file and returns where it is. */
const extract = (samples: Float32Array, from: number, to: number) => {
  write(new Float32Array(GAP * RATE));
  const at = round(written / RATE);
  const piece = samples.slice(Math.round(from * RATE), Math.round(to * RATE));
  const fade = FADE * RATE;

  write(piece.map((sample, index) => sample * Math.min(1, index / fade, (piece.length - index) / fade)));

  return { at, duration: round(piece.length / RATE) };
};

const joins = joinWindows(words, cuts, passage.end).map(({ from, to }) => ({
  from,
  to,
  before: extract(filmed, from, to),
  after: extract(trimmed, trimmedTime(from, cuts), trimmedTime(to, cuts)),
}));

write(new Float32Array(GAP * RATE));

const app = fileURLToPath(new URL('..', import.meta.url));

execFileSync(
  'ffmpeg',
  [
    '-y',
    '-v',
    'error',
    '-f',
    'f32le',
    '-ar',
    String(RATE),
    '-ac',
    '1',
    '-i',
    '-',
    '-af',
    `volume=${GAIN_DB}dB`,
    '-c:a',
    'aac',
    '-b:a',
    '64k',
    '-movflags',
    '+faststart',
    '-map_metadata',
    '-1',
    path.join(app, 'public/videos/autotrim/joins.m4a'),
  ],
  { input: Buffer.concat(pieces.map((piece) => Buffer.from(piece.buffer, piece.byteOffset, piece.byteLength))) }
);

writeFileSync(
  path.join(app, 'src/presentation/components/autotrim/autotrim-take.json'),
  `${JSON.stringify({
    duration: passage.end,
    rate: LEVELS,
    cuts,
    words,
    joins,
    levels: {
      before: levelsOf(filmed, passage.end),
      after: levelsOf(trimmed, trimmedTime(passage.end, cuts)),
    },
  })}\n`
);

console.log(`${cuts.length} cuts, ${round(written / RATE)} s of sound`);
