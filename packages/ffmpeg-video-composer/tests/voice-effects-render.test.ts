import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { audioEffectChain } from '@/core/audio/voice-effects';

const RATE = 44100;
const SOURCE_HZ = 440;
const SECONDS = 2;

function ffmpegPcm(chain: string[]): Int16Array {
  const filter = [`sine=frequency=${SOURCE_HZ}:sample_rate=${RATE}:duration=${SECONDS}`, ...chain].join(',');
  const run = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', filter, '-f', 's16le', '-ac', '1', '-'], {
    maxBuffer: 64 * 1024 * 1024,
  });

  if (run.status !== 0) throw new Error(run.stderr.toString());

  const bytes = run.stdout;

  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function dominantHz(samples: Int16Array): number {
  const skip = Math.floor(RATE * 0.2);
  let crossings = 0;

  for (let i = skip + 1; i < samples.length; i++) {
    if (samples[i - 1] < 0 && samples[i] >= 0) crossings++;
  }

  return crossings / ((samples.length - skip) / RATE);
}

describe('pitch effects, real FFmpeg render', () => {
  it.each([
    ['chipmunk', 1.5],
    ['deep', 0.75],
  ] as const)('%s shifts the pitch by %s and keeps the duration', (effect, factor) => {
    const samples = ffmpegPcm(audioEffectChain(effect, { sampleRate: RATE, pitch: true }));

    expect(samples.length / RATE).toBeCloseTo(SECONDS, 1);
    expect(dominantHz(samples) / SOURCE_HZ).toBeCloseTo(factor, 1);
  });
});
