// Node-only: reads what FFmpeg writes to its standard output as it comes, under a byte count and two deadlines. Never
// imported by the browser or React Native entries.

import { spawn } from 'node:child_process';

/** FFmpeg wrote nothing for this long: it is stuck, whatever the length of the file. */
const IDLE_MS = 60_000;
/** The deadline of a whole pass, the same as a Whisper run's (services/transcribe-node/whisper-run.ts). */
const DEADLINE_MS = 30 * 60_000;

export interface StreamOptions {
  /** FFmpeg binary (default `ffmpeg` on PATH). */
  ffmpeg?: string;
  signal?: AbortSignal;
  idleMs?: number;
  deadlineMs?: number;
}

export interface StreamLimit {
  /** Most bytes FFmpeg may write. */
  maxBytes: number;
  /** What the error says past them. */
  tooMuch: string;
  /** Characters of the log kept, from its end (default 4096). */
  logLength?: number;
}

/**
 * Runs FFmpeg on `args` (which end with `-`) and hands its output to `take`, chunk by chunk. Resolves with its log;
 * rejects with it on a failure, and past the limit or a deadline, or when `take` throws. FFmpeg is gone by then.
 */
export function streamOutput(
  args: string[],
  {
    maxBytes,
    tooMuch,
    logLength = 4096,
    idleMs = IDLE_MS,
    deadlineMs = DEADLINE_MS,
    ...options
  }: StreamOptions & StreamLimit,
  take: (chunk: Buffer) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(options.ffmpeg ?? 'ffmpeg', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      signal: options.signal,
      killSignal: 'SIGKILL',
    });
    let log = '';
    let bytes = 0;
    let failure: Error | undefined;

    // The promise settles on `close`, once the process is gone.
    function stop(error: Error): void {
      failure ??= error;
      child.kill('SIGKILL');
    }

    const idle = setTimeout(() => {
      stop(new Error(`ffmpeg wrote nothing for ${idleMs / 1000} s`));
    }, idleMs);
    const deadline = setTimeout(() => {
      stop(new Error(`ffmpeg was still running after ${deadlineMs / 1000} s`));
    }, deadlineMs);

    child.stderr.on('data', (chunk: Buffer) => {
      log = `${log}${chunk.toString('utf8')}`.slice(-logLength);
    });
    child.stdout.on('data', (chunk: Buffer) => {
      if (failure) return;

      idle.refresh();
      bytes += chunk.length;

      if (bytes > maxBytes) {
        stop(new Error(tooMuch));

        return;
      }

      try {
        take(chunk);
      } catch (error) {
        stop(error instanceof Error ? error : new Error(String(error)));
      }
    });
    child.on('error', (error) => {
      failure ??= error;

      // Never started: no `close` will follow.
      if (child.pid === undefined) settle(null);
    });
    child.on('close', settle);

    function settle(code: number | null): void {
      clearTimeout(idle);
      clearTimeout(deadline);

      if (failure) {
        reject(failure);

        return;
      }

      if (code === 0) {
        resolve(log);

        return;
      }

      reject(new Error(log.trim().split('\n').slice(-2).join(' | ') || `ffmpeg stopped (${child.signalCode ?? code})`));
    }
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
