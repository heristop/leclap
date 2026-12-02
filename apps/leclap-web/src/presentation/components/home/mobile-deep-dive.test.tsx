// @vitest-environment node
// Static-markup test for the phone tour: one phone, every chapter's words in the page, and the stage timeline
// with one segment per chapter. The t() keys are not type-checked, so this also guards `mobile.timelineAria`
// in every language.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import de from '@/i18n/locales/de/home.json';
import en from '@/i18n/locales/en/home.json';
import es from '@/i18n/locales/es/home.json';
import fr from '@/i18n/locales/fr/home.json';
import it_ from '@/i18n/locales/it/home.json';
import pt from '@/i18n/locales/pt/home.json';
import process from '@/i18n/locales/en/process.json';
import { MobileDeepDive } from './mobile-deep-dive';

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['home', 'process'],
    defaultNS: 'home',
    resources: { en: { home: en, process } },
  });
});

const render = (): string =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <MobileDeepDive />
      </MemoryRouter>
    </I18nextProvider>
  );

describe('MobileDeepDive', () => {
  it('keeps every chapter in the page beside one phone', () => {
    const html = render();

    for (const chapter of Object.values(en.mobile.chapters)) {
      expect(html).toContain(chapter.title);
      expect(html).toContain(chapter.body);
    }

    expect(html.match(/<figure/g)).toHaveLength(1);
  });

  it('draws the stage timeline, one named segment per chapter, on the first chapter', () => {
    const html = render();

    expect(html).toContain(`aria-label="${en.mobile.timelineAria}"`);
    expect(html.match(/data-notch="/g)).toHaveLength(Object.keys(en.mobile.chapters).length);
    expect(html).toMatch(/aria-current="step"[^>]*data-notch="pick"/);
  });

  it('names the timeline in every language', () => {
    for (const locale of [de, en, es, fr, it_, pt]) expect(locale.mobile.timelineAria).toBeTruthy();
  });
});
