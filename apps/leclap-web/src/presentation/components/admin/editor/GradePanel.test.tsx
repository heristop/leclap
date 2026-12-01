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
  it('renders short temperature and tint labels with endpoint captions from the locale', () => {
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

    expect(html).toContain('>Temperature<');
    expect(html).toContain('>Tint<');
    // the endpoints sit as captions under each track, in order
    expect(html).toMatch(/Cool<\/span><span>Warm</);
    expect(html).toMatch(/Green<\/span><span>Magenta</);
    expect(html).not.toContain('grade.temperatureMin');
    expect(html).not.toContain('grade.tintMax');
    expect(html).not.toContain('grade.temperature');
    expect(html).not.toContain('grade.tint');
  });

  it('speaks the direction of each white balance value, since the captions are decorative', () => {
    const html = (grade: Record<string, number>) =>
      renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <GradeBody
            grade={grade}
            t={i18n.getFixedT('en', 'admin')}
            setField={noop}
            setBalance={noop}
            setCurves={noop}
          />
        </I18nextProvider>
      );

    expect(html({ temperature: 0.4 })).toContain('aria-valuetext="0.4, warmer"');
    expect(html({ temperature: -0.4 })).toContain('aria-valuetext="-0.4, cooler"');
    expect(html({ tint: 0.2 })).toContain('aria-valuetext="0.2, more magenta"');
    expect(html({ tint: -0.2 })).toContain('aria-valuetext="-0.2, greener"');
    expect(html({})).toContain('aria-valuetext="0, neutral"');
    expect(html({})).not.toContain('grade.');
  });
});
