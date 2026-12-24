import { describe, expect, it } from 'vitest';
import { TrimSilenceSchema } from '@/schemas/take.schemas';
import { ResolvedRecordsSchema } from '@/schemas/transcribe.schemas';
import { validateTakeEdits } from '@/services/take-validation';
import { editFingerprint, matchesEditFingerprint } from '@/core/captions/edit-fingerprint';
import type { TemplateDescriptor } from '@/schemas/template.schemas';

function template(options: unknown, subtitles?: unknown): TemplateDescriptor {
  return {
    sections: [{ name: 'take', type: 'video', options: { videoUrl: 'take.mp4', ...(options as object) }, subtitles }],
  } as unknown as TemplateDescriptor;
}

describe('TrimSilenceSchema fillers', () => {
  it('accepts a filler request next to the silence options', () => {
    expect(TrimSilenceSchema.safeParse({ gaps: {}, fillers: { language: 'fr' } }).success).toBe(true);
    expect(
      TrimSilenceSchema.safeParse({
        edges: false,
        fillers: { language: 'en-US', model: 'small', words: ['you know'], margin: 0.05 },
      }).success
    ).toBe(true);
  });

  it('rejects unknown keys, bad models and bad languages', () => {
    expect(TrimSilenceSchema.safeParse({ fillers: { language: 'fr', speed: 2 } }).success).toBe(false);
    expect(TrimSilenceSchema.safeParse({ fillers: { language: 'fr', model: 'huge' } }).success).toBe(false);
    expect(TrimSilenceSchema.safeParse({ fillers: { language: 'fr; rm' } }).success).toBe(false);
  });

  it('has no boolean form: `true` is the silence trim and never turns fillers on', () => {
    expect(TrimSilenceSchema.safeParse({ fillers: true }).success).toBe(false);
    expect(TrimSilenceSchema.safeParse(true).success).toBe(true);
  });
});

describe('take validation of fillers', () => {
  const codes = (descriptor: TemplateDescriptor) => validateTakeEdits(descriptor).map((error) => error.code);

  it('no longer calls edges:false a noop when hesitations are cut', () => {
    expect(codes(template({ trimSilence: { edges: false } }))).toEqual(['trim_silence_noop']);
    expect(codes(template({ trimSilence: { edges: false, fillers: { language: 'fr' } } }))).toEqual([]);
  });

  it('needs no language: the render detects it', () => {
    expect(codes(template({ trimSilence: { fillers: {} } }))).toEqual([]);
    expect(codes(template({ trimSilence: { fillers: {} } }, { transcribe: { language: 'fr-FR' } }))).toEqual([]);
  });

  it('refuses a named language the lexicon does not cover, its own or the transcription one', () => {
    expect(codes(template({ trimSilence: { fillers: {} } }, { transcribe: { language: 'ko' } }))).toEqual([
      'trim_fillers_language',
    ]);
    expect(codes(template({ trimSilence: { fillers: { language: 'ko' } } }))).toEqual(['trim_fillers_language']);
  });
});

describe('editFingerprint with fillers', () => {
  const plain = { trimSilence: { gaps: {} } };

  it('is unchanged for a take without fillers', () => {
    expect(editFingerprint({ ...plain, trimSilence: true })).toBe(editFingerprint(plain));
    expect(matchesEditFingerprint({ trimSilence: true }, editFingerprint(plain))).toBe(true);
  });

  it('changes with the filler parameters and folds the defaults', () => {
    const fr = { trimSilence: { gaps: {}, fillers: { language: 'fr' } } };

    expect(editFingerprint(fr)).not.toBe(editFingerprint(plain));
    expect(editFingerprint(fr)).toBe(
      editFingerprint({ trimSilence: { gaps: {}, fillers: { language: 'fr', margin: 0.03, words: [] } } })
    );
    expect(editFingerprint(fr)).not.toBe(
      editFingerprint({ trimSilence: { gaps: {}, fillers: { language: 'fr', margin: 0.06 } } })
    );
  });
});

describe('ResolvedRecordsSchema fillers', () => {
  const record = {
    from: 'take',
    engine: 'whisper.cpp',
    model: 'base',
    language: 'fr',
    digest: 'sha256:abc',
    params: 'fnv1a:0badc0de',
    cuts: [[1.2, 1.6]],
    protect: [[0.2, 1.1]],
  };

  it('records the cuts, the clip digest and how they were found', () => {
    expect(ResolvedRecordsSchema.safeParse({ fillers: { take: record } }).success).toBe(true);
  });

  it('refuses a backwards cut and unknown keys', () => {
    expect(ResolvedRecordsSchema.safeParse({ fillers: { take: { ...record, cuts: [[2, 1]] } } }).success).toBe(false);
    expect(ResolvedRecordsSchema.safeParse({ fillers: { take: { ...record, extra: 1 } } }).success).toBe(false);
  });
});
