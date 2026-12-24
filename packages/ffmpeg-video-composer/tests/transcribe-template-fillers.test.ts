import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { transcribeTemplate, type LooseSection } from '@/services/transcribe-node/transcribe-template-node';
import type { TranscriptionService } from '@/director/transcribe-sections';
import { fillerRecords } from '@/core/footage/filler-pin';

const RATE = 16000;
let assets: string;

beforeEach(() => {
  assets = fs.mkdtempSync(path.join(os.tmpdir(), 'transcribe-fillers-'));
  fs.writeFileSync(path.join(assets, 'take.mp4'), 'clip');
  // A stand-in ffprobe (every clip is 10 s) and ffmpeg (no silence found).
  fs.writeFileSync(path.join(assets, 'ffprobe'), '#!/bin/sh\necho 10\n', { mode: 0o755 });
  fs.writeFileSync(path.join(assets, 'ffmpeg'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
});

afterEach(() => {
  fs.rmSync(assets, { recursive: true, force: true });
});

// "so" 0.2-0.6, a "euh" voiced 0.9-1.3, "then" 1.6-2.0, a 3 s clip's worth of audio.
function voiced(): { samples: Float32Array; sampleRate: number } {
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

function host(): TranscriptionService & { transcribe: ReturnType<typeof vi.fn> } {
  return {
    transcribe: vi.fn(async () => ({
      engine: 'whisper.cpp',
      model: 'base',
      language: 'fr',
      words: [
        { text: 'so', start: 0.2, end: 0.6, confidence: 0.9 },
        { text: 'euh,', start: 0.8, end: 1.1, confidence: 0.8 },
        { text: 'then', start: 1.6, end: 2, confidence: 0.9 },
      ],
    })),
    digest: async () => 'sha256:clip',
    pcm: async () => voiced(),
  };
}

function take(): LooseSection {
  return {
    name: 'take',
    type: 'video',
    options: { videoUrl: 'take.mp4', trimSilence: { edges: false, fillers: { language: 'fr' } } },
    subtitles: { transcribe: { language: 'fr' } },
  };
}

function options(service: TranscriptionService) {
  return {
    assetsDir: assets,
    ffprobe: path.join(assets, 'ffprobe'),
    ffmpeg: path.join(assets, 'ffmpeg'),
    service,
    now: () => '2026-12-23T00:00:00.000Z',
  };
}

describe('transcribeTemplate with trimSilence.fillers', () => {
  it('pins the cuts, then maps the captions through the very same cut', async () => {
    const service = host();
    const result = await transcribeTemplate({ sections: [take()] }, options(service));

    expect(Object.keys(result.fillers)).toEqual(['take']);
    expect(fillerRecords(result.descriptor).take.cuts).toEqual([[0.9, 1.3]]);
    // One Whisper run: the prompted one serves both the cut and the captions.
    expect(service.transcribe).toHaveBeenCalledTimes(1);
    // "then" starts at 1.6 s in the take, 0.89 s once the 0.4 s hesitation and one of the two 0.3 s pauses around it are cut (10 ms wider for the crossfade); the "euh" is no caption.
    const words = result.descriptor.sections[0].subtitles?.words as Array<{ text: string; start: number }>;

    expect(words.map((word) => word.text)).toEqual(['so', 'then']);
    expect(words[1].start).toBeCloseTo(0.89, 2);
  });

  it('runs no Whisper at all from a valid pin', async () => {
    const first = await transcribeTemplate({ sections: [take()] }, options(host()));
    const again = host();
    const second = await transcribeTemplate(first.descriptor, options(again));

    expect(again.transcribe).not.toHaveBeenCalled();
    expect(second.fillers).toEqual({});
  });

  it('looks again with force', async () => {
    const first = await transcribeTemplate({ sections: [take()] }, options(host()));
    const again = host();
    const forced = await transcribeTemplate(first.descriptor, { ...options(again), force: true });

    expect(again.transcribe).toHaveBeenCalled();
    expect(Object.keys(forced.fillers)).toEqual(['take']);
  });

  it('reports a pin made for another clip and pins the new cuts', async () => {
    const first = await transcribeTemplate({ sections: [take()] }, options(host()));
    const other = { ...host(), digest: async () => 'sha256:other' };
    const second = await transcribeTemplate(first.descriptor, options(other));

    expect(second.fillerWarnings).toEqual([expect.stringContaining('[fillers_stale]')]);
    expect(fillerRecords(second.descriptor).take.digest).toBe('sha256:other');
  });
});
