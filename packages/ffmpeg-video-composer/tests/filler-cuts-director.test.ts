import type { IEventEmitter } from '@/platform/AbstractEventManager';
import { describe, expect, it, vi } from 'vitest';
import { createFillerContext, resolveFillerCuts } from '@/director/filler-cuts';
import type { Transcript } from '@/core/captions/transcript';
import type { TranscriptionService } from '@/director/transcribe-sections';
import { resolveTrimSilence } from '@/core/footage/keep-ranges';
import type { FillerRecord } from '@/schemas/transcribe.schemas';

const RATE = 16000;

// Mono signal: a 440 Hz tone inside each [from, to] stretch, silence elsewhere.
function pcm(seconds: number, voiced: Array<[number, number]>): { samples: Float32Array; sampleRate: number } {
  const samples = new Float32Array(Math.round(seconds * RATE));

  for (const [from, to] of voiced) {
    for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) {
      samples[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / RATE);
    }
  }

  return { samples, sampleRate: RATE };
}

// "so" 0.2-0.6, a "euh" voiced 0.9-1.3 (Whisper heard it 0.8-1.1), "then" 1.6-2.0.
const WORDS = [
  { text: 'so', start: 0.2, end: 0.6, confidence: 0.9 },
  { text: 'euh,', start: 0.8, end: 1.1, confidence: 0.8 },
  { text: 'then', start: 1.6, end: 2, confidence: 0.9 },
];
const AUDIO = pcm(3, [
  [0.2, 0.6],
  [0.9, 1.3],
  [1.6, 2],
]);

function service(overrides: Partial<TranscriptionService> = {}) {
  const transcribe = vi.fn(async (): Promise<Transcript> => ({
    words: WORDS,
    language: 'fr',
    engine: 'whisper.cpp',
    model: 'base',
  }));
  const full: TranscriptionService = {
    transcribe,
    digest: async () => 'sha256:clip',
    pcm: async () => AUDIO,
    ...overrides,
  };

  return { full, transcribe };
}

function context(full: TranscriptionService | null, pins: Record<string, FillerRecord> = {}) {
  const warn = vi.fn();

  return {
    warn,
    ctx: createFillerContext({
      service: async () => full,
      pins,
      logger: { info: vi.fn(), warn },
      now: () => '2026-12-23T00:00:00.000Z',
    }),
  };
}

const section = { name: 'take', options: {}, subtitles: undefined };
const params = resolveTrimSilence({ fillers: { language: 'fr' } }).fillers!;

// A one-event emitter that counts what is left registered.
class CancelEmitter implements IEventEmitter {
  private callbacks: Array<(...args: unknown[]) => void> = [];

  get listeners(): number {
    return this.callbacks.length;
  }

  on(_event: string, callback: (...args: unknown[]) => void): this {
    this.callbacks.push(callback);

    return this;
  }

  off(_event: string, callback: (...args: unknown[]) => void): this {
    this.callbacks = this.callbacks.filter((candidate) => candidate !== callback);

    return this;
  }

  emit(_event: string): boolean {
    for (const callback of this.callbacks) callback();

    return true;
  }
}

describe('resolveFillerCuts', () => {
  it('cuts silences only, pins nothing and says why when Whisper is missing', async () => {
    const { full, transcribe } = service({ missing: async () => 'Whisper not found: hesitations kept' });
    const { ctx, warn } = context(full);

    expect(await resolveFillerCuts(ctx, section, 'take.mp4', 3, params)).toBeNull();
    expect(warn).toHaveBeenCalledWith('[fillers_unavailable] take: Whisper not found: hesitations kept');
    expect(transcribe).not.toHaveBeenCalled();
    expect(ctx.fresh).toEqual({});
  });

  it('reports a Whisper that is there and fails as a failure', async () => {
    const { full } = service({
      missing: async () => null,
      transcribe: async () => {
        throw new Error('whisper-cli failed: corrupt model');
      },
    });

    await expect(resolveFillerCuts(context(full).ctx, section, 'take.mp4', 3, params)).rejects.toThrow('corrupt model');
  });

  it('refuses a take too long to hold before Whisper listens to it', async () => {
    const { full, transcribe } = service();
    const { ctx } = context(full);

    await expect(resolveFillerCuts(ctx, section, 'take.mp4', 4 * 3600, params)).rejects.toThrow(
      '[fillers_too_long] take: hesitations are looked for in takes of up to 3 h, and this one lasts 4 h'
    );
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('transcribes with the hesitation prompt, cuts on the audio and records the pin', async () => {
    const { full, transcribe } = service();
    const { ctx } = context(full);
    const result = await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);

    expect(transcribe).toHaveBeenCalledWith(
      '/take.mp4',
      expect.objectContaining({ language: 'fr', hesitations: 'fr' })
    );
    expect(result?.reused).toBe(false);
    expect(result?.cuts.cuts).toHaveLength(1);
    expect(result?.cuts.cuts[0][0]).toBeCloseTo(0.9, 2);
    expect(result?.cuts.cuts[0][1]).toBeCloseTo(1.3, 2);
    // Both neighbours sit 0.3 s from the cut: far enough that no keep piece can be short around them.
    expect(result?.cuts.protect).toEqual([]);
    expect(ctx.fresh.take).toMatchObject({
      from: 'take',
      engine: 'whisper.cpp',
      language: 'fr',
      digest: 'sha256:clip',
      at: '2026-12-23T00:00:00.000Z',
    });
  });

  it('never takes a real word Whisper timed inside the hesitation for a part of it', async () => {
    // Whisper gives short words no length and drops them on the hint's end: with "et" somewhere in the only sound
    // there, nothing tells the word from the hesitation, and the sound stays.
    const words = [...WORDS.slice(0, 2), { text: 'et', start: 1.1, end: 1.1, confidence: 0.7 }, WORDS[2]];
    const { full } = service({ transcribe: async () => ({ words, language: 'fr', engine: 'whisper.cpp' }) });
    const result = await resolveFillerCuts(context(full).ctx, section, '/take.mp4', 3, params);

    expect(result?.cuts.cuts).toEqual([]);
  });

  it('reuses a valid pin without running Whisper', async () => {
    const first = service();
    const pinned = await resolveFillerCuts(context(first.full).ctx, section, '/take.mp4', 3, params);
    const record = (await (async () => {
      const { ctx } = context(first.full);
      await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);

      return ctx.fresh.take;
    })()) as FillerRecord;
    const second = service();
    const reused = await resolveFillerCuts(context(second.full, { take: record }).ctx, section, '/take.mp4', 3, params);

    expect(second.transcribe).not.toHaveBeenCalled();
    expect(reused?.reused).toBe(true);
    expect(reused?.cuts).toEqual(pinned?.cuts);
  });

  it('drops a pin of another clip, warns fillers_stale and transcribes again', async () => {
    const { full, transcribe } = service();
    const stale = (await (async () => {
      const { ctx } = context(full);
      await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);

      return ctx.fresh.take;
    })()) as FillerRecord;
    transcribe.mockClear();

    const { ctx, warn } = context({ ...full, digest: async () => 'sha256:other' }, { take: stale });
    const result = await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[fillers_stale]'));
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(result?.reused).toBe(false);
  });

  it('drops a pin made with other filler options', async () => {
    const { full } = service();
    const { ctx: first } = context(full);
    await resolveFillerCuts(first, section, '/take.mp4', 3, params);
    const { ctx, warn } = context(full, { take: first.fresh.take });
    const result = await resolveFillerCuts(ctx, section, '/take.mp4', 3, { ...params, margin: 0.1 });

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[fillers_stale]'));
    expect(result?.reused).toBe(false);
  });

  it('renders untouched and says so when no transcription service is available', async () => {
    const { ctx, warn } = context(null);

    expect(await resolveFillerCuts(ctx, section, '/take.mp4', 3, params)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[fillers_unavailable]'));
  });

  it('refuses phrase-timed transcripts: their word bounds are guessed', async () => {
    const { full } = service({
      transcribe: async () => ({ words: WORDS, language: 'fr', engine: 'ffmpeg-whisper', coarse: true }),
    });
    const { ctx, warn } = context(full);

    expect(await resolveFillerCuts(ctx, section, '/take.mp4', 3, params)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[fillers_coarse]'));
  });

  it('cuts nothing when the audio holds no plausible hesitation under the hint', async () => {
    const { full } = service({
      pcm: async () =>
        pcm(3, [
          [0.2, 0.6],
          [1.6, 2],
        ]),
    });
    const { ctx } = context(full);
    const result = await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);

    expect(result?.cuts.cuts).toEqual([]);
    expect(ctx.fresh.take.dropped).toBe(1);
  });

  it('looks for hesitations with the small model unless one is named', async () => {
    const { full, transcribe } = service();
    const tiny = resolveTrimSilence({ fillers: { language: 'fr', model: 'tiny' } }).fillers!;

    await resolveFillerCuts(context(full).ctx, section, '/take.mp4', 3, params);
    await resolveFillerCuts(context(full).ctx, section, '/take.mp4', 3, tiny);

    expect(transcribe).toHaveBeenNthCalledWith(1, '/take.mp4', expect.objectContaining({ model: 'small' }));
    expect(transcribe).toHaveBeenNthCalledWith(2, '/take.mp4', expect.objectContaining({ model: 'tiny' }));
  });

  it('gives captions that name no model the words of the hesitation pass, not a second run', async () => {
    const { full, transcribe } = service();
    const { ctx } = context(full);

    await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);
    await ctx.transcribe(full)('/take.mp4', { language: 'fr' });
    expect(transcribe).toHaveBeenCalledTimes(1);

    await ctx.transcribe(full)('/take.mp4', { language: 'fr', model: 'base' });
    expect(transcribe).toHaveBeenCalledTimes(2);
  });

  it('runs one Whisper pass per clip when asked twice', async () => {
    const { full, transcribe } = service();
    const { ctx } = context(full);

    await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);
    await ctx.transcribe(full)('/take.mp4', { language: 'fr' });

    expect(transcribe).toHaveBeenCalledTimes(1);
  });

  it('aborts the running Whisper when the build is cancelled, and leaves no listener behind', async () => {
    const emitter = new CancelEmitter();
    const seen: AbortSignal[] = [];
    const { full } = service({
      transcribe: async (_file, request) => {
        seen.push(request.signal as AbortSignal);
        emitter.emit('task-cancelled');

        return { words: WORDS, language: 'fr', engine: 'whisper.cpp' };
      },
    });
    const ctx = createFillerContext({
      service: async () => full,
      logger: { info: vi.fn(), warn: vi.fn() },
      events: emitter,
    });

    await resolveFillerCuts(ctx, section, '/take.mp4', 3, params);

    expect(seen[0].aborted).toBe(true);
    expect(emitter.listeners).toBe(0);
  });
});

describe('resolveFillerCuts without a language', () => {
  const auto = resolveTrimSilence({ fillers: {} }).fillers!;

  async function resolve(detected: { language: string; confidence: number } | null) {
    const detectLanguage = vi.fn(async () => detected);
    const { full, transcribe } = service({ detectLanguage });
    const { ctx, warn } = context(full);
    const result = await resolveFillerCuts(ctx, section, '/take.mp4', 3, auto);

    return { result, transcribe, warn, detectLanguage, full, record: ctx.fresh.take };
  }

  it('looks for the hesitations of the language it hears, and pins it', async () => {
    const { result, transcribe, record } = await resolve({ language: 'fr', confidence: 0.98 });

    expect(transcribe).toHaveBeenCalledWith(
      '/take.mp4',
      expect.objectContaining({ language: 'fr', hesitations: 'fr' })
    );
    expect(result?.cuts.cuts).toHaveLength(1);
    expect(record).toMatchObject({ language: 'fr', languageConfidence: 0.98 });
  });

  it('renders from its pin without listening again', async () => {
    const { full, record, detectLanguage, transcribe } = await resolve({ language: 'fr', confidence: 0.98 });
    const { ctx } = context(full, { take: record });

    detectLanguage.mockClear();
    transcribe.mockClear();

    expect((await resolveFillerCuts(ctx, section, '/take.mp4', 3, auto))?.reused).toBe(true);
    expect(detectLanguage).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it.each([
    ['an unsure detection', { language: 'fr', confidence: 0.3 }, 'fillers_language_unsure'],
    ['no speech to name', null, 'fillers_language_unsure'],
    ['a language without a lexicon', { language: 'ko', confidence: 0.99 }, 'fillers_language_unsupported'],
  ])('cuts no hesitation on %s, and says why', async (_case, detected, code) => {
    const { result, transcribe, warn, record } = await resolve(detected);

    expect(result?.cuts.cuts).toEqual([]);
    expect(transcribe).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`[${code}]`));
    expect(record.language).toBe(detected?.language ?? 'und');
  });

  it('does not detect a language the transcription names', async () => {
    const detectLanguage = vi.fn(async () => null);
    const { full, transcribe } = service({ detectLanguage });
    const named = { ...section, subtitles: { transcribe: { language: 'fr' } } };

    await resolveFillerCuts(context(full).ctx, named, '/take.mp4', 3, auto);

    expect(detectLanguage).not.toHaveBeenCalled();
    expect(transcribe).toHaveBeenCalledWith('/take.mp4', expect.objectContaining({ language: 'fr' }));
  });
});
