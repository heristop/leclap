// @vitest-environment node
// Static markup (the web app has no jsdom/@testing-library): the action shows up only for an export that can draw a
// poster, labelled from the English bundle, and every locale carries the keys it reads.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import process from '@/i18n/locales/en/process.json';
import { en } from '@/i18n/locales/en';
import { fr } from '@/i18n/locales/fr';
import { de } from '@/i18n/locales/de';
import { es } from '@/i18n/locales/es';
import { it as itLocale } from '@/i18n/locales/it';
import { pt } from '@/i18n/locales/pt';

vi.mock('@/application/usecases/coreCompilationService', () => ({ coreCompilationService: { renderPoster: vi.fn() } }));

const { ExportPanel } = await import('./ExportPanel');

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['process', 'common'],
    defaultNS: 'process',
    resources: { en: { process, common: { actions: { share: 'Share' } } } },
  });
});

const panel = (poster?: { outputPath: string; descriptor: object }) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ExportPanel
        processedVideo={{ blob: new Blob(), url: 'blob:x', size: 10, poster: poster as never }}
        fileName="clip.mp4"
        title="Clip"
        frame={null}
      />
    </I18nextProvider>
  );

describe('Save poster action', () => {
  it('appears next to the video download after an export', () => {
    const html = panel({ outputPath: '/tmp/build/out.mp4', descriptor: {} });

    expect(html).toContain(process.export.actions.poster);
    expect(html.indexOf(process.export.actions.download)).toBeLessThan(html.indexOf(process.export.actions.poster));
  });

  it('is absent when the video has no poster source', () => {
    expect(panel()).not.toContain(process.export.actions.poster);
  });

  it('has its English keys and a translation in every locale', () => {
    expect(process.export.actions.poster).toBe('Save poster (WebP)');

    for (const bundle of [en, fr, de, es, itLocale, pt]) {
      const exported = bundle.process.export;

      for (const text of [
        exported.actions.poster,
        exported.actions.posterBusy,
        exported.actions.posterSaved,
        exported.posterNotes.noFooter,
        exported.posterErrors.webp,
        exported.posterErrors.failed,
      ]) {
        expect(text.length).toBeGreaterThan(0);
      }
    }
    expect(fr.process.export.actions.poster).not.toBe(process.export.actions.poster);
  });
});
