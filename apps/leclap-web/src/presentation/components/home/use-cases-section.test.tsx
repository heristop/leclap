// @vitest-environment node
// The homepage leads to the evidence page from the use cases: the evidence card opens it, and a link beside the
// showcase's names it. The cards carry no "open" line each; the card itself is the link. The t() keys are not
// type-checked, so this also guards the `showcase.evidenceLinks` string.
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

  it('lets each whole card be the link, with no repeated call to action', () => {
    const html = render();
    const card = /<a[^>]*href="\/evidence"[^>]*>(.*?)<\/a>/s.exec(html)?.[1] ?? '';

    expect(card).toContain(home.useCases.items.evidence.title);
    expect(html).not.toContain('Open the sample');
  });

  // One use case leads and carries the section's only written call to action; the grid ends on the showcase.
  it('leads with the evidence card and ends on the way to the showcase', () => {
    const html = render();
    const cards = [...html.matchAll(/<li[^>]*data-card-id="([\w-]+)"/g)].map(([, id]) => id);

    expect(cards[0]).toBe('evidence');
    expect(cards.at(-1)).toBe('showcase');
    expect(html.split(showcase.evidenceLinks.home).length - 1).toBe(1);
    expect(html).toMatch(/<a[^>]*href="\/showcase"[^>]*>.*?See the showcase/s);
  });

  it('opens the autotrim page from its card', () => {
    const card = /<a[^>]*href="\/autotrim"[^>]*>(.*?)<\/a>/s.exec(render())?.[1] ?? '';

    expect(card).toContain(home.useCases.items.autotrim.title);
    expect(card).toContain('/images/use-cases/autotrim.webp');
  });

  it('fetches nothing for the lead film until it plays', () => {
    expect(render()).toMatch(/<video[^>]*preload="none"/);
  });
});
