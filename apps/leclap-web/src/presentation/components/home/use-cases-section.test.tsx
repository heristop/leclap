// @vitest-environment node
// The homepage leads to the evidence page from the use cases: the evidence card says it opens a page, not a
// sample, and a link beside the showcase's names it. The t() keys are not type-checked, so this also guards the
// new `showcase.evidenceLinks` strings.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import i18n from 'i18next';
import home from '@/i18n/locales/en/home.json';
import showcase from '@/i18n/locales/en/showcase.json';
import { UseCasesSection } from './use-cases-section';

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['home', 'showcase'],
    defaultNS: 'home',
    resources: { en: { home, showcase } },
  });
});

const render = (): string =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <UseCasesSection />
      </MemoryRouter>
    </I18nextProvider>
  );

describe('UseCasesSection', () => {
  it('links to the evidence page beside the showcase', () => {
    const html = render();
    const links = [...html.matchAll(/<a[^>]*href="\/evidence"[^>]*>(.*?)<\/a>/gs)].map(([, inner]) =>
      inner.replace(/<[^>]+>/g, '')
    );

    expect(links.some((text) => text.includes(showcase.evidenceLinks.home))).toBe(true);
  });

  it('labels a card that opens a page as a page, not a sample', () => {
    const html = render();
    const card = /<a[^>]*href="\/evidence"[^>]*>(.*?)<\/a>/s.exec(html)?.[1] ?? '';

    expect(card).toContain(showcase.evidenceLinks.card);
    expect(card).not.toContain(home.useCases.open);
  });
});
