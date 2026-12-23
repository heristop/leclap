// @vitest-environment node
// The autotrim page's copy and its film slot: the demo player shows a marked slot until the film is staged, then the
// film on request with its credits; every language carries every key of the English bundle (the i18n keys are not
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
import { AUTOTRIM_DEMO_PATHS } from './autotrim-demo';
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

const render = (demo: Parameters<typeof AutotrimDemoPlayer>[0]['demo']): string =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <AutotrimDemoPlayer demo={demo} />
    </I18nextProvider>
  );

const keys = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`))
    : [prefix.slice(0, -1)];

const locale = (lng: string, file: string) =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, '../../../i18n/locales', lng, file), 'utf8'));

const autotrim = showcase.autotrimPage;

describe('AutotrimDemoPlayer', () => {
  it('holds a marked 16:9 slot while the film is not staged', () => {
    const html = render(null);

    expect(html).toContain('data-demo-pending');
    expect(html).toContain('aspect-video');
    expect(html).toContain(autotrim.demo.pending);
    expect(html).not.toContain('<video');
  });

  it('shows the film’s poster, nothing streaming, and credits every clip with its licence', () => {
    const html = render({
      ...AUTOTRIM_DEMO_PATHS,
      credits: [
        { title: 'An interview', author: 'Someone', license: 'CC BY 4.0', url: 'https://commons.wikimedia.org/x' },
      ],
    });

    expect(html).not.toContain('data-demo-pending');
    expect(html).toContain(AUTOTRIM_DEMO_PATHS.poster);
    expect(html).toContain(autotrim.demo.credits);
    expect(html).toContain('href="https://commons.wikimedia.org/x"');
    expect(html).toContain('CC BY 4.0');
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
