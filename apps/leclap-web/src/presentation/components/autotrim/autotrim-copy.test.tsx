// @vitest-environment node
// The autotrim page's copy and its film slot: the demo player shows the
// film on request, with its credits, its changes and its disclaimer; every language carries every key of the English bundle (the i18n keys are not
// type-checked, so a missing one would render its key), and every language's take has hesitations to cut.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import showcase from '@/i18n/locales/en/showcase.json';
import home from '@/i18n/locales/en/home.json';
import { LOCALE_CODES } from '@/config/site';
import { AutotrimDemoPlayer } from './autotrim-demo-player';
import { AUTOTRIM_DEMO } from './autotrim-demo';
import { parseTake } from './take-strip.logic';

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['showcase', 'home'],
    defaultNS: 'showcase',
    resources: { en: { showcase, home } },
  });
});

const render = (): string =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <AutotrimDemoPlayer demo={AUTOTRIM_DEMO} />
    </I18nextProvider>
  );

const keys = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`))
    : [prefix.slice(0, -1)];

const locale = (lng: string, file: string) =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, '../../../i18n/locales', lng, file), 'utf8'));

const autotrim = showcase.autotrimPage;

const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/'/g, '&#x27;');

describe('AutotrimDemoPlayer', () => {
  it('shows the film’s poster and streams nothing', () => {
    const html = render();

    expect(html).toContain(AUTOTRIM_DEMO.poster);
    expect(html).not.toContain('<video');
  });

  it('serves a film and a poster that are in the repo as real bytes, not Git LFS pointers', () => {
    const publicDir = path.join(import.meta.dirname, '../../../../public');
    const bytes = (url: string) => readFileSync(path.join(publicDir, url));

    expect(bytes(AUTOTRIM_DEMO.mp4).subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(bytes(AUTOTRIM_DEMO.poster).subarray(8, 12).toString('latin1')).toBe('WEBP');
  });

  it('credits the clip as its licence asks: title, author, licence, changes, and no endorsement', () => {
    const html = render();

    for (const credit of AUTOTRIM_DEMO.credits) {
      expect(html).toContain(`href="${credit.url}"`);
      expect(html).toContain(credit.title);
      expect(html).toContain(credit.author);
      expect(html).toContain(`href="${credit.licenseUrl}"`);
      expect(html).toContain(credit.license);
    }

    expect(html).toContain(escaped(autotrim.demo.changes));
    expect(html).toContain(escaped(autotrim.demo.disclaimer));
  });
});

describe('autotrim copy', () => {
  it('carries every English key in every language, with a take to cut and the SEO entry', () => {
    const english = keys(autotrim);

    for (const lng of LOCALE_CODES) {
      const copy = locale(lng, 'showcase.json').autotrimPage;

      expect(keys(copy), lng).toEqual(english);
      expect(
        parseTake(copy.strip.line).filter((segment) => segment.filler),
        lng
      ).toHaveLength(2);
      expect(locale(lng, 'seo.json').autotrim, lng).toEqual({
        title: expect.any(String),
        description: expect.any(String),
      });
      expect(locale(lng, 'common.json').footerDocs.autotrim, lng).toBe('Autotrim');
    }
  });
});
