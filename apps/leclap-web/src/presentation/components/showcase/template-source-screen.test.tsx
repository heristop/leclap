// @vitest-environment node
// Static-markup test for a sample's template screen: its title bar names the file and the copy action, its lines
// are numbered and coloured, and a long template opens folded with a way to read it whole. The t() keys are not
// type-checked, so this also guards the screen's showcase strings.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import showcase from '@/i18n/locales/en/showcase.json';
import { TemplateSourceScreen } from './template-source-screen';

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    ns: ['showcase'],
    defaultNS: 'showcase',
    resources: { en: { showcase } },
  });
});

const template = (sections: number): string =>
  JSON.stringify(
    { meta: { name: 'Type impact' }, sections: Array.from({ length: sections }, (_, id) => ({ id })) },
    null,
    2
  );

const render = (text: string): string =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <TemplateSourceScreen path="examples/motion-design/type-impact.json" text={text} />
    </I18nextProvider>
  );

describe('TemplateSourceScreen', () => {
  it('names the file whole beside its folders, with the line count and the copy action', () => {
    const html = render(template(2));

    expect(html).toContain('>type-impact.json<');
    expect(html).toContain('>examples/motion-design/<');
    expect(html).toContain(showcase.copyJson);
    expect(html).toContain('13 lines');
    expect(html).toContain('aria-label="Template source: type-impact.json"');
  });

  it('colours the keys and numbers its lines', () => {
    const html = render(template(1));

    expect(html).toContain('&quot;meta&quot;');
    expect(html).toContain('data-gutter=""');
  });

  it('opens a long template folded, with a button to read all of it', () => {
    const html = render(template(40));

    expect(html).toContain('Show all 127 lines');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('&quot;id&quot;: 39');
  });

  it('opens a short template whole, without the fold', () => {
    expect(render(template(2))).not.toContain('aria-expanded');
  });
});
