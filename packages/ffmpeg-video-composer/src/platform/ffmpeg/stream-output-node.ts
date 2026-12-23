// Node-only: reads what FFmpeg writes to its standard output as it comes, so the length of a recording is not bounded
// by a buffer. Never imported by the browser or React Native entries.

import { spawn } from 'node:child_process';

export interface StreamOptions {
  /** FFmpeg binary (default `ffmpeg` on PATH). */
  ffmpeg?: string;
  signal?: AbortSignal;
}

/** Runs FFmpeg on `args` (which end with `-`) and hands its output to `take`, chunk by chunk; rejects with its log. */
export function streamOutput(args: string[], options: StreamOptions, take: (chunk: Buffer) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(options.ffmpeg ?? 'ffmpeg', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      signal: options.signal,
    });
    let log = '';

    child.stderr.on('data', (chunk: Buffer) => {
      log = `${log}${chunk.toString('utf8')}`.slice(-4096);
    });
    child.stdout.on('data', take);
    child.on('error', reject);
    child.on('close', (code, killed) => {
      if (code === 0) {
        resolve();

        return;
      }

      reject(new Error(log.trim().split('\n').slice(-2).join(' | ') || `ffmpeg stopped (${killed ?? code})`));
    });
  });
}

/** Cuts a stream of chunks into blocks of `size` bytes, each at the start of a buffer of its own. */
export function inBlocks(size: number, take: (block: Uint8Array) => void): (chunk: Buffer) => void {
  let block = new Uint8Array(size);
  let filled = 0;

  return (chunk) => {
    for (let at = 0; at < chunk.length;) {
      const part = chunk.subarray(at, at + size - filled);

      block.set(part, filled);
      filled += part.length;
      at += part.length;

      if (filled < size) continue;

      take(block);
      block = new Uint8Array(size);
      filled = 0;
    }
  };
}
