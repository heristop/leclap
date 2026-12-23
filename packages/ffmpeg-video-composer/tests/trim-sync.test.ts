import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, container } from '@/index';
import type { KeepRange, ProjectConfig, TemplateDescriptor, TrimSilence } from '@/core/types';
import { keptDuration } from '@/core/footage/keep-ranges';
import { TRANSCRIPTION_SERVICE, type TranscriptionService } from '@/director/transcribe-sections';
import { joinedLegs } from '@/editor/footage/join-graph';
import { planTakeTrim } from '@/services/transcribe-node/plan-take-trim-node';
import { testBuildDir } from './fixtures/build-dir';
import { pieceOffsets, shownBefore, streamLengths, writeSyncTake, type SyncTake } from './fixtures/sync-take';

// Lips and voice: after any number of joins, each piece shows its picture within half a frame of its sound.

const buildDir = testBuildDir('trim-sync');
const FPS = 30;
const HALF_FRAME = 500 / FPS;

let seed = 11;

function between(low: number, high: number): number {
  seed = (seed * 48271) % 2147483647;

  return Number((low + (high - low) * (seed / 2147483647)).toFixed(3));
}

// 60 cuts at uneven points, 61 pieces.
const keep: KeepRange[] = [];

for (let at = 0; keep.length < 61;) {
  const to = Number((at + between(0.45, 1.05)).toFixed(3));

  keep.push([at, to]);
  at = Number((to + between(0.1, 0.45)).toFixed(3));
}

const seconds = Math.ceil(keep.at(-1)![1]) + 1;

function expectInSync(source: string, output: string, pieces: KeepRange[], tolerance: number): void {
  const offsets = pieceOffsets(source, output, pieces);
  const lengths = streamLengths(output);

  for (const { sound, picture } of offsets) {
    expect(Math.abs(sound)).toBeLessThan(1);
    expect(Math.abs(picture - sound)).toBeLessThan(tolerance);
  }

  expect(Math.abs(lengths.picture - keptDuration(pieces))).toBeLessThan(1 / FPS);
  expect(Math.abs(lengths.sound - keptDuration(pieces))).toBeLessThan(0.03);
}

beforeAll(() => {
  fs.mkdirSync(buildDir, { recursive: true });
});

describe('the join graph over 60 uneven cuts', () => {
  // A clip on another grid also shows each instant up to half of its own frame away, trimmed or not.
  it.each([
    { name: '25', fps: '25', tolerance: HALF_FRAME + 20 },
    { name: '29.97', fps: '30000/1001', tolerance: HALF_FRAME + 16.7 },
    { name: '30', fps: '30', tolerance: HALF_FRAME + 0.5 },
    { name: 'variable', fps: '30', uneven: true, tolerance: HALF_FRAME + 16.7 },
  ])('keeps picture and sound together at $name fps, joins hard and soft', ({ name, tolerance, ...take }) => {
    const source = path.join(buildDir, `take-${name}.mkv`);
    writeSyncTake(source, { seconds, ...take });

    for (const frames of [0, 3]) {
      const output = path.join(buildDir, `joined-${name}-${frames}.mkv`);
      const dissolve = keep.slice(1).map(() => frames);
      const graph = joinedLegs({ videoIn: '0:v', audioIn: '0:a', keep, fade: 0.01, fps: FPS, dissolve }).join(';');
      const encode = ['-map', '[fkv]', '-map', '[fka]', '-c:v', 'libx264', '-crf', '12', '-c:a', 'pcm_s16le', output];

      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, '-filter_complex', graph, ...encode]);
      expectInSync(source, output, keep, tolerance);
    }
  });
}, 120_000);

describe('a template render over 60 hesitations', () => {
  const RATE = 16000;
  const source = path.join(buildDir, 'take.mp4');
  const words: Array<{ text: string; start: number; end: number; confidence: number }> = [];

  // A word, then an "euh", 61 times: tones for the engine to measure, while the clip itself holds the sync marks.
  for (let at = 0.1; words.length < 121;) {
    const [word, pause, sound] = [between(0.35, 0.6), between(0.1, 0.2), between(0.2, 0.35)];
    const said = { text: 'mot', start: at, end: at + word, confidence: 0.9 };
    const euh = { text: 'euh,', start: at + word + pause, end: at + word + pause + sound, confidence: 0.8 };

    words.push(said, ...(words.length < 120 ? [euh] : []));
    at = euh.end + between(0.1, 0.2);
  }

  const length = Math.ceil(words.at(-1)!.end) + 1;
  const samples = new Float32Array(length * RATE);

  for (const { start, end } of words) {
    for (let i = Math.round(start * RATE); i < Math.round(end * RATE); i++) {
      samples[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / RATE);
    }
  }

  const service: TranscriptionService = {
    transcribe: async () => ({ engine: 'whisper.cpp', model: 'base', language: 'fr', words }),
    digest: async () => 'sha256:sync',
    pcm: async () => ({ samples, sampleRate: RATE }),
  };

  const config = {
    buildDir,
    assetsDir: buildDir,
    currentLocale: 'en',
    userVideoPaths: { take: source },
    audioConfig: { sampleRate: 48000, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: '320:180', fps: FPS },
    skipValidation: true,
  } as unknown as ProjectConfig;

  beforeAll(() => {
    writeSyncTake(source, { seconds: length, fps: '30' });
    container.registerInstance(TRANSCRIPTION_SERVICE, service);
  });

  it.each([
    { name: 'pauses closed, soft joins', trimSilence: { gaps: {}, dissolve: true } },
    { name: 'pauses closed, hard joins', trimSilence: { gaps: {} } },
    { name: 'pauses kept, soft joins', trimSilence: { edges: false, dissolve: true } },
  ])('keeps picture and sound together: $name', async ({ trimSilence }) => {
    const option: TrimSilence = { ...trimSilence, crossfade: true, fillers: { language: 'fr' } };
    const plan = await planTakeTrim(source, option, { service });
    const output = await compile(config, {
      meta: { name: 'sync' },
      global: { musicEnabled: false },
      sections: [{ type: 'project_video', name: 'take', options: { trimSilence: option } }],
    } as unknown as TemplateDescriptor);

    expect(plan.keep.length).toBeGreaterThan(55);
    expect(plan.dissolve?.some((frames) => frames > 0) ?? false).toBe('dissolve' in trimSilence);
    expectInSync(source, output!, plan.keep, HALF_FRAME + 0.5);
  });
}, 120_000);

// A phone, a re-muxed file: one stream starts after the other. The take keeps that gap, on the clock of the file.
describe('a take whose streams do not start together', () => {
  const RATE = 16000;
  const LENGTH = 8;
  const spoken = [
    [0.1, 1.7],
    [2.6, 4.1],
    [5.2, 6.4],
  ] as const;
  const hesitations = [{ text: 'euh,', start: 2, end: 2.3, confidence: 0.8 }];
  const samples = new Float32Array(LENGTH * RATE);

  for (const [start, end] of [...spoken, ...hesitations.map((word) => [word.start, word.end] as const)]) {
    for (let i = Math.round(start * RATE); i < Math.round(end * RATE); i++) {
      samples[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / RATE);
    }
  }

  const words = [...spoken.map(([start, end]) => ({ text: 'mot', start, end, confidence: 0.9 })), ...hesitations];
  const service: TranscriptionService = {
    transcribe: async () => ({
      engine: 'whisper.cpp',
      model: 'base',
      language: 'fr',
      words: words.toSorted((a, b) => a.start - b.start),
    }),
    digest: async (file) => `sha256:${path.basename(file)}`,
    pcm: async () => ({ samples, sampleRate: RATE }),
  };

  const starts: Array<{ name: string; late: Pick<SyncTake, 'pictureStart' | 'soundStart'> }> = [
    { name: 'picture 1 frame late', late: { pictureStart: 1 / FPS } },
    { name: 'picture 3 frames late', late: { pictureStart: 3 / FPS } },
    { name: 'picture 0.5 s late', late: { pictureStart: 0.5 } },
    { name: 'sound 0.5 s late', late: { soundStart: 0.5 } },
  ];
  // What `--autotrim --fillers` asks for, what a template may, and windows given by hand.
  const edits: Array<{ edit: string; options: { trimSilence?: TrimSilence; keep?: KeepRange[] } }> = [
    {
      edit: 'autotrim',
      options: { trimSilence: { edges: false, crossfade: true, dissolve: true, fillers: { language: 'fr' } } },
    },
    {
      edit: 'hard joins',
      options: {
        keep: [
          [0, 1.8],
          [2.4, 4.3],
          [5, 7.5],
        ],
      },
    },
  ];
  const cases = ['mp4', 'ts'].flatMap((container) =>
    starts.flatMap((start) => edits.map((edit) => ({ container, ...start, ...edit })))
  );

  beforeAll(() => {
    container.registerInstance(TRANSCRIPTION_SERVICE, service);
  });

  it.each(cases)('$container, $name, $edit: every piece keeps the gap', async ({ container: type, late, options }) => {
    const id = `${type}-${Object.keys(late)[0]}-${Math.round(Object.values(late)[0] * 1000)}`;
    const source = path.join(buildDir, `gap-${id}.${type}`);

    if (!fs.existsSync(source)) writeSyncTake(source, { seconds: LENGTH, fps: '30', ...late });

    const keep = options.keep ?? (await planTakeTrim(source, options.trimSilence!, { service })).keep;
    const output = await compile(
      {
        buildDir,
        assetsDir: buildDir,
        currentLocale: 'en',
        userVideoPaths: { take: source },
        audioConfig: { sampleRate: 48000, channelLayout: 'stereo' },
        videoConfig: { orientation: 'landscape', scale: '320:180', fps: FPS },
        skipValidation: true,
      } as unknown as ProjectConfig,
      {
        meta: { name: 'gap' },
        global: { musicEnabled: false },
        sections: [{ type: 'project_video', name: 'take', options }],
      } as unknown as TemplateDescriptor
    );

    // MPEG-TS does not hide the 21 ms an AAC encoder starts with: the picture falls between two frames of the output.
    const tolerance = HALF_FRAME + (type === 'ts' ? 16.7 : 1);

    expect(keep.length).toBeGreaterThan(1);

    for (const { sound, picture } of pieceOffsets(source, output!, keep)) {
      expect(Math.abs(sound)).toBeLessThan(options.keep ? 40 : 1);
      expect(Math.abs(picture - sound)).toBeLessThan(tolerance);
    }

    // The last picture of the source is kept, however late the first one came.
    expect(keep.at(-1)![1]).toBeGreaterThan(options.keep ? 0 : LENGTH + (late.pictureStart ?? 0) - 0.04);
    // Until the picture starts, the take shows its first frame.
    expect(new Set(shownBefore(output!, (late.pictureStart ?? 0) - 0.02)).size).toBeLessThan(2);
    expect(shownBefore(output!, 0.02)).toEqual([0]);
  });
}, 120_000);
