import { describe, expect, it } from 'vitest';
import { BaseSectionOptionsSchema } from '@/schemas/section.schemas';
import { AUDIO_EFFECTS, audioEffectChain, needsPitchShift } from '@/core/audio/voice-effects';
import { buildAudioFadeArg, pitchEffectUnavailable } from '@/editor/utils/audio-fade';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { ENGINE_EMITTED_FILTERS } from '@/editor/utils/filter-compat';
import type { EngineFeatures } from '@/core/capabilities';
import type { ProjectConfig, SectionOptions } from '@/core/types';

const device = { codecConfig: { videoCodec: 'libopenh264' } } as unknown as ProjectConfig;
const oldEngine = { missingFilters: new Set(['asetrate']) } as unknown as EngineFeatures;

function chain(options: SectionOptions, config?: ProjectConfig, features: EngineFeatures | null = null): string {
  return buildAudioFadeArg(options, false, config, { head: [] }, features).trim();
}

describe('voice effects schema', () => {
  it('accepts every effect and rejects unknown ones', () => {
    for (const effect of AUDIO_EFFECTS) {
      expect(BaseSectionOptionsSchema.safeParse({ audioEffect: effect }).success, effect).toBe(true);
    }

    expect(BaseSectionOptionsSchema.safeParse({ audioEffect: 'robot' }).success).toBe(false);
    expect(AUDIO_EFFECTS).toEqual(['echo', 'telephone', 'muffled', 'megaphone', 'radio', 'chipmunk', 'deep']);
  });
});

describe('voice effect chains', () => {
  it('shapes megaphone as a narrow band, a mid boost, compression drive and a limiter', () => {
    expect(audioEffectChain('megaphone', { sampleRate: 44100, pitch: true })).toEqual([
      'highpass=f=500',
      'lowpass=f=4000',
      'equalizer=f=1800:t=o:w=1:g=6',
      'acompressor=threshold=0.05:ratio=8:attack=5:release=80:makeup=4',
      'alimiter=limit=0.891:level=0:latency=1',
    ]);
  });

  it('shapes radio as a wider AM band with light compression, distinct from telephone', () => {
    const radio = audioEffectChain('radio', { sampleRate: 44100, pitch: true });

    expect(radio).toEqual([
      'highpass=f=200',
      'lowpass=f=5000',
      'equalizer=f=1000:t=o:w=1.5:g=3',
      'acompressor=threshold=0.125:ratio=3:attack=10:release=150:makeup=2',
      'alimiter=limit=0.891:level=0:latency=1',
    ]);
    expect(radio.join(',')).not.toContain('highpass=f=300');
  });

  it('shifts pitch with asetrate then restores rate and duration', () => {
    expect(audioEffectChain('chipmunk', { sampleRate: 44100, pitch: true })).toEqual([
      'aresample=44100',
      'asetrate=66150',
      'aresample=44100',
      'atempo=0.666667',
    ]);
    expect(audioEffectChain('deep', { sampleRate: 48000, pitch: true })).toEqual([
      'aresample=48000',
      'asetrate=36000',
      'aresample=48000',
      'atempo=1.333333',
    ]);
  });

  it('degrades chipmunk/deep to no change when asetrate is missing', () => {
    expect(audioEffectChain('chipmunk', { sampleRate: 44100, pitch: false })).toEqual([]);
    expect(needsPitchShift('deep')).toBe(true);
    expect(needsPitchShift('echo')).toBe(false);
  });
});

describe('section -af chain with voice effects', () => {
  it('uses the project sample rate for the pitch shift', () => {
    const config = { audioConfig: { sampleRate: 48000 } } as unknown as ProjectConfig;

    expect(chain({ duration: 3, audioEffect: 'chipmunk' }, config)).toBe(
      '-af "aresample=48000,asetrate=72000,aresample=48000,atempo=0.666667"'
    );
  });

  it('keeps the pitch shift on a device engine that has asetrate', () => {
    expect(DEVICE_FILTERS.has('asetrate')).toBe(true);
    expect(chain({ duration: 3, audioEffect: 'deep' }, device)).toContain('asetrate=33075');
  });

  it('falls back to no pitch change on an engine built before asetrate was added', () => {
    expect(chain({ duration: 3, audioEffect: 'chipmunk' }, device, oldEngine)).toBe('');
  });

  it('orders the effect before the fades', () => {
    expect(chain({ duration: 4, audioEffect: 'radio', audioFade: { out: { duration: 1 } } })).toMatch(
      /^-af "highpass=f=200,.*acompressor=.*,afade=t=out:st=3:d=1"$/
    );
  });
});

describe('device filters', () => {
  it('declares every filter the new effects emit', () => {
    const emitted = ['asetrate', 'aresample', 'atempo', 'highpass', 'lowpass', 'equalizer', 'acompressor', 'alimiter'];

    for (const filter of emitted) {
      expect(DEVICE_FILTERS.has(filter), filter).toBe(true);
      expect(ENGINE_EMITTED_FILTERS as readonly string[], filter).toContain(filter);
    }
  });
});

describe('pitch effect advisory', () => {
  it('flags chipmunk/deep only on a build without asetrate', () => {
    const options = { audioEffect: 'chipmunk' } as SectionOptions;

    expect(pitchEffectUnavailable(options, device, oldEngine)).toBe(true);
    expect(pitchEffectUnavailable(options, device, null)).toBe(false);
    expect(pitchEffectUnavailable({ audioEffect: 'radio' } as SectionOptions, device, oldEngine)).toBe(false);
    expect(pitchEffectUnavailable({ ...options, muteSection: true }, device, oldEngine)).toBe(false);
  });
});
