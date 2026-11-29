import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const execFileAsync = promisify(execFile);

export async function probeDuration(file: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', file]);
  const parsed = JSON.parse(stdout) as { format?: { duration?: string } };
  const raw = parsed.format?.duration ?? '0';

  return Number.parseFloat(raw);
}

// One decoded frame of a crop of the output as 8-bit grey pixels.
export async function framePixels(file: string, at: number, crop: string): Promise<Buffer> {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-ss',
      String(at),
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      `${crop},format=gray`,
      '-f',
      'rawvideo',
      '-',
    ],
    { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }
  );

  return stdout;
}

// The output is lossy, so a frozen picture is two near-identical frames, not two identical ones.
export function meanDifference(a: Buffer, b: Buffer): number {
  assert.equal(a.length, b.length, 'both crops must have the same size');

  return a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length;
}
