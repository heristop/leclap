import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeBt709Colours } from '@/core/bt709-colours';
import { greyPng } from '@/core/motion/radial-matte';
import { parseCommand } from '@/platform/ffmpeg/parse-command';
import { testBuildDir } from './fixtures/build-dir';

// The image entry of the BT.709 pass (core/bt709-colours.ts), on the FFmpeg on PATH: an html caption track keeps
// its colours, a 16-bit iris field keeps its levels, and a small image scaled up keeps its colour edges.

const run = promisify(execFile);
const dir = testBuildDir('bt709-image-entry');
const PINK = 'f96f99';

async function ffmpeg(command: string): Promise<Buffer> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', ...parseCommand(encodeBt709Colours(command))], {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
  });

  return stdout as unknown as Buffer;
}

function bt709Rgb(y: number, cb: number, cr: number): number[] {
  const luma = (y - 16) / 219;
  const u = (cb - 128) / 224;
  const v = (cr - 128) / 224;
  const r = luma + 1.5748 * v;
  const b = luma + 1.8556 * u;
  const g = (luma - 0.2126 * r - 0.0722 * b) / 0.7152;

  return [r, g, b].map((channel) => Math.round(Math.min(1, Math.max(0, channel)) * 255));
}

beforeAll(async () => {
  fs.mkdirSync(dir, { recursive: true });
  await run('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=0x${PINK}:s=64x64`,
    '-frames:v',
    '1',
    path.join(dir, 'pink.png'),
  ]);
  // A small picture with a hard colour edge on an odd column: 7 px red, then 9 px blue.
  await run('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=red:s=8x8',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=10x8',
    '-filter_complex',
    '[0:v]format=rgb24,crop=7:8:0:0[a];[1:v]format=rgb24,crop=9:8:0:0[b];[a][b]hstack',
    '-frames:v',
    '1',
    path.join(dir, 'edge.png'),
  ]);
  fs.writeFileSync(
    path.join(dir, 'captions.ffconcat'),
    `ffconcat version 1.0\nfile '${path.join(dir, 'pink.png')}'\nduration 1\nfile '${path.join(dir, 'pink.png')}'\n`
  );
  // A 16-bit horizontal ramp 0..65535 over 4096 px, as the iris fields are coded.
  const width = 4096;
  const data = new Uint8Array(width * 2 * 2);

  for (let x = 0; x < width; x++) {
    const level = Math.round((65535 * x) / (width - 1));

    for (const row of [0, 1]) data.set([level >> 8, level & 255], (row * width + x) * 2);
  }

  fs.writeFileSync(path.join(dir, 'iris-ramp.png'), greyPng({ width, height: 2, data, depth: 16 }));
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('the BT.709 image entry, rendered', () => {
  it('draws an html caption track in its own colours', async () => {
    const frame = await ffmpeg(
      `-f concat -safe 0 -i ${dir}/captions.ffconcat -vf "scale=64:64" -frames:v 1 -f rawvideo -pix_fmt yuv420p -`
    );
    const decoded = bt709Rgb(frame[32 * 64 + 32], frame[4096 + 16 * 32 + 16], frame[4096 + 1024 + 16 * 32 + 16]);
    const authored = [0, 2, 4].map((at) => parseInt(PINK.slice(at, at + 2), 16));

    expect(Math.max(...decoded.map((channel, i) => Math.abs(channel - authored[i])))).toBeLessThanOrEqual(2);
  });

  it('keeps the 16-bit levels of an iris field the transition reads as data', async () => {
    const frame = await ffmpeg(
      `-loop 1 -t 0.1 -i ${dir}/iris-ramp.png -filter_complex "[0:v]format=gray16le[o]" -map [o] -frames:v 1 ` +
        '-f rawvideo -pix_fmt gray16le -'
    );
    const levels = new Set<number>();

    for (let x = 0; x < 4096; x++) levels.add(frame.readUInt16LE(x * 2));

    expect(levels.size).toBeGreaterThan(4000);
  });

  it('keeps the colour edge of a small image scaled up', async () => {
    const frame = await ffmpeg(
      `-loop 1 -t 0.1 -i ${dir}/edge.png -vf "scale=64:32:flags=neighbor" -frames:v 1 -f rawvideo -pix_fmt yuv444p -`
    );
    // The Cr plane across the edge (x 27 | 28, source x 6 | 7), on the middle row: red then blue, nothing between.
    const cr = (x: number) => frame[64 * 32 * 2 + 16 * 64 + x];

    expect(Math.abs(cr(27) - cr(0))).toBeLessThanOrEqual(2);
    expect(Math.abs(cr(28) - cr(63))).toBeLessThanOrEqual(2);
  });
});
