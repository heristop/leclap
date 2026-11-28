// The look carousel renders `editor:look.presets.<id>` for every look preset; a missing key shows the
// raw id (and the English fallback is not a translation). Every LOOK_PRESETS id needs a label in every locale.
import { LOOK_PRESETS } from 'ffmpeg-video-composer/src/schemas/effects.schemas.ts';
import { en } from './locales/en';
import { fr } from './locales/fr';
import { de } from './locales/de';
import { es } from './locales/es';
import { it as itLocale } from './locales/it';
import { pt } from './locales/pt';

const BUNDLES: Record<string, { editor: { look: { presets: Record<string, string> } } }> = {
  en,
  fr,
  de,
  es,
  it: itLocale,
  pt,
};

describe('look preset labels', () => {
  it.each(Object.entries(BUNDLES))('%s labels every LOOK_PRESETS id', (_lng, bundle) => {
    const presets = bundle.editor.look.presets;
    const missing = LOOK_PRESETS.filter((id) => !presets[id] || presets[id].trim() === '');

    expect(missing).toEqual([]);
  });
});
