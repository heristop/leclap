import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { compile, container } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import { TRANSCRIPTION_SERVICE, type TranscriptionService } from '@/director/transcribe-sections';
import { transcribeTemplate } from '@/services/transcribe-node/transcribe-template-node';
import { keptDuration } from '@/core/footage/keep-ranges';
import { fillerRecords } from '@/core/footage/filler-pin';
import { joinedLegs } from '@/editor/footage/join-graph';
import { measurePictureSteps } from '@/services/picture-steps-node';
import { planTakeTrim } from '@/services/transcribe-node/plan-take-trim-node';
import { testBuildDir } from './fixtures/build-dir';

// `trimSilence.fillers` on a real render: a clip with a "euh" (a tone burst) between two words, a fake
// Whisper that hints at it, and the real FFmpeg cutting it out, with the audio fading at the join.

const buildDir = testBuildDir('filler-compile');
const assetsDir = path.join(buildDir, 'media');
const clip = path.join(assetsDir, 'take.mp4');
const RATE = 16000;

const transcribe = vi.fn(async () => ({
  engine: 'whisper.cpp',
  model: 'base',
  language: 'fr',
  words: [
    { text: 'so', start: 0.2, end: 0.6, confidence: 0.9 },
    // Whisper heard the "euh" late and short: the audio says 0.9-1.3.
    { text: 'euh,', start: 0.8, end: 1.1, confidence: 0.8 },
    { text: 'then', start: 1.6, end: 2, confidence: 0.9 },
  ],
}));

function pcm(): { samples: Float32Array; sampleRate: number } {
  const samples = new Float32Array(3 * RATE);

  for (const [from, to] of [
    [0.2, 0.6],
    [0.9, 1.3],
    [1.6, 2],
  ]) {
    for (let i = from * RATE; i < to * RATE; i++) samples[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / RATE);
  }

  return { samples, sampleRate: RATE };
}

const service: TranscriptionService = { transcribe, digest: async () => 'sha256:take', pcm: async () => pcm() };

const OUT_RATE = 16000;

function monoSamples(file: string): Float32Array {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(OUT_RATE), '-f', 'f32le', '-'],
    {
      maxBuffer: 64 * 1024 * 1024,
    }
  );

  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

function duration(file: string): number {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);

  return Number(out.toString().trim());
}

beforeAll(() => {
  fs.mkdirSync(assetsDir, { recursive: true });

  // Words over a room tone: the dip between them is quiet, not digital silence.
  const speech =
    "aevalsrc='0.5*sin(2*PI*440*t)*(clip(min((t-0.2)/0.02,(0.6-t)/0.02),0,1)+clip(min((t-0.9)/0.02,(1.3-t)/0.02),0,1)+clip(min((t-1.6)/0.02,(2-t)/0.02),0,1))+0.01*(2*random(0)-1)':s=44100:d=3";

  const inputs = ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=3', '-f', 'lavfi', '-i', speech];
  const encode = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip];

  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, ...encode]);
  container.registerInstance(TRANSCRIPTION_SERVICE, service);
});

const config = {
  buildDir,
  assetsDir,
  currentLocale: 'en',
  userVideoPaths: { take: clip },
  audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
  videoConfig: { orientation: 'landscape', scale: '320:180' },
  skipValidation: true,
} as unknown as ProjectConfig;

function template(trimSilence: unknown, extra: object = {}): TemplateDescriptor {
  return {
    meta: { name: 'fillers' },
    global: { musicEnabled: false },
    sections: [{ type: 'project_video', name: 'take', options: { trimSilence }, ...extra }],
  } as unknown as TemplateDescriptor;
}

async function render(descriptor: TemplateDescriptor): Promise<{ output: string; commands: string }> {
  let manifest: RenderManifest | undefined;
  const output = await compile(config, descriptor, { onManifest: (m) => (manifest = m) });

  expect(output).not.toBeNull();

  return { output: output!, commands: (manifest as RenderManifest).graph.commands.join('\n') };
}

describe('trimSilence.fillers on a real render', () => {
  it('cuts the hesitation out of the take, at the audio bounds, with the audio crossfading at the join', async () => {
    transcribe.mockClear();

    const { output, commands } = await render(template({ edges: false, fillers: { language: 'fr' } }));

    // 3 s take minus the 0.4 s "euh" the audio holds at 0.9-1.3 (not Whisper's 0.8-1.1), and minus one of the two
    // 0.3 s pauses around it: the take pauses once there, not twice.
    expect(duration(output)).toBeGreaterThan(2.25);
    expect(duration(output)).toBeLessThan(2.4);
    expect(commands).toContain('atrim=start=0:end=0.85,');
    expect(commands).toContain('atrim=start=1.55:end=3,');
    expect(commands).toContain('acrossfade=d=0.01:c1=qsin:c2=qsin');
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(transcribe).toHaveBeenCalledWith(clip, expect.objectContaining({ language: 'fr', hesitations: 'fr' }));
  });

  it('keeps the room tone through the join: no dropout a listener would hear as a cut', async () => {
    const { output } = await render(template({ edges: false, fillers: { language: 'fr' } }));
    const samples = monoSamples(output);
    const rms = (from: number, to: number): number => {
      const part = samples.slice(Math.round(from * OUT_RATE), Math.round(to * OUT_RATE));

      return 20 * Math.log10(Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length) + 1e-9);
    };
    // The join is at 0.85 s of the output, in the one pause that is left (0.6-0.9 s).
    const floor = rms(0.65, 0.8);
    const join = rms(0.847, 0.853);

    // A fade through zero would sit 20 dB or more under the floor here; a crossfade stays at it.
    expect(join).toBeGreaterThan(floor - 6);
    expect(join).toBeLessThan(floor + 8);
  });

  it('leaves nothing of the hesitation when the timestamps of a phone recording jitter', () => {
    // A loud burst at 1.0-1.3 s, in packets of 10 ms stamped up to 10 ms early, as a phone writes them.
    const jittered = path.join(assetsDir, 'jittered.mkv');
    const burst = "aevalsrc='0.8*sin(2*PI*440*t)*between(t,1,1.3)':s=48000:d=3";
    const stamps = ['-af', 'asetnsamples=480', '-c:a', 'pcm_s16le', '-bsf:a', "setts=ts='TS-480*mod(N+1,2)'"];

    const picture = ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=3'];
    const sound = ['-f', 'lavfi', '-i', burst, ...stamps];

    execFileSync('ffmpeg', ['-v', 'error', '-y', ...picture, ...sound, '-c:v', 'libx264', jittered]);

    const output = path.join(assetsDir, 'jittered-cut.mkv');
    const keep: [number, number][] = [
      [0, 0.99],
      [1.31, 3],
    ];
    const graph = joinedLegs({ videoIn: '0:v', audioIn: '0:a', keep, fade: 0.01, fps: 30 }).join(';');
    const maps = ['-map', '[fkv]', '-map', '[fka]', '-c:a', 'pcm_s16le'];

    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', jittered, '-filter_complex', graph, ...maps, output]);

    expect(Math.max(...monoSamples(output).map(Math.abs))).toBeLessThan(0.01);
  });

  it('blends three frames at a join and leaves every other frame, and the length, alone', () => {
    const keep: [number, number][] = [
      [0, 1],
      [1.5, 3],
    ];

    function framesOf(dissolve: number[]): string[] {
      const graph = joinedLegs({ videoIn: '0:v', audioIn: '0:a', keep, fade: 0.01, fps: 30, dissolve }).join(';');
      const picture = ['-map', '[fkv]', '-f', 'framemd5', '-'];
      const sound = ['-map', '[fka]', '-f', 'null', '-'];
      const output = execFileSync('ffmpeg', [
        '-v',
        'error',
        '-i',
        clip,
        '-filter_complex',
        graph,
        ...picture,
        ...sound,
      ]);

      return output
        .toString()
        .split('\n')
        .filter((line) => line.startsWith('0,'));
    }

    const hard = framesOf([0]);
    const soft = framesOf([3]);

    expect(soft).toHaveLength(hard.length);
    // The join is at frame 30: the last two frames of one side and the first of the other.
    expect(soft.flatMap((frame, index) => (frame === hard[index] ? [] : [index]))).toEqual([28, 29, 30]);
  });

  it('measures the step of the picture at a join against its own movement', async () => {
    const { typical, steps } = await measurePictureSteps(clip, {
      legs: [
        [0, 30],
        [30, 45],
        [60, 90],
      ],
      fps: 30,
    });

    // The first join drops nothing: it moves like any two frames. The second jumps half a second.
    expect(steps[0]).toBeLessThan(3 * typical);
    expect(steps[1]).toBeGreaterThan(steps[0]);
  });

  it('renders from the pinned cuts without running Whisper', async () => {
    const pinned = await transcribeTemplate(
      {
        sections: [
          {
            name: 'take',
            type: 'project_video',
            options: { trimSilence: { edges: false, fillers: { language: 'fr' } } },
          },
        ],
      },
      { assetsDir, userVideoPaths: { take: clip }, service }
    );

    expect(fillerRecords(pinned.descriptor).take.cuts).toEqual([[0.9, 1.3]]);

    transcribe.mockClear();

    const { output } = await render(pinned.descriptor as unknown as TemplateDescriptor);

    expect(transcribe).not.toHaveBeenCalled();
    expect(duration(output)).toBeGreaterThan(2.25);
    expect(duration(output)).toBeLessThan(2.4);
  });

  it('leaves a take without fillers exactly as it was: hard joins, no transcription', async () => {
    transcribe.mockClear();

    const { commands } = await render(template({ edges: false, gaps: { minSilence: 0.3 } }));

    expect(commands).not.toContain('acrossfade');
    expect(transcribe).not.toHaveBeenCalled();
  });
}, 60_000);

describe('planTakeTrim', () => {
  const combined = { edges: true, gaps: { minSilence: 0.25, margin: 0.05 }, fillers: { language: 'fr' } } as const;

  it('reports silences and hesitations apart, and the render makes the very cut it planned', async () => {
    const plan = await planTakeTrim(clip, combined, { service });
    const { output } = await render(template(combined));

    expect(plan.fillers).toEqual([[0.9, 1.3]]);
    expect(plan.silences.length).toBeGreaterThanOrEqual(1);
    expect(plan.removed).toBeCloseTo(3 - keptDuration(plan.keep), 2);
    expect(Math.abs(duration(output) - keptDuration(plan.keep))).toBeLessThan(1 / 30 + 0.02);

    // The words of the take are all still there.
    for (const [from, to] of [
      [0.2, 0.6],
      [1.6, 2],
    ]) {
      expect(plan.keep.some(([start, end]) => start <= from && to <= end)).toBe(true);
    }
  });

  it('cuts silences without a transcription service call', async () => {
    transcribe.mockClear();

    const plan = await planTakeTrim(clip, { edges: true, gaps: { minSilence: 0.25, margin: 0.05 } }, { service });

    expect(plan.fillers).toEqual([]);
    expect(plan.removed).toBeGreaterThan(0);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('removes nothing from a take with nothing but silence', async () => {
    const silent = path.join(assetsDir, 'silent.mp4');
    const inputs = ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'anullsrc=d=2'];

    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-pix_fmt', 'yuv420p', '-shortest', silent]);

    const plan = await planTakeTrim(silent, { edges: true, gaps: {} }, { service });

    expect(plan).toMatchObject({ silences: [], fillers: [], removed: 0 });
  });
}, 60_000);
