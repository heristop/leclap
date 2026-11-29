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
    expect(AUDIO_EFFECTS).toEqual([
      'echo',
      'telephone',
      'muffled',
      'megaphone',
      'radio',
      'chipmunk',
      'deep',
      'room',
      'hall',
      'cathedral',
      'stadium',
      'vinyl',
      'bass-boost',
      'treble-boost',
    ]);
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

describe('space and tone effect chains', () => {
  const ctx = { sampleRate: 48000, pitch: true };
  const LIMITER = 'alimiter=limit=0.891:level=0:latency=1';

  it.each([
    ['room', 'aecho=0.8:0.5:15|27|41:0.5|0.35|0.25', 'lowpass=f=7000', 'volume=1.7'],
    ['hall', 'aecho=0.8:0.44186:40|75|120|180:0.45|0.38|0.3|0.22', 'lowpass=f=6000', 'volume=1.991579'],
    ['cathedral', 'aecho=0.7:0.372549:90|170|260|380|520:0.5|0.45|0.4|0.3|0.2', 'lowpass=f=4500', 'volume=2.415789'],
    ['stadium', 'aecho=0.7:0.372549:150|300|480|700|950:0.5|0.45|0.4|0.3|0.2', 'lowpass=f=5000', 'volume=2.415789'],
  ] as const)(
    '%s is float, a headroom-scaled aecho, a lowpassed tail, a makeup gain and the limiter',
    (effect, echo, lowpass, makeup) => {
      expect(audioEffectChain(effect, ctx)).toEqual(['aformat=sample_fmts=fltp', echo, lowpass, makeup, LIMITER]);
    }
  );

  it('lengthens the spaces from room to stadium', () => {
    const longestDelay = (effect: 'room' | 'hall' | 'cathedral' | 'stadium') => {
      const echo = audioEffectChain(effect, ctx)[1];
      const delays = echo.split(':')[2].split('|').map(Number);

      return Math.max(...delays);
    };

    expect(longestDelay('room')).toBeLessThan(longestDelay('hall'));
    expect(longestDelay('hall')).toBeLessThan(longestDelay('cathedral'));
    expect(longestDelay('cathedral')).toBeLessThan(longestDelay('stadium'));
  });

  it('shapes vinyl as a warm band-limited sound without crackle (anoisesrc is not on device)', () => {
    expect(audioEffectChain('vinyl', ctx)).toEqual([
      'highpass=f=60',
      'lowpass=f=9000',
      'equalizer=f=250:t=o:w=2:g=2.5',
      LIMITER,
    ]);
    expect(DEVICE_FILTERS.has('anoisesrc')).toBe(false);
  });

  it('boosts bass and treble with equalizer bands, never the bass/treble filters', () => {
    expect(audioEffectChain('bass-boost', ctx)).toEqual([
      'aformat=sample_fmts=fltp',
      'equalizer=f=90:t=o:w=2:g=9',
      LIMITER,
    ]);
    expect(audioEffectChain('treble-boost', ctx)).toEqual([
      'aformat=sample_fmts=fltp',
      'equalizer=f=7000:t=o:w=2:g=9',
      LIMITER,
    ]);
  });

  it.each(['room', 'hall', 'cathedral', 'stadium', 'vinyl', 'bass-boost', 'treble-boost'] as const)(
    '%s uses only on-device filters, ends with the limiter and needs no pitch shift',
    (effect) => {
      const chainEntries = audioEffectChain(effect, { sampleRate: 48000, pitch: false });

      expect(chainEntries.at(-1)).toBe(LIMITER);
      expect(needsPitchShift(effect)).toBe(false);

      for (const entry of chainEntries) {
        const name = entry.split('=')[0];

        expect(DEVICE_FILTERS.has(name), name).toBe(true);
        expect(ENGINE_EMITTED_FILTERS as readonly string[], name).toContain(name);
      }
    }
  );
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
