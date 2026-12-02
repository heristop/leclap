// @vitest-environment node
// The FAQ's markup contract: one disclosure per question, grouped so one answer is open at a time, the answer's
// text unchanged around its code runs, and a closing band that repeats the hero's claim and actions without
// adding a heading or a second button of the demo's name.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import i18n from 'i18next';
import { FAQ_IDS } from '@/config/faq';
import home from '@/i18n/locales/en/home.json';
import { stripEmphasis } from '@/presentation/components/kinetic/split-text.logic';
import { FaqSection } from './faq-section';

beforeAll(async () => {
  await i18n.init({ lng: 'en', fallbackLng: 'en', ns: ['home'], defaultNS: 'home', resources: { en: { home } } });
});

const render = (): string =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <FaqSection />
      </MemoryRouter>
    </I18nextProvider>
  );

const text = (html: string): string =>
  html
    .replace(/<[^>]+>/g, '')
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');

describe('FaqSection', () => {
  it('groups one disclosure per question and opens only the first', () => {
    const details = render().match(/<details\b[^>]*>/g) ?? [];

    expect(details).toHaveLength(FAQ_IDS.length);
    expect(details.every((tag) => tag.includes('name="faq"'))).toBe(true);
    expect(details.filter((tag) => /\sopen\b/.test(tag))).toHaveLength(1);
    expect(details[0]).toMatch(/\sopen\b/);
  });

  it('keeps every answer word for word around its code runs', () => {
    const rendered = text(render());

    for (const id of FAQ_IDS) {
      expect(rendered, id).toContain(home.faq.items[id].a);
    }
  });

  it('sets the quoted command as code', () => {
    expect(render()).toMatch(/<code[^>]*>npx @leclap\/cli init hello --no-mcp<\/code>/);
  });

  it('closes on the claim as a paragraph with the two actions and no extra heading or button', () => {
    const html = render();
    const band = html.slice(html.indexOf('</section>'));

    const claim = band.slice(band.indexOf('<p'), band.indexOf('</p>') + 4);

    expect(text(claim).replace(/\s+/g, ' ').trim()).toBe(stripEmphasis(home.hero.headlineA).replace(/\s+/g, ' '));
    expect(claim).toContain('class="kinetic-accent"');
    expect(band).not.toMatch(/<h[1-6]\b/);
    expect(band).not.toMatch(/<button\b/);
    expect(band).toMatch(/<a[^>]*href="\/doc\/agents"[^>]*>/);
    expect(text(band)).toContain(home.hero.startCreating);
    expect(band).toMatch(new RegExp(`<a[^>]*href="#browser-demo"[^>]*>(?:(?!</a>).)*${home.hero.seeHow}</a>`));
  });
});
