// @vitest-environment node
// Renders the retro look options panel to static markup: one control per schema option of the picked look,
// a strength slider, translated labels, nothing for a look without options.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import admin from '@/i18n/locales/en/admin.json';
import type { LookTune } from '../templateEditorModel';
import { RetroLookPanel } from './retro-look-panel';

beforeAll(async () => {
  await i18n.init({ lng: 'en', fallbackLng: 'en', ns: ['admin'], defaultNS: 'admin', resources: { en: { admin } } });
});

const panel = (preset: string | undefined, tune?: LookTune) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <RetroLookPanel preset={preset} tune={tune} onChange={() => {}} />
    </I18nextProvider>
  );

describe('RetroLookPanel', () => {
  it('renders nothing for a look without options', () => {
    expect(panel('cinematic')).toBe('');
    expect(panel(undefined)).toBe('');
  });

  it('shows the strength and every VHS option with its label', () => {
    const html = panel('vhs-tracking');

    for (const label of [
      'Strength',
      'Tracking',
      'Color bleed',
      'Tape noise',
      'Head-switching tear',
      'Rare',
      'Constant',
    ]) {
      expect(html).toContain(label);
    }
  });

  it('shows the old-film tone and cadence choices, and the set values', () => {
    const html = panel('old-film', { strength: 0.6, options: { tone: 'cyan', dust: 2 } });

    for (const label of ['Tone', 'Sepia', 'Mono', 'Cyan', 'Scratches', 'Dust', 'Vignette', 'Halation', 'Cadence']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('60%');
    expect(html).toContain('2.00');
  });
});
