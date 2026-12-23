import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { findWhisperGap } from '@/services/transcribe-node/whisper-gap';
import { cachedModels, WHISPER_MODELS } from '@/services/transcribe-node/whisper-models';
import { whisperNeeds } from '@/services/transcribe-node/whisper-needs';
import { testBuildDir } from './fixtures/build-dir';

const dir = testBuildDir('whisper-gap');
const env = { LECLAP_WHISPER_DIR: dir };
const NEED = { model: 'small', words: true } as const;

const found = async (): Promise<string> => '/usr/bin/whisper-cli';
const none = async (): Promise<null> => null;
const noFilters = async (): Promise<string> => '';

// A file of the model's size that takes no room.
function cache(name: 'base' | 'small'): void {
  const { file, bytes } = WHISPER_MODELS[name];
  fs.closeSync(fs.openSync(path.join(dir, file), 'w'));
  fs.truncateSync(path.join(dir, file), bytes);
}

beforeEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
});

describe('findWhisperGap', () => {
  it('names the program first, and the model to fetch after it', async () => {
    const gap = await findWhisperGap(NEED, { env, which: none, listFilters: noFilters });

    expect(gap).toMatchObject({ code: 'transcriber_unavailable', part: 'program', megabytes: 488 });
    expect(gap?.what).toBe('Whisper not found');
    expect(gap?.how).toContain('brew install whisper.cpp');
    expect(gap?.how).toContain('--download-model to fetch the small model (488 MB, once)');
  });

  it('names the model when the program is there', async () => {
    cache('base');

    expect(await findWhisperGap(NEED, { env, which: found, listFilters: noFilters })).toMatchObject({
      code: 'whisper_model_missing',
      part: 'model',
      what: 'Whisper small model not found',
    });
    expect(cachedModels(env)).toEqual(['base']);
  });

  it('lacks nothing with the model on disk, a file of your own, or the download allowed', async () => {
    const allowed = { ...env, LECLAP_WHISPER_DOWNLOAD: '1' };
    const own = { ...env, LECLAP_WHISPER_MODEL: '/models/mine.bin' };

    for (const given of [allowed, own]) {
      expect(await findWhisperGap(NEED, { env: given, which: found, listFilters: noFilters })).toBeNull();
    }

    cache('small');
    expect(await findWhisperGap(NEED, { env, which: found, listFilters: noFilters })).toBeNull();
  });

  it('takes the FFmpeg filter for captions, not for hesitations: it only times phrases', async () => {
    cache('small');

    const options = { env, which: none, listFilters: async () => ' ... whisper A->A\n' };

    expect(await findWhisperGap({ model: 'small' }, options)).toBeNull();
    expect(await findWhisperGap(NEED, options)).toMatchObject({ part: 'program' });
  });
});

describe('whisperNeeds', () => {
  const take = { name: 'take', type: 'project_video', options: { trimSilence: { fillers: {} } } };
  const captioned = { ...take, subtitles: { transcribe: {} } };
  const plain = { name: 'talk', type: 'project_video', subtitles: { transcribe: {} } };

  it('tells the hesitations, which a render can keep, from the captions, which it cannot do without', () => {
    expect(whisperNeeds({ sections: [take, plain] })).toEqual([
      { model: 'small', words: true, optional: true },
      { model: 'base', optional: false },
    ]);
  });

  it('gives the captions of a take the model of its hesitations', () => {
    expect(whisperNeeds({ sections: [captioned] })).toEqual([
      { model: 'small', words: true, optional: true },
      { model: 'small', optional: false },
    ]);
  });

  it('needs nothing for a pinned take, unless it is done again', () => {
    const pin = { from: 'take', engine: 'whisper.cpp', language: 'en', digest: 'sha256:a', params: '', cuts: [] };
    const pinned = { meta: { resolved: { fillers: { take: { ...pin, protect: [] } } } }, sections: [take] };

    expect(whisperNeeds(pinned)).toEqual([]);
    expect(whisperNeeds(pinned, { force: true, model: 'tiny' })).toEqual([
      { model: 'tiny', words: true, optional: true },
    ]);
    expect(whisperNeeds({ sections: [take] }, { sections: ['other'] })).toEqual([]);
  });
});
