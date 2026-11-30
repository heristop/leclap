// @vitest-environment node
// The new white-balance sliders read their labels from the en admin locale: t() keys are not type-checked, so a
// missing key would render the raw key path.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import admin from '@/i18n/locales/en/admin.json';
import { GradeBody } from './GradePanel';

beforeAll(async () => {
  await i18n.init({ lng: 'en', fallbackLng: 'en', ns: ['admin'], defaultNS: 'admin', resources: { en: { admin } } });
});

const noop = () => {};

describe('GradePanel white balance sliders', () => {
  it('renders the temperature and tint labels from the locale, with their endpoints', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <GradeBody
          grade={{ temperature: 0.4 }}
          t={i18n.getFixedT('en', 'admin')}
          setField={noop}
          setBalance={noop}
          setCurves={noop}
        />
      </I18nextProvider>
    );

    expect(html).toContain('Temperature (cool ↔ warm)');
    expect(html).toContain('Tint (green ↔ magenta)');
    expect(html).not.toContain('grade.temperature');
    expect(html).not.toContain('grade.tint');
  });
});
