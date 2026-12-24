// @vitest-environment node
// The film slot shows its film on request with its credits, the language list follows the engine's lexicon, and every
// locale carries every key: i18n keys are not type-checked, so a missing one would render its key.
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
import { AutotrimLanguages, AutotrimNeeds } from './autotrim-sections';
import { AUTOTRIM_LANGUAGES, AUTOTRIM_MODEL_MB, AUTOTRIM_NEEDS, type AutotrimLanguage } from './autotrim-content';
import { AUTOTRIM_JOINS_URL, AUTOTRIM_TAKE } from './autotrim-take';
import { TakeStrip } from './take-strip';
import { trimmedTime } from './take.logic';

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
      for (const source of credit.sources) expect(html).toContain(`href="${source.url}"`);

      expect(html).toContain(credit.name);
      expect(html).toContain(credit.author);
      expect(html).toContain(`href="${credit.licenseUrl}"`);
      expect(html).toContain(credit.license);
    }

    expect(html).toContain(escaped(autotrim.demo.changes));
    expect(html).toContain(escaped(autotrim.demo.disclaimer));
  });
});

describe('TakeStrip', () => {
  const html = () =>
    renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <TakeStrip />
      </I18nextProvider>
    );

  it('offers every cut of the take by name, and loads no sound', () => {
    const page = html();

    for (const [index, { word }] of AUTOTRIM_TAKE.cuts.entries()) {
      expect(page).toContain(`aria-label="Cut ${index + 1} of ${AUTOTRIM_TAKE.cuts.length}, “${word}” at `);
    }

    expect(page).toContain('aria-label="Play cut 1 as filmed"');
    expect(page).toContain('aria-label="Play cut 1 autotrimmed"');
    expect(page).not.toContain(AUTOTRIM_JOINS_URL);
    expect(page).not.toContain('{{');
  });

  it('credits the interview it draws and plays', () => {
    const [credit] = AUTOTRIM_DEMO.credits;

    for (const source of credit.sources) expect(html()).toContain(`href="${source.url}"`);

    expect(html()).toContain(`href="${credit.licenseUrl}"`);
  });

  it('draws and plays the same take: the levels and the extracts are as long as its cuts say', () => {
    const { cuts, duration, joins, levels, rate } = AUTOTRIM_TAKE;

    expect(levels.before).toHaveLength(Math.round(duration * rate));
    expect(levels.after).toHaveLength(Math.round(trimmedTime(duration, cuts) * rate));
    expect(joins).toHaveLength(cuts.length);

    for (const [index, { before, after }] of joins.entries()) {
      expect(before.duration - after.duration).toBeCloseTo(cuts[index].to - cuts[index].from, 2);
    }
  });
});

describe('AutotrimLanguages', () => {
  const list = (languages?: readonly AutotrimLanguage[]) =>
    renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <AutotrimLanguages languages={languages} />
      </I18nextProvider>
    );

  it('lists every language of the engine with its sounds, and marks the measured one', () => {
    const html = list();

    expect(html.match(/<li/g)).toHaveLength(AUTOTRIM_LANGUAGES.length);

    for (const word of AUTOTRIM_LANGUAGES.flatMap(({ always, inContext }) => [...always, ...inContext])) {
      expect(html).toContain(`>${word}<`);
    }

    expect(html.match(new RegExp(`>${autotrim.use.languagesMeasured}<`, 'g'))).toHaveLength(1);
  });

  // German "er" is a pronoun, English "er" a hesitation or a reaction: the page keeps the engine's two tiers apart.
  it('tells the sounds cut on context from the ones always cut', () => {
    const english = AUTOTRIM_LANGUAGES.find(({ code }) => code === 'en');
    const german = AUTOTRIM_LANGUAGES.find(({ code }) => code === 'de');

    expect(english?.always).toContain('um');
    expect(english?.always).not.toContain('er');
    expect(english?.inContext).toEqual(expect.arrayContaining(['er', 'oh']));
    expect([...(german?.always ?? []), ...(german?.inContext ?? [])]).not.toContain('er');
  });

  // Whisper also writes the Chinese "yes" as 呃: the engine keeps it wherever a reply can stand.
  it('never lists as always cut a sound the engine keeps in a reply', () => {
    const chinese = AUTOTRIM_LANGUAGES.find(({ code }) => code === 'zh');

    expect(chinese?.always).toEqual([]);
    expect(chinese?.inContext).toEqual(expect.arrayContaining(['呃', '嗯']));
  });

  it('explains the context-dependent sounds only when there are some', () => {
    const english: AutotrimLanguage = { code: 'en', always: ['um'], inContext: [], measured: true };

    expect(list([english])).not.toContain(autotrim.use.languagesInContext);

    const html = list([{ ...english, inContext: ['ah'] }]);

    expect(html).toContain('>ah<');
    expect(html).toContain(autotrim.use.languagesInContext);
  });
});

describe('AutotrimNeeds', () => {
  it('says what each job needs, with the model size the CLI announces', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <AutotrimNeeds />
      </I18nextProvider>
    );

    for (const id of AUTOTRIM_NEEDS) expect(html).toContain(escaped(autotrim.use.needs[id].title));

    expect(html).toContain(`${AUTOTRIM_MODEL_MB} MB`);
    expect(html).not.toContain('{{');
  });
});

describe('autotrim copy', () => {
  it('carries every English key in every language, with the SEO entry', () => {
    const english = keys(autotrim);

    for (const lng of LOCALE_CODES) {
      const copy = locale(lng, 'showcase.json').autotrimPage;

      expect(keys(copy), lng).toEqual(english);
      expect(locale(lng, 'seo.json').autotrim, lng).toEqual({
        title: expect.any(String),
        description: expect.any(String),
      });
      expect(locale(lng, 'common.json').footerDocs.autotrim, lng).toBe('Autotrim');
    }
  });
});
