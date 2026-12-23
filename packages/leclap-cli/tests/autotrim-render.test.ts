import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fileDigest, FFmpegNodeAdapter } from 'ffmpeg-video-composer';
import { autotrimVideo } from '../src/autotrim';

// Every mode on the real engine. The take is made of tones: words at 1-1.4 and 2.4-3 s, a "euh" at 1.7-2.1 s, and
// silence until 1 s, from 3 to 4.5 s, then a last word until 5 s. Only what Whisper hears is faked.
// Loudness is read in 10 ms frames, so every word edge may count one frame more or less.

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-autotrim-test-'));
const RATE = 16000;
const WORDS = [
  [1, 1.4],
  [2.4, 3],
  [4.5, 5],
];
const EUH = [1.7, 2.1];
const FPS = 30000 / 1001;

function ffmpeg(args: string[]): Buffer {
  return execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 64 * 1024 * 1024 });
}

function samplesOf(file: string): Float32Array {
  const raw = ffmpeg(['-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']);

  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

const transcribe = vi.fn(async () => ({
  engine: 'whisper.cpp',
  model: 'base',
  language: 'fr',
  words: [
    { text: 'bonjour', start: 1, end: 1.4, confidence: 0.9 },
    { text: 'euh,', start: 1.75, end: 1.95, confidence: 0.8 },
    { text: 'alors', start: 2.4, end: 3, confidence: 0.9 },
    { text: 'voilà', start: 4.5, end: 5, confidence: 0.9 },
  ],
}));
const service = {
  transcribe,
  digest: fileDigest,
  pcm: async (file: string) => ({ samples: samplesOf(file), sampleRate: RATE }),
};

function makeClip(name: string, { size = '640x360', sound = '', codec = ['-c:a', 'aac'] } = {}): string {
  const file = path.join(work, name);

  const picture = ['-f', 'lavfi', '-i', `testsrc2=s=${size}:r=30000/1001:d=5`];
  const audio = ['-f', 'lavfi', '-i', sound];

  ffmpeg([...picture, ...audio, '-pix_fmt', 'yuv420p', ...codec, '-t', '5', file]);

  return file;
}

// Voiced seconds: how long the take is louder than its room tone. A lost word shows here.
function voiced(file: string): number {
  const samples = samplesOf(file);
  let frames = 0;

  for (let at = 0; at + 160 <= samples.length; at += 160) {
    if (samples.subarray(at, at + 160).some((sample) => Math.abs(sample) > 0.1)) frames += 1;
  }

  return frames / 100;
}

const speech = [...WORDS, EUH].map(([from, to]) => `between(t,${from},${to})`).join('+');
const talk = `aevalsrc='0.5*sin(2*PI*440*t)*(${speech})+0.002*(2*random(0)-1)':s=44100:d=5`;
const quiet = "aevalsrc='0.001*(2*random(0)-1)':s=44100:d=5";
let take = '';

// The deepest 10 ms hole of a file against its room tone, in dB: a join that drops the tone shows as a large one.
function deepestHole(file: string): number {
  const samples = samplesOf(file);
  const levels: number[] = [];

  // The encoder's priming and the last frame are not joins.
  for (let at = 800; at + 960 <= samples.length; at += 160) {
    const energy = samples.subarray(at, at + 160).reduce((sum, sample) => sum + sample * sample, 0);

    levels.push(10 * Math.log10(energy / 160 + 1e-12));
  }

  levels.sort((a, b) => a - b);

  return levels[Math.floor(levels.length * 0.1)] - levels[0];
}

async function lengthOf(file: string): Promise<number> {
  return (await new FFmpegNodeAdapter().getInfos(file)).duration ?? 0;
}

beforeAll(() => {
  take = makeClip("it's a take (2).mp4", { sound: talk });
  // Any real Whisper run would fail: the silence mode must not need a model.
  vi.stubEnv('LECLAP_WHISPER_MODEL', path.join(work, 'no-such-model.bin'));
}, 60_000);

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(work, { recursive: true, force: true });
});

describe('autotrimVideo on the real engine', () => {
  it('cuts the edges and the long pauses alone, without a model', async () => {
    const { trim, output, lines } = await autotrimVideo({ input: take, hesitations: false, keepPauses: false });

    expect(output).toBe(path.join(work, "it's a take (2).trimmed.mp4"));
    expect(trim.silences).toHaveLength(2);
    expect(trim.fillers).toEqual([]);
    expect(Math.abs((await lengthOf(output)) - (5 - trim.removed))).toBeLessThan(1.5 / FPS);
    expect(voiced(output)).toBeCloseTo(voiced(take), 1);
    expect(lines.join('\n')).toContain('2 silences cut');
  }, 120_000);

  it('cuts the hesitations too with a language, and loses no word', async () => {
    const { trim, output } = await autotrimVideo({
      input: take,
      hesitations: true,
      language: 'fr',
      keepPauses: false,
      service,
    });

    expect(trim.silences).toHaveLength(2);
    expect(trim.fillers).toHaveLength(1);
    expect(Math.abs((await lengthOf(output)) - (5 - trim.removed))).toBeLessThan(1.5 / FPS);
    expect(Math.abs(voiced(output) - (voiced(take) - 0.4))).toBeLessThan(0.06);
  }, 120_000);

  it('never cuts the words of a second voice 20 dB under the main one when a transcript names them', async () => {
    const aside = `aevalsrc='0.5*sin(2*PI*440*t)*(between(t,0,1)+between(t,4.2,5)+0.1*between(t,2.2,2.8))+0.002*(2*random(0)-1)':s=44100:d=5`;
    const input = makeClip('aside.mp4', { sound: aside });
    const heard = async () => ({
      engine: 'whisper.cpp',
      language: 'fr',
      words: [
        { text: 'voilà.', start: 0, end: 1, confidence: 0.9 },
        { text: 'Vraiment ?', start: 2.3, end: 2.6, confidence: 0.7 },
        { text: 'Oui.', start: 4.2, end: 5, confidence: 0.9 },
      ],
    });
    const { trim } = await autotrimVideo({
      input,
      hesitations: true,
      language: 'fr',
      keepPauses: false,
      service: { ...service, transcribe: heard },
    });

    expect(trim.silences).toHaveLength(2);
    expect(trim.silences.every(([from, to]) => to <= 2.21 || from >= 2.79)).toBe(true);
    expect(trim.keep.some(([from, to]) => from <= 2.2 && to >= 2.8)).toBe(true);
  }, 120_000);

  it('cuts the hesitations only with keepPauses, and leaves every silence', async () => {
    const { trim, output } = await autotrimVideo({
      input: take,
      hesitations: true,
      language: 'fr',
      keepPauses: true,
      service,
    });

    expect(trim.silences).toEqual([]);
    expect(trim.removed).toBeCloseTo(0.41, 1);
    expect(Math.abs((await lengthOf(output)) - (5 - trim.removed))).toBeLessThan(1.5 / FPS);
    expect(Math.abs(voiced(output) - (voiced(take) - 0.4))).toBeLessThan(0.06);
  }, 120_000);

  it('keeps the room tone through a join between silences', async () => {
    const roomy = `aevalsrc='0.5*sin(2*PI*440*t)*(${speech})+0.02*(2*random(0)-1)':s=44100:d=5`;
    const input = makeClip('roomy.mp4', { sound: roomy });
    const { trim, output } = await autotrimVideo({ input, hesitations: false, keepPauses: false });

    expect(trim.silences).toHaveLength(2);
    expect(deepestHole(output)).toBeLessThan(6);
  }, 120_000);

  it('cuts the same silences in a quiet recording as in a loud one', async () => {
    const quietTake = path.join(work, 'quiet.mp4');

    ffmpeg(['-i', take, '-af', 'volume=-30dB', '-c:v', 'copy', '-c:a', 'aac', quietTake]);

    const loud = await autotrimVideo({ input: take, hesitations: false, keepPauses: false });
    const { trim } = await autotrimVideo({ input: quietTake, hesitations: false, keepPauses: false });

    expect(trim.silences).toHaveLength(2);
    expect(Math.abs(trim.removed - loud.trim.removed)).toBeLessThan(0.1);
  }, 120_000);

  it('keeps the frame and the frame rate of the clip, portrait included', async () => {
    const portrait = makeClip('portrait.mp4', { size: '270x480', sound: talk });
    const { output } = await autotrimVideo({ input: portrait, hesitations: false, keepPauses: false });
    const infos = await new FFmpegNodeAdapter().getInfos(output);

    expect([infos.width, infos.height]).toEqual([270, 480]);
    expect(infos.frameRate).toBeCloseTo(FPS, 2);
  }, 120_000);

  it('trims a WebM, whose streams carry no length, into an MP4', async () => {
    const webm = makeClip('take.webm', { sound: talk, codec: ['-c:v', 'libvpx', '-c:a', 'libopus'] });
    const { trim, output } = await autotrimVideo({ input: webm, hesitations: false, keepPauses: false });

    expect(output).toBe(path.join(work, 'take.trimmed.mp4'));
    expect(Math.abs((await lengthOf(output)) - (5 - trim.removed))).toBeLessThan(0.1);
  }, 120_000);

  it('says there is nothing to cut in a take that is silent from end to end', async () => {
    const { trim, lines, output } = await autotrimVideo({
      input: makeClip('silent.mp4', { sound: quiet }),
      hesitations: false,
      keepPauses: false,
    });

    expect(trim.removed).toBe(0);
    expect(lines.join('\n')).toContain('nothing to cut');
    expect(await lengthOf(output)).toBeCloseTo(5, 0);
  }, 120_000);

  it('refuses a clip without sound, a file without picture, and its own input as the output', async () => {
    const mute = path.join(work, 'mute.mp4');
    const audio = path.join(work, 'audio.m4a');

    ffmpeg(['-i', take, '-an', '-c:v', 'copy', mute]);
    ffmpeg(['-i', take, '-vn', '-c:a', 'copy', audio]);

    await expect(autotrimVideo({ input: mute, hesitations: false, keepPauses: false })).rejects.toThrow(
      /no audio track/
    );
    await expect(autotrimVideo({ input: audio, hesitations: false, keepPauses: false })).rejects.toThrow(/no picture/);
    await expect(autotrimVideo({ input: take, out: take, hesitations: false, keepPauses: false })).rejects.toThrow(
      /also an input/
    );
  }, 60_000);

  it('leaves neither temp files nor anything but the output next to the clip', () => {
    const left = fs.readdirSync(work).filter((name) => !/\.(mp4|webm|m4a)$/.test(name));

    expect(left).toEqual([]);
  });
});
