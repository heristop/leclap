// Node-only: decode any audio FFmpeg reads into mono 32-bit float PCM, by piping `ffmpeg -f f32le -ac 1 -`. Never
// imported by the browser or React Native entries (they decode with Web Audio, or not at all).

import { STEADY_CLOCK } from '@/core/audio/steady-clock';
import { FILE_CLOCK } from './file-clock-node';
import { MAX_ANALYSIS_SECONDS, MAX_SAMPLE_BYTES, spokenLength } from '@/core/footage/analysis-limits';
import { FRAME_SECONDS } from '@/core/footage/frame-seconds';
import { frameLevels } from '@/core/footage/sound-levels';
import { inBlocks, streamOutput, type StreamOptions } from './stream-output-node';

/** The analyzer's sample rate: plenty for onsets and loudness, a quarter of the work of 44.1 kHz. */
export const ANALYSIS_SAMPLE_RATE = 22050;
const SAMPLE_BYTES = 4;
// The steady clock writes a hole in the timestamps as one block of silence, so a small file that jumps hours ahead made
// FFmpeg itself hold gigabytes. This bounds the block: at 48 kHz a hole of 11 minutes still fits in stereo, 22 in mono.
const HOLE_BYTES = 256 * 1024 * 1024;
const HOLE_REFUSED = 'Failed to compensate for timestamp delta';

export interface DecodeOptions extends StreamOptions {
  sampleRate?: number;
  /** Decode at most this many seconds. */
  maxSeconds?: number;
  /** Fail past this many bytes of samples instead of reading on. */
  maxBytes?: number;
}

/**
 * FFmpeg's arguments to read the sound of `file` on the clock the cuts are made on. The output options resample it after:
 * the other order rounds the samples differently, which is enough for Whisper to write other words.
 */
export function steadyInput(file: string): string[] {
  const bounded = ['-hide_banner', '-nostdin', '-max_alloc', String(HOLE_BYTES), '-v', 'error'];

  return [...bounded, '-i', file, ...FILE_CLOCK, '-map', '0:a:0', '-af', STEADY_CLOCK];
}

/** FFmpeg goes on after a hole it cannot fill, and every later time would be wrong: its log is what tells. */
export function assertSteady(log: string): void {
  if (log.includes(HOLE_REFUSED)) throw new Error('its sound jumps too far ahead to be filled with silence');
}

export function tooLong(seconds: number): string {
  return `it holds more than ${spokenLength(seconds)} of sound, the most this pass reads`;
}

async function streamPcm(
  file: string,
  { maxBytes = MAX_SAMPLE_BYTES, ...options }: DecodeOptions,
  take: (chunk: Buffer) => void
): Promise<void> {
  const rate = options.sampleRate ?? ANALYSIS_SAMPLE_RATE;
  const limit = options.maxSeconds === undefined ? [] : ['-t', String(options.maxSeconds)];
  const args = [...steadyInput(file), ...limit, '-f', 'f32le', '-ac', '1', '-ar', String(rate), '-'];

  try {
    const tooMuch = tooLong(maxBytes / (rate * SAMPLE_BYTES));

    assertSteady(await streamOutput(args, { ...options, maxBytes, tooMuch }, take));
  } catch (error) {
    throw new Error(`could not decode ${file}: ${(error as Error).message}`, { cause: error });
  }
}

/** Mono float PCM (-1..1) of the first audio stream of `file`, at `sampleRate` Hz, held in memory. */
export async function decodeMonoPcm(
  file: string,
  options: DecodeOptions = {}
): Promise<{ samples: Float32Array; sampleRate: number }> {
  const maxBytes = options.maxBytes ?? MAX_SAMPLE_BYTES;
  // Grows in place, so the samples are never held twice.
  const buffer = new ArrayBuffer(0, { maxByteLength: maxBytes });
  let filled = 0;

  await streamPcm(file, { ...options, maxBytes }, (chunk) => {
    buffer.resize(filled + chunk.length);
    new Uint8Array(buffer).set(chunk, filled);
    filled += chunk.length;
  });

  return {
    samples: new Float32Array(buffer, 0, Math.floor(filled / SAMPLE_BYTES)),
    sampleRate: options.sampleRate ?? ANALYSIS_SAMPLE_RATE,
  };
}

/** The levels (dBFS) of `file`, one per `frameSeconds`, measured as it decodes: its samples are never held. */
export async function decodeLevels(
  file: string,
  { frameSeconds = FRAME_SECONDS, ...options }: DecodeOptions & { frameSeconds?: number } = {}
): Promise<number[]> {
  const rate = options.sampleRate ?? ANALYSIS_SAMPLE_RATE;
  const maxBytes = options.maxBytes ?? MAX_ANALYSIS_SECONDS * rate * SAMPLE_BYTES;
  const levels: number[] = [];

  await streamPcm(
    file,
    { ...options, maxBytes },
    inBlocks(Math.round(rate * frameSeconds) * SAMPLE_BYTES, (block) => {
      levels.push(...frameLevels(new Float32Array(block.buffer), rate, frameSeconds));
    })
  );

  return levels;
}
