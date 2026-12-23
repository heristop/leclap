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
import { fillerRecords } from '@/core/footage/filler-pin';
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

function duration(file: string): number {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);

  return Number(out.toString().trim());
}

beforeAll(() => {
  fs.mkdirSync(assetsDir, { recursive: true });

  const speech = "aevalsrc='0.5*sin(2*PI*440*t)*(between(t,0.2,0.6)+between(t,0.9,1.3)+between(t,1.6,2))':s=44100:d=3";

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
  it('cuts the hesitation out of the take, at the audio bounds, with the audio fading at the join', async () => {
    transcribe.mockClear();

    const { output, commands } = await render(template({ edges: false, fillers: { language: 'fr' } }));

    // 3 s take minus the 0.4 s "euh" the audio holds at 0.9-1.3 (not Whisper's 0.8-1.1).
    expect(duration(output)).toBeGreaterThan(2.55);
    expect(duration(output)).toBeLessThan(2.7);
    expect(commands).toContain('trim=start=0:end=0.9');
    expect(commands).toContain('trim=start=1.3:end=3');
    expect(commands).toContain('afade=t=out:st=0.89:d=0.01');
    expect(commands).toContain('afade=t=in:st=0:d=0.01');
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(transcribe).toHaveBeenCalledWith(clip, expect.objectContaining({ language: 'fr', hesitations: 'fr' }));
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
    expect(duration(output)).toBeGreaterThan(2.55);
    expect(duration(output)).toBeLessThan(2.7);
  });

  it('leaves a take without fillers exactly as it was: hard joins, no transcription', async () => {
    transcribe.mockClear();

    const { commands } = await render(template({ edges: false, gaps: { minSilence: 0.3 } }));

    expect(commands).not.toContain('afade');
    expect(transcribe).not.toHaveBeenCalled();
  });
});
