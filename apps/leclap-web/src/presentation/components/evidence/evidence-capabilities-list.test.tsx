// @vitest-environment node
// The spec sheet's markup contract: one labelled tile per group, every item and config key present in the static
// HTML, nothing hidden before a script runs, and no rule drawn between the groups.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import showcase from '@/i18n/locales/en/showcase.json';
import { EVIDENCE_CAPABILITIES } from './evidence-capabilities';
import { EvidenceCapabilities } from './evidence-capabilities-list';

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
      <EvidenceCapabilities />
    </I18nextProvider>
  );

describe('EvidenceCapabilities', () => {
  it('labels one tile per group with its name', () => {
    const html = render();

    for (const { id } of EVIDENCE_CAPABILITIES) {
      expect(html).toContain(`aria-labelledby="evidence-capabilities-${id}"`);
      expect(html).toContain(`id="evidence-capabilities-${id}"`);
    }
  });

  it('ships every item and config key, finished, in the static HTML', () => {
    const html = render();
    const codes = EVIDENCE_CAPABILITIES.flatMap(({ items }) => items.flatMap(({ code }) => (code ? [code] : [])));

    expect(html).not.toContain('data-reveal');
    expect(html.match(/<li /g)).toHaveLength(EVIDENCE_CAPABILITIES.flatMap(({ items }) => items).length);

    for (const code of codes) {
      expect(html).toContain(code.replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
    }
  });

  it('separates the groups with tiles and space, never a rule', () => {
    expect(render()).not.toMatch(/border-t|border-border/);
  });
});
