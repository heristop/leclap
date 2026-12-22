// @vitest-environment node
// The "make your own" steps: every step's copy and command in the static HTML, anchored for the HowTo JSON-LD, and
// every new string present in all six languages (the i18n keys are not type-checked, so a missing one would render
// its key).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import showcase from '@/i18n/locales/en/showcase.json';
import { LOCALE_CODES } from '@/config/site';
import { EVIDENCE_START_STEPS } from './evidence-start';
import { EvidenceStartSteps } from './evidence-start-steps';

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['showcase'],
    defaultNS: 'showcase',
    resources: { en: { showcase } },
  });
});

const render = (): string =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <EvidenceStartSteps />
    </I18nextProvider>
  );

const keys = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`))
    : [prefix.slice(0, -1)];

const locale = (lng: string, file: string) =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, '../../../i18n/locales', lng, file), 'utf8'));

describe('EvidenceStartSteps', () => {
  it('ships every step, numbered, with its copy and its command, finished, in the static HTML', () => {
    const html = render();

    expect(html).not.toContain('data-reveal');
    expect(html.match(/<li /g)).toHaveLength(EVIDENCE_START_STEPS.length);

    for (const [index, { id, command }] of EVIDENCE_START_STEPS.entries()) {
      expect(html).toContain(`id="start-${index + 1}"`);
      expect(html).toContain(`Step ${index + 1}`);
      expect(html).toContain(showcase.evidencePage.start.steps[id].title);
      expect(html).toContain(command.split(' ').at(-1));
    }
  });

  it('renders text, never a missing key', () => {
    expect(render()).not.toMatch(/evidencePage|steps\.\w+\.(title|body)|stepLabel/);
  });

  it('links the full guide and the CLI reference', () => {
    const html = render();

    expect(html).toContain('href="https://github.com/heristop/leclap/blob/main/docs/evidence-video.md"');
    expect(html).toContain('href="/doc/cli"');
  });

  it('carries the section and its preview alt in every language', () => {
    const english = keys(showcase.evidencePage.start);

    for (const lng of LOCALE_CODES) {
      expect(keys(locale(lng, 'showcase.json').evidencePage.start), lng).toEqual(english);
      expect(locale(lng, 'seo.json').evidence.imageAlt, lng).toEqual(expect.any(String));
    }
  });
});
