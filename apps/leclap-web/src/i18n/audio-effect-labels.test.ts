// Every audioEffect the engine accepts needs a picker label in every shipped locale, or the Select shows the raw key.
import { describe, expect, it } from 'vitest';
import { AUDIO_EFFECTS } from 'ffmpeg-video-composer/src/core/audio/voice-effects.ts';
import { en } from './locales/en';
import { fr } from './locales/fr';
import { de } from './locales/de';
import { es } from './locales/es';
import { it as itLocale } from './locales/it';
import { pt } from './locales/pt';

const LOCALES = { en, fr, de, es, it: itLocale, pt };

describe('audio effect picker labels', () => {
  it.each(Object.entries(LOCALES))('%s labels every audioEffect', (_code, bundle) => {
    const labels = bundle.admin.sectionAudio.effect as Record<string, string>;

    for (const effect of AUDIO_EFFECTS) {
      expect(labels[effect], effect).toBeTruthy();
    }
  });

  it('translates the new labels instead of copying English', () => {
    const english = en.admin.sectionAudio.effect as Record<string, string>;

    expect((fr.admin.sectionAudio.effect as Record<string, string>).cathedral).not.toBe(english.cathedral);
    expect((de.admin.sectionAudio.effect as Record<string, string>).stadium).not.toBe(english.stadium);
  });
});
