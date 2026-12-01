// The Android 4K choice (picker tag, experimental warning, 1080p fallback alert) needs its strings in every
// shipped locale, and they are translated rather than copied from English.
import { en } from './locales/en';
import { fr } from './locales/fr';
import { de } from './locales/de';
import { es } from './locales/es';
import { it as itLocale } from './locales/it';
import { pt } from './locales/pt';

const LOCALES = { en, fr, de, es, it: itLocale, pt };

const strings = (bundle: typeof en) => ({
  beta: bundle.editor.orientation.resolutionBeta,
  warning: bundle.editor.orientation.resolutionExperimental,
  preparing: bundle.detail.compilePreparing,
  tooWide: bundle.editor.orientation.resolution4kTooWide,
  fallbackTitle: bundle.detail.alerts.resolutionFallback.title,
  fallbackMessage: bundle.detail.alerts.resolutionFallback.message,
});

describe('4K export strings', () => {
  it.each(Object.entries(LOCALES))('%s carries every 4K string', (_code, bundle) => {
    for (const value of Object.values(strings(bundle as typeof en))) {
      expect(value).toEqual(expect.any(String));
      expect(value.length).toBeGreaterThan(0);
    }

    expect(strings(bundle as typeof en).beta).toContain('{{resolution}}');
  });

  it.each(Object.entries(LOCALES).filter(([code]) => code !== 'en'))('%s translates the warning', (_code, bundle) => {
    const english = strings(en);
    const own = strings(bundle as typeof en);

    expect(own.warning).not.toBe(english.warning);
    expect(own.preparing).not.toBe(english.preparing);
    expect(own.tooWide).not.toBe(english.tooWide);
    expect(own.fallbackMessage).not.toBe(english.fallbackMessage);
  });
});
