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

interface Render {
  samples: Int16Array;
  channels: number;
  rate: number;
}

// A 0.95-peak (the sine source is 0.125, so 7.6x), 48 kHz stereo sine through the chain, decoded back from a WAV so the rate and layout are
// what the chain really produced.
function renderStereo(chain: string[], hz = SOURCE_HZ, rate = 48000, seconds = SECONDS, padTo = 0): Render {
  const pad = padTo > 0 ? `,apad=whole_dur=${padTo}` : '';
  const source = `sine=frequency=${hz}:sample_rate=${rate}:duration=${seconds},volume=7.6:precision=float,aformat=channel_layouts=stereo${pad}`;
  const filter = [source, ...chain].join(',');
  const run = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', filter, '-f', 'wav', '-'], {
    maxBuffer: 64 * 1024 * 1024,
  });

  if (run.status !== 0) throw new Error(run.stderr.toString());

  const wav = run.stdout;
  const channels = wav.readUInt16LE(22);
  const sampleRate = wav.readUInt32LE(24);
  // Streamed WAV headers carry a placeholder size, so the data chunk starts after the 'data' tag.
  const dataAt = wav.indexOf('data') + 8;
  const pcm = wav.subarray(dataAt);
  const aligned = Buffer.from(pcm);

  return {
    samples: new Int16Array(aligned.buffer, aligned.byteOffset, Math.floor(aligned.byteLength / 2)),
    channels,
    rate: sampleRate,
  };
}

function peakDb(samples: Int16Array): number {
  let peak = 0;

  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));

  return 20 * Math.log10(peak / 32768);
}

describe('voice effects, 48 kHz stereo source', () => {
  const SR = 48000;

  it.each([
    ['chipmunk', 1.5],
    ['deep', 0.75],
  ] as const)('%s keeps the project rate, stereo, duration and pitch ratio', (effect, factor) => {
    const { samples, channels, rate } = renderStereo(audioEffectChain(effect, { sampleRate: SR, pitch: true }));
    const left = samples.filter((_, index) => index % channels === 0);

    expect(rate).toBe(SR);
    expect(channels).toBe(2);
    expect(Math.abs(left.length / SR - SECONDS)).toBeLessThanOrEqual(0.015);

    const skip = Math.floor(SR * 0.2);
    let crossings = 0;

    for (let i = skip + 1; i < left.length; i++) {
      if (left[i - 1] < 0 && left[i] >= 0) crossings++;
    }

    expect(crossings / ((left.length - skip) / SR) / SOURCE_HZ).toBeCloseTo(factor, 1);
  });

  it.each(['telephone', 'megaphone', 'radio', 'chipmunk', 'deep'] as const)(
    '%s keeps a 0.95-peak input at or under -0.5 dBFS',
    (effect) => {
      // 1 kHz sits in the radio's mid lift, the worst case for its makeup gain.
      const { samples } = renderStereo(audioEffectChain(effect, { sampleRate: SR, pitch: true }), 1000);

      expect(peakDb(samples)).toBeLessThanOrEqual(-0.5);
    }
  );
});

const NEW_EFFECTS = ['room', 'hall', 'cathedral', 'stadium', 'vinyl', 'bass-boost', 'treble-boost'] as const;

describe('space and tone effects, 48 kHz stereo source', () => {
  const SR = 48000;

  it.each(NEW_EFFECTS)('%s keeps a 0.95-peak input at or under -0.5 dBFS at bass, mid and treble', (effect) => {
    for (const hz of [90, 1000, 7000]) {
      const { samples } = renderStereo(audioEffectChain(effect, { sampleRate: SR, pitch: true }), hz);
      const peak = peakDb(samples);

      expect(peak, `${effect} @ ${hz} Hz`).toBeLessThanOrEqual(-0.5);
    }
  });

  // A property of the chain, not of a real section (which is bounded by -t): one second of 0.95-peak tone
  // padded with silence, so the reverb is heard ringing after the source stops.
  it.each(['room', 'hall', 'cathedral', 'stadium'] as const)('%s tail rings on after the dry signal ends', (effect) => {
    const { samples, channels } = renderStereo(
      audioEffectChain(effect, { sampleRate: SR, pitch: true }),
      SOURCE_HZ,
      SR,
      1,
      3
    );
    const frameAt = (seconds: number) => Math.round(seconds * SR) * channels;
    const rmsDb = (from: number, to: number) => {
      const window = samples.subarray(frameAt(from), frameAt(to));
      let sum = 0;

      for (const sample of window) sum += (sample / 32768) ** 2;

      return 10 * Math.log10(sum / window.length);
    };

    expect(rmsDb(1.005, 1.035), effect).toBeGreaterThan(-50);
    // Long after the last tap the signal is gone, so the tail is the reverb and not noise.
    expect(rmsDb(2.5, 3), effect).toBeLessThan(-80);
  });
});

// The chain up to (not including) the float makeup gain and the limiter, decoded as 32-bit float so a clamp at +-1.0 stays visible.
function preLimiterFloat(
  effect: Parameters<typeof audioEffectChain>[0],
  format: 's16' | 'flt',
  hz: number
): Float32Array {
  const chain = audioEffectChain(effect, { sampleRate: 48000, pitch: true });
  const stop = chain.findIndex((entry) => entry.startsWith('volume') || entry.startsWith('alimiter'));
  const source = `sine=frequency=${hz}:sample_rate=48000:duration=2,volume=7.6:precision=float,aformat=sample_fmts=${format}:channel_layouts=stereo`;
  const run = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'lavfi', '-i', [source, ...chain.slice(0, stop)].join(','), '-f', 'f32le', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  );

  if (run.status !== 0) throw new Error(run.stderr.toString());

  const aligned = Buffer.from(run.stdout);

  return new Float32Array(aligned.buffer, aligned.byteOffset, Math.floor(aligned.byteLength / 4));
}

describe('nothing clips before the limiter', () => {
  it.each(['room', 'hall', 'cathedral', 'stadium'] as const)(
    '%s: aecho never reaches +-1.0 on a loud source',
    (effect) => {
      for (const format of ['s16', 'flt'] as const) {
        for (const hz of [90, 440, 1000]) {
          const samples = preLimiterFloat(effect, format, hz);
          let clipped = 0;

          for (const sample of samples) if (Math.abs(sample) >= 0.9999) clipped++;

          expect(clipped, `${effect} ${format} @ ${hz} Hz`).toBe(0);
        }
      }
    }
  );

  it.each([
    ['bass-boost', 90],
    ['treble-boost', 7000],
  ] as const)('%s: an s16 PCM source is boosted in float, not clamped at s16', (effect, hz) => {
    const samples = preLimiterFloat(effect, 's16', hz);
    let peak = 0;

    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));

    // Clamped s16p tops out at 32767/32768; float keeps the real +9 dB peak for the limiter.
    expect(peak).toBeGreaterThan(1.0001);
  });
});
