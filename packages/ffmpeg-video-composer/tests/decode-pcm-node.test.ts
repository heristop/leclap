import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { frameLevels } from '@/core/footage/sound-levels';
import { STEADY_CLOCK } from '@/core/audio/steady-clock';
import { decodeLevels, decodeMonoPcm, steadyInput } from '@/platform/ffmpeg/decode-pcm-node';
import { testBuildDir } from './fixtures/build-dir';

const dir = testBuildDir('decode-pcm');
const clip = path.join(dir, 'clip.mkv');
const holed = path.join(dir, 'holed.mkv');

function render(file: string, seconds: number, filter: string): void {
  const input = ['-f', 'lavfi', '-i', `sine=f=300:r=16000:d=${seconds}`];

  execFileSync('ffmpeg', ['-v', 'error', '-y', ...input, '-af', filter, '-c:a', 'pcm_s16le', file]);
}

beforeAll(() => {
  fs.mkdirSync(dir, { recursive: true });
  render(clip, 3, 'volume=0.5');
  render(holed, 3, "aselect='not(between(t,1,1.5))'");
});

describe('decoding a clip to PCM', () => {
  it('measures the same levels from the stream as from the whole signal', async () => {
    const { samples, sampleRate } = await decodeMonoPcm(clip, { sampleRate: 16000 });

    expect(samples).toHaveLength(48000);
    expect(await decodeLevels(clip, { sampleRate: 16000 })).toEqual(frameLevels(samples, sampleRate));
  });

  it('keeps a hole in the sound as silence, so what follows stays at its own time', async () => {
    const levels = await decodeLevels(holed, { sampleRate: 16000 });

    expect(levels.length).toBeGreaterThanOrEqual(299);
    expect(levels[125]).toBeLessThan(-90);
    expect(levels[170]).toBeGreaterThan(-30);
  });

  it('resamples after the clock is steadied: the figures of the hesitation cuts were measured on that sound', () => {
    expect(steadyInput('take.mp4').at(-1)).toBe(STEADY_CLOCK);
  });

  it('says why a file cannot be decoded', async () => {
    await expect(decodeLevels(path.join(dir, 'missing.mkv'))).rejects.toThrow(/could not decode .*No such file/);
  });

  it('stops FFmpeg when the caller aborts', async () => {
    const cancelled = new AbortController();
    const decoding = decodeMonoPcm(clip, { signal: cancelled.signal });

    cancelled.abort();

    await expect(decoding).rejects.toThrow('could not decode');
  });
});
