import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeLevels, decodeMonoPcm } from '@/platform/ffmpeg/decode-pcm-node';
import { streamOutput, type StreamLimit, type StreamOptions } from '@/platform/ffmpeg/stream-output-node';
import { measurePictureSteps } from '@/services/picture-steps-node';
import { extractWav } from '@/services/transcribe-node/transcribe-media-node';
import { testBuildDir } from './fixtures/build-dir';

// A small file can decode to hours, or make FFmpeg wait for ever: every pass that reads one stops, says why, and leaves
// no process behind.

const dir = testBuildDir('decode-limits');
const pidFile = path.join(dir, 'pid');
const ROOMY: StreamLimit = { maxBytes: Number.MAX_SAFE_INTEGER, tooMuch: '' };

// Two seconds of sound, the second one stamped `hours` later: a few kilobytes that last as long.
function jumping(hours: number): string {
  const file = path.join(dir, `jump-${hours}.mkv`);
  const sound = ['-f', 'lavfi', '-i', 'sine=r=48000:d=2', '-c:a', 'aac'];
  const jump = ['-bsf:a', `setts=ts='TS+if(gt(TS,48000),${hours * 3600 * 48000},0)'`];

  execFileSync('ffmpeg', ['-v', 'error', '-y', ...sound, ...jump, file]);

  return file;
}

// Stands for FFmpeg: notes its process id, then becomes `command`.
function standIn(name: string, command: string): string {
  const file = path.join(dir, name);
  fs.rmSync(pidFile, { force: true });
  fs.writeFileSync(file, `#!/bin/sh\necho $$ > '${pidFile}'\nexec ${command}\n`, { mode: 0o755 });

  return file;
}

function isRunning(): boolean {
  try {
    process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 0);

    return true;
  } catch {
    return false;
  }
}

beforeAll(() => {
  fs.mkdirSync(dir, { recursive: true });
});

describe('a file that decodes to far more than its size', () => {
  it('is refused past the limit, by the pass that holds the samples and the one that does not', async () => {
    const file = jumping(0.25);

    // 15 minutes of samples take 58 MB.
    expect(fs.statSync(file).size).toBeLessThan(100_000);

    const options = { sampleRate: 16000, maxBytes: 1_000_000 };

    await expect(decodeMonoPcm(file, options)).rejects.toThrow('it holds more than 16 s of sound');
    await expect(decodeLevels(file, options)).rejects.toThrow('it holds more than 16 s of sound');
  });

  it('is refused for a transcript too, rather than transcribed in part', async () => {
    const wav = path.join(dir, 'long.wav');

    await expect(extractWav(jumping(0.25), wav, 'ffmpeg', undefined, 60)).rejects.toThrow('more than 60 s of sound');
    expect(fs.statSync(wav).size).toBeLessThan(2_000_000);
  });

  it('is refused when its sound jumps further than FFmpeg may fill, not read at the wrong times', async () => {
    await expect(decodeLevels(jumping(5), { sampleRate: 16000 })).rejects.toThrow('its sound jumps too far ahead');
  });

  it('is refused when its picture lasts too long', async () => {
    const file = path.join(dir, 'picture.mkv');
    const still = ['-f', 'lavfi', '-i', 'color=s=160x90:r=1:d=120', '-c:v', 'libx264', file];
    const legs: Array<[number, number]> = [
      [0, 30],
      [60, 90],
    ];

    execFileSync('ffmpeg', ['-v', 'error', '-y', ...still]);

    await expect(measurePictureSteps(file, { legs, fps: 30, maxSeconds: 60 })).rejects.toThrow('lasts more than 60 s');
  });
});

describe('streamOutput', () => {
  function stream(ffmpeg: string, options: StreamOptions & Partial<StreamLimit>, take = (): void => {}) {
    return streamOutput([], { ...ROOMY, ffmpeg, ...options }, take);
  }

  it.each([
    { name: 'stalls', command: 'sleep 60', options: { idleMs: 500 }, message: 'wrote nothing for 0.5 s' },
    { name: 'never ends', command: 'yes', options: { deadlineMs: 500 }, message: 'still running after 0.5 s' },
    { name: 'writes too much', command: 'yes', options: { maxBytes: 1000, tooMuch: 'too much' }, message: 'too much' },
    {
      name: 'is aborted',
      command: 'sleep 60',
      options: {},
      message: 'operation was aborted',
    },
  ])('stops a process that $name, and leaves none behind', async ({ name, command, options, message }) => {
    const ffmpeg = standIn(name.replaceAll(' ', '-'), command);

    const signal = AbortSignal.timeout(1500);

    await expect(stream(ffmpeg, { signal, ...options })).rejects.toThrow(message);
    expect(fs.existsSync(pidFile)).toBe(true);
    expect(isRunning()).toBe(false);
  });

  it('stops the process and passes the error on when the reader throws', async () => {
    const ffmpeg = standIn('read-badly', 'yes');

    await expect(
      stream(ffmpeg, {}, () => {
        throw new Error('bad reader');
      })
    ).rejects.toThrow('bad reader');
    expect(isRunning()).toBe(false);
  });

  it('says so when there is no FFmpeg to run', async () => {
    await expect(stream(path.join(dir, 'nowhere'), {})).rejects.toThrow('ENOENT');
  });
});
