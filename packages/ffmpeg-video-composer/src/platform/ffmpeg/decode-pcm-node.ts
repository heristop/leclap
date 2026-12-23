// Node-only: decode any audio FFmpeg reads into mono 32-bit float PCM, by piping `ffmpeg -f f32le -ac 1 -`. Never
// imported by the browser or React Native entries (they decode with Web Audio, or not at all).

import { STEADY_CLOCK } from '@/core/audio/steady-clock';
import { FRAME_SECONDS } from '@/core/footage/frame-seconds';
import { frameLevels } from '@/core/footage/sound-levels';
import { inBlocks, streamOutput } from './stream-output-node';

/** The analyzer's sample rate: plenty for onsets and loudness, a quarter of the work of 44.1 kHz. */
export const ANALYSIS_SAMPLE_RATE = 22050;
const SAMPLE_BYTES = 4;

export interface DecodeOptions {
  /** FFmpeg binary (default `ffmpeg` on PATH). */
  ffmpeg?: string;
  sampleRate?: number;
  /** Decode at most this many seconds. */
  maxSeconds?: number;
  signal?: AbortSignal;
}

async function streamPcm(file: string, options: DecodeOptions, take: (chunk: Buffer) => void): Promise<void> {
  const rate = options.sampleRate ?? ANALYSIS_SAMPLE_RATE;
  const limit = options.maxSeconds === undefined ? [] : ['-t', String(options.maxSeconds)];
  const input = ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, ...limit];
  const args = [...input, '-vn', '-af', STEADY_CLOCK, '-f', 'f32le', '-ac', '1', '-ar', String(rate), '-'];

  try {
    await streamOutput(args, options, take);
  } catch (error) {
    throw new Error(`could not decode ${file}: ${(error as Error).message}`, { cause: error });
  }
}

/** Mono float PCM (-1..1) of the first audio stream of `file`, at `sampleRate` Hz. */
export async function decodeMonoPcm(
  file: string,
  options: DecodeOptions = {}
): Promise<{ samples: Float32Array; sampleRate: number }> {
  const chunks: Buffer[] = [];

  await streamPcm(file, options, (chunk) => {
    chunks.push(chunk);
  });

  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }

  return {
    samples: new Float32Array(bytes.buffer, 0, Math.floor(bytes.length / SAMPLE_BYTES)),
    sampleRate: options.sampleRate ?? ANALYSIS_SAMPLE_RATE,
  };
}

/** The 10 ms levels (dBFS) of `file`, measured as it decodes: its samples are never held. */
export async function decodeLevels(file: string, options: DecodeOptions = {}): Promise<number[]> {
  const rate = options.sampleRate ?? ANALYSIS_SAMPLE_RATE;
  const levels: number[] = [];

  await streamPcm(
    file,
    options,
    inBlocks(Math.round(rate * FRAME_SECONDS) * SAMPLE_BYTES, (block) => {
      levels.push(...frameLevels(new Float32Array(block.buffer), rate));
    })
  );

  return levels;
}
